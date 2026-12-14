import type { UserId } from '../contracts/enrollment';
import type { Role } from '../contracts/roles';
import type {
  AssessmentRecord,
  CertificateRecord,
  CohortRecord,
  EnrollmentRecord,
  EnrollmentStore,
  EnrollmentTx,
  EvidenceRecord,
  GateResultRecord,
  ProgressSnapshot,
} from './enrollment-store';
import { newId } from './ids';

interface IdempotencyRecord {
  requestHash: string;
  status: number;
  body: unknown;
  expiresAt: number;
}

const EMPTY_PROGRESS: ProgressSnapshot = {
  mandatoryGates: 0,
  approvedGates: 0,
  byTier: [
    { tier: 1, approved: 0, total: 0 },
    { tier: 2, approved: 0, total: 0 },
    { tier: 3, approved: 0, total: 0 },
  ],
  missions: [],
  updatedAt: '1970-01-01T00:00:00.000Z',
};

/**
 * Test double for `EnrollmentStore`.
 * Not for production: it serializes transactions and keeps everything in memory.
 */
export class InMemoryStore implements EnrollmentStore {
  cohorts = new Map<string, CohortRecord>();
  access = new Set<string>();
  enrollments = new Map<string, EnrollmentRecord>();
  idempotency = new Map<string, IdempotencyRecord>();
  progress = new Map<string, ProgressSnapshot>();
  identities = new Map<string, UserId>();
  roles = new Map<string, Role[]>();
  cohortInstructors = new Set<string>();
  missions = new Map<string, Array<{ id: string; mandatory: boolean }>>();
  evidence = new Map<string, EvidenceRecord>();
  assessments = new Map<string, AssessmentRecord>();
  gateResults = new Map<string, GateResultRecord>();
  certificates = new Map<string, CertificateRecord>();
  events: Array<{
    eventId: string;
    eventType: string;
    aggregateId: string;
    published: boolean;
  }> = [];
  revokedAccess = new Set<string>();

  private key(key: string, studentId: UserId): string {
    return `${key}:${studentId}`;
  }

  async withTransaction<T>(fn: (tx: EnrollmentTx) => Promise<T>): Promise<T> {
    const snapshot = structuredClone({
      cohorts: this.cohorts,
      access: this.access,
      enrollments: this.enrollments,
      idempotency: this.idempotency,
      progress: this.progress,
      identities: this.identities,
      roles: this.roles,
      cohortInstructors: this.cohortInstructors,
      missions: this.missions,
      evidence: this.evidence,
      assessments: this.assessments,
      gateResults: this.gateResults,
      certificates: this.certificates,
      events: this.events,
      revokedAccess: this.revokedAccess,
    });
    try {
      return await fn(this.tx());
    } catch (error) {
      this.cohorts = snapshot.cohorts;
      this.access = snapshot.access;
      this.enrollments = snapshot.enrollments;
      this.idempotency = snapshot.idempotency;
      this.progress = snapshot.progress;
      this.identities = snapshot.identities;
      this.roles = snapshot.roles;
      this.cohortInstructors = snapshot.cohortInstructors;
      this.missions = snapshot.missions;
      this.evidence = snapshot.evidence;
      this.assessments = snapshot.assessments;
      this.gateResults = snapshot.gateResults;
      this.certificates = snapshot.certificates;
      this.events = snapshot.events;
      this.revokedAccess = snapshot.revokedAccess;
      throw error;
    }
  }

