# OpsFlow AI

AI-assisted business operations automation for small and medium-sized businesses: purchase
requests, employee expenses and vendor onboarding — read by AI, validated by deterministic
business rules, approved by accountable humans, executed by a workflow engine, and recorded end to end.

> **Status: all seven phases complete.** Multi-tenant workspace with roles, operation requests with
> document intelligence (PDF text, OCR, structured AI extraction), a resumable workflow engine with
> idempotent steps, a human approval centre driven by editable policies, purchase/expense/vendor
> registers, notifications, SMTP and signed webhook integrations, analytics, rate limiting, a
> production Compose stack, a Render Blueprint, a seeded demo and end-to-end tests.

## Core philosophy

| Layer | Responsibility |
| --- | --- |
| AI | Understands documents and requests, **proposes** structured data with confidence and evidence |
| Business rules | Deterministic validation, thresholds, duplicate checks, state transitions |
| Humans | Approve or reject anything with financial or legal consequence |
| Workflow engine | Executes approved actions idempotently, with retries and resumption |
| Audit log | Records every action with actor, entity and safe metadata |

An LLM never authorises a financial transaction, its output is never trusted without schema and
business validation, and every approval is a recorded human decision.

## What it does

- **Requests** — purchase requests, expense claims and vendor onboardings with type-specific data,
  drafts, submission, cancellation, information requests and resubmission; references `PR-/EX-/VO-0001`.
- **Documents** — quotations, receipts, invoices and registration certificates stored in a private
  S3-compatible bucket; text via PyMuPDF, Tesseract OCR for scans; AI classification and field
  extraction (value, confidence, evidence) normalised into amounts, dates and currencies.
- **AI enrichment** — summary, classification against the declared type, missing-information
  questions and plain-language explanations of validation failures, all as validated JSON.
- **Policy validation** — amount tiers, quotation requirements, expense limits and ages, receipt
  checks, duplicate receipts (SHA-256) and duplicate claims, vendor duplicates and document
  cross-checks. Policies are edited per organisation in the UI, never hard-coded.
- **Approvals** — sequential tiers with workload-balanced assignment, approve / reject with reason /
  request information, owner override, strict rules (never your own request, never twice) and a full
  history.
- **Workflows** — three templates (purchase, expense, vendor onboarding) run as executions with
  timed, idempotent steps; failures are retried from the failed step; everything is visible in the UI.
- **Registers** — purchase records, expenses (with manual "reimbursed" marking) and vendors created
  automatically on approval; ordering and payment happen outside OpsFlow and are only recorded.
- **Notifications & integrations** — in-app inbox and bell, e-mail through a tested SMTP integration,
  signed outbound webhooks with retries and a delivery log, a signed inbound endpoint.
- **Analytics** — volume, status and type breakdowns, spend, approval turnaround and workload, all
  from the live records and scoped to what the caller may see.
- **Security** — Argon2id, rotating refresh tokens with reuse detection, membership re-validated on
  every request, Redis rate limits on sign-in, encrypted integration secrets, tenant isolation tests.

## Stack

**Frontend** React 19 · TypeScript (strict) · Vite 7 · Tailwind CSS 4 · shadcn/ui · React Router 7 ·
TanStack Query 5 · React Hook Form + Zod 4 · Recharts 3 · Vitest + Testing Library + MSW

**Backend** Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 (async) · Alembic · PostgreSQL 16 ·
Redis 7 · Celery 5 (worker + beat) · PyMuPDF · Tesseract · boto3 · Argon2id · PyJWT · pytest

**AI** Provider abstraction with **Groq** as the default (`openai/gpt-oss-120b`, OpenAI-compatible API);
OpenAI, xAI (Grok) and Anthropic are switchable via `AI_PROVIDER`. Structured JSON output validated by
Pydantic, timeouts, retries with back-off, rate-limit aware waiting, one schema-repair round-trip, token
and latency accounting stored per call. Keys live only in the backend environment.

**Infrastructure** Docker Compose · Nginx · MinIO (S3-compatible) · Mailpit (e-mail sandbox) ·
Render Blueprint (`render.yaml`)

## Quick start (Docker)

Prerequisites: Docker Engine 24+ with the Compose plugin. No local Python or Node needed.

