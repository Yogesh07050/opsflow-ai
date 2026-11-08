# Architecture

OpsFlow AI is a **modular monolith**: one FastAPI application and one Celery worker image share a
single codebase organised by business module, backed by PostgreSQL, Redis and S3-compatible object
storage, and fronted by a React single-page application served through Nginx (or a static host).

```
                         ┌────────────────────────────────────────────────────────┐
  Browser ──HTTPS──▶ Nginx │  /            → frontend (static React bundle)         │
                         │  /api/*       → api (FastAPI, uvicorn)                 │
                         └──────────────┬─────────────────────────────────────────┘
                                        │ REST /api/v1 (JSON, Bearer access token,
                                        │ HttpOnly refresh cookie, multipart uploads)
              ┌─────────────────────────▼──────────────────────────┐
              │ FastAPI (app/)                                     │
              │  api/deps      auth · tenant context · RBAC        │
              │  modules/      operations · documents · ai ·        │
              │                workflows · approvals · registers · │
              │                notifications · integrations ·      │
              │                analytics · organizations · audit   │
              │  core/         settings · security · rate limits   │
              └──────┬──────────────┬───────────────┬──────────────┘
                     │ SQLAlchemy    │ Redis          │ enqueue
              ┌──────▼─────┐  ┌─────▼─────┐   ┌──────▼─────────────────────────┐
              │ PostgreSQL │  │   Redis   │◀──│ Celery worker + beat (same image)│
              │  (tenant   │  │ broker /  │   │  documents · ai · workflows ·   │
              │   data)    │  │ results / │   │  notifications · integrations   │
              └────────────┘  │ limits    │   └──────┬───────────┬───────┬─────┘
                              └───────────┘          │ boto3     │ SMTP  │ HTTPS
                                               ┌─────▼─────┐ ┌───▼────┐ ┌▼──────────┐
                                               │  MinIO /  │ │ SMTP   │ │ Webhooks  │
                                               │  S3       │ │ relay  │ │ (signed)  │
                                               └───────────┘ └────────┘ └───────────┘
                                                                 ▲
                                        Groq / OpenAI / xAI / Anthropic (structured JSON only)
```

## Design principles

1. **AI proposes, rules validate, humans approve, workflows execute, everything is recorded.**
   LLM output is parsed into explicit Pydantic schemas (with one repair round-trip) and then
   validated by deterministic business rules. Amount comparisons, duplicate detection, approval
   thresholds and state transitions never involve an LLM. Financial actions require a human decision
   recorded in `approval_history`.
2. **Tenant isolation is a server-side invariant.** The active organisation comes from the access
   token (`org` claim) and is re-validated against `organization_members` on every request. Every
   query of tenant data filters on `organization_id`; isolation is covered by tests in every module.
3. **Authorization is a permission matrix, not scattered role checks.** `core/permissions.py` maps
   roles to permissions; endpoints depend on `require_permissions(...)`; services narrow visibility
   (own requests vs. all). The frontend hides what the role cannot do, but never *enforces* anything.
4. **Modules own their models, schemas, services and routers.** Cross-module access goes through
   service classes, not raw tables. Policies (thresholds, required documents, approval roles) are data
   on the organisation, validated by Pydantic, never constants in code.
5. **Explicit, idempotent side effects.** Every state-changing operation commits once at the end of a
   service method. Workflow steps, records, notifications and webhook deliveries carry idempotency
   keys, so Celery retries and manual retries never duplicate an action.
6. **Operational transparency.** Request IDs flow through logs and error bodies; a readiness probe
   checks the database and Redis; the audit log captures actor, entity and scrubbed metadata; every
   AI call is stored with prompt version, tokens and latency; webhook and e-mail outcomes are visible.

## Backend structure

```
backend/app
├── main.py                 application factory (middleware, routers, health probes)
├── api/
│   ├── deps.py             DbSession · CurrentUser · CurrentOrg · require_permissions
│   └── router.py           /api/v1 aggregation
├── core/
│   ├── config.py           pydantic-settings; DSN normalisation for managed providers
│   ├── security.py         Argon2id · JWT access tokens · opaque token hashing
│   ├── permissions.py      Role, Permission, ROLE_PERMISSIONS
│   ├── rate_limit.py       Redis fixed-window limiter for credential endpoints
│   ├── exceptions.py       AppError hierarchy → single JSON error envelope
│   ├── pagination.py       PageParams / Page[T] / paginate_statement
│   ├── request_context.py  X-Request-ID middleware + contextvar
│   └── logging.py
├── database/               declarative base, session factory, model registry
├── modules/
│   ├── auth, organizations, audit          identity, tenancy, trail
│   ├── operations      requests, type-specific data, state machine, policies, validator, timeline
│   ├── documents       upload validation, private storage (boto3), PyMuPDF/Tesseract, processing
│   ├── ai              providers (OpenAI-compatible + Anthropic), structured completions, prompts,
│   │                   document & request intelligence, ai_extractions recording
│   ├── workflows       definitions, engine (executions/steps, locking, retry), step handlers, tasks
│   ├── approvals       tiers, approver selection, atomic decisions, history
│   ├── purchases · expenses · vendors      registers created idempotently by the engine
│   ├── notifications   in-app inbox, e-mail delivery through SMTP integrations
│   ├── integrations    SMTP / signed webhooks, delivery log with retries, inbound endpoint
│   └── analytics       SQL aggregates scoped to the caller
├── workers/                celery_app.py (queues, beat) · dispatch.py (inline vs. Celery) · runtime.py
└── seed.py                 demo organisation and a realistic operations history via the services
```

