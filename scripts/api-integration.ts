import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { createEnrollment, readProgress } from '../src/api/enrollment-service';
import { newId } from '../src/api/ids';
import { PostgresStore } from '../src/api/postgres-store';
import type { UserId } from '../src/contracts/enrollment';

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new Pool({ connectionString });
const store = new PostgresStore(pool);

const student = 'usr_00000000000000000000000001' as UserId;
const other = 'usr_00000000000000000000000002' as UserId;
const third = 'usr_00000000000000000000000003' as UserId;
const course = 'crs_00000000000000000000000001';
const version = 'cv_00000000000000000000000001';
const pass = (label: string) => console.log(`PASS ${label}`);

const errorCode = (expected: string) => (error: unknown) => {
  assert.equal((error as { code?: string }).code, expected);
  return true;
};

try {
  const cohortId = newId('coh');
  await pool.query(
    `INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
     VALUES ($1, $2, $3, 'self_paced', 2, now() - interval '1 day', now() + interval '1 day')`,
    [cohortId, course, version],
  );

  const key = newId('idem');
  const first = await createEnrollment(store, {
    studentId: student,
    cohortId,
    idempotencyKey: key,
    requestHash: 'hash-a',
  });
  assert.equal(first.status, 201);
  assert.equal(first.body.state, 'Active');
  assert.equal(first.body.contentVersionId, version);
  pass('create enrollment (201)');

  const replay = await createEnrollment(store, {
    studentId: student,
    cohortId,
    idempotencyKey: key,
    requestHash: 'hash-a',
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, first.body);
  pass('idempotent replay (200, same body)');

  await assert.rejects(
    () =>
      createEnrollment(store, {
        studentId: student,
        cohortId,
        idempotencyKey: newId('idem'),
        requestHash: 'hash-b',
      }),
    errorCode('ENROLLMENT_ALREADY_ACTIVE'),
  );
  pass('duplicate active enrollment rejected');

  await createEnrollment(store, {
    studentId: other,
    cohortId,
    idempotencyKey: newId('idem'),
    requestHash: 'hash-c',
  });
  pass('second seat taken');

  await assert.rejects(
    () =>
      createEnrollment(store, {
        studentId: third,
        cohortId,
        idempotencyKey: newId('idem'),
        requestHash: 'hash-d',
      }),
    errorCode('COHORT_FULL'),
  );
  pass('capacity enforced (COHORT_FULL)');

  const progress = await readProgress(store, {
    enrollmentId: first.body.id,
    user: { userId: student, role: 'student' },
  });
  assert.equal(progress.status, 200);
  assert.equal(progress.body.progress.mandatoryGates, 45);
  assert.equal(progress.body.progress.approvedGates, 0);
  assert.equal(progress.body.progress.percent, 0);
  assert.ok(progress.etag.startsWith('"'));
  pass('derived progress (0/45) with ETag');

  await assert.rejects(
    () =>
      readProgress(store, {
        enrollmentId: first.body.id,
        user: { userId: other, role: 'student' },
      }),
    errorCode('ENROLLMENT_NOT_FOUND'),
  );
  pass('non-owner read hidden behind 404');

  const outbox = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM outbox
      WHERE aggregate_id = $1 AND event_type = 'EnrollmentActivated'`,
    [first.body.id],
  );
  assert.equal(outbox.rows[0]?.count, 1);
  pass('EnrollmentActivated written to the outbox');

  const audit = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM audit_log
      WHERE resource_id = $1 AND action = 'enrollment.created'`,
    [first.body.id],
  );
  assert.equal(audit.rows[0]?.count, 1);
  pass('enrollment creation audited');

  const provisioned = await store.withTransaction((tx) =>
    tx.findOrProvisionUser({
      provider: 'clerk',
      subject: 'integration_subject',
      email: null,
    }),
  );
  const provisionedAgain = await store.withTransaction((tx) =>
    tx.findOrProvisionUser({
      provider: 'clerk',
      subject: 'integration_subject',
      email: null,
    }),
  );
  assert.equal(provisioned.created, true);
  assert.equal(provisionedAgain.created, false);
  assert.equal(provisionedAgain.userId, provisioned.userId);
  pass('JIT provisioning is idempotent');

  await pool.query(
    `INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, 'instructor', 'system')`,
    [provisioned.userId],
  );
  const roles = await store.withTransaction((tx) =>
    tx.getRoles(provisioned.userId),
  );
  assert.deepEqual(roles, ['instructor']);
  pass('roles are read from the domain table');

  console.log('ALL API INTEGRATION CHECKS PASSED');
} finally {
  await pool.end();
}
