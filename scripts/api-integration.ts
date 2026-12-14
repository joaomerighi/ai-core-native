import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import { newId } from '../src/api/ids';
import { PostgresStore } from '../src/api/postgres-store';
import { sharedQuota } from '../src/api/rate-limit';
import { runWithUser } from '../src/api/request-context';
import { assertRuntimeRole } from '../src/api/runtime-role';
import { grantRole } from '../src/api/user-roles';
import type { UserId } from '../src/contracts/enrollment';
import { DomainEvent } from '../src/contracts/events';

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new Pool({ connectionString });
const runtimeUrl = process.env['TEST_RUNTIME_URL'];
if (!runtimeUrl) throw new Error('TEST_RUNTIME_URL required');
const runtime = new Pool({ connectionString: runtimeUrl });
const relayUrl = process.env['TEST_RELAY_URL'];
if (!relayUrl) throw new Error('TEST_RELAY_URL required');
const relayPool = new Pool({ connectionString: relayUrl });
const store = new PostgresStore(runtime);
const readRoles = (id: UserId) =>
  runWithUser(id, () => store.withTransaction((tx) => tx.getRoles(id)));
const app = createApp({
  store,
  quota: sharedQuota(runtime),
  config: loadConfig({ AUTH_MODE: 'dev' } as NodeJS.ProcessEnv),
});

const student = 'usr_00000000000000000000000001' as UserId;
const other = 'usr_00000000000000000000000002' as UserId;
const third = 'usr_00000000000000000000000003' as UserId;
const fourth = 'usr_00000000000000000000000004' as UserId;
const fifth = 'usr_00000000000000000000000005' as UserId;
const sixth = 'usr_00000000000000000000000006' as UserId;
const course = 'crs_00000000000000000000000001';
const version = 'cv_00000000000000000000000001';

const pass = (label: string) => console.log(`PASS ${label}`);

const auth = (user: string, role = 'student') => ({
  authorization: `Bearer dev:${user}:${role}`,
  'content-type': 'application/json',
});

const createCohort = async (capacity: number): Promise<string> => {
  const id = newId('coh');
  await pool.query(
    `INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
     VALUES ($1, $2, $3, 'self_paced', $4, now() - interval '1 day', now() + interval '1 day')`,
    [id, course, version, capacity],
  );
  await pool.query(
    'INSERT INTO cohort_instructors (cohort_id, user_id, granted_by) VALUES ($1, $2, $3)',
    [id, third, 'system'],
  );
  return id;
};

const post = (cohortId: string, key: string, user: UserId | string = student) =>
  app.request('/v1/enrollments', {
    method: 'POST',
    headers: { ...auth(user), 'idempotency-key': key },
    body: JSON.stringify({ cohortId }),
  });

const progress = (
  enrollmentId: string,
  user: UserId | string = student,
  extra = {},
) =>
  app.request(`/v1/enrollments/${enrollmentId}/progress`, {
    headers: { ...auth(user), ...extra },
  });

const insertEvidence = async (
  enrollmentId: string,
  mission: string,
): Promise<string> => {
  const id = newId('evd');
  await pool.query(
    `INSERT INTO evidence
       (id, enrollment_id, content_version_id, mission_id, version, commit_ref,
        artifact, summary, confidence, state, submitted_at, verified_by)
     VALUES ($1, $2, $3, $4, 1, 'abc1234', 'docs/SPEC.md',
             'Integration evidence summary with enough characters.', 2, 'Approved', now(), 'automated')`,
    [id, enrollmentId, version, mission],
  );
  return id;
};

const recordGate = async (
  enrollmentId: string,
  mission: string,
  state: 'Approved' | 'Failed',
): Promise<void> => {
  const evidenceId = await insertEvidence(enrollmentId, mission);
  const assessmentId = newId('asm');
  await pool.query(
    `INSERT INTO assessments
       (id, evidence_id, enrollment_id, content_version_id, mission_id,
        verdict, assessor_type, assessor_id, rubric_version, rationale)
     VALUES ($1, $2, $3, $4, $5, $6, 'automated', 'system:integration', 'v1',
             'Integration assessment with enough characters.')`,
    [
      assessmentId,
      evidenceId,
      enrollmentId,
      version,
      mission,
      state === 'Approved' ? 'Approved' : 'Rejected',
    ],
  );
  await pool.query(
    `INSERT INTO gate_results
       (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id, state, verified_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'automated')`,
    [enrollmentId, version, mission, evidenceId, assessmentId, state],
  );
};

