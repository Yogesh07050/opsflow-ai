# Deployment

Three supported shapes, all driven by the same images and environment variables:

| Shape | When | Entry point |
| --- | --- | --- |
| [Local Docker Compose](#local-docker-compose) | development, demos on a laptop | `docker compose up -d --build` |
| [Render](#render) | hosted demo on free plans, nothing to configure but the AI key | `render.yaml` Blueprint / Deploy button |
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

`render.yaml` at the repository root is a Render Blueprint, validated against Render's published
schema. Everything runs on free plans and the only value you enter is your Groq key.

| Render resource | Name | Notes |
| --- | --- | --- |
| PostgreSQL (free) | `opsflow-db` | application data **and** uploaded documents (`STORAGE_BACKEND=database` stores files as binary rows, so no bucket is needed) |
| Key Value (free) | `opsflow-redis` | one `REDIS_URL` serves Celery broker/results and rate limits |
| Web service (Docker, free) | `opsflow-api` | `backend/Dockerfile`, command `/app/docker/start-api.sh`; on boot: migrations → demo organisation (`DEMO_BOOTSTRAP=true`, password generated into `DEMO_PASSWORD`) → uvicorn + embedded Celery worker/beat (`EMBEDDED_WORKER=true`) |
| Static site (free) | `opsflow-web` | `npm ci && npm run build` in `frontend/`, publishes `frontend/dist`; rewrites `/api/*` to the API (first-party cookies) and `/*` to `index.html` |

### Your part

1. Click **Deploy to Render** in the README (or New → Blueprint → this repository).
2. Paste your `GROQ_API_KEY` when asked and click **Apply**. The first build takes a few minutes.
3. Open the `opsflow-api` service → **Environment** → reveal `DEMO_PASSWORD`.
4. Open the `opsflow-web` URL and sign in as `owner@acme.demo` (or `admin@`, `manager@`,
   `employee@acme.demo`) with that password. Change passwords or invite real people from
   Settings → Members.
5. Optional: set the GitHub repository variable `RENDER_URL` to the API URL so the
   `keep-awake` workflow pings it every ten minutes and the site stays responsive.
6. Optional demo history (ten requests at every stage, processed by the real pipeline):
   `opsflow-api` → **Shell** → `APP_ENV=development python -m app.seed` (about ten minutes on
   Groq's free tier).

If Render renames `opsflow-api` or `opsflow-web` (names are global), update `FRONTEND_URL`,
`CORS_ORIGINS` and the `/api/*` rewrite destination to the real hostnames and redeploy.

All resources are pinned to one region (`oregon`): Render's internal connection strings only work
inside the region they were created in, so a database in one region and an API in another cannot
talk to each other. To use another region, change it on the database, the Key Value store and the
API together **before** the first deploy (regions cannot be changed afterwards).

### Free-tier behaviour

- The web service sleeps after 15 idle minutes; the first request afterwards takes 30–60 s.
  The keep-awake workflow prevents that while `RENDER_URL` is set.
- The free PostgreSQL instance expires after 30 days (Render e-mails a warning); upgrade to
  `basic-256mb` to keep the data. The free Key Value instance is not persistent, which is safe:
  queued work only exists while the service is awake and every step is idempotent.
- Documents stored in PostgreSQL count against the 1 GB free database; roughly a thousand
  receipts or a few dozen large scans.
- Groq's free tier allows 8,000 tokens per minute; a request with a document takes about a minute.

### Upgrade path (always-on, more capacity)

- `opsflow-api`: `plan: 0.5c-512mb` (about $7/month) removes sleeping; remove `EMBEDDED_WORKER`
  and add a worker service:

  ```yaml
    - type: worker
      name: opsflow-worker
      runtime: docker
      plan: 0.5c-512mb
      region: oregon        # same region as the database and Key Value
      dockerfilePath: ./backend/Dockerfile
      dockerContext: ./backend
      dockerCommand: /app/docker/start-worker.sh
      autoDeployTrigger: commit
      envVars:              # same values as opsflow-api; share secrets with fromService/envVarKey
        - key: APP_ENV
          value: production
        - key: RUN_MIGRATIONS
          value: "false"
        - key: STORAGE_BACKEND
          value: database
        - key: SECRET_KEY
          fromService: { type: web, name: opsflow-api, envVarKey: SECRET_KEY }
        - key: ENCRYPTION_KEY
          fromService: { type: web, name: opsflow-api, envVarKey: ENCRYPTION_KEY }
        - key: GROQ_API_KEY
          fromService: { type: web, name: opsflow-api, envVarKey: GROQ_API_KEY }
        - key: DATABASE_URL
          fromDatabase: { name: opsflow-db, property: connectionString }
        - key: REDIS_URL
          fromService: { type: keyvalue, name: opsflow-redis, property: connectionString }
  ```

- Object storage: set `STORAGE_BACKEND=s3` plus the `S3_*` variables for any S3-compatible
  bucket (Cloudflare R2 has a free tier); existing rows in `stored_objects` can be copied over.
- Data stores: `basic-256mb` PostgreSQL and `starter` Key Value for persistence.
- Custom domain: add it to `opsflow-web`, then set `FRONTEND_URL` and `CORS_ORIGINS`.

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
