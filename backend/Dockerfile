# syntax=docker/dockerfile:1.7
# Shared image for the API and the Celery workers (the command differs per service).

# ── Stage 1: resolve and install dependencies with uv ─────────────────────────
FROM python:3.12-slim-bookworm AS builder

COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app

# Install third-party dependencies first so this layer is cached between code changes.
COPY pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-install-project --no-dev

COPY app ./app
COPY migrations ./migrations
COPY alembic.ini ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
FROM python:3.12-slim-bookworm AS runtime

# Tesseract (OCR fallback) and the libraries PyMuPDF/Pillow need at runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        tesseract-ocr \
        tesseract-ocr-eng \
        libgl1 \
        libglib2.0-0 \
        curl \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 opsflow \
    && useradd --system --uid 1001 --gid opsflow --home-dir /app --shell /usr/sbin/nologin opsflow

WORKDIR /app
COPY --from=builder --chown=opsflow:opsflow /app /app
COPY --chown=opsflow:opsflow docker/ /app/docker/
RUN chmod +x /app/docker/*.sh

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

USER opsflow
EXPOSE 8000

ENTRYPOINT ["/app/docker/entrypoint.sh"]
CMD ["/app/docker/start-api.sh"]
