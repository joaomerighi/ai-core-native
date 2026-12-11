import type { Pool, PoolClient } from 'pg';
import type { EnrollmentState, UserId } from '../contracts/enrollment';
import type { Role } from '../contracts/roles';
import type {
  CohortRecord,
  EnrollmentRecord,
  EnrollmentStore,
  EnrollmentTx,
  MissionProgressRecord,
  ProgressSnapshot,
} from './enrollment-store';
import { newId } from './ids';

interface EnrollmentRow {
  id: string;
  student_id: string;
  cohort_id: string;
  content_version_id: string;
  state: EnrollmentState;
  started_at: Date;
}

interface CohortRow {
  id: string;
  course_id: string;
  content_version_id: string;
  capacity: number;
  ends_at: Date;
  status: CohortRecord['status'];
}

const SELECT_ENROLLMENT =
  'id, student_id, cohort_id, content_version_id, state, started_at, updated_at';

const toEnrollment = (row: EnrollmentRow): EnrollmentRecord => ({
  id: row.id,
  studentId: row.student_id as UserId,
  cohortId: row.cohort_id,
  contentVersionId: row.content_version_id,
  state: row.state,
  startedAt: row.started_at.toISOString(),
});

export class PostgresStore implements EnrollmentStore {
  constructor(private readonly pool: Pool) {}

