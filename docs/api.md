# API reference

Base URL: `/api/v1`. Interactive documentation: `/api/docs` (disabled when `APP_ENV=production`).
All request and response bodies are JSON except document uploads (multipart) and downloads
(binary stream). Timestamps are ISO-8601 UTC. Identifiers are UUIDs. Money is serialised as a
decimal **string** (`"450.00"`) and must be sent the same way.

## Authentication

Send the access token as `Authorization: Bearer <token>`. Access tokens expire after 15 minutes;
obtain a new one with `POST /auth/refresh`, which uses the `HttpOnly` cookie `opsflow_refresh`
(path `/api/v1/auth`) or, for non-browser clients, a `refresh_token` in the body. Refresh tokens
rotate on every use; presenting a rotated-out token revokes the entire family.

Organisation-scoped endpoints require an access token that carries an active organisation
(obtained via login with a membership, or `POST /auth/switch-organization`). Membership is
re-validated in the database on every request.

Credential endpoints are rate limited (defaults, all configurable): 30 requests / minute per IP
for login and refresh, 10 login attempts / 15 minutes per account, 10 registrations / hour per IP.
Exceeding a limit returns `429 rate_limited` with a `Retry-After` header.

## Error format

Every error uses one envelope:

```json
{
  "error": {
    "code": "insufficient_permissions",
    "message": "Your role does not allow this action",
    "details": { "required": ["members:manage"], "missing": ["members:manage"] }
  },
  "request_id": "5205f02d2fcf41e7b321c47bfbc8c4c1"
}
```

| Status | Typical codes |
| --- | --- |
| 401 | `not_authenticated`, `token_invalid`, `token_expired`, `invalid_credentials`, `refresh_missing`, `refresh_invalid`, `refresh_revoked`, `refresh_expired`, `invalid_signature` (inbound webhooks) |
| 403 | `permission_denied`, `insufficient_permissions`, `no_active_organization`, `not_a_member`, `own_request` (approving your own request), `not_assigned`, `not_your_request` |
| 404 | `not_found`, `request_not_found`, `document_not_found`, `approval_not_found`, `execution_not_found`, `integration_not_found`, `delivery_not_found`, `inbound_not_found` |
| 409 | `conflict`, `email_taken`, `slug_taken`, `already_member`, `last_owner`, `invalid_transition`, `request_not_editable`, `request_not_cancellable`, `approval_resolved`, `already_reimbursed`, `last_active_workflow`, `integration_name_taken`, `execution_not_failed` |
| 413 | `file_too_large` |
| 415 | `unsupported_file_type` |
| 422 | `validation_error` (details: list of `{loc, msg, type}`), `invalid_request_data` (type-specific `data` failed validation; same details shape), `secret_required`, `validation_failed`, `invalid_filename`, `empty_file`, `content_type_mismatch`, `content_signature_mismatch`, `pdf_encrypted`, `pdf_invalid`, `pdf_empty`, `image_invalid` |
| 429 | `rate_limited` (details `{retry_after_seconds}`, header `Retry-After`) |
| 500 | `internal_error`, `workflow_step_failed` |
| 502 / 503 / 504 | `ai_provider_error`, `ai_response_invalid`, `document_processing_failed`, `storage_error`, `ai_not_configured`, `ai_timeout` |

## Pagination

List endpoints accept `page` (1-based, default 1) and `page_size` (1–100, default 20) and return:

```json
{ "items": [...], "page": 1, "page_size": 20, "total": 57, "pages": 3 }
```

## Health

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Liveness: `{"status":"ok","service","version"}` |
| GET | `/api/health/ready` | Readiness: checks PostgreSQL and Redis; 503 with `{"checks":{...}}` when degraded |

## Auth

| Method | Path | Auth | Body | Response |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | — | `{email, password, full_name}` | 201 `TokenResponse` + refresh cookie |
| POST | `/auth/login` | — | `{email, password, organization_id?}` | 200 `TokenResponse` + refresh cookie |
| POST | `/auth/refresh` | cookie or `{refresh_token}` | — | 200 `TokenResponse` (rotated) |
| POST | `/auth/logout` | cookie or `{refresh_token}` | — | 204, cookie cleared |
| GET | `/auth/me` | Bearer | — | `MeResponse` |
| POST | `/auth/switch-organization` | Bearer | `{organization_id}` | 200 `TokenResponse` scoped to that organisation |

