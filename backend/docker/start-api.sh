#!/bin/sh
# Start the API. PORT is injected by platforms such as Render; 8000 is the Compose default.
set -eu
PORT="${PORT:-8000}"
WORKERS="${WEB_CONCURRENCY:-2}"
exec uvicorn app.main:app \
    --host 0.0.0.0 \
    --port "$PORT" \
    --workers "$WORKERS" \
    --proxy-headers \
    --forwarded-allow-ips "*" \
    --timeout-keep-alive 30