### Request lifecycle

1. `RequestIDMiddleware` assigns/propagates `X-Request-ID`.
2. `HTTPBearer` extracts the access token; `decode_access_token` validates signature, expiry and type.
3. `get_current_user` loads the user and checks `is_active`.
4. `get_org_context` requires an `org` claim and an **active membership row**; builds `OrgContext`.
5. `require_permissions(...)` compares the membership role against the required permissions.
6. The endpoint instantiates a module service with the request-scoped `AsyncSession`, which commits at
   the end of the unit of work; the `get_db` dependency rolls back on any exception.
7. Background work is handed to `workers/dispatch.py`: Celery in production, inline in tests and when
   `TASKS_INLINE=true`.
8. `AppError`s (and validation/HTTP errors) are rendered as
   `{"error": {"code", "message", "details"}, "request_id"}`.

### Document pipeline

upload → `validate_upload` (extension, MIME, magic bytes, size, PDF sanity) → SHA-256 → private
object storage → `DocumentProcessor`: text extraction with PyMuPDF, Tesseract OCR when a page has too
little text (scans, images) → AI classification (declared vs. detected type, confidence) → AI field
extraction against the type's schema (value, confidence, evidence per field) → normalisation
(amounts with `ROUND_HALF_UP`, dates, currencies) → `analysis` stored on the document, `ai_extractions`
rows for traceability, `needs_review` when confidence is low or key fields are missing.

### Workflow engine

See [workflows.md](workflows.md). In short: templates per organisation, one execution per
submission, steps with idempotency keys, row locks on execution and request, human pauses for
approvals and information requests, retry from the failed step, and deterministic validation driven
by the organisation's policies.

### Authentication model

| Token | Lifetime | Storage | Notes |
| --- | --- | --- | --- |
| Access (JWT HS256) | 15 min | browser memory | claims: `sub`, `org`, `role` (informational), `typ=access`, `jti` |
| Refresh (opaque, 384-bit) | 14 days | `HttpOnly` cookie (`/api/v1/auth`) + DB row (SHA-256) | rotated on every refresh; reuse revokes the family |

Credential endpoints are rate limited per IP and per account (Redis counters, fail-open with a
warning if Redis is unavailable). A user may belong to several organisations; login scopes the tokens
to the default organisation or to an explicit `organization_id`; `POST /auth/switch-organization`
re-scopes them.

### AI layer

`app/modules/ai/providers` exposes one interface implemented twice: an OpenAI-compatible chat client
(Groq — default —, OpenAI, xAI) and an Anthropic Messages client. `StructuredCompletionService` embeds
the target JSON schema in the system prompt, forces JSON output, validates the response with Pydantic,
retries transient provider errors with exponential back-off, performs one repair round-trip when the
JSON does not validate, and logs provider/model/tokens/latency. Prompt templates carry a version tag
that is stored with every `ai_extractions` row. Tests inject a scripted provider; a separate opt-in
marker (`integration_ai`) exists for live provider checks.

## Frontend structure

```
frontend/src
├── App.tsx                 providers (QueryClient, Auth, Tooltip, Toaster)
├── router.tsx              route tree with guards
├── components/
│   ├── ui/                 shadcn/ui primitives (generated)
│   ├── common/             PageHeader · EmptyState · ErrorState · ConfirmDialog · StatusBadge · …
│   ├── layout/             SidebarNav · Topbar · nav-config
│   ├── charts/             Recharts wrappers (tokens, tooltips, accessible table twin)
│   ├── notifications/      NotificationBell
│   └── auth/               ProtectedRoute · RequireOrganization · PublicOnlyRoute · RequirePermission
├── hooks/use-auth.tsx      session state, login/register/logout/switch, permission checks
├── services/               api-client (fetch + single-flight refresh + XHR uploads) · one module per API area
├── lib/                    query keys · labels/tones · validation schemas (zod) · formatting · utils
├── pages/                  auth · onboarding · dashboard · requests · documents · approvals ·
│                           workflows · registers · analytics · notifications · settings · activity
└── types/api.ts            mirrors of backend schemas
```

