# Workflows

This document describes what is implemented: the operation-request state machine, the workflow
engine that drives a request from submission to completion, the human approval centre, and the
guarantees around retries and idempotency. The vocabulary is shared by the `operations`,
`workflows`, `approvals` and register modules.

## Operation request state machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: create
    DRAFT --> SUBMITTED: submit
    DRAFT --> CANCELLED: cancel
    SUBMITTED --> PROCESSING: engine starts
    PROCESSING --> VALIDATING: documents processed, AI enrichment done
    PROCESSING --> FAILED: unrecoverable step error
    VALIDATING --> NEEDS_INFORMATION: policy rules failed (explained to the submitter)
    VALIDATING --> PENDING_APPROVAL: rules passed, first approval tier created
    VALIDATING --> FAILED: engine error
    NEEDS_INFORMATION --> SUBMITTED: resubmit (new execution)
    NEEDS_INFORMATION --> CANCELLED: cancel
    PENDING_APPROVAL --> NEEDS_INFORMATION: approver asks for information
    PENDING_APPROVAL --> APPROVED: every tier approved
    PENDING_APPROVAL --> REJECTED: a tier rejects (reason required)
    PENDING_APPROVAL --> CANCELLED: submitter cancels
    APPROVED --> COMPLETED: record created, notifications sent
    APPROVED --> FAILED: record/notify step failed
    FAILED --> PROCESSING: retry (restores the status the request had before failing)
    COMPLETED --> [*]
    REJECTED --> [*]
    CANCELLED --> [*]
