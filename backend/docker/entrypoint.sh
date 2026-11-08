#!/bin/sh
# Container entrypoint shared by the api and worker services.
# - Waits for PostgreSQL to accept connections.
# - Optionally applies migrations (RUN_MIGRATIONS=true, api service only).
# - Executes the service command.
set -eu

# Host/port come from DATABASE_URL when set (managed providers), else from POSTGRES_HOST/PORT.
eval "$(python - <<'PY'
import os
from urllib.parse import urlsplit
url = os.environ.get("DATABASE_URL")
if url:
    parts = urlsplit(url)
    print(f"PG_HOST='{parts.hostname or 'db'}'")
    print(f"PG_PORT='{parts.port or 5432}'")
else:
    print(f"PG_HOST='{os.environ.get('POSTGRES_HOST', 'db')}'")
    print(f"PG_PORT='{os.environ.get('POSTGRES_PORT', '5432')}'")
PY
)"

echo "[entrypoint] waiting for PostgreSQL at ${PG_HOST}:${PG_PORT} ..."
attempt=0
until python - "$PG_HOST" "$PG_PORT" <<'PY'
import socket, sys
host, port = sys.argv[1], int(sys.argv[2])
try:
    with socket.create_connection((host, port), timeout=2):
        sys.exit(0)
except OSError:
    sys.exit(1)
PY
do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 60 ]; then
        echo "[entrypoint] PostgreSQL did not become reachable in time" >&2
        exit 1
    fi
    sleep 1
done

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
    echo "[entrypoint] applying database migrations ..."
    alembic upgrade head
fi

if [ "${DEMO_BOOTSTRAP:-false}" = "true" ]; then
    echo "[entrypoint] ensuring the demo organisation exists ..."
    python -m app.seed --bootstrap
fi

echo "[entrypoint] starting: $*"
exec "$@"
