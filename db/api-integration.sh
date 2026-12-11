#!/usr/bin/env bash
# End-to-end API integration against a throwaway Postgres.
set -euo pipefail

IMAGE="${PG_IMAGE:-pgvector/pgvector:pg16}"
NAME="${PG_NAME:-core-api-integration}"
PORT="${PG_PORT:-55441}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

runtime_password=$(openssl rand -hex 24)
relay_password=$(openssl rand -hex 24)

docker run --rm -d --name "$NAME" \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=course -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null
trap 'docker stop "$NAME" >/dev/null' EXIT

for _ in $(seq 1 30); do
  docker exec "$NAME" pg_isready -h 127.0.0.1 -U postgres -d course >/dev/null 2>&1 && break
  sleep 1
done

for f in "$ROOT"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$f" >/dev/null
done

docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$ROOT/db/seeds/dev.sql" >/dev/null

docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 >/dev/null <<SQL
ALTER ROLE core_api LOGIN PASSWORD '$runtime_password';
ALTER ROLE core_relay LOGIN PASSWORD '$relay_password';
SQL
TEST_RELAY_URL="postgres://core_relay:${relay_password}@127.0.0.1:$PORT/course" \
TEST_RUNTIME_URL="postgres://core_api:${runtime_password}@127.0.0.1:$PORT/course" \
DATABASE_URL="postgres://postgres:dev@127.0.0.1:$PORT/course" \
  npx tsx "$ROOT/scripts/api-integration.ts"
