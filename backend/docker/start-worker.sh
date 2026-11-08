#!/bin/sh
# Start the Celery worker (all queues) together with the beat scheduler used for webhook retries.
set -eu
CONCURRENCY="${CELERY_CONCURRENCY:-2}"
exec celery -A app.workers.celery_app:celery_app worker \
    --beat \
    --loglevel="${CELERY_LOG_LEVEL:-INFO}" \
    --concurrency="$CONCURRENCY" \
    --queues="default,documents,ai,workflows,notifications,integrations" \
    --schedule=/tmp/celerybeat-schedule