All data comes from the API through TanStack Query; there is no static or mock data in application
screens. Loading states use skeletons, failures render `ErrorState` with a retry, empty collections
render explicit `EmptyState`s, and actions appear only when the server says they are allowed
(`allowed_actions`, `can_decide`, permissions from `/auth/me`).

## Implementation risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **MinIO images withdrawn from public registries** | Fresh environments cannot pull `minio/minio` | Pin `bitnamilegacy/minio:2025.7.23-debian-12-r5`; all storage access goes through a boto3 abstraction, so any S3-compatible bucket is a configuration change (required on Render). |
| **LLM output quality / hallucinated fields** | Wrong business data | Strict Pydantic schemas, `null` for unknown fields, evidence snippets, confidence scores, deterministic validation and human approval before any effect. |
| **Celery retries duplicating actions** | Double records or notifications | `acks_late` + idempotency keys per step, record, notification and delivery; state transitions validated inside DB transactions. |
| **Concurrent approvals** | Two approvers resolving the same request | `SELECT … FOR UPDATE` on approval and request; resolved approvals cannot be re-decided. |
| **Cross-tenant data leaks** | Severe | Tenant context dependency, `organization_id` filters everywhere, isolation tests per module. |
| **OCR quality on scanned receipts** | Missing fields | Text-length heuristics trigger Tesseract at 200 dpi; `needs_review` status; the approver sees evidence and confidence. |
| **Secrets in logs/audit** | Credential exposure | Audit scrubber drops password/token/secret keys; integration secrets are Fernet-encrypted and write-only through the API. |
| **Credential stuffing** | Account takeover | Argon2id, generic errors, Redis rate limits per IP and per account, audit of failed logins. |
| **Worker outages mid-retry** | Stuck webhook deliveries | Celery beat sweeps due deliveries every minute; deliveries are visible and re-sendable from the UI. |
| **Async clients across Celery event loops** | `RuntimeError: Event loop is closed` on the second task of a worker process | Provider HTTP clients are kept per event loop (`LoopBoundClients`); the API keeps one pooled client, each Celery task gets its own. |
| **Upload task and workflow step processing the same document** | Duplicate AI calls, racing writes | The processor marks the row `processing` under a row lock; a second worker waits for the result (bounded) instead of re-running the pipeline. |
| **Queue misconfiguration** | Tasks silently published to the wrong broker | Dispatch imports the application Celery app before publishing and turns broker outages into a `503 queue_unavailable`; the smoke test exercises the real queue. |

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Repo structure, Compose, auth, organisations & RBAC, audit trail, frontend shell | Done |
| 2 | Operation requests, document upload to private storage, PyMuPDF + Tesseract, AI provider abstraction, structured extraction | Done |
| 3 | Workflow engine (definitions, executions, steps, retries, resumption), state machine, Celery tasks, idempotency keys | Done |
| 4 | Purchase workflow, approval centre, configurable thresholds, notifications, end-to-end tests | Done |
| 5 | Expense workflow (duplicates, limits), vendor onboarding (missing documents, duplicate vendors) | Done |
| 6 | Integrations (SMTP, signed webhooks, inbound), analytics from real data, all screens | Done |
| 7 | Rate limiting, production Compose/TLS, Render Blueprint, docs, seeded demo, acceptance tests | Done |

## Decisions and assumptions

- **Enum storage**: statuses and roles are `VARCHAR(32)` validated by the ORM/Pydantic rather than
  native PostgreSQL enums, so adding workflow states is a data-only change.
- **Invitations instead of direct member creation**: `POST /organizations/members` creates an
  invitation the invitee accepts after registering with the same e-mail.
- **Only OWNERs manage members, settings and policies**; ADMINs manage operations, workflows,
  approvals, vendors and integrations; MANAGERs approve; EMPLOYEEs submit and track.
- **Approver assignment** balances open workload across eligible members and never assigns the
  submitter; OWNER/ADMIN may override a pending decision, which is recorded as theirs.
- **Registers are records, not actions**: approving a purchase creates a purchase record; ordering,
  payment and reimbursement happen outside OpsFlow and are only *recorded* by people with
  `requests:manage`.
- **E-mail**: outside production the Mailpit sandbox receives every message; in production a message
  is only sent through an SMTP integration configured (and tested) in the app or an explicit relay.
- **Inline execution mode** (`TASKS_INLINE=true`) runs the same engine synchronously, used by the
  test-suite, the seed and single-process demos.
- **AI provider: Groq by default** (`openai/gpt-oss-120b`); switching is a `.env` change.
