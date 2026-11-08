#!/bin/sh
# Start the API. PORT is injected by platforms such as Render; 8000 is the Compose default.
#
# EMBEDDED_WORKER=true additionally runs the Celery worker (+ beat) inside this container, for
# single-service deployments such as Render's free tier where a separate background worker is
# not available. The worker is restarted if it ever exits; it shares the instance's memory, so
# keep WEB_CONCURRENCY/CELERY_CONCURRENCY at 1 there.
set -eu
PORT="${PORT:-8000}"
WORKERS="${WEB_CONCURRENCY:-2}"

if [ "${EMBEDDED_WORKER:-false}" = "true" ]; then
    echo "[start-api] starting embedded Celery worker (+beat)"
    (
        while true; do
            celery -A app.workers.celery_app:celery_app worker \
                --beat \
                --pool=solo \
                --loglevel="${CELERY_LOG_LEVEL:-INFO}" \
                --queues="default,documents,ai,workflows,notifications,integrations" \
                --schedule=/tmp/celerybeat-schedule || true
            echo "[start-api] embedded worker exited; restarting in 5s"
            sleep 5
        done
    ) &
fi

exec uvicorn app.main:app \
    --host 0.0.0.0 \
    --port "$PORT" \
    --workers "$WORKERS" \
    --proxy-headers \
    --forwarded-allow-ips "*" \
    --timeout-keep-alive 30