```

### Transition rules

- `app/modules/operations/transitions.py` holds the single allowed-transitions table.
  `transition(request, target)` raises `invalid_transition` (HTTP 409) for anything else and stamps
  `submitted_at` / `decided_at` / `completed_at` / `cancelled_at`. It is pure and unit-tested.
- Every transition is written in the same database transaction as its side effects (approval row,
  workflow step row, audit event, notification, webhook delivery row).
- Terminal states: `COMPLETED`, `REJECTED`, `CANCELLED`. `FAILED` is recoverable only through an
  explicit, audited retry by `requests:manage`.
- Editable states: `DRAFT`, `NEEDS_INFORMATION`. Cancellable: everything that is not terminal and
  not already `APPROVED`/`COMPLETED`.
- References are allocated per organisation from an atomic counter (`UPDATE … RETURNING`):
  `PR-0001` purchases, `EX-0001` expenses, `VO-0001` vendor onboardings, `PO-0001` purchase records.

| Action | Who | Endpoint |
| --- | --- | --- |
| create / edit / submit / resubmit / cancel | submitter (`requests:create`) | `/operations/*` |
| request information | `approvals:decide` or `requests:manage`, never the submitter | `/operations/{id}/request-information`, `/approvals/{id}/request-information` |
| approve / reject | assigned approver, OWNER/ADMIN override, or an eligible role for an unassigned tier; never the submitter | `/approvals/{id}/approve`, `/approvals/{id}/reject` |
| retry from failed | `requests:manage` | `/executions/{id}/retry` |
| processing / validating / failed | system (engine) | — |

## Workflow engine

A **workflow definition** (template) is an ordered list of typed steps stored per organisation.
Three templates are created with every organisation (`ensure_default_definitions`) and can be
renamed, described, enabled or disabled by `workflows:manage` — but the last active template of a
request type cannot be switched off (`last_active_workflow`).

| Template | Steps |
| --- | --- |
| `purchase-standard` | `process_documents` → `ai_enrich` → `validate` → `approval` → `create_purchase_record` → `notify(submitter)` → `finalize` |
| `expense-standard` | `process_documents` → `ai_enrich` → `validate` → `approval` → `create_expense_record` → `notify(submitter, finance)` → `finalize` |
| `vendor-onboarding-standard` | `process_documents` → `ai_enrich` → `validate` → `approval` → `create_vendor` → `notify(submitter, procurement)` → `finalize` |

A **workflow execution** is one run of a template for one request. Each **workflow step** row records
status, timing, input/output references, error text and retry count.

| Step type | What it does | Deterministic? |
| --- | --- | --- |
| `process_documents` | Runs the document pipeline for attached files that are not processed yet: validation (magic bytes, size, PDF sanity), text extraction (PyMuPDF; Tesseract OCR for scans/images), AI classification, AI field extraction, normalisation of amounts/dates/currencies | extraction yes; classification/extraction are AI proposals with confidence |
| `ai_enrich` | Structured completions: request classification (does the content match the declared type?), a summary, missing-information questions. Stored on the request and in `ai_extractions` | **no** — advisory only |
| `validate` | `RequestValidator` applies the organisation's policies and cross-checks documents (quotation totals, receipt totals/dates, duplicate receipts by SHA-256, duplicate claims, vendor duplicates/registration mismatches). Failing → `NEEDS_INFORMATION` with a plain-language explanation (AI phrased when available, deterministic fallback otherwise). Passing → approval roles for the matching tier | yes |
| `approval` | Creates one `approval_request` per required role, **sequentially**; pauses the execution (`WAITING`) until a human decides; resumes on approval, stops with outcome `rejected` on rejection | human |
| `create_record` | Inserts the purchase record / expense / vendor with an idempotency key `"{request_id}:{kind}_record"` | yes, idempotent |
| `notify` | In-app notifications (+ e-mail through the SMTP integration) deduplicated by `dedupe_key`; emits webhook events | yes, idempotent |
| `finalize` | `APPROVED → COMPLETED`, closes the execution | yes |

### Execution guarantees

- Steps are created up front with idempotency keys `"{execution_id}:{index}:{name}"`. `run()` locks
  the execution and the request (`SELECT … FOR UPDATE`), skips completed steps and continues from the
  first non-completed one, so a redelivered Celery task or a manual retry never repeats a side effect.
- Celery runs with `acks_late`, `task_reject_on_worker_lost` and `prefetch_multiplier = 1`. Transient
  failures (provider 5xx/429, storage hiccups) raise `WorkflowStepError(retryable=True)`; the task
  resets the failed step and retries with backoff (20 s, 40 s, 80 s). Permanent failures mark the step,
  the execution and the request as `FAILED`, remember the status the request had before failing,
  notify administrators and emit `request.failed`.
- `POST /executions/{id}/retry` resets only the failed step, restores the request status and resumes.
  Completed steps are not re-run.
- A resubmission after `NEEDS_INFORMATION` cancels the paused execution and starts a fresh one, so the
  documents and AI enrichment reflect the corrected request.
- Cancelling a request cancels its pending approvals and its execution.
- Inline mode (`TASKS_INLINE=true`, always on in tests) runs the same engine synchronously inside the
  API transaction — useful for demos without a worker and for deterministic end-to-end tests.

## Approval centre

- Tiers come from the policies (see [api.md](api.md#policies)): purchases use amount tiers, expenses
  and vendor onboardings use a fixed role list. Roles within a tier approve in order; the next tier is
  created only when the previous one is approved.
- Approver selection: active members with the required role (or a higher one when nobody has the
  exact role), excluding the submitter, lowest number of open approvals first. If nobody is eligible
  the approval stays unassigned and any member whose role rank is sufficient can take it.
- Decisions take a row lock on the approval and the request. Rules: not your own request
  (`own_request`), not already resolved (`approval_resolved`), assigned to you / OWNER-ADMIN override /
  eligible for an unassigned item (`not_assigned`). Rejections require a reason. Requests for
  information send the request back to the submitter and pause the execution.
- Every decision writes an `approval_history` row, an audit event, a notification to the submitter
  and the `approval.decided` webhook event. Approval never marks anything as paid or ordered; the
  registers only record what humans did outside OpsFlow.

## Notifications and integrations

- Notifications are created once per `(organization, dedupe_key, user)`; the e-mail copy is sent
  through the organisation's SMTP integration (or the Mailpit sandbox outside production) and its
  outcome is stored (`sent`, `failed`, `skipped`).
- Webhook deliveries are created per subscribed integration and event id, signed with
  `t=…,v1=HMAC-SHA256`, retried five times with exponential backoff, logged with response status, and
  swept every minute by Celery beat in case a worker restarted mid-schedule.

## End-to-end example (what the tests exercise)

```mermaid
sequenceDiagram
    participant E as Employee
    participant API as API
    participant W as Workflow engine
    participant AI as LLM (structured)
    participant M as Manager
    participant O as Owner

    E->>API: POST /documents/upload (quotation.pdf)
    API->>W: process document (text → classify → extract → normalise)
    W->>AI: DocumentClassification / DocumentExtraction (JSON schema)
    E->>API: POST /operations {PURCHASE 7,200 USD, document_ids, submit: true}
    API->>W: start purchase-standard
    W->>AI: RequestClassification / RequestSummary / MissingInformation
    W->>W: validate: quotation present, totals match, tier "Above 5,000" → [MANAGER, OWNER]
    W->>M: approval tier 1 (notification + e-mail + webhook approval.requested)
    M->>API: POST /approvals/{id}/approve
    W->>O: approval tier 2
    O->>API: POST /approvals/{id}/approve
    W->>W: create PO-0001, notify submitter, finalize → COMPLETED
```