```bash
git clone <this repository> opsflow-ai && cd opsflow-ai
cp .env.example .env
# set a real secret and your AI key (Groq by default):
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')|" .env
sed -i "s|^GROQ_API_KEY=.*|GROQ_API_KEY=gsk_…|" .env

docker compose up -d --build        # builds api, worker, frontend; starts db, redis, storage, mailpit, nginx
docker compose ps                   # wait until every service is "healthy"
make seed                           # demo organisation + a realistic operations history (see below)
```

Then open:

| URL | What |
| --- | --- |
| http://localhost:8088 | The application (Nginx → frontend + API) |
| http://localhost:8088/api/docs | Interactive OpenAPI docs |
| http://localhost:8025 | Mailpit — every e-mail the app sends lands here |
| http://localhost:9101 | MinIO console (user/password from `.env`: `S3_ACCESS_KEY` / `S3_SECRET_KEY`) |

The API container applies database migrations on start (`RUN_MIGRATIONS=true`).

### Demo data (development only)

```bash
make seed                     # or: docker compose run --rm --no-deps api python -m app.seed
make seed-reset               # delete the demo organisation and rebuild it from scratch
```

Creates the organisation **Acme Demo Co** with one user per role (password `OpsFlowDemo2026!`) and,
when an AI key is configured, runs ten requests through the real pipeline (documents generated as
PDFs, processed, enriched, validated, approved or rejected by the demo managers):

| Role | E-mail |
| --- | --- |
| Owner | owner@acme.demo |
| Admin | admin@acme.demo |
| Manager | manager@acme.demo |
| Employee | employee@acme.demo |

| Reference | Outcome |
| --- | --- |
| PR-0001 | Chairs, 450 USD — approved by the manager → purchase record `PO-0001`, completed |
| PR-0002 | Laptops, 7,200 USD with quotation — manager approved, waiting for the owner tier |
| PR-0003 | Booth furniture, 2,400 USD without a quote — sent back (quotation required) |
| PR-0004 | Monitors — rejected with a reason |
| EX-0005 | Team dinner with receipt — approved → expense register |
| EX-0006 | Taxi, 64 USD without a receipt — sent back (receipt required) |
| EX-0007 | Software subscription — waiting for approval |
| VO-0008 | Nimbus Logistics with registration — approved → vendor register |
| VO-0009 | Brightline Studio without registration — sent back (missing document) |
| PR-0010 | Standing desks — draft |

The seed refuses to run when `APP_ENV=production`. Without an AI key it creates drafts only and says so.

### Ports

Defaults avoid the most common local collisions and are all configurable in `.env`:

| Service | Host port | Variable |
| --- | --- | --- |
| Nginx (app entrypoint) | 8088 | `HTTP_PORT` |
| FastAPI (direct, dev convenience) | 8010 | `API_PORT` |
| PostgreSQL | 5440 | `POSTGRES_PORT` |
| Redis | 6390 | `REDIS_PORT` |
| MinIO API / console | 9100 / 9101 | `STORAGE_API_PORT` / `STORAGE_CONSOLE_PORT` |
| Mailpit UI / SMTP | 8025 / 1025 | `MAILPIT_UI_PORT` / `SMTP_PORT` |
| Vite dev server | 5180 | — |

## Deploying

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Yogesh07050/opsflow-ai)

