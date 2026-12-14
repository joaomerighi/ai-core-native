import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import { PostgresStore } from '../src/api/postgres-store';
import { sharedQuota } from '../src/api/rate-limit';
import { assertRuntimeRole } from '../src/api/runtime-role';

const host = process.argv[2];
assert.match(host ?? '', /^\/tmp\/core-dr\.[a-zA-Z0-9]+\/socket$/);
assert.ok(host);
const pool = new Pool({
  host,
  user: 'core_api',
  database: 'course',
  port: 5432,
});
try {
  await assertRuntimeRole(pool);
  const app = createApp({
    quota: sharedQuota(pool),
    store: new PostgresStore(pool),
    config: loadConfig({ AUTH_MODE: 'dev' } as NodeJS.ProcessEnv),
  });
  const read = (user: string) =>
    app.request('/v1/enrollments/enr_00000000000000000000000001/progress', {
      headers: { authorization: `Bearer dev:${user}:student` },
    });
  const response = await read('usr_00000000000000000000000001');
  assert.equal(response.status, 200);
  const { progress } = await response.json();
  assert.equal(progress.approvedGates, 30);
  assert.equal(progress.mandatoryGates, 45);
  assert.equal(progress.percent, 66);
  assert.equal((await read('usr_00000000000000000000000002')).status, 404);
  console.log('PASS restored API: owner 200 (30/45, 66%), other student 404');
} finally {
  await pool.end();
}
