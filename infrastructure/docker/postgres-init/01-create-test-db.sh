#!/bin/bash
# Runs once when the PostgreSQL volume is first initialised.
# Creates a dedicated database for the automated test-suite so tests never
# touch development data.
set -euo pipefail
TEST_DB="${POSTGRES_DB}_test"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    SELECT 'CREATE DATABASE ${TEST_DB} OWNER ${POSTGRES_USER}'
    WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${TEST_DB}')\gexec
EOSQL
echo "Ensured test database '${TEST_DB}' exists."
