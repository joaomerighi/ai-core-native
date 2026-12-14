#!/usr/bin/env bash
# Postgres-backed load, soak and chaos run.
set -euo pipefail

IMAGE="${PG_IMAGE:-pgvector/pgvector:pg16}"
NAME="${PG_NAME:-core-perf-pg}"
PG_PORT="${PG_PORT:-55442}"
API_PORT="${API_PORT:-8099}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_PID=""

cleanup() {
  if [ -n "$API_PID" ]; then kill "$API_PID" >/dev/null 2>&1 || true; fi
  docker stop "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

npm --prefix "$ROOT" run build:server >/dev/null
docker run --rm -d --name "$NAME" \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=course -p "127.0.0.1:$PG_PORT:5432" "$IMAGE" >/dev/null

for _ in $(seq 1 30); do
  docker exec "$NAME" psql -U postgres -d course -c 'SELECT 1' >/dev/null 2>&1 && break
  sleep 1
done

for f in "$ROOT"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$f" >/dev/null
done
docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1 < "$ROOT/db/seeds/dev.sql" >/dev/null

docker exec "$NAME" psql -U postgres -d course -c \
  "INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
   VALUES ('coh_0000000000000000000000000A', 'crs_00000000000000000000000001',
           'cv_00000000000000000000000001', 'self_paced', 5,
           now() - interval '1 day', now() + interval '30 days')" >/dev/null

DATABASE_URL="postgres://postgres:dev@127.0.0.1:$PG_PORT/course" \
  AUTH_MODE=dev PORT="$API_PORT" \
  RATE_LIMIT_READS=10000000 RATE_LIMIT_WRITES=10000000 RATE_LIMIT_PREAUTH=10000000 \
  node "$ROOT/dist/server.js" &
API_PID=$!

for _ in $(seq 1 50); do
  curl -sf "http://127.0.0.1:$API_PORT/healthz" >/dev/null 2>&1 && break
  sleep 0.2
done

ENROLLMENT_ID=$(curl -s -X POST \
  -H "authorization: Bearer dev:usr_00000000000000000000000001" \
  -H "content-type: application/json" \
  -H "idempotency-key: perf-key-0001" \
  -d '{"cohortId":"coh_0000000000000000000000000A"}' \
  "http://127.0.0.1:$API_PORT/v1/enrollments" |
  python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

DATABASE_URL="postgres://postgres:dev@127.0.0.1:$PG_PORT/course" \
  PERF_BASE_URL="http://127.0.0.1:$API_PORT" \
  ENROLLMENT_ID="$ENROLLMENT_ID" \
  npx tsx "$ROOT/perf/load-pg.ts"