Password policy: 10–128 characters with at least one letter and one digit.

`TokenResponse`: `{access_token, token_type: "bearer", expires_in, refresh_token, refresh_expires_at, user, organization | null, role | null}`.
`MeResponse` adds `permissions` (strings for the active role) and `organizations` (all memberships).

## Organizations and members

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| POST | `/organizations` | authenticated | Create an organisation; caller becomes OWNER. Body `{name, slug?}`. Default workflow templates are created with it. |
| GET | `/organizations` | authenticated | Memberships of the caller |
| GET | `/organizations/current` | `organization:view` | Active organisation |
| PATCH | `/organizations/current` | `organization:manage` | Body `{name?, settings?}` |
| GET | `/organizations/current/summary` | `organization:view` | `{members_total, members_by_role, pending_invitations, created_at}` |
| GET | `/organizations/members` | `members:view` | Paginated members; `?search=` |
| POST | `/organizations/members` | `members:manage` | Invite `{email, role}` → 201 `InvitationCreated` (one-time `token`, `accept_url`) |
| PATCH | `/organizations/members/{member_id}` | `members:manage` | Body `{role}`; the last OWNER cannot be demoted |
| DELETE | `/organizations/members/{member_id}` | `members:manage` | Remove a member |
| GET | `/organizations/invitations` | `members:manage` | `?status=PENDING|ACCEPTED|REVOKED|EXPIRED` |
| DELETE | `/organizations/invitations/{invitation_id}` | `members:manage` | Revoke |
| GET | `/organizations/invitations/{token}/preview` | public | `{organization, email, role, status, expires_at}` |
| POST | `/organizations/invitations/accept` | authenticated | Body `{token}` |

