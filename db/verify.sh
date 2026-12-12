#!/usr/bin/env bash
# Full local database verification: migrations, seed, invariants, plans and demos.
# Requires Docker with the pgvector/pgvector:pg16 image.
set -euo pipefail

IMAGE="${PG_IMAGE:-pgvector/pgvector:pg16}"
NAME="${PG_NAME:-core-ai-native-verify}"
PORT="${PG_PORT:-55438}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

PSQL=(docker exec -i "$NAME" psql -U postgres -d course -v ON_ERROR_STOP=1)

cleanup() { docker stop "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run --rm -d --name "$NAME" \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=course -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null

for _ in $(seq 1 30); do
  docker exec "$NAME" psql -U postgres -d course -c 'SELECT 1' >/dev/null 2>&1 && break
  sleep 1
done

for f in "$ROOT"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  "${PSQL[@]}" < "$f" >/dev/null
done

"${PSQL[@]}" < "$ROOT/db/seeds/dev.sql" >/dev/null
"${PSQL[@]}" < "$ROOT/db/tests/invariants.sql"
"${PSQL[@]}" < "$ROOT/db/queries/critical.sql" >/dev/null
"${PSQL[@]}" < "$ROOT/db/examples/expand-contract/rename-column.sql" >/dev/null
"${PSQL[@]}" < "$ROOT/db/examples/rag/retrieval-acl-staleness.sql" >/dev/null

echo "DB verification passed: migrations, seed, invariants, plans and demos."
