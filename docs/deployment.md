# Deployment

Three supported shapes, all driven by the same images and environment variables:

| Shape | When | Entry point |
| --- | --- | --- |
| [Local Docker Compose](#local-docker-compose) | development, demos on a laptop | `docker compose up -d --build` |
| [Render](#render) | hosted demo / small production without servers to manage | `render.yaml` Blueprint |
| [Single host, production Compose](#production-single-host-docker-compose) | VPS with TLS | `docker-compose.prod.yml` |

The application never bakes secrets into images: AI keys, database and storage credentials come
from the environment of the `api` and `worker` processes only.

## Local (Docker Compose)

```bash
cp .env.example .env
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')|" .env
# put your AI key in .env (GROQ_API_KEY=… by default)
docker compose up -d --build
docker compose ps            # all services should report "healthy"
make seed                    # demo organisation + a realistic operations history
```

Services and their roles:

| Service | Image | Purpose | Persistent volume |
| --- | --- | --- | --- |
| `nginx` | `nginx:1.30-alpine` | Entry point on `HTTP_PORT` (8088): `/api/*` → api, `/` → frontend | — |
| `frontend` | built from `frontend/Dockerfile` | Static React bundle served by nginx | — |
| `api` | built from `backend/Dockerfile` | FastAPI (uvicorn via `docker/start-api.sh`), runs `alembic upgrade head` on start | — |
| `worker` | same image as `api` | Celery worker for every queue + beat scheduler (`docker/start-worker.sh`) | — |
| `db` | `postgres:16-alpine` | Application data; init script creates `<db>_test` | `pgdata` |
| `redis` | `redis:7.4-alpine` | Celery broker/results, rate-limit counters | `redisdata` |
| `storage` | `bitnamilegacy/minio:2025.7.23-debian-12-r5` | S3-compatible document storage, private bucket auto-created | `storagedata` |
| `mailpit` | `axllent/mailpit:v1.33` | SMTP sandbox + web UI (8025); nothing leaves the machine | `mailpitdata` |

Useful commands:

```bash
make logs                 # follow all logs
make migrate              # alembic upgrade head
make migration m="..."    # autogenerate a migration (review before committing)
make down                 # stop, keep data
make reset                # stop and delete all volumes
./scripts/smoke-test.sh   # end-to-end check against the running stack
```

### Host-side development

Run only the data stores in Docker (`make infra-up`) and the API/worker/frontend on the host
(`make backend-dev`, `make worker-dev`, `make frontend-dev`). The backend reads the repository `.env`;
Compose overrides the service hostnames for containers, so the same file works in both modes.
`TASKS_INLINE=true` runs background work inside the API process when you do not want a worker.

## Render

`render.yaml` at the repository root is a Render Blueprint. In the Render dashboard choose
**New → Blueprint**, point it at the repository, and Render provisions:

| Render resource | Name | Notes |
| --- | --- | --- |
| PostgreSQL | `opsflow-db` | `DATABASE_URL` is injected; the app converts `postgres://…?sslmode=require` to the asyncpg form |
| Key Value (Redis) | `opsflow-redis` | one `REDIS_URL` serves cache, Celery broker and results (`rediss://` TLS handled) |
| Web service (Docker) | `opsflow-api` | `backend/Dockerfile`, command `/app/docker/start-api.sh`, binds Render's `PORT`, runs migrations on boot, health check `/api/health` |
| Background worker (Docker) | `opsflow-worker` | same image, command `/app/docker/start-worker.sh` (all queues + beat) |
| Static site | `opsflow-web` | `npm ci && npm run build` in `frontend/`, publishes `dist/`; rewrites `/api/*` to the API so cookies stay first-party and `/*` to `index.html` |

### Before the first deploy

1. **Object storage.** Render has no S3. Create a private bucket on any S3-compatible service
   (AWS S3, Cloudflare R2, Backblaze B2, Wasabi) and note the endpoint, region, access key and secret.
2. **AI provider key.** Groq by default (`GROQ_API_KEY`); or switch `AI_PROVIDER` to `openai`, `xai`
   or `anthropic` and set the matching key.
3. **Service names / URLs.** Render exposes each service at `https://<name>.onrender.com`. The
   Blueprint assumes `opsflow-api` and `opsflow-web`; if those names are taken Render appends a suffix
   — then update `FRONTEND_URL`, `CORS_ORIGINS` (api + worker) and the `/api/*` rewrite destination
   (web) to the actual hostnames before or right after the first deploy.

### Deploy

1. Create the Blueprint; Render asks for the `sync: false` variables — enter `GROQ_API_KEY`,
   `S3_ENDPOINT_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`. `SECRET_KEY` and `ENCRYPTION_KEY` are generated.
2. Wait for `opsflow-db` and `opsflow-redis`, then the API (migrations run in its start script), the
   worker and the static site.
3. Verify: `https://opsflow-api.onrender.com/api/health/ready` → `{"status":"ok", …}`; open
   `https://opsflow-web.onrender.com`, register, create an organisation.
4. Optional demo data: open the API service's **Shell** tab and run
   `APP_ENV=development python -m app.seed` (the seed refuses to run with `APP_ENV=production`;
   overriding it for this one command is deliberate and only affects the shell session). Use the
   demo users listed in the README.
5. E-mail: production never falls back to a sandbox relay. Configure an SMTP integration in
   **Settings → Integrations** (tested with a real message) or set `SMTP_HOST`/`SMTP_PORT`/
   `SMTP_USERNAME`/`SMTP_PASSWORD`/`SMTP_FROM_EMAIL` on both services.

### Render specifics

- **Plans and cost.** The Blueprint puts the API and the worker on `0.5c-512mb` (the smallest paid
  instance, about $7/month each) and the data stores and static site on `free`. Background workers
  are not offered on the free instance type; for a zero-cost demo delete the worker service and set
  `TASKS_INLINE=true` on the API (everything then runs in-process; failed webhook retries need the
  "Redeliver" button). The free PostgreSQL expires after 30 days and the free Key Value instance is
  not persistent; upgrade both for anything a client uses for more than a day.
- **Scaling.** `WEB_CONCURRENCY` (uvicorn workers) and `CELERY_CONCURRENCY` are plain env vars.
  Keep `RUN_MIGRATIONS=true` on a single API instance, or set it to `false` and run
  `alembic upgrade head` from the Shell as a release step when scaling out.
- **Custom domain.** Add it to `opsflow-web`, then set `FRONTEND_URL` and `CORS_ORIGINS` to the new
  origin. The API can stay on its `onrender.com` hostname because the browser only talks to the
  frontend origin.
- **Logs / health.** Render's log stream shows request IDs; `/api/health/ready` reports database and
  Redis state. Webhook delivery and e-mail outcomes are visible in **Settings → Integrations**.

## Production (single host, Docker Compose)

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

The override removes host ports for internal services, drops Mailpit, sets `APP_ENV=production`,
secure cookies, resource limits, log rotation, and serves TLS from Nginx using certificates mounted
from `./infrastructure/certs` (`fullchain.pem`, `privkey.pem`). Obtain them with any ACME client,
for example:

```bash
sudo certbot certonly --standalone -d opsflow.example.com
sudo cp /etc/letsencrypt/live/opsflow.example.com/{fullchain,privkey}.pem infrastructure/certs/
```

### Configuration

| Variable | Production value |
| --- | --- |
| `APP_ENV` | `production` (disables `/api/docs`, blocks the demo seed, refuses the e-mail sandbox fallback) |
| `SECRET_KEY` | 48+ random bytes; `ENCRYPTION_KEY` optional separate Fernet key for integration secrets |
| `COOKIE_SECURE` | `true` |
| `PUBLIC_HOSTNAME` | the DNS name served by Nginx (used by the TLS virtual host) |
| `FRONTEND_URL` / `CORS_ORIGINS` | `https://<PUBLIC_HOSTNAME>` |
| `POSTGRES_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | strong, unique |
| `GROQ_API_KEY` (or the key of the selected `AI_PROVIDER`) | backend only; never baked into the frontend image |
| `SMTP_*` | optional global relay; otherwise configure SMTP per organisation in the app |
| `RUN_MIGRATIONS` | `true` (single api replica) |

Secrets live in the host's `.env` (mode 600) or a secret manager; they are never committed.

### Steps

1. Provision the host (2 vCPU / 4 GB is enough for a team), install Docker Engine + Compose plugin,
   create a non-root deploy user.
2. Clone the repository, create `.env` from `.env.example` with production values.
3. Place the certificates in `infrastructure/certs/`, point DNS at the host.
4. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`.
5. Verify `https://<host>/api/health/ready` returns 200 and `docker compose ps` shows every service
   healthy (the worker health check pings Celery).
6. Create the first organisation through the UI; **do not** run the demo seed in production.

### Operations

- **Backups**: `pg_dump` nightly (or managed snapshots) + bucket replication for documents.
- **Logs**: containers log JSON to stdout with rotation; request IDs correlate nginx, API, worker
  and audit entries.
- **Health**: `/healthz` (nginx), `/api/health` (liveness), `/api/health/ready` (database + Redis).
- **Upgrades**: `git pull`, rebuild, `up -d`; migrations run on API start. Downgrades use
  `alembic downgrade <rev>` after restoring from backup when needed.
- **Rate limiting** protects the credential endpoints through Redis; limits are env-configurable
  (`AUTH_RATE_LIMIT_PER_IP`, `LOGIN_RATE_LIMIT_PER_ACCOUNT`, `REGISTER_RATE_LIMIT_PER_IP`, each a JSON pair `[requests, window_seconds]`).

### Managed-services variant (AWS or similar)

ECS Fargate / Kubernetes for `api` + `worker`, RDS PostgreSQL (`DATABASE_URL`), ElastiCache Redis
(`REDIS_URL`), an S3 bucket (`S3_ENDPOINT_URL` unset for AWS, otherwise the provider endpoint),
CloudFront + S3 for the frontend bundle with `/api/*` forwarded to the API load balancer. The
application code needs no change; only environment variables.
