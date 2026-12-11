#!/usr/bin/env bash
# Applies all migrations to a remote Postgres (e.g., Neon) using Docker's psql.
# Never prints the connection string.
# Usage: ./db/migrate-remote.sh [env-file]
set -euo pipefail

ENV_FILE="${1:-.env.local}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

set -a
# shellcheck disable=SC1090
source "$ROOT/$ENV_FILE"
set +a

: "${DATABASE_URL_UNPOOLED:?DATABASE_URL_UNPOOLED is required}"

docker run --rm -i \
  -v "$ROOT/db/migrations:/migrations:ro" \
  -e DATABASE_URL_UNPOOLED \
  pgvector/pgvector:pg16 bash -c '
    existing=$(psql "$DATABASE_URL_UNPOOLED" -tAc "select count(*) from information_schema.tables where table_schema = '"'"'public'"'"'")
    echo "existing tables in public: $existing"
    if [ "$existing" != "0" ]; then
      echo "public schema is not empty; nothing applied"
      exit 0
    fi
    for f in /migrations/[0-9][0-9][0-9][0-9]_*.sql; do
      echo "applying $(basename "$f")"
      psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f "$f" > /dev/null
    done
    echo -n "schema_migrations rows: "
    psql "$DATABASE_URL_UNPOOLED" -tAc "select count(*) from schema_migrations"
  '
