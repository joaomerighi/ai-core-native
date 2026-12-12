#!/usr/bin/env bash
# Applies only migrations missing from schema_migrations, in ledger order.
# Usage: DATABASE_URL=... db/apply-pending.sh   (or DATABASE_URL_FILE=...)
set -euo pipefail
if [ -z "${DATABASE_URL:-}" ] && [ -n "${DATABASE_URL_FILE:-}" ]; then
  DATABASE_URL=$(cat "$DATABASE_URL_FILE")
fi
: "${DATABASE_URL:?DATABASE_URL or DATABASE_URL_FILE is required}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -q)

tables=$("${PSQL[@]}" -tAc "select count(*) from information_schema.tables where table_schema = 'public'")
if [ "$tables" = 0 ]; then
  applied=""
  echo "empty public schema: full bootstrap"
elif "${PSQL[@]}" -tAc "select 1 from information_schema.tables where table_schema = 'public' and table_name = 'schema_migrations'" | grep -qx 1; then
  applied=$("${PSQL[@]}" -tAc 'select version from schema_migrations order by version')
  others=$("${PSQL[@]}" -tAc "select count(*) from information_schema.tables where table_schema = 'public' and table_name <> 'schema_migrations'")
  if [ -z "$applied" ] && [ "$others" != 0 ]; then
    echo "nonempty public schema with an empty ledger; seed the ledger first" >&2
    exit 1
  fi
else
  echo "public schema has objects but no schema_migrations; refusing to guess" >&2
  exit 1
fi

pending_files=()
for f in "$ROOT"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  version=$(basename "$f" | cut -c1-4)
  grep -qx "$version" <<<"$applied" || pending_files+=("$f")
done

# One session holds the advisory lock while every pending file runs.
if [ ${#pending_files[@]} -gt 0 ]; then
  for f in "${pending_files[@]}"; do echo "applying $(basename "$f" | cut -c1-4)"; done
  {
    echo "SELECT pg_advisory_lock(hashtext('core-ai-native:migrations'));"
    for f in "${pending_files[@]}"; do echo "\\i '$f'"; done
    echo "SELECT pg_advisory_unlock(hashtext('core-ai-native:migrations'));"
  } | "${PSQL[@]}" >/dev/null
fi
pending=${#pending_files[@]}

for version in $applied; do
  found=$(compgen -G "$ROOT/db/migrations/${version}_*.sql" || true)
  if [ -z "$found" ]; then
    echo "ledger version $version has no migration file" >&2
    exit 1
  fi
done
echo "pending applied: $pending; ledger versions: $(wc -w <<<"$applied")"
