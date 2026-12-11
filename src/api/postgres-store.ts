import type { Pool, PoolClient, QueryResultRow } from 'pg';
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
import { currentUserId } from './request-context';
import { remainingMs } from './timeout';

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

  async provisionClerk(subject: string, email: string | null) {
    return this.transaction(undefined, (tx) =>
      tx.findOrProvisionUser({ provider: 'clerk', subject, email }),
    );
  }

  /** Only a separate worker pool with outbox privileges can relay events. */
  async relay(limit: number) {
    return this.transaction(undefined, (tx) => tx.publishPendingEvents(limit));
  }

  async withTransaction<T>(fn: (tx: EnrollmentTx) => Promise<T>): Promise<T> {
    const userId = currentUserId();
    if (!userId) throw new Error('Missing transaction actor');
    return this.transaction(userId, fn);
  }

  private async transaction<T>(
    userId: UserId | undefined,
    fn: (tx: EnrollmentTx) => Promise<T>,
  ): Promise<T> {
    remainingMs();
    const client = await this.pool.connect();

    // A terminated backend emits 'error' on the checked-out client; without a
    // listener the process crashes. Mark it broken so it is destroyed, not reused.
    let broken = false;
    const onError = (error: Error) => {
      broken = true;
      // No message: Postgres errors can embed parameter values (PII).
      console.error(
        JSON.stringify({
          event: 'pg_client_error',
          code: (error as { code?: string }).code ?? 'UNKNOWN',
        }),
      );
    };
    client.on('error', onError);

    try {
      remainingMs();
      await client.query('BEGIN');
      const budget = remainingMs();
      if (budget !== undefined) {
        await client.query("SELECT set_config('statement_timeout', $1, true)", [
          String(budget),
        ]);
      }

      // Under a request context, run as the least-privilege role so RLS applies.
      if (userId) {
        await client.query('SET LOCAL ROLE app_runtime');
        await client.query("SELECT set_config('app.user_id', $1, true)", [
          userId,
        ]);
      }

      remainingMs();
      const result = await fn(this.tx(client));
      remainingMs();
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
        // The connection is gone; the original error is the useful one.
      }
      throw error;
    } finally {
      client.removeListener('error', onError);
      client.release(broken);
    }
  }

  private tx(connection: PoolClient): EnrollmentTx {
    const client = {
      async query<T extends QueryResultRow>(sql: string, params?: unknown[]) {
        const ms = remainingMs();
        if (ms !== undefined) {
          await connection.query(
            "SELECT set_config('statement_timeout', $1, true)",
            [String(ms)],
          );
          remainingMs();
        }
        return connection.query<T>(sql, params);
      },
    };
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
        if (provider !== 'clerk')
          throw new Error('Unsupported identity provider');
        const result = await client.query<{
          mapped_id: UserId;
          created: boolean;
        }>('SELECT * FROM public.api_clerk_identity($1, $2, $3)', [
          subject,
          email,
          newId('usr'),
        ]);
        const row = result.rows[0];
        if (!row) throw new Error('Missing identity mapping');
        return { userId: row.mapped_id, created: row.created };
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

      isCohortInstructor: async (cohortId, userId) => {
        const result = await client.query(
          'SELECT 1 FROM cohort_instructors WHERE cohort_id = $1 AND user_id = $2',
          [cohortId, userId],
        );
        return (result.rowCount ?? 0) > 0;
      },

      lockEnrollment: async (enrollmentId) => {
        const result = await client.query<EnrollmentRow>(
          `SELECT ${SELECT_ENROLLMENT} FROM enrollments WHERE id = $1 FOR UPDATE`,
          [enrollmentId],
        );
        const row = result.rows[0];
        return row ? toEnrollment(row) : null;
      },

      findMission: async (contentVersionId, missionId) => {
        const result = await client.query<{ id: string; mandatory: boolean }>(
          `SELECT id, mandatory FROM missions_projection
            WHERE content_version_id = $1 AND id = $2`,
          [contentVersionId, missionId],
        );
        return result.rows[0] ?? null;
      },

      insertEvidence: async (input) => {
        // The enrollment row is locked by the caller, so max+1 is race-free.
        const next = await client.query<{ version: number }>(
          `SELECT COALESCE(max(version), 0) + 1 AS version FROM evidence
            WHERE enrollment_id = $1 AND mission_id = $2`,
          [input.enrollmentId, input.missionId],
        );
        const version = next.rows[0]?.version ?? 1;

        const result = await client.query<{
          id: string;
          enrollment_id: string;
          mission_id: string;
          version: number;
          submitted_at: Date;
        }>(
          `INSERT INTO evidence
             (id, enrollment_id, content_version_id, mission_id, version,
              commit_ref, artifact, summary, confidence, state, submitted_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Submitted', now())
           RETURNING id, enrollment_id, mission_id, version, submitted_at`,
          [
            input.id,
            input.enrollmentId,
            input.contentVersionId,
            input.missionId,
            version,
            input.commit,
            input.artifact,
            input.summary,
            input.confidence,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Evidence insert returned no row');
        return {
          id: row.id,
          enrollmentId: row.enrollment_id,
          missionId: row.mission_id,
          version: row.version,
          submittedAt: row.submitted_at.toISOString(),
        };
      },

      findEvidence: async (evidenceId) => {
        const result = await client.query<{
          id: string;
          enrollment_id: string;
          mission_id: string;
          version: number;
          submitted_at: Date;
        }>(
          `SELECT id, enrollment_id, mission_id, version, submitted_at
             FROM evidence WHERE id = $1`,
          [evidenceId],
        );
        const row = result.rows[0];
        return row
          ? {
              id: row.id,
              enrollmentId: row.enrollment_id,
              missionId: row.mission_id,
              version: row.version,
              submittedAt: row.submitted_at.toISOString(),
            }
          : null;
      },

      insertAssessment: async (input) => {
        const result = await client.query<{
          id: string;
          evidence_id: string;
          verdict: 'Approved' | 'Rejected';
          assessor_type: 'human' | 'automated';
          created_at: Date;
        }>(
          `INSERT INTO assessments
             (id, evidence_id, enrollment_id, content_version_id, mission_id,
              verdict, assessor_type, assessor_id, rubric_version, rationale)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, evidence_id, verdict, assessor_type, created_at`,
          [
            input.id,
            input.evidenceId,
            input.enrollmentId,
            input.contentVersionId,
            input.missionId,
            input.verdict,
            input.assessorType,
            input.assessorId,
            input.rubricVersion,
            input.rationale,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Assessment insert returned no row');
        return {
          id: row.id,
          evidenceId: row.evidence_id,
          enrollmentId: input.enrollmentId,
          missionId: input.missionId,
          verdict: row.verdict,
          assessorType: row.assessor_type,
          createdAt: row.created_at.toISOString(),
        };
      },

      findAssessment: async (assessmentId) => {
        const result = await client.query<{
          id: string;
          evidence_id: string;
          enrollment_id: string;
          mission_id: string;
          verdict: 'Approved' | 'Rejected';
          assessor_type: 'human' | 'automated' | 'ai_advisory';
          created_at: Date;
        }>(
          `SELECT id, evidence_id, enrollment_id, mission_id, verdict, assessor_type, created_at
             FROM assessments WHERE id = $1`,
          [assessmentId],
        );
        const row = result.rows[0];
        return row
          ? {
              id: row.id,
              evidenceId: row.evidence_id,
              enrollmentId: row.enrollment_id,
              missionId: row.mission_id,
              verdict: row.verdict,
              assessorType: row.assessor_type,
              createdAt: row.created_at.toISOString(),
            }
          : null;
      },

      insertGateResult: async (input) => {
        const result = await client.query<{
          enrollment_id: string;
          mission_id: string;
          state: 'Approved' | 'Failed';
          verified_at: Date;
        }>(
          `INSERT INTO gate_results
             (enrollment_id, content_version_id, mission_id, evidence_id, assessment_id,
              state, verified_by, verified_by_actor_id)
           VALUES ($1, $2, $3, $4, $5, 'Approved', $6, $7)
           RETURNING enrollment_id, mission_id, state, verified_at`,
          [
            input.enrollmentId,
            input.contentVersionId,
            input.missionId,
            input.evidenceId,
            input.assessmentId,
            input.verifiedBy,
            input.actorId,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Gate result insert returned no row');
        return {
          enrollmentId: row.enrollment_id,
          missionId: row.mission_id,
          state: row.state,
          verifiedAt: row.verified_at.toISOString(),
        };
      },

      findGateResult: async (enrollmentId, missionId) => {
        const result = await client.query<{
          enrollment_id: string;
          mission_id: string;
          state: 'Approved' | 'Failed';
          verified_at: Date;
        }>(
          `SELECT enrollment_id, mission_id, state, verified_at
             FROM gate_results WHERE enrollment_id = $1 AND mission_id = $2`,
          [enrollmentId, missionId],
        );
        const row = result.rows[0];
        return row
          ? {
              enrollmentId: row.enrollment_id,
              missionId: row.mission_id,
              state: row.state,
              verifiedAt: row.verified_at.toISOString(),
            }
          : null;
      },

      insertCertificate: async (input) => {
        const result = await client.query<{
          id: string;
          enrollment_id: string;
          content_version_id: string;
          verification_hash: string;
          issued_at: Date;
        }>(
          `INSERT INTO certificates (id, enrollment_id, content_version_id, verification_hash, issued_at)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, enrollment_id, content_version_id, verification_hash, issued_at`,
          [
            input.id,
            input.enrollmentId,
            input.contentVersionId,
            input.verificationHash,
            input.issuedAt,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Certificate insert returned no row');
        return {
          id: row.id,
          enrollmentId: row.enrollment_id,
          contentVersionId: row.content_version_id,
          verificationHash: row.verification_hash,
          issuedAt: row.issued_at.toISOString(),
        };
      },

      findCertificate: async (enrollmentId) => {
        const result = await client.query<{
          id: string;
          enrollment_id: string;
          content_version_id: string;
          verification_hash: string;
          issued_at: Date;
        }>(
          `SELECT id, enrollment_id, content_version_id, verification_hash, issued_at
             FROM certificates WHERE enrollment_id = $1`,
          [enrollmentId],
        );
        const row = result.rows[0];
        return row
          ? {
              id: row.id,
              enrollmentId: row.enrollment_id,
              contentVersionId: row.content_version_id,
              verificationHash: row.verification_hash,
              issuedAt: row.issued_at.toISOString(),
            }
          : null;
      },

      markEnrollmentCompleted: async (enrollmentId) => {
        const result = await client.query(
          `UPDATE enrollments SET state = 'Completed', completed_at = now()
            WHERE id = $1 AND state IN ('Active', 'AwaitingCertification')`,
          [enrollmentId],
        );
        return (result.rowCount ?? 0) > 0;
      },

      recordEvent: async (input) => {
        await client.query(
          `INSERT INTO outbox
             (event_id, event_version, aggregate_type, aggregate_id, event_type,
              aggregate_version, payload)
           VALUES ($1, 1, $2, $3, $4, $5, $6::jsonb)`,
          [
            newId('evt'),
            input.aggregateType,
            input.aggregateId,
            input.eventType,
            input.aggregateVersion,
            JSON.stringify(input.data),
          ],
        );
        if (input.actorType) {
          await client.query(
            `INSERT INTO audit_log
               (actor_type, actor_id, action, resource_type, resource_id, metadata)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [
              input.actorType,
              input.actorId ?? null,
              input.eventType,
              input.aggregateType,
              input.aggregateId,
              JSON.stringify({ event: input.eventType }),
            ],
          );
        }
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
        // SECURITY DEFINER: the count must not be filtered by RLS.
        const result = await client.query<{ count: number }>(
          'SELECT cohort_active_count($1) AS count',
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