  private tx(): EnrollmentTx {
    return {
      claimIdempotency: async (key, studentId, requestHash) => {
        const id = this.key(key, studentId);
        const existing = this.idempotency.get(id);
        if (!existing || existing.expiresAt <= Date.now()) {
          this.idempotency.set(id, {
            requestHash,
            status: 0,
            body: null,
            expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
          });
          return { kind: 'claimed' };
        }
        if (existing.requestHash !== requestHash) return { kind: 'reused' };
        if (existing.status === 0) return { kind: 'in_progress' };
        return { kind: 'replay', status: existing.status, body: existing.body };
      },

      completeIdempotency: async (key, studentId, status, body) => {
        const id = this.key(key, studentId);
        const existing = this.idempotency.get(id);
        if (!existing)
          throw new Error(`Idempotency key was not claimed: ${id}`);
        this.idempotency.set(id, { ...existing, status, body });
      },

      hasAccess: async (studentId, courseId) => {
        const key = `${studentId}:${courseId}`;
        return this.access.has(key) && !this.revokedAccess.has(key);
      },

      lockCohort: async (cohortId) => this.cohorts.get(cohortId) ?? null,

      countActiveEnrollments: async (cohortId) =>
        [...this.enrollments.values()].filter(
          (enrollment) =>
            enrollment.cohortId === cohortId &&
            (enrollment.state === 'Active' ||
              enrollment.state === 'AwaitingCertification'),
        ).length,

      findActiveEnrollment: async (studentId, cohortId) =>
        [...this.enrollments.values()].find(
          (enrollment) =>
            enrollment.studentId === studentId &&
            enrollment.cohortId === cohortId &&
            (enrollment.state === 'Active' ||
              enrollment.state === 'AwaitingCertification'),
        ) ?? null,

      insertEnrollment: async (input) => {
        const record: EnrollmentRecord = {
          id: input.id,
          studentId: input.studentId,
          cohortId: input.cohortId,
          contentVersionId: input.contentVersionId,
          state: 'Active',
          startedAt: input.startedAt,
        };
        this.enrollments.set(record.id, record);
        return record;
      },

      findEnrollment: async (enrollmentId, studentId) => {
        const record = this.enrollments.get(enrollmentId) ?? null;
        if (!record) return null;
        if (studentId && record.studentId !== studentId) return null;
        return record;
      },

      listCohortEnrollments: async (cohortId, limit) =>
        [...this.enrollments.values()]
          .filter((record) => record.cohortId === cohortId)
          .sort(
            (left, right) =>
              right.startedAt.localeCompare(left.startedAt) ||
              right.id.localeCompare(left.id),
          )
          .slice(0, limit),

      readProgress: async (enrollmentId) =>
        structuredClone(this.progress.get(enrollmentId) ?? EMPTY_PROGRESS),

      findOrProvisionUser: async ({ provider, subject }) => {
        const id = `${provider}:${subject}`;
        const existing = this.identities.get(id);
        if (existing) return { userId: existing, created: false };
        const userId = newId('usr') as UserId;
        this.identities.set(id, userId);
        return { userId, created: true };
      },

      getRoles: async (userId) => this.roles.get(userId) ?? [],

      isCohortInstructor: async (cohortId, userId) =>
        this.cohortInstructors.has(`${cohortId}:${userId}`),

      recordEnrollmentActivated: async (enrollment) => {
        this.events.push({
          eventId: newId('evt'),
          eventType: 'EnrollmentActivated',
          aggregateId: enrollment.id,
          published: false,
        });
      },

      publishPendingEvents: async (limit) => {
        const pending = this.events
          .filter((event) => !event.published)
          .slice(0, limit);
        for (const event of pending) event.published = true;
        return pending.map((event) => event.eventId);
      },

      lockEnrollment: async (enrollmentId) =>
        this.enrollments.get(enrollmentId) ?? null,

      findMission: async (contentVersionId, missionId) =>
        (this.missions.get(contentVersionId) ?? []).find(
          (mission) => mission.id === missionId,
        ) ?? null,

      insertEvidence: async (input) => {
        const version =
          Math.max(
            0,
            ...[...this.evidence.values()]
              .filter(
                (row) =>
                  row.enrollmentId === input.enrollmentId &&
                  row.missionId === input.missionId,
              )
              .map((row) => row.version),
          ) + 1;
        const record: EvidenceRecord = {
          id: input.id,
          enrollmentId: input.enrollmentId,
          missionId: input.missionId,
          version,
          submittedAt: new Date().toISOString(),
        };
        this.evidence.set(record.id, record);
        return record;
      },

      findEvidence: async (evidenceId) => this.evidence.get(evidenceId) ?? null,

      insertAssessment: async (input) => {
        const alreadyFinal = [...this.assessments.values()].some(
          (row) =>
            row.evidenceId === input.evidenceId &&
            row.verdict === 'Approved' &&
            row.assessorType !== 'ai_advisory',
        );
        if (input.verdict === 'Approved' && alreadyFinal) {
          const error = new Error('duplicate final assessment') as Error & {
            code?: string;
          };
          error.code = '23505';
          throw error;
        }
        const record: AssessmentRecord = {
          id: input.id,
          evidenceId: input.evidenceId,
          enrollmentId: input.enrollmentId,
          missionId: input.missionId,
          verdict: input.verdict,
          assessorType: input.assessorType,
          createdAt: new Date().toISOString(),
        };
        this.assessments.set(record.id, record);
        return record;
      },

      findAssessment: async (assessmentId) =>
        this.assessments.get(assessmentId) ?? null,

      insertGateResult: async (input) => {
        const key = `${input.enrollmentId}:${input.missionId}`;
        if (this.gateResults.has(key)) {
          const error = new Error('duplicate gate result') as Error & {
            code?: string;
          };
          error.code = '23505';
          throw error;
        }
        const record: GateResultRecord = {
          enrollmentId: input.enrollmentId,
          missionId: input.missionId,
          state: 'Approved',
          verifiedAt: new Date().toISOString(),
        };
        this.gateResults.set(key, record);

        // Mirror the derived progress of the real store.
        const enrollment = this.enrollments.get(input.enrollmentId);
        const mission = enrollment
          ? (this.missions.get(enrollment.contentVersionId) ?? []).find(
              (candidate) => candidate.id === input.missionId,
            )
          : undefined;
        const snapshot = this.progress.get(input.enrollmentId);
        if (mission?.mandatory && snapshot) {
          this.progress.set(input.enrollmentId, {
            ...snapshot,
            approvedGates: snapshot.approvedGates + 1,
          });
        }
        return record;
      },

      findGateResult: async (enrollmentId, missionId) =>
        this.gateResults.get(`${enrollmentId}:${missionId}`) ?? null,

      insertCertificate: async (input) => {
        if (this.certificates.has(input.enrollmentId)) {
          const error = new Error('duplicate certificate') as Error & {
            code?: string;
          };
          error.code = '23505';
          throw error;
        }
        const record: CertificateRecord = {
          id: input.id,
          enrollmentId: input.enrollmentId,
          contentVersionId: input.contentVersionId,
          verificationHash: input.verificationHash,
          issuedAt: input.issuedAt,
        };
        this.certificates.set(record.enrollmentId, record);
        return record;
      },

      findCertificate: async (enrollmentId) =>
        this.certificates.get(enrollmentId) ?? null,

      markEnrollmentCompleted: async (enrollmentId) => {
        const enrollment = this.enrollments.get(enrollmentId);
        if (
          !enrollment ||
          (enrollment.state !== 'Active' &&
            enrollment.state !== 'AwaitingCertification')
        ) {
          return false;
        }
        this.enrollments.set(enrollmentId, {
          ...enrollment,
          state: 'Completed',
        });
        return true;
      },

      recordEvent: async (input) => {
        this.events.push({
          eventId: newId('evt'),
          eventType: input.eventType,
          aggregateId: input.aggregateId,
          published: false,
        });
      },
    };
  }
}
