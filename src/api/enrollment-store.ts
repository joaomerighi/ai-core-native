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

export interface EvidenceRecord {
  id: string;
  enrollmentId: string;
  missionId: string;
  version: number;
  submittedAt: string;
}

export interface AssessmentRecord {
  id: string;
  evidenceId: string;
  enrollmentId: string;
  missionId: string;
  verdict: 'Approved' | 'Rejected';
  assessorType: 'human' | 'automated' | 'ai_advisory';
  createdAt: string;
}

export interface GateResultRecord {
  enrollmentId: string;
  missionId: string;
  state: 'Approved' | 'Failed';
  verifiedAt: string;
}

export interface CertificateRecord {
  id: string;
  enrollmentId: string;
  contentVersionId: string;
  verificationHash: string;
  issuedAt: string;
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
  listCohortEnrollments(
    cohortId: string,
    limit: number,
  ): Promise<EnrollmentRecord[]>;
  readProgress(enrollmentId: string): Promise<ProgressSnapshot>;
  findOrProvisionUser(input: {
    provider: string;
    subject: string;
    email: string | null;
  }): Promise<ProvisionedUser>;
  getRoles(userId: UserId): Promise<Role[]>;
  isCohortInstructor(cohortId: string, userId: UserId): Promise<boolean>;
  recordEnrollmentActivated(enrollment: EnrollmentRecord): Promise<void>;
  publishPendingEvents(limit: number): Promise<string[]>;

  lockEnrollment(enrollmentId: string): Promise<EnrollmentRecord | null>;
  findMission(
    contentVersionId: string,
    missionId: string,
  ): Promise<{ id: string; mandatory: boolean } | null>;
  insertEvidence(input: {
    id: string;
    enrollmentId: string;
    contentVersionId: string;
    missionId: string;
    commit: string;
    artifact: string;
    summary: string;
    confidence: number;
  }): Promise<EvidenceRecord>;
  findEvidence(evidenceId: string): Promise<EvidenceRecord | null>;
  insertAssessment(input: {
    id: string;
    evidenceId: string;
    enrollmentId: string;
    contentVersionId: string;
    missionId: string;
    verdict: 'Approved' | 'Rejected';
    assessorType: 'human' | 'automated';
    assessorId: string | null;
    rubricVersion: string;
    rationale: string;
  }): Promise<AssessmentRecord>;
  findAssessment(assessmentId: string): Promise<AssessmentRecord | null>;
  insertGateResult(input: {
    enrollmentId: string;
    contentVersionId: string;
    missionId: string;
    evidenceId: string;
    assessmentId: string;
    verifiedBy: 'human' | 'automated';
    actorId: string | null;
  }): Promise<GateResultRecord>;
  findGateResult(
    enrollmentId: string,
    missionId: string,
  ): Promise<GateResultRecord | null>;
  insertCertificate(input: {
    id: string;
    enrollmentId: string;
    contentVersionId: string;
    verificationHash: string;
    issuedAt: string;
  }): Promise<CertificateRecord>;
  findCertificate(enrollmentId: string): Promise<CertificateRecord | null>;
  markEnrollmentCompleted(enrollmentId: string): Promise<boolean>;
  recordEvent(input: {
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    aggregateVersion: number;
    data: Record<string, unknown>;
    actorType?: 'user' | 'system';
    actorId?: string | null;
  }): Promise<void>;
}

export interface EnrollmentStore {
  provisionClerk?(
    subject: string,
    email: string | null,
  ): Promise<ProvisionedUser>;
  withTransaction<T>(fn: (tx: EnrollmentTx) => Promise<T>): Promise<T>;
}