- **Render, free tier, one click.** The button provisions PostgreSQL, Key Value, the API (with an
  embedded worker) and the static site from `render.yaml`. The only thing you type is your
  `GROQ_API_KEY`. Documents are stored in PostgreSQL (`STORAGE_BACKEND=database`), so no bucket is
  needed, and the demo organisation is created on boot with a password Render generates
  (`opsflow-api` → Environment → `DEMO_PASSWORD`; sign in as `owner@acme.demo`). Details, the
  keep-awake pinger and the paid upgrade path are in [docs/deployment.md](docs/deployment.md#render).
  From a terminal: `make deploy-render` (creates the GitHub repo if needed, pushes, opens Render).
- **Single host with TLS**: `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`.
  See [docs/deployment.md](docs/deployment.md#production-single-host-docker-compose).

## Local development (hot reload)

```bash
make infra-up                 # postgres, redis, minio, mailpit
make backend-install          # uv sync (creates backend/.venv)
make backend-dev              # http://localhost:8010 — reads ../.env, auto-reload
make worker-dev               # Celery worker + beat (separate terminal) — or set TASKS_INLINE=true
make frontend-install && make frontend-dev   # http://localhost:5180, proxies /api → :8010
```

Requirements on the host: Python 3.12, [uv](https://docs.astral.sh/uv/), Node 20.19+, Tesseract
(`apt install tesseract-ocr`).

## Tests

```bash
make backend-test      # pytest — needs the db service running (make infra-up)
make frontend-test     # vitest
make backend-lint      # ruff + mypy (strict)
make frontend-lint     # eslint + tsc
./scripts/smoke-test.sh   # end to end against the running stack, incl. a real AI-processed purchase
```

The backend suite rebuilds a dedicated `opsflow_test` database from the Alembic migrations on every
run, executes each test inside a rolled-back transaction, runs the whole workflow engine inline
(documents → AI → validation → approvals → records → notifications → webhooks) against a scripted AI
provider, and includes migration round-trip and tenant-isolation tests. Frontend tests mock the API
with MSW. No test touches a real LLM; `AI_INTEGRATION=1` enables one opt-in live check.

Current results: **241 backend tests** and **108 frontend tests** passing; ruff, mypy (strict),
ESLint and `tsc` clean; the smoke test passes against the Compose stack with Groq.

## Repository layout

```
opsflow-ai/
├── backend/            FastAPI app, Celery workers, Alembic migrations, tests
│   └── app/
│       ├── api/        dependencies (auth, tenant context, RBAC) and the v1 router
│       ├── core/       settings, security, permissions, rate limits, exceptions, pagination
│       ├── database/   declarative base, session factory, model registry
│       ├── modules/    auth · organizations · audit · operations · documents · ai · workflows ·
│       │               approvals · purchases · expenses · vendors · notifications · integrations · analytics
│       ├── workers/    Celery application, dispatch (inline vs. queue), task runtime
│       └── seed.py     demo organisation and operations history
├── frontend/           React SPA (Vite)
│   └── src/            components · pages · layouts · hooks · services · types · lib
├── infrastructure/     nginx configs (dev + TLS template), postgres init scripts
├── docs/               architecture, database, API, workflows, deployment
├── scripts/            smoke test
├── video/              Remotion showcase film (captures real screens)
├── docker-compose.yml  development stack
├── docker-compose.prod.yml  production overrides (TLS, no host ports, limits)
├── render.yaml         Render Blueprint
├── Makefile
└── .env.example
```

## Showcase video

`video/` holds a Remotion project that renders a 2½-minute client pitch film from real application
screens: kinetic intro, animated AI-extraction and policy-validation panels, cursor-choreographed
approvals, a live workflow step rail, animated analytics, signed-webhook typing, with a generated
voice-over and music bed. The latest render is `OpsFlow-Demo.mp4` at the repository root; see
[video/README.md](video/README.md) to re-capture and re-render.

## Documentation

- [Architecture, design principles, risks](docs/architecture.md)
- [Database schema](docs/database.md)
- [API reference](docs/api.md)
- [Workflows, state machine, approvals](docs/workflows.md)
- [Deployment: Compose, Render, production](docs/deployment.md)

## Known limitations

- Groq's free tier allows 8,000 tokens per minute on the default model; a request with a document
  needs 5–6 structured calls, so processing can take a minute under that limit. The client waits
  out `429`s using the provider's hint; a paid tier or another provider removes the wait.
- E-mail delivery outside production uses the Mailpit sandbox; in production an SMTP integration
  must be configured in the app (and tested) before notifications leave the system.
- Webhook delivery requires the worker + beat process; without it deliveries stay `PENDING` and are
  picked up when it starts.
- OCR quality depends on scan quality; low-confidence extractions are flagged `needs_review` and
  shown with their evidence rather than silently trusted.
- Database-backed document storage (`STORAGE_BACKEND=database`) is meant for demos and small teams;
  switch to an S3-compatible bucket for heavy document volumes.

## License

MIT
