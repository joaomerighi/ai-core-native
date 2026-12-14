#!/usr/bin/env bash
# Row-level security isolation check against a throwaway Postgres.
set -euo pipefail

IMAGE="${PG_IMAGE:-pgvector/pgvector:pg16}"
NAME="${PG_NAME:-core-rls-check}"
PORT="${PG_PORT:-55443}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cleanup() { docker stop "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run --rm -d --name "$NAME" \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=course -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null

for _ in $(seq 1 30); do
  docker exec "$NAME" psql -U postgres -d course -c 'SELECT 1' >/dev/null 2>&1 && break
  sleep 1
done

for f in "$ROOT"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$f" >/dev/null
done

docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$ROOT/db/seeds/dev.sql" >/dev/null

DATABASE_URL="postgres://postgres:dev@127.0.0.1:$PORT/course" npx tsx "$ROOT/scripts/rls-check.ts"
