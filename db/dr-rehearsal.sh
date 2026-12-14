#!/usr/bin/env bash
# Linux, local Docker only. No input URLs, published ports or remote pulls.
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."
umask 077
work=$(mktemp -d /tmp/core-dr.XXXXXXXXXX)
containers=()
local_docker() { docker --host unix:///var/run/docker.sock "$@"; }
cleanup() {
  local failed=0
  for id in "${containers[@]}"; do
    local_docker rm -fv "$id" >/dev/null || failed=1
  done
  rm -rf -- "$work" || failed=1
  if (( failed )); then echo 'DR cleanup incomplete' >&2; exit 1; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
mkdir -m 777 "$work/socket" # Inside mode-0700 work; writable by container postgres.
now() { date -u +%Y-%m-%dT%H:%M:%S.%6NZ; }
ticks() { local up idle; read -r up idle < /proc/uptime; echo "${up/./}"; }
sql() { local_docker exec -i "$1" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d course "${@:2}"; }
start() {
  local name=$1 id
  shift
  id=$(local_docker run --pull=never -d --network none --name "${work##*/}-$name" \
    --tmpfs /var/lib/postgresql/data:rw,size=512m \
    -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=course "$@" \
    pgvector/pgvector@sha256:484e838076e04939d27d3e176e91c86eea96236126023be8d3059761122e579f -c track_commit_timestamp=on \
    -c unix_socket_directories="/var/run/postgresql${socket_dir:-}")
  containers+=("$id")
  for _ in {1..120}; do
    if local_docker exec "$id" psql -U postgres -d course -c 'SELECT 1' >/dev/null 2>&1; then return; fi
    sleep .25
  done
  echo "$name readiness timed out" >&2
  exit 1
}

# Compare multisets including duplicates and timestamp values, independent of heap order.
manifest() {
  sql "$1" <<'SQL'
SELECT format('SELECT %L, count(*), encode(sha256(convert_to(coalesce(
  string_agg(row_data, E''\n'' ORDER BY row_data COLLATE "C"), ''''), ''UTF8'')), ''hex'')
  FROM (SELECT to_jsonb(t)::text AS row_data FROM public.%I t) AS items',
  tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
\gexec
SQL
}
marker() {
  sql "$src" <<SQL
INSERT INTO users(id,email,display_name) VALUES ('usr_0000000000000000000000000$1','$1@example.invalid','DR $1');
SELECT to_char(pg_xact_commit_timestamp(xmin) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
FROM users WHERE email='$1@example.invalid';
SQL
}
start source
src=${containers[0]}
source_utc() {
  sql "$src" -c "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')"
}
for f in db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  sql "$src" < "$f" >/dev/null
  basename "$f" | cut -c1-4 >> "$work/versions"
done
sql "$src" < db/seeds/dev.sql >/dev/null
before=$(marker X)
manifest "$src" > "$work/source"
dump_start=$(source_utc)
local_docker exec "$src" pg_dump -Fc -U postgres course > "$work/backup"
dump_end=$(source_utc)
after=$(marker Y)
incident=$(now)
start_ticks=$(ticks)
local_docker stop "$src" >/dev/null
socket_dir=,/dr start target -v "$work/socket:/dr"
dst=${containers[1]}
# Cluster roles are outside a single-database archive. Preserve grants and policies.
sql "$dst" -c 'CREATE ROLE app_runtime NOLOGIN; CREATE ROLE core_relay NOLOGIN NOINHERIT;
  CREATE ROLE core_api LOGIN NOINHERIT NOBYPASSRLS;
  GRANT app_runtime TO core_api WITH INHERIT FALSE, SET TRUE'
restore_start=$(now)
local_docker exec -i "$dst" pg_restore -U postgres -d course --exit-on-error --single-transaction < "$work/backup"
restore_end=$(now)
manifest "$dst" > "$work/target"
diff -u "$work/source" "$work/target"
sql "$dst" -c 'SELECT version FROM schema_migrations ORDER BY version' > "$work/restored"
diff -u "$work/versions" "$work/restored"
sql "$dst" <<'SQL' > "$work/checks"
SELECT string_agg(email, ',') FROM users WHERE email LIKE '%@example.invalid';
SELECT count(*) FROM enrollments e
WHERE EXISTS (SELECT FROM audit_log a WHERE a.resource_id=e.id AND a.actor_id=e.student_id AND a.action='enrollment.created')
AND EXISTS (SELECT FROM outbox o WHERE o.aggregate_id=e.id AND o.event_type='EnrollmentActivated'
  AND o.payload->>'studentId'=e.student_id AND o.payload->>'cohortId'=e.cohort_id);
BEGIN;
SET SESSION AUTHORIZATION core_api;
SELECT has_table_privilege(current_user,'enrollments','SELECT');
SET LOCAL ROLE app_runtime;
SELECT count(*) FROM enrollments;
SET LOCAL app.user_id='usr_00000000000000000000000001';
SELECT id FROM enrollments;
ROLLBACK;
SQL
diff -u <(printf '%s\n' X@example.invalid 500 f 0 enr_00000000000000000000000001) "$work/checks"
echo "PASS $(wc -l < "$work/target") table fingerprints, $(wc -l < "$work/restored") migrations, X only, 500 audit/event matches, RLS"
env -i PATH="$PATH" node_modules/.bin/tsx db/dr-read.ts "$work/socket"
ready=$(now)
elapsed_ms=$(( ($(ticks) - start_ticks) * 10 ))
echo "Local only: $(wc -c < "$work/backup") bytes; X=$before dump=$dump_start..$dump_end Y=$after"
echo "incident=$incident restore=$restore_start..$restore_end checked=$ready"
[[ -n $before && -n $after ]] || { echo "Missing commit markers" >&2; exit 1; }
wall_ms=$(( $(date -d "$ready" +%s%3N) - $(date -d "$incident" +%s%3N) ))
skew_ms=$(( wall_ms - elapsed_ms ))
abs_skew=${skew_ms#-}
# Durations use the monotonic clock. Wall timestamps may be slewed by NTP
# (a hosted runner stepped ~180 ms backwards during pg_restore), so ordering
# tolerates exactly the skew measured over this run and rejects anything above 1 s.
(( abs_skew <= 1000 )) || { echo "Clock discontinuity (wall=${wall_ms}ms elapsed=${elapsed_ms}ms); repeat drill" >&2; exit 1; }
python3 - "$((abs_skew + 100))" "$before" "$dump_start" "$dump_end" "$after" "$incident" "$restore_start" "$restore_end" "$ready" <<'PY'
from datetime import datetime
import sys
tolerance = int(sys.argv[1]) / 1000
stamps = [datetime.fromisoformat(v.replace('Z', '+00:00')) for v in sys.argv[2:]]
for earlier, later in zip(stamps, stamps[1:]):
    if (earlier - later).total_seconds() > tolerance:
        print(f"Invalid event ordering: {earlier} > {later}", file=sys.stderr)
        sys.exit(1)
PY
loss_us=$(python3 - "$before" "$incident" <<'PY'
from datetime import datetime
import sys
start, end = (datetime.fromisoformat(value.replace('Z', '+00:00')) for value in sys.argv[1:])
delta = end - start
print((delta.days * 86400 + delta.seconds) * 1000000 + delta.microseconds)
PY
)
echo "Local recovery=${elapsed_ms}ms lost window=${loss_us}us (±${abs_skew}ms clock skew)"
