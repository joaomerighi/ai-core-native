import type { EnrollmentState, UserId } from '../contracts/enrollment';
import type { Role } from '../contracts/roles';

export interface EnrollmentRecord {
  id: string;
  studentId: UserId;
  cohortId: string;
  contentVersionId: string;
  state: EnrollmentState;
  startedAt: string;
}

export interface CohortRecord {
  id: string;
  courseId: string;
  contentVersionId: string;
  capacity: number;
  endsAt: string;
  status: 'draft' | 'active' | 'ended' | 'archived';
}

export interface MissionProgressRecord {
  missionId: string;
  code: string;
  title: string;
  tier: 1 | 2 | 3;
  gateState:
    | 'Locked'
    | 'Available'
    | 'UnderVerification'
    | 'Approved'
    | 'Failed';
}

export interface ProgressSnapshot {
  mandatoryGates: number;
  approvedGates: number;
  byTier: Array<{ tier: 1 | 2 | 3; approved: number; total: number }>;
  missions: MissionProgressRecord[];
  updatedAt: string;
}

export type IdempotencyClaim =
  | { kind: 'claimed' }
  | { kind: 'replay'; status: number; body: unknown }
  | { kind: 'in_progress' }
  | { kind: 'reused' };

export interface ProvisionedUser {
  userId: UserId;
  created: boolean;
}

export interface EnrollmentTx {
  claimIdempotency(
    key: string,
    studentId: UserId,
    requestHash: string,
  ): Promise<IdempotencyClaim>;
  completeIdempotency(
    key: string,
    studentId: UserId,
    status: number,
    body: unknown,
  ): Promise<void>;
  hasAccess(studentId: UserId, courseId: string): Promise<boolean>;
  lockCohort(cohortId: string): Promise<CohortRecord | null>;
  countActiveEnrollments(cohortId: string): Promise<number>;
  findActiveEnrollment(
    studentId: UserId,
    cohortId: string,
  ): Promise<EnrollmentRecord | null>;
  insertEnrollment(input: {
    id: string;
    studentId: UserId;
    cohortId: string;
    contentVersionId: string;
    startedAt: string;
  }): Promise<EnrollmentRecord>;
  findEnrollment(
    enrollmentId: string,
    studentId: UserId | null,
  ): Promise<EnrollmentRecord | null>;
  readProgress(enrollmentId: string): Promise<ProgressSnapshot>;
  findOrProvisionUser(input: {
    provider: string;
    subject: string;
    email: string | null;
  }): Promise<ProvisionedUser>;
  getRoles(userId: UserId): Promise<Role[]>;
  recordEnrollmentActivated(enrollment: EnrollmentRecord): Promise<void>;
  publishPendingEvents(limit: number): Promise<string[]>;
}

export interface EnrollmentStore {
  withTransaction<T>(fn: (tx: EnrollmentTx) => Promise<T>): Promise<T>;
}