  async withTransaction<T>(fn: (tx: EnrollmentTx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(this.tx(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private tx(client: PoolClient): EnrollmentTx {
    return {
      claimIdempotency: async (key, studentId, requestHash) => {
        const inserted = await client.query(
          `INSERT INTO idempotency_keys (key, student_id, request_hash, state, expires_at)
           VALUES ($1, $2, $3, 'in_progress', now() + interval '7 days')
           ON CONFLICT (key, student_id) DO NOTHING
           RETURNING key`,
          [key, studentId, requestHash],
        );

        if ((inserted.rowCount ?? 0) > 0) return { kind: 'claimed' };

        // An expired key may be reclaimed instead of replaying forever.
        const renewed = await client.query(
          `UPDATE idempotency_keys
              SET state = 'in_progress', request_hash = $3, response_status = NULL,
                  response_body = NULL, created_at = now(),
                  expires_at = now() + interval '7 days'
            WHERE key = $1 AND student_id = $2 AND expires_at <= now()
            RETURNING key`,
          [key, studentId, requestHash],
        );
        if ((renewed.rowCount ?? 0) > 0) return { kind: 'claimed' };

        const existing = await client.query<{
          request_hash: string;
          state: 'in_progress' | 'succeeded';
          response_status: number | null;
          response_body: unknown;
        }>(
          `SELECT request_hash, state, response_status, response_body
             FROM idempotency_keys WHERE key = $1 AND student_id = $2`,
          [key, studentId],
        );
        const row = existing.rows[0];
        if (!row) throw new Error('Idempotency record disappeared');
        if (row.request_hash !== requestHash) return { kind: 'reused' };
        if (row.state === 'in_progress') return { kind: 'in_progress' };
        return {
          kind: 'replay',
          status: row.response_status ?? 200,
          body: row.response_body,
        };
      },

      completeIdempotency: async (key, studentId, status, body) => {
        await client.query(
          `UPDATE idempotency_keys
              SET state = 'succeeded', response_status = $3, response_body = $4::jsonb
            WHERE key = $1 AND student_id = $2`,
          [key, studentId, status, JSON.stringify(body)],
        );
      },

      hasAccess: async (studentId, courseId) => {
        const result = await client.query(
          `SELECT 1 FROM access_projection
            WHERE user_id = $1 AND course_id = $2 AND state = 'granted'`,
          [studentId, courseId],
        );
        return (result.rowCount ?? 0) > 0;
      },

      findOrProvisionUser: async ({ provider, subject, email }) => {
        // Serialize first-login provisioning for the same external identity.
        await client.query(
          'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
          [provider, subject],
        );

        const existing = await client.query<{ user_id: string }>(
          'SELECT user_id FROM user_identities WHERE provider = $1 AND subject = $2',
          [provider, subject],
        );
        const found = existing.rows[0];
        if (found) return { userId: found.user_id as UserId, created: false };

        const userId = newId('usr') as UserId;
        await client.query('SAVEPOINT user_insert');
        try {
          await client.query('INSERT INTO users (id, email) VALUES ($1, $2)', [
            userId,
            email,
          ]);
        } catch (error) {
          await client.query('ROLLBACK TO SAVEPOINT user_insert');
          if ((error as { code?: string }).code !== '23505') throw error;
          // Another identity already owns this email; the IdP stays authoritative.
          await client.query(
            'INSERT INTO users (id, email) VALUES ($1, NULL)',
            [userId],
          );
        }
        await client.query('INSERT INTO students (id) VALUES ($1)', [userId]);
        await client.query(
          'INSERT INTO user_identities (provider, subject, user_id, email) VALUES ($1, $2, $3, $4)',
          [provider, subject, userId, email],
        );
        return { userId, created: true };
      },

      getRoles: async (userId) => {
        const result = await client.query<{ role: Role }>(
          `SELECT role FROM user_roles
            WHERE user_id = $1 AND revoked_at IS NULL
            ORDER BY granted_at DESC`,
          [userId],
        );
        return result.rows.map((row) => row.role);
      },

      publishPendingEvents: async (limit) => {
        const result = await client.query<{ event_id: string }>(
          `WITH pending AS (
             SELECT id FROM outbox
              WHERE published_at IS NULL
                AND dead_lettered_at IS NULL
                AND next_attempt_at <= now()
              ORDER BY next_attempt_at
              LIMIT $1
              FOR UPDATE SKIP LOCKED
           )
           UPDATE outbox o
              SET published_at = now(), attempts = o.attempts + 1
             FROM pending
            WHERE o.id = pending.id
            RETURNING o.event_id`,
          [limit],
        );
        return result.rows.map((row) => row.event_id);
      },

      recordEnrollmentActivated: async (enrollment) => {
        const eventId = newId('evt');
        await client.query(
          `INSERT INTO outbox (event_id, event_version, aggregate_type, aggregate_id,
                               event_type, aggregate_version, payload)
           VALUES ($1, 1, 'Enrollment', $2, 'EnrollmentActivated', 1, $3::jsonb)`,
          [
            eventId,
            enrollment.id,
            JSON.stringify({
              enrollmentId: enrollment.id,
              studentId: enrollment.studentId,
              cohortId: enrollment.cohortId,
              contentVersionId: enrollment.contentVersionId,
            }),
          ],
        );
        await client.query(
          `INSERT INTO audit_log (actor_type, actor_id, action, resource_type, resource_id)
           VALUES ('user', $1, 'enrollment.created', 'Enrollment', $2)`,
          [enrollment.studentId, enrollment.id],
        );
      },

      lockCohort: async (cohortId) => {
        const result = await client.query<CohortRow>(
          `SELECT id, course_id, content_version_id, capacity, ends_at, status
             FROM cohorts WHERE id = $1 FOR UPDATE`,
          [cohortId],
        );
        const row = result.rows[0];
        if (!row) return null;
        return {
          id: row.id,
          courseId: row.course_id,
          contentVersionId: row.content_version_id,
          capacity: row.capacity,
          endsAt: row.ends_at.toISOString(),
          status: row.status,
        };
      },

      countActiveEnrollments: async (cohortId) => {
        const result = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM enrollments
            WHERE cohort_id = $1 AND state IN ('Active', 'AwaitingCertification')`,
          [cohortId],
        );
        return result.rows[0]?.count ?? 0;
      },

      findActiveEnrollment: async (studentId, cohortId) => {
        const result = await client.query<EnrollmentRow>(
          `SELECT ${SELECT_ENROLLMENT} FROM enrollments
            WHERE student_id = $1 AND cohort_id = $2
              AND state IN ('Active', 'AwaitingCertification')
            LIMIT 1`,
          [studentId, cohortId],
        );
        const row = result.rows[0];
        return row ? toEnrollment(row) : null;
      },

      insertEnrollment: async (input) => {
        const result = await client.query<EnrollmentRow>(
          `INSERT INTO enrollments (id, student_id, cohort_id, content_version_id, state, started_at)
           VALUES ($1, $2, $3, $4, 'Active', $5)
           RETURNING ${SELECT_ENROLLMENT}`,
          [
            input.id,
            input.studentId,
            input.cohortId,
            input.contentVersionId,
            input.startedAt,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Enrollment insert returned no row');
        return toEnrollment(row);
      },

      findEnrollment: async (enrollmentId, studentId) => {
        const result = await client.query<EnrollmentRow>(
          `SELECT ${SELECT_ENROLLMENT} FROM enrollments
            WHERE id = $1 AND ($2::text IS NULL OR student_id = $2::text)
            LIMIT 1`,
          [enrollmentId, studentId],
        );
        const row = result.rows[0];
        return row ? toEnrollment(row) : null;
      },

      readProgress: async (enrollmentId) => {
        const enrollment = await client.query<{
          content_version_id: string;
          updated_at: Date;
        }>(
          `SELECT e.content_version_id,
                  GREATEST(e.updated_at,
                           COALESCE((SELECT max(g.verified_at) FROM gate_results g
                                      WHERE g.enrollment_id = e.id), e.updated_at)) AS updated_at
             FROM enrollments e WHERE e.id = $1`,
          [enrollmentId],
        );
        const current = enrollment.rows[0];
        if (!current) throw new Error(`Enrollment not found: ${enrollmentId}`);

        const version = current.content_version_id;

        const byTier = await client.query<{
          tier: number;
          mandatory_total: number;
          mandatory_approved: number;
        }>(
          `SELECT m.tier,
                  count(*) FILTER (WHERE m.mandatory)::int AS mandatory_total,
                  count(g.id) FILTER (WHERE g.state = 'Approved' AND m.mandatory)::int
                    AS mandatory_approved
             FROM missions_projection m
             LEFT JOIN gate_results g
               ON g.mission_id = m.id
              AND g.content_version_id = m.content_version_id
              AND g.enrollment_id = $1
            WHERE m.content_version_id = $2
            GROUP BY m.tier
            ORDER BY m.tier`,
          [enrollmentId, version],
        );

        const missions = await client.query<{
          id: string;
          code: string;
          title: string;
          tier: number;
          gate_state: MissionProgressRecord['gateState'];
        }>(
          `SELECT m.id, m.code, m.title, m.tier,
                  CASE
                    WHEN g.state = 'Approved' THEN 'Approved'
                    WHEN g.state = 'Failed' THEN 'Failed'
                    WHEN g.id IS NULL THEN 'Available'
                    ELSE 'UnderVerification'
                  END AS gate_state
             FROM missions_projection m
             LEFT JOIN gate_results g
               ON g.mission_id = m.id
              AND g.content_version_id = m.content_version_id
              AND g.enrollment_id = $1
            WHERE m.content_version_id = $2
            ORDER BY m.sort_order`,
          [enrollmentId, version],
        );

        const tierRow = (tier: 1 | 2 | 3) =>
          byTier.rows.find((row) => row.tier === tier);
        const snapshotByTier = ([1, 2, 3] as const).map((tier) => ({
          tier,
          total: tierRow(tier)?.mandatory_total ?? 0,
          approved: tierRow(tier)?.mandatory_approved ?? 0,
        }));

        return {
          mandatoryGates: snapshotByTier.reduce(
            (sum, row) => sum + row.total,
            0,
          ),
          approvedGates: snapshotByTier.reduce(
            (sum, row) => sum + row.approved,
            0,
          ),
          byTier: snapshotByTier,
          missions: missions.rows.map((row) => ({
            missionId: row.id,
            code: row.code,
            title: row.title,
            tier: row.tier as 1 | 2 | 3,
            gateState: row.gate_state,
          })),
          updatedAt: current.updated_at.toISOString(),
        } satisfies ProgressSnapshot;
      },
    };
  }
}
