import assert from 'node:assert/strict';
import { Pool, type PoolClient } from 'pg';
import { newId } from '../src/api/ids';

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new Pool({ connectionString });

const A = 'usr_00000000000000000000000001';
const B = 'usr_00000000000000000000000002';
const INSTRUCTOR_ASSIGNED = 'usr_00000000000000000000000003';
const INSTRUCTOR_UNASSIGNED = 'usr_00000000000000000000000004';
const ADMIN = 'usr_00000000000000000000000005';
const COURSE = 'crs_00000000000000000000000001';
const VERSION = 'cv_00000000000000000000000001';

const pass = (label: string) => console.log(`PASS ${label}`);

async function asUser<T>(
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE app_runtime');
    if (userId) {
      await client.query("SELECT set_config('app.user_id', $1, true)", [
        userId,
      ]);
    }
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

async function expectError(
  fn: () => Promise<unknown>,
  pattern: RegExp,
): Promise<void> {
  try {
    await fn();
  } catch (error) {
    assert.match(String((error as Error).message), pattern);
    return;
  }
  throw new Error('expected an RLS error, but the statement succeeded');
}

try {
  // Setup as the owner (bypasses RLS).
  const cohortOfA = await pool.query<{ cohort_id: string }>(
    'SELECT cohort_id FROM enrollments WHERE student_id = $1 LIMIT 1',
    [A],
  );
  const cohortId = cohortOfA.rows[0]?.cohort_id;
  assert.ok(cohortId, 'student A must have an enrollment');

  await pool.query(
    `INSERT INTO cohort_instructors (cohort_id, user_id, granted_by)
     VALUES ($1, $2, 'system')
     ON CONFLICT DO NOTHING`,
    [cohortId, INSTRUCTOR_ASSIGNED],
  );
  await pool.query(
    `INSERT INTO user_roles (user_id, role, granted_by)
     VALUES ($1, 'instructor', 'system'), ($2, 'instructor', 'system'), ($3, 'admin', 'system')
     ON CONFLICT DO NOTHING`,
    [INSTRUCTOR_ASSIGNED, INSTRUCTOR_UNASSIGNED, ADMIN],
  );
  pass('fixtures: cohort assignment and roles');

  const aCount = await asUser(A, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM enrollments',
    );
    return result.rows[0]?.count;
  });
  assert.equal(aCount, 1);
  pass('A sees exactly their own enrollment');

  const bVisibleToA = await asUser(A, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM enrollments WHERE student_id = $1',
      [B],
    );
    return result.rows[0]?.count;
  });
  assert.equal(bVisibleToA, 0);
  pass('A cannot see B');

  const aEvidence = await asUser(A, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM evidence',
    );
    return result.rows[0]?.count;
  });
  assert.ok((aEvidence ?? 0) > 0);
  pass(`A sees their own evidence (${aEvidence})`);

  const newCohort = newId('coh');
  await pool.query(
    `INSERT INTO cohorts (id, course_id, content_version_id, modality, capacity, starts_at, ends_at)
     VALUES ($1, $2, $3, 'self_paced', 10, now() - interval '1 day', now() + interval '1 day')`,
    [newCohort, COURSE, VERSION],
  );

  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          `INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
           VALUES ($1, $2, $3, $4, 'Active')`,
          [newId('enr'), B, newCohort, VERSION],
        ),
      ),
    /row-level security|violates/,
  );
  pass('A cannot insert an enrollment for B');

  const selfInsert = await asUser(A, async (client) => {
    const result = await client.query(
      `INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
       VALUES ($1, $2, $3, $4, 'Active')`,
      [newId('enr'), A, newCohort, VERSION],
    );
    return result.rowCount;
  });
  assert.equal(selfInsert, 1);
  pass('A can insert their own enrollment');

  const bEnrollment = newId('enr');
  await pool.query(
    `INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
     VALUES ($1, $2, $3, $4, 'Active')`,
    [bEnrollment, B, newCohort, VERSION],
  );
  const bUpdated = await asUser(A, (client) =>
    client.query(
      "UPDATE enrollments SET state = 'AwaitingCertification' WHERE id = $1",
      [bEnrollment],
    ),
  );
  assert.equal(bUpdated.rowCount, 0);
  pass('A cannot update B enrollment');

  const mission = await pool.query<{ id: string }>(
    'SELECT id FROM missions_projection WHERE content_version_id = $1 LIMIT 1',
    [VERSION],
  );
  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          `INSERT INTO evidence
             (id, enrollment_id, content_version_id, mission_id, version, commit_ref,
              artifact, summary, confidence)
           VALUES ($1, $2, $3, $4, 1, 'abc1234', 'docs/SPEC.md',
                   'Cross-tenant evidence attempt with enough characters.', 2)`,
          [newId('evd'), bEnrollment, VERSION, mission.rows[0]?.id],
        ),
      ),
    /row-level security|violates/,
  );
  pass('A cannot insert evidence for B enrollment');

  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          "UPDATE enrollments SET state = 'Completed' WHERE student_id = $1",
          [A],
        ),
      ),
    /certificate/,
  );
  pass('A cannot complete an enrollment without a certificate');

  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          'UPDATE enrollments SET student_id = $1 WHERE student_id = $2',
          [B, A],
        ),
      ),
    /permission denied/,
  );
  pass('A cannot rewrite enrollment identity');

  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          "UPDATE enrollments SET state = 'AwaitingCertification' WHERE student_id = $1",
          [A],
        ),
      ),
    /awaiting certification|mandatory gate/,
  );
  pass('A cannot self-declare AwaitingCertification without gates');

  await pool.query(
    "UPDATE enrollments SET state = 'Cancelled' WHERE id = (SELECT id FROM enrollments WHERE student_id = $1 ORDER BY id LIMIT 1)",
    [A],
  );
  await expectError(
    () =>
      asUser(A, (client) =>
        client.query(
          "UPDATE enrollments SET state = 'AwaitingCertification' WHERE id = (SELECT id FROM enrollments WHERE student_id = $1 ORDER BY id LIMIT 1)",
          [A],
        ),
      ),
    /terminal/,
  );
  pass('A cannot resurrect a cancelled enrollment');

  await expectError(
    () =>
      asUser(A, async (client) => {
        const id = newId('enr');
        await client.query(
          `INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state)
           VALUES ($1, $2, $3, $4, 'Active')`,
          [id, A, newCohort, VERSION],
        );
        const first = await client.query(
          "UPDATE enrollments SET state = 'Expired' WHERE id = $1",
          [id],
        );
        assert.equal(first.rowCount, 1);
        await client.query(
          "UPDATE enrollments SET state = 'Cancelled' WHERE id = $1",
          [id],
        );
      }),
    /terminal/,
  );
  pass('Expired is reachable and terminal');

  const assignedSeesA = await asUser(INSTRUCTOR_ASSIGNED, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM enrollments WHERE student_id = $1',
      [A],
    );
    return result.rows[0]?.count;
  });
  assert.equal(assignedSeesA, 1);
  pass('assigned instructor sees A');
  await pool.query(
    "UPDATE user_roles SET revoked_at = now() WHERE user_id = $1 AND role = 'instructor' AND revoked_at IS NULL",
    [INSTRUCTOR_ASSIGNED],
  );
  const revoked = await asUser(
    INSTRUCTOR_ASSIGNED,
    async (client) =>
      (
        await client.query('SELECT 1 FROM enrollments WHERE student_id = $1', [
          A,
        ])
      ).rowCount,
  );
  assert.equal(revoked, 0);
  pass('assignment alone does not survive instructor role revocation');

  const unassignedSeesA = await asUser(
    INSTRUCTOR_UNASSIGNED,
    async (client) => {
      const result = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM enrollments WHERE student_id = $1',
        [A],
      );
      return result.rows[0]?.count;
    },
  );
  assert.equal(unassignedSeesA, 0);
  pass('unassigned instructor cannot see A');

  const adminSeesA = await asUser(ADMIN, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM enrollments WHERE student_id = $1',
      [A],
    );
    return result.rows[0]?.count;
  });
  assert.equal(adminSeesA, 1);
  pass('admin sees A');

  const noContext = await asUser(null, async (client) => {
    const result = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM enrollments',
    );
    return result.rows[0]?.count;
  });
  assert.equal(noContext, 0);
  pass('no context fails closed (0 rows)');

  console.log('ALL RLS CHECKS PASSED');
} finally {
  await pool.end();
}