### Policies

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/organizations/current/policies` | member | The organisation's business policies (defaults merged) |
| PUT | `/organizations/current/policies` | `policies:manage` | Replace them; audited as `organization.policies_updated` |

```json
{
  "purchase": {
    "currency": "USD",
    "approval_tiers": [
      {"max_amount": "500", "roles": ["MANAGER"], "label": "Up to 500"},
      {"max_amount": "5000", "roles": ["MANAGER"], "label": "501 - 5,000"},
      {"max_amount": null, "roles": ["MANAGER", "OWNER"], "label": "Above 5,000"}
    ],
    "quotation_required_above": "1000",
    "max_amount": null,
    "allowed_categories": ["Hardware", "Software & licences", "..."],
    "quotation_variance_tolerance": "0.10"
  },
  "expense": {
    "currency": "USD", "max_amount": "1000", "receipt_required_above": "25",
    "max_age_days": 90, "duplicate_window_days": 90,
    "approval_roles": ["MANAGER"], "allowed_categories": ["Meals & entertainment", "..."]
  },
  "vendor": {
    "required_documents": ["VENDOR_REGISTRATION"],
    "required_fields": ["legal_name", "country", "contact_email"],
    "approval_roles": ["MANAGER"], "categories": ["Supplier", "..."]
  }
}
```

Tiers apply when `amount <= max_amount` (`null` = unbounded, at most one); the roles of the matching
tier approve **in order**. Nothing in the engine hard-codes an amount.

## Operations (requests)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| POST | `/operations` | `requests:create` | Create a request. Body `{request_type, title, description?, priority?, data, document_ids?, submit?}` → 201 `RequestRead`. `submit: true` creates and submits in one call. |
| GET | `/operations` | member | Paginated `RequestListItem`s. Filters `request_type`, `status`, `priority`, `search` (reference/title), `created_from`, `created_to`, `mine`. Members without `requests:view_all` only see their own. |
| GET | `/operations/{id}` | owner of the request or `requests:view_all` | `RequestRead` incl. `allowed_actions` computed for the caller |
| PATCH | `/operations/{id}` | submitter | Edit a `DRAFT` / `NEEDS_INFORMATION` request. Body `{title?, description?, priority?, data?, document_ids?}` |
| POST | `/operations/{id}/submit` | submitter | `DRAFT → SUBMITTED`; starts the workflow |
| POST | `/operations/{id}/resubmit` | submitter | From `NEEDS_INFORMATION`: optional edits + `{message?}`; cancels the paused execution and starts a new one |
| POST | `/operations/{id}/cancel` | submitter (or `requests:manage`) | `{reason?}`; cancels pending approvals and the execution |
| POST | `/operations/{id}/request-information` | `approvals:decide` / `requests:manage`, not the submitter | `{message}` (≥5 chars) on a `PENDING_APPROVAL` request → `NEEDS_INFORMATION` |
| GET | `/operations/{id}/timeline` | as GET | Merged chronological entries: audit events, workflow steps, approvals, documents |

`request_type` is `PURCHASE`, `EXPENSE` or `VENDOR_ONBOARDING`; `data` must match the type:

| Type | Required `data` | Optional `data` |
| --- | --- | --- |
| PURCHASE | `estimated_amount`, `currency`, `category`, `business_justification` (≥10) | `vendor_name`, `needed_by`, `items[]` (`description`, `quantity`, `unit_price`) |
| EXPENSE | `amount`, `currency`, `merchant`, `expense_date`, `category` | `tax_amount`, `payment_method`, `notes` |
| VENDOR_ONBOARDING | `legal_name`, `country` (ISO-2), `contact_email` | `trading_name`, `registration_number`, `tax_id`, `category`, `contact_name`, `contact_phone`, `address`, `website`, `payment_terms`, `services_description` |

`RequestRead` fields: `id, reference (PR-/EX-/VO-0001), request_type, status, priority, title,
description, data, amount, currency, category, submitted_by, submitted_at, ai_summary,
ai_classification, ai_missing_information, validation_result {valid, issues[{code, message, field,
severity}], approval_roles, computed, explanation, evaluated_at}, information_request,
information_requested_at, resubmission_count, current_execution_id, failure_reason, decided_at,
completed_at, cancelled_at, allowed_actions[edit|submit|resubmit|cancel|request_information|retry],
created_at, updated_at`.

Validation issue codes (deterministic rules, severity `error` unless noted): purchases —
`currency_not_allowed`, `amount_over_policy_maximum`, `category_not_in_policy` (warning),
`needed_by_in_past`, `quotation_required`, `quotation_amount_mismatch` (warning),
`quotation_currency_mismatch`; expenses — `expense_over_limit`, `expense_date_in_future`,
`expense_too_old`, `receipt_required`, `receipt_amount_mismatch` (warning), `receipt_date_mismatch`
(warning), `duplicate_receipt`, `duplicate_expense_suspected`; vendors — `missing_required_field`,
`missing_document`, `name_mismatch_with_document` (warning), `duplicate_vendor`,
`similar_vendor_name` (warning), `duplicate_onboarding_in_progress` (warning).

## Documents

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| POST | `/documents/upload` | `requests:create` | multipart: `file`, `document_type` (`INVOICE`, `PURCHASE_QUOTATION`, `EXPENSE_RECEIPT`, `VENDOR_REGISTRATION`, `SUPPORTING`), `request_id?` (must be your editable request). PDF/PNG/JPEG/WEBP/TIFF up to 20 MB; magic bytes are checked. → 201 `DocumentRead`, processing starts immediately |
| GET | `/documents` | member | Paginated; filters `request_id`, `document_type`, `processing_status`, `search`. Without `documents:view_all` only your own uploads / your requests' documents |
| GET | `/documents/{id}` | as above | `DocumentRead` with `analysis` (`classification`, `extraction`, `normalized`, `review_reasons`) |
| GET | `/documents/{id}/text` | as above | `{extracted_text, extraction_method (pymupdf | tesseract | pymupdf+tesseract | none), text_char_count}` |
| GET | `/documents/{id}/download` | as above | Binary stream with `Content-Disposition` |
| POST | `/documents/{id}/process` | uploader / `documents:view_all` | Re-run the pipeline (idempotent) |
| DELETE | `/documents/{id}` | uploader / `requests:manage` | Removes the row and the stored object |

`processing_status`: `uploaded → queued → processing → completed | failed | needs_review`.

## Approvals

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/approvals` | member | Inbox. Filters `status`, `mine`, `request_id`. Visibility: `approvals:view_all` sees everything; approvers see what is assigned to them, unassigned items their role can take, their past decisions and their own requests; others only their own requests |
| GET | `/approvals/pending-count` | member | `{pending}` for the caller (0 without `approvals:decide`) |
| GET | `/approvals/{id}` | as list | `ApprovalRead` with `history` and `can_decide` |
| POST | `/approvals/{id}/approve` | `approvals:decide` | `{comment?}` |
| POST | `/approvals/{id}/reject` | `approvals:decide` | `{reason}` (≥3 chars, required) |
| POST | `/approvals/{id}/request-information` | `approvals:decide` | `{message}` (≥5 chars) |
| POST | `/approvals/{id}/comments` | anyone who can see it | `{comment}` |

