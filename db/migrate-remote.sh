#!/usr/bin/env bash
# Applies pending migrations to a remote Postgres (e.g., Neon) using the ledger.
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

# The secret travels in a private file, not in argv or the container environment.
url_file=$(mktemp)
trap 'rm -f "$url_file"' EXIT
printf '%s' "$DATABASE_URL_UNPOOLED" > "$url_file"

docker run --rm -i \
  -v "$ROOT/db:/db:ro" -v "$url_file:/db_url:ro" \
  -e DATABASE_URL_FILE=/db_url \
  pgvector/pgvector@sha256:484e838076e04939d27d3e176e91c86eea96236126023be8d3059761122e579f \
  bash /db/apply-pending.sh