try {
  await assert.rejects(assertRuntimeRole(pool), /Unsafe database/);
  await assertRuntimeRole(runtime);
  for (const [privilege, target] of [
    ['SELECT (email) ON user_identities', 'core_api'],
    ['TRUNCATE ON audit_log', 'app_runtime'],
    ['UPDATE ON SEQUENCE audit_log_id_seq', 'app_runtime'],
  ]) {
    await pool.query(`GRANT ${privilege} TO ${target}`);
    try {
      await assert.rejects(assertRuntimeRole(runtime), /Unsafe database/);
    } finally {
      await pool.query(`REVOKE ${privilege} FROM ${target}`);
    }
  }
  pass('startup rejects identity column reads and destructive grants');
  await assert.rejects(
    store.withTransaction(async () => assert.fail()),
    /Missing transaction actor/,
  );
  await assert.rejects(store.relay(1), { code: '42501' });
  pass('runtime rejects owner, missing actor and outbox relay');
  const peer = new Pool({ connectionString: runtimeUrl, max: 1 });
  try {
    const held = await peer.connect();
    const waiting = createApp({
      store,
      quota: sharedQuota(peer),
      config: loadConfig({ REQUEST_TIMEOUT_MS: '20' }),
    });
    try {
      assert.equal((await waiting.request('/v1/enrollments')).status, 504);
    } finally {
      held.release();
    }
    await peer.query('SELECT 1');
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM api_rate_windows WHERE bucket='preauth'",
        )
      ).rowCount,
      0,
    );
    pass('expired pool wait does not spend quota');
    const locker = await pool.connect();
    try {
      await locker.query('BEGIN');
      await locker.query(
        'LOCK TABLE api_rate_windows IN ACCESS EXCLUSIVE MODE',
      );
      assert.equal((await waiting.request('/v1/enrollments')).status, 504);
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
    }
    await peer.query('SELECT 1');
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM api_rate_windows WHERE bucket='preauth'",
        )
      ).rowCount,
      0,
    );
    pass('expired in-flight quota update rolls back');
    const localQuota = sharedQuota(runtime);
    const peerQuota = sharedQuota(peer);
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 ? localQuota : peerQuota)('race', 3, 60000),
      ),
    );
    assert.equal(results.filter((v) => v === 0).length, 3);
    assert.equal(await sharedQuota(peer)('independent', 3, 60000), 0);
    pass('atomic quota across two pools and isolated buckets');
  } finally {
    await peer.end();
  }
  await grantRole(pool, {
    userId: third,
    role: 'instructor',
    grantedBy: student,
  });
  const delayedCohort = await createCohort(3);
  const delayedKey = newId('idem');
  let reachedWrite = false;
  let settled: Promise<unknown> | undefined;
  const slowApi = createApp({
    config: loadConfig({ AUTH_MODE: 'dev', REQUEST_TIMEOUT_MS: '200' }),
    store: {
      withTransaction(fn) {
        const work = store.withTransaction(async (tx) => {
          const result = await fn(tx);
          reachedWrite = true;
          await new Promise((resolve) => setTimeout(resolve, 300));
          await assert.rejects(tx.getRoles(student), {
            code: 'REQUEST_TIMEOUT',
          });
          return result;
        });
        settled = work;
        return work;
      },
    },
  });
  const late = await slowApi.request('/v1/enrollments', {
    method: 'POST',
    headers: { ...auth(student), 'idempotency-key': delayedKey },
    body: JSON.stringify({ cohortId: delayedCohort }),
  });
  assert.equal(late.status, 504);
  assert.ok(reachedWrite && settled);
  await assert.rejects(settled, { code: 'REQUEST_TIMEOUT' });
  assert.equal(
    (
      await pool.query('SELECT 1 FROM enrollments WHERE cohort_id = $1', [
        delayedCohort,
      ])
    ).rowCount,
    0,
  );
  assert.equal((await post(delayedCohort, delayedKey)).status, 201);
  pass('expired write rolls back before COMMIT and original key can retry');
  // ---------------------------------------------------------------- enrollment
  const cohortId = await createCohort(2);
  const key = newId('idem');

  const created = await post(cohortId, key);
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.state, 'Active');
  assert.equal(createdBody.contentVersionId, version);
  assert.equal(
    created.headers.get('location'),
    `/v1/enrollments/${createdBody.id}`,
  );
  pass('create 201 with Location');

  const replay = await post(cohortId, key);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), createdBody);
  pass('idempotent replay 200');

  const otherCohort = await createCohort(2);
  const reused = await app.request('/v1/enrollments', {
    method: 'POST',
    headers: { ...auth(student), 'idempotency-key': key },
    body: JSON.stringify({ cohortId: otherCohort }),
  });
  assert.equal(reused.status, 422);
  pass('reused key with different body 422');

  assert.equal((await post(cohortId, newId('idem'))).status, 409);
  pass('duplicate active enrollment 409');

  assert.equal((await post(cohortId, newId('idem'), other)).status, 201);
  const full = await post(cohortId, newId('idem'), third);
  assert.equal(full.status, 409);
  assert.equal((await full.json()).error.code, 'COHORT_FULL');
  pass('capacity 409');

  // ---------------------------------------------------------------- progress
  const before = await progress(createdBody.id);
  assert.equal(before.status, 200);
  const beforeBody = await before.json();
  assert.equal(beforeBody.progress.mandatoryGates, 45);
  assert.equal(beforeBody.progress.percent, 0);
  pass('progress before gates (0/45)');

  await pool.query(
    "UPDATE missions_projection SET mandatory = false WHERE id = 'p03'",
  );
  await recordGate(createdBody.id, 'p01', 'Approved');
  await recordGate(createdBody.id, 'p02', 'Failed');
  await recordGate(createdBody.id, 'p03', 'Approved');
  await recordGate(createdBody.id, 'p16', 'Approved');

  const after = await progress(createdBody.id);
  const afterBody = await after.json();
  assert.equal(afterBody.progress.mandatoryGates, 44);
  assert.equal(afterBody.progress.approvedGates, 2);
  assert.equal(afterBody.progress.percent, 4);
  const tier = (n: number) =>
    afterBody.progress.byTier.find((row: { tier: number }) => row.tier === n);
  assert.deepEqual(tier(1), { tier: 1, approved: 1, total: 14 });
  assert.deepEqual(tier(2), { tier: 2, approved: 1, total: 16 });
  assert.deepEqual(tier(3), { tier: 3, approved: 0, total: 14 });
  const gateState = (id: string) =>
    afterBody.progress.missions.find(
      (mission: { missionId: string }) => mission.missionId === id,
    )?.gateState;
  assert.equal(gateState('p01'), 'Approved');
  assert.equal(gateState('p02'), 'Failed');
  assert.equal(gateState('p03'), 'Approved');
  assert.equal(gateState('p04'), 'Available');
  const maxVerified = await pool.query<{ at: Date }>(
    'SELECT max(verified_at) AS at FROM gate_results WHERE enrollment_id = $1',
    [createdBody.id],
  );
  assert.ok(
    new Date(afterBody.updatedAt) >= new Date(maxVerified.rows[0]?.at ?? 0),
  );
  pass('progress derivation with approved, failed and non-mandatory gates');

  const etag = after.headers.get('etag');
  assert.ok(etag);
  assert.equal(
    (await progress(createdBody.id, student, { 'if-none-match': etag })).status,
    304,
  );
  pass('ETag revalidation 304');

  assert.equal((await progress(createdBody.id, other)).status, 404);
  pass('non-owner 404');

  assert.equal(
    (await app.request(`/v1/enrollments/${createdBody.id}/progress`)).status,
    401,
  );
  pass('unauthenticated 401');

  assert.equal((await progress('not-an-id')).status, 404);
  pass('invalid id 404');

  // ---------------------------------------------------------------- idempotency edges
  await pool.query(
    "UPDATE idempotency_keys SET expires_at = now() - interval '1 day' WHERE key = $1 AND student_id = $2",
    [key, student],
  );
  const expired = await post(cohortId, key);
  assert.equal(expired.status, 409);
  pass('expired key is re-claimed (409 duplicate, not replay)');

  const inProgressKey = newId('idem');
  const inProgressCohort = await createCohort(5);
  const inProgressHash = createHash('sha256')
    .update(
      `POST /v1/enrollments ${JSON.stringify({ cohortId: inProgressCohort })}`,
    )
    .digest('hex');
  await pool.query(
    `INSERT INTO idempotency_keys (key, student_id, request_hash, state, expires_at)
     VALUES ($1, $2, $3, 'in_progress', now() + interval '1 day')`,
    [inProgressKey, fourth, inProgressHash],
  );
  const inProgress = await post(inProgressCohort, inProgressKey, fourth);
  assert.equal(inProgress.status, 409);
  assert.equal(
    (await inProgress.json()).error.code,
    'IDEMPOTENCY_KEY_IN_PROGRESS',
  );
  pass('in-progress key 409');

  // ---------------------------------------------------------------- access + concurrency
  await pool.query(
    "UPDATE access_projection SET state = 'revoked', revoked_at = now() WHERE user_id = $1 AND course_id = $2",
    [sixth, course],
  );
  assert.equal(
    (await post(await createCohort(5), newId('idem'), sixth)).status,
    403,
  );
  pass('revoked access 403');

  const raceCohort = await createCohort(1);
  const race = await Promise.all([
    post(raceCohort, newId('idem'), fourth),
    post(raceCohort, newId('idem'), fifth),
  ]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);
  pass('concurrent last seat: one 201, one 409');

  const roster = await app.request(`/v1/cohorts/${cohortId}/enrollments`, {
    headers: auth(third, 'instructor'),
  });
  assert.equal(roster.status, 200);
  const rosterBody = await roster.json();
  assert.ok(
    rosterBody.items.some((item: { id: string }) => item.id === createdBody.id),
  );
  assert.equal(rosterBody.hasMore, false);
  assert.equal(
    (
      await app.request(`/v1/cohorts/${cohortId}/enrollments`, {
        headers: auth(student),
      })
    ).status,
    403,
  );
  pass('staff roster lists the cohort and students are denied');

  const oversized = await app.request('/v1/enrollments', {
    method: 'POST',
    headers: { ...auth(student), 'idempotency-key': newId('idem') },
    body: JSON.stringify({ cohortId, pad: 'x'.repeat(70_000) }),
  });
  assert.equal(oversized.status, 413);
  pass('413 oversized body');

  // ---------------------------------------------------------------- provisioning
  const identities = await Promise.all(
    Array.from({ length: 4 }, () =>
      store.provisionClerk('email_a', 'dup@example.com'),
    ),
  );
  assert.equal(new Set(identities.map((v) => v.userId)).size, 1);
  assert.equal(identities.filter((v) => v.created).length, 1);
  const firstIdentity = identities.find((v) => v.created);
  assert.ok(firstIdentity);
  const secondIdentity = await store.provisionClerk(
    'email_b',
    'dup@example.com',
  );
  assert.equal(firstIdentity.created, true);
  assert.equal(secondIdentity.created, true);
  assert.notEqual(secondIdentity.userId, firstIdentity.userId);
  const secondEmail = await pool.query<{ email: string | null }>(
    'SELECT email FROM users WHERE id = $1',
    [secondIdentity.userId],
  );
  assert.equal(secondEmail.rows[0]?.email, null);
  pass('duplicate email does not 500 and does not link accounts');

  // ---------------------------------------------------------------- roles
  const rolesUser = (await store.provisionClerk('roles_user', null)).userId;
  await grantRole(pool, {
    userId: rolesUser,
    role: 'instructor',
    grantedBy: student,
  });
  assert.deepEqual(await readRoles(rolesUser), ['instructor']);
  await grantRole(pool, {
    userId: rolesUser,
    role: 'admin',
    grantedBy: student,
  });
  assert.deepEqual(await readRoles(rolesUser), ['admin']);
  await pool.query(
    'UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [rolesUser],
  );
  assert.deepEqual(await readRoles(rolesUser), []);
  pass('role grant replaces the previous one and revocation takes effect');

  // ---------------------------------------------------------------- A6 mutations
  const evidenceResponse = await app.request('/v1/evidence', {
    method: 'POST',
    headers: { ...auth(student), 'idempotency-key': newId('idem') },
    body: JSON.stringify({
      enrollmentId: createdBody.id,
      missionId: 'p04',
      commit: 'deadbee',
      artifact: 'docs/X.md',
      summary: 'Integration evidence summary with enough characters.',
      confidence: 2,
    }),
  });
  assert.equal(evidenceResponse.status, 201);
  const evidenceBody = await evidenceResponse.json();
  assert.equal(evidenceBody.version, 1);
  pass('A6.1 evidence submitted');

  const assessmentResponse = await app.request(
    `/v1/evidence/${evidenceBody.id}/assessments`,
    {
      method: 'POST',
      headers: {
        ...auth(third, 'instructor'),
        'idempotency-key': newId('idem'),
      },
      body: JSON.stringify({
        verdict: 'Approved',
        assessorType: 'human',
        rubricVersion: 'v1',
        rationale: 'Integration assessment with enough characters.',
      }),
    },
  );
  assert.equal(assessmentResponse.status, 201);
  const assessmentBody = await assessmentResponse.json();
  pass('A6.2 assessment recorded');

  const gateResponse = await app.request(
    `/v1/enrollments/${createdBody.id}/gates/p04/approve`,
    {
      method: 'POST',
      headers: {
        ...auth(third, 'instructor'),
        'idempotency-key': newId('idem'),
      },
      body: JSON.stringify({ assessmentId: assessmentBody.id }),
    },
  );
  assert.equal(gateResponse.status, 201);
  pass('A6.3 gate approved from an approved assessment');

  const earlyCertificate = await app.request(
    `/v1/enrollments/${createdBody.id}/certificate`,
    {
      method: 'POST',
      headers: { ...auth(student), 'idempotency-key': newId('idem') },
    },
  );
  assert.equal(earlyCertificate.status, 409);
  pass('A6.4 certificate blocked until every gate is approved');

  // ---------------------------------------------------------------- outbox + audit
  const outboxRow = await pool.query(
    `SELECT * FROM outbox WHERE aggregate_id = $1 AND event_type = 'EnrollmentActivated' LIMIT 1`,
    [createdBody.id],
  );
  assert.equal(outboxRow.rowCount, 1);
  const row = outboxRow.rows[0];
  const envelope = {
    eventId: row.event_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    occurredAt: row.occurred_at.toISOString(),
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    aggregateVersion: row.aggregate_version,
    data: row.payload,
  };
  assert.equal(DomainEvent.safeParse(envelope).success, true);
  const published = await new PostgresStore(relayPool).relay(1000);
  assert.ok(published.includes(row.event_id));
  const publishedRow = await pool.query<{ published_at: Date | null }>(
    'SELECT published_at FROM outbox WHERE event_id = $1',
    [row.event_id],
  );
  assert.ok(publishedRow.rows[0]?.published_at);
  pass('outbox envelope valid and relayed');

  const audit = await pool.query<{ actor_type: string; actor_id: string }>(
    "SELECT actor_type, actor_id FROM audit_log WHERE resource_id = $1 AND action = 'enrollment.created'",
    [createdBody.id],
  );
  assert.equal(audit.rows[0]?.actor_type, 'user');
  assert.equal(audit.rows[0]?.actor_id, student);
  pass('audit actor recorded');

  console.log('ALL API INTEGRATION CHECKS PASSED');
} finally {
  await runtime.end();
  await relayPool.end();
  await pool.end();
}