Decision rules (enforced server-side with a row lock): the submitter can never decide their own
request (`own_request`); a resolved approval cannot be decided again (`approval_resolved`); the
assignee, an OWNER/ADMIN override, or an eligible role for an unassigned item may decide
(`not_assigned` otherwise); approvers are picked per tier by lowest open workload, skipping the
submitter. All tiers of a request approve in sequence; one rejection ends the request.

## Workflows and executions

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/workflows` | `workflows:view` | Templates (`purchase-standard`, `expense-standard`, `vendor-onboarding-standard`) with ordered `steps[{name, type, config}]` |
| GET | `/workflows/{id}` | `workflows:view` | One template |
| PATCH | `/workflows/{id}` | `workflows:manage` | `{name?, description?, is_active?}`; the last active template of a type cannot be disabled (`last_active_workflow`) |
| GET | `/executions` | member | Filters `status`, `request_id`. Without `workflows:view` only executions of your requests |
| GET | `/executions/{id}` | as list | `ExecutionRead` with `context` and `steps[{index, name, step_type, status, input_ref, output_ref, error, retry_count, started_at, completed_at}]` |
| POST | `/executions/{id}/retry` | `requests:manage` | Resume a `FAILED` execution from the failed step |

## Registers

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/purchases` | member (`purchases:view_all` for everyone's) | `PurchaseRecord`s (`PO-0001`, …); filters `status`, `search` |
| GET | `/purchases/{id}` | as list | One record incl. `line_items` and the `approvals` chain |
| PATCH | `/purchases/{id}/status` | `requests:manage` | `{status}`: `APPROVED → ORDERED | CANCELLED`, `ORDERED → RECEIVED | CANCELLED` (recorded manually; OpsFlow never pays or orders) |
| GET | `/expenses` | member (`expenses:view_all`) | Filters `status`, `search`, `date_from`, `date_to` |
| GET | `/expenses/totals` | member | `{RECORDED: {count, amount}, REIMBURSED: {…}}` over the visible scope |
| GET | `/expenses/{id}` | as list | One expense |
| POST | `/expenses/{id}/reimbursed` | `requests:manage` | Record that finance reimbursed it (`already_reimbursed` on repeat) |
| GET | `/vendors` | `vendors:view` | Filters `status`, `search` |
| GET | `/vendors/{id}` | `vendors:view` | One vendor |
| PATCH | `/vendors/{id}/status` | `vendors:manage` | `{status: ACTIVE | INACTIVE}` |

## Notifications

| Method | Path | Description |
| --- | --- | --- |
| GET | `/notifications` | Caller's notifications, newest first; `?unread_only=true` |
| GET | `/notifications/unread-count` | `{unread}` |
| POST | `/notifications/{id}/read` | Mark one as read |
| POST | `/notifications/read-all` | Mark all as read |

Kinds: `approval_requested`, `request_status_changed`, `information_requested`, `request_completed`,
`request_rejected`, `request_failed`, `expense_recorded`, `vendor_created`, `integration_test`.
`email_status` records what happened to the e-mail copy: `queued`, `sent`, `failed`, `skipped` (no SMTP
configured), `not_sent`.

## Integrations (all `integrations:manage`)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/integrations/events` | Webhook event catalogue |
| GET | `/integrations` | `?kind=SMTP|WEBHOOK` |
| POST | `/integrations` | `{kind, name, config, secret?, is_enabled?}` → 201. SMTP config: `{host, port, username?, from_email, from_name?, use_tls, use_ssl}` (+ `secret` = password). Webhook config: `{url, events[], description?, accept_inbound}` (+ `secret` = signing key, required). |
| GET | `/integrations/{id}` | `IntegrationRead` (`has_secret`, never the secret) |
| PATCH | `/integrations/{id}` | `{name?, config?, secret?, is_enabled?}` |
| DELETE | `/integrations/{id}` | 204 |
| POST | `/integrations/{id}/test` | Sends a real test e-mail to the caller / a signed `integration.test` delivery → `{ok, message, details}` and records the result |
| GET | `/integrations/deliveries` | Delivery log; filters `integration_id`, `status` (`PENDING`, `DELIVERED`, `RETRYING`, `FAILED`) |
| POST | `/integrations/deliveries/{id}/redeliver` | Re-send now |
| POST | `/integrations/{id}/inbound` | **No session.** Signed call from a partner (see below) → 202 `{accepted, request_id}` |

Outbound webhook requests carry `X-OpsFlow-Event`, `X-OpsFlow-Delivery`, `X-OpsFlow-Timestamp` and
`X-OpsFlow-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`. Deliveries retry up to
5 times with exponential backoff (30 s, 60 s, 120 s, …) and are deduplicated per
`(integration, event_id)`. Inbound calls must present the same signature shape (±5 minutes) over the
raw body `{event: "note" | "status", request_reference, message, external_reference?}`; accepted
notes appear in the request timeline as `integration.webhook_received`.

Events: `request.submitted`, `request.needs_information`, `request.approved`, `request.rejected`,
`request.completed`, `request.failed`, `request.cancelled`, `approval.requested`, `approval.decided`,
`document.processed`, `integration.test`.

## Analytics

| Method | Path | Description |
| --- | --- | --- |
| GET | `/analytics/overview` | Counts by status/type, completion and approval turnaround averages, approval rate, total completed amount. Filters `date_from`, `date_to`, `request_type` |
| GET | `/analytics/operations` | Daily series (created/completed/rejected), by category, by priority, top submitters |
| GET | `/analytics/approvals` | Pending/decided/approved/rejected, average and median turnaround, oldest pending age, per-approver stats, pending by role |

Members without `analytics:view` receive figures scoped to their own requests.

## Audit

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/audit-logs` | member | Paginated, newest first. Filters `event_type`, `entity_type`, `entity_id`, `actor_user_id`. Members without `audit:view` only receive their own events. |

Event families: `user.*`, `organization.*`, `request.*`, `document.*`, `ai.*`, `workflow.*`,
`approval.*`, `purchase.*`, `expense.*`, `vendor.*`, `notification.*`, `integration.*`.

## AI

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/ai/status` | `integrations:manage` | `{provider, model, base_url, configured, timeout_seconds, max_retries}` — never includes keys |
| POST | `/ai/ping` | `integrations:manage` | Tiny structured completion against the configured provider; records `ai.ping_executed` |

Every production AI call (document classification, field extraction, request classification,
summary, missing-information questions, validation explanations) is a **structured completion**:
the model must return JSON matching a Pydantic schema; invalid output gets one repair round-trip and
is otherwise rejected (`ai_response_invalid`). Results are stored in `ai_extractions` with prompt
version, token usage and latency. AI output is advisory: deterministic rules validate requests and
humans approve them.

## Permissions by role

| Permission | EMPLOYEE | MANAGER | ADMIN | OWNER |
| --- | :-: | :-: | :-: | :-: |
| organization:view, members:view, requests:create, requests:view_own, vendors:view | ✓ | ✓ | ✓ | ✓ |
| requests:view_all, documents:view_all, approvals:decide, workflows:view, expenses:view_all, purchases:view_all, analytics:view, audit:view | | ✓ | ✓ | ✓ |
| requests:manage, approvals:view_all, workflows:manage, vendors:manage, integrations:manage | | | ✓ | ✓ |
| organization:manage, members:manage, policies:manage | | | | ✓ |
