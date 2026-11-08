# OpsFlow AI — developer shortcuts. Run `make help` for a list.
SHELL := /bin/bash
COMPOSE ?= docker compose

.DEFAULT_GOAL := help

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2}'

# ── Infrastructure ────────────────────────────────────────────────────────────
infra-up: ## Start only PostgreSQL, Redis, MinIO and Mailpit (for host-side development)
	$(COMPOSE) up -d db redis storage mailpit

up: ## Build and start the full stack (Nginx on $$HTTP_PORT, default 8088)
	$(COMPOSE) up -d --build

down: ## Stop the stack (keeps volumes)
	$(COMPOSE) down

reset: ## Stop the stack and DELETE all volumes (database, uploads)
	$(COMPOSE) down -v

logs: ## Tail logs of all services
	$(COMPOSE) logs -f --tail=100

ps: ## Show service status
	$(COMPOSE) ps

# ── Backend ───────────────────────────────────────────────────────────────────
backend-install: ## Install backend dependencies into backend/.venv (uv)
	cd backend && uv sync --frozen

backend-dev: ## Run the API on the host with auto-reload (needs `make infra-up`; reads ../.env)
	cd backend && uv run uvicorn app.main:app --reload --port $${API_PORT:-8010}

worker-dev: ## Run a Celery worker + beat on the host (needs `make infra-up`; reads ../.env)
	cd backend && uv run celery -A app.workers.celery_app:celery_app worker --beat --loglevel=INFO -Q default,documents,ai,workflows,notifications,integrations

migrate: ## Apply database migrations (inside the api container)
	$(COMPOSE) run --rm --no-deps api alembic upgrade head

migration: ## Autogenerate a migration: make migration m="add vendors"
	$(COMPOSE) run --rm --no-deps api alembic revision --autogenerate -m "$(m)"

seed: ## Load the demo organisation, users and operations history (development only)
	$(COMPOSE) run --rm --no-deps api python -m app.seed

seed-reset: ## Delete the demo organisation and rebuild it from scratch (development only)
	$(COMPOSE) run --rm --no-deps api python -m app.seed --reset

backend-test: ## Run the backend test-suite on the host (needs `make infra-up`)
	cd backend && uv run pytest

backend-lint: ## Ruff + mypy
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy app

# ── Frontend ──────────────────────────────────────────────────────────────────
frontend-install: ## Install frontend dependencies
	cd frontend && npm ci

frontend-dev: ## Run the Vite dev server on port 5180, proxying /api to the host API
	cd frontend && npm run dev

frontend-test: ## Run frontend unit/component tests
	cd frontend && npm test -- --run

frontend-lint: ## ESLint + type-check
	cd frontend && npm run lint && npm run typecheck

smoke: ## End-to-end smoke test against the running stack (includes a real AI-processed purchase)
	./scripts/smoke-test.sh

deploy-render: ## Push to GitHub and open the one-click Render Blueprint deployment
	./scripts/deploy-render.sh

test: backend-test frontend-test ## Run all test-suites

.PHONY: help infra-up up down reset logs ps backend-install backend-dev worker-dev migrate migration seed seed-reset smoke deploy-render backend-test backend-lint frontend-install frontend-dev frontend-test frontend-lint test
