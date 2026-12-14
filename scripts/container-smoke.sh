#!/usr/bin/env bash
set -euo pipefail

# A disposable database shares only loopback with the API. No real credentials.
image=${1:?Usage: container-smoke.sh IMAGE}
pg=pgvector/pgvector@sha256:484e838076e04939d27d3e176e91c86eea96236126023be8d3059761122e579f
db=$(docker run -d --network none --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=course "$pg")
cleanup() {
  if [[ -n ${id:-} ]]; then docker rm -fv "$id" >/dev/null || echo "API cleanup failed" >&2; fi
  docker rm -fv "$db" >/dev/null
}
trap cleanup EXIT
for _ in {1..60}; do
  if docker exec "$db" psql -U postgres -d course -c 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep .25
done
for f in db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  docker exec -i "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d course < "$f" >/dev/null
done
docker exec "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d course -c 'ALTER ROLE core_api LOGIN'
args=(--pull=never --network "container:$db" --read-only \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 \
  -e AUTH_MODE=jwks -e JWKS_URL=https://issuer.invalid/keys \
  -e JWT_ISSUER=https://issuer.invalid -e JWT_AUDIENCE=smoke)
if rejection=$(timeout 15 docker run --rm "${args[@]}" \
  -e DATABASE_URL=postgres://postgres@127.0.0.1/course "$image" 2>&1); then
  echo 'Owner login was not rejected' >&2
  exit 1
fi
grep -q 'Database runtime preflight failed' <<<"$rejection" || {
  echo "Unexpected startup output: $rejection" >&2
  exit 1
}
id=$(docker create "${args[@]}" -e DATABASE_URL=postgres://core_api@127.0.0.1/course "$image")
docker start "$id" >/dev/null

docker exec -i "$id" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const status = readFileSync('/proc/1/status', 'utf8');
assert.match(status, /^Uid:\s+1000\s+1000\s+1000\s+1000$/m);
const get = path => fetch(`http://127.0.0.1:8080${path}`, {
  redirect: 'error', signal: AbortSignal.timeout(1500),
});
for (let attempt = 0; ; attempt++) {
  try {
    const health = await get('/healthz');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');
    break;
  } catch (error) {
    if (error.cause?.code !== 'ECONNREFUSED' || attempt >= 40) throw error;
    await delay(250);
  }
}
const denied = await get('/v1/enrollments/smoke/progress');
assert.equal(denied.status, 401);
assert.equal((await denied.json()).error.code, 'UNAUTHENTICATED');
console.log('Smoke passed: production UID 1000, owner rejected, core_api health 200, anonymous 401');
JS
