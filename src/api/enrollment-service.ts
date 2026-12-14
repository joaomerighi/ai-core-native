import { createHash } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  EnrollmentResponse,
  type EnrollmentState,
  ProgressResponse,
  type UserId,
} from '../contracts/enrollment';
import {
  type ApproveGateRequest,
  ApproveGateResponse,
  type AssessEvidenceRequest,
  AssessEvidenceResponse,
  IssueCertificateResponse,
  type SubmitEvidenceRequest,
  SubmitEvidenceResponse,
} from '../contracts/mutations';
import type { Role } from '../contracts/roles';
import { progressPercent } from '../domain/progress';
import type { AuthUser } from './auth';
import type { EnrollmentStore, EnrollmentTx } from './enrollment-store';
import { ApiError } from './errors';
import { newId } from './ids';

const hash = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

export interface CreateEnrollmentInput {
  studentId: UserId;
  cohortId: string;
  idempotencyKey: string;
  requestHash: string;
}

export interface CreateEnrollmentResult {
  status: number;
  body: EnrollmentResponse;
}

export async function createEnrollment(
  store: EnrollmentStore,
  input: CreateEnrollmentInput,
): Promise<CreateEnrollmentResult> {
  return store.withTransaction(async (tx) => {
    const claim = await tx.claimIdempotency(
      input.idempotencyKey,
      input.studentId,
      input.requestHash,
    );

    if (claim.kind === 'replay') {
      // The contract: the first call is 201 Created, a replay is 200 OK.
      return {
        status: 200,
        body: EnrollmentResponse.parse(claim.body),
      };
    }
    if (claim.kind === 'reused') {
      throw new ApiError(
        'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY',
        'Idempotency-Key was reused with a different request body.',
      );
    }
    if (claim.kind === 'in_progress') {
      throw new ApiError(
        'IDEMPOTENCY_KEY_IN_PROGRESS',
        'A request with this Idempotency-Key is still being processed.',
      );
    }

    const cohort = await tx.lockCohort(input.cohortId);
    if (!cohort) throw new ApiError('COHORT_NOT_FOUND', 'Cohort not found.');
    if (cohort.status !== 'active' || Date.parse(cohort.endsAt) <= Date.now()) {
      throw new ApiError('COHORT_ENDED', 'Cohort has already ended.');
    }
    if (!(await tx.hasAccess(input.studentId, cohort.courseId))) {
      throw new ApiError(
        'ACCESS_NOT_GRANTED',
        "No granted access for this cohort's course.",
      );
    }

    const existing = await tx.findActiveEnrollment(input.studentId, cohort.id);
    if (existing) {
      throw new ApiError(
        'ENROLLMENT_ALREADY_ACTIVE',
        'Student already has an active enrollment in this cohort.',
        { enrollmentId: existing.id },
      );
    }

    if ((await tx.countActiveEnrollments(cohort.id)) >= cohort.capacity) {
      throw new ApiError('COHORT_FULL', 'Cohort has no available seats.');
    }

    const row = await tx.insertEnrollment({
      id: newId('enr'),
      studentId: input.studentId,
      cohortId: cohort.id,
      contentVersionId: cohort.contentVersionId,
      startedAt: new Date().toISOString(),
    });

    await tx.recordEnrollmentActivated(row);

    const body = EnrollmentResponse.parse({
      id: row.id,
      studentId: row.studentId,
      cohortId: row.cohortId,
      contentVersionId: row.contentVersionId,
      state: row.state,
      startedAt: row.startedAt,
    });

    await tx.completeIdempotency(
      input.idempotencyKey,
      input.studentId,
      201,
      body,
    );
    return { status: 201, body };
  });
}

export interface ReadProgressInput {
  enrollmentId: string;
  user: AuthUser;
}

export interface ReadProgressResult {
  status: number;
  body: ProgressResponse;
  etag: string;
}

export async function readProgress(
  store: EnrollmentStore,
  input: ReadProgressInput,
): Promise<ReadProgressResult> {
  return store.withTransaction(async (tx) => {
    // The database enforces owner or staff scope; the explicit check keeps the
    // in-memory double honest.
    const staff =
      input.user.role === 'instructor' || input.user.role === 'admin';
    const enrollment = await tx.findEnrollment(
      input.enrollmentId,
      staff ? null : input.user.userId,
    );
    if (!enrollment)
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    const isOwner = enrollment.studentId === input.user.userId;
    if (
      !isOwner &&
      staff &&
      input.user.role !== 'admin' &&
      !(await tx.isCohortInstructor(enrollment.cohortId, input.user.userId))
    ) {
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    }

    const snapshot = await tx.readProgress(enrollment.id);
    const body = ProgressResponse.parse({
      enrollmentId: enrollment.id,
      state: enrollment.state,
      contentVersionId: enrollment.contentVersionId,
      progress: {
        mandatoryGates: snapshot.mandatoryGates,
        approvedGates: snapshot.approvedGates,
        percent: progressPercent(
          snapshot.approvedGates,
          snapshot.mandatoryGates,
        ),
        byTier: snapshot.byTier,
        missions: snapshot.missions,
      },
      updatedAt: snapshot.updatedAt,
    });

    return {
      status: 200,
      body,
      etag: `"${hash(JSON.stringify(body)).slice(0, 16)}"`,
    };
  });
}

// ---------------------------------------------------------------------------
// A6 mutations
// ---------------------------------------------------------------------------

async function claimOrReplay<T>(
  tx: EnrollmentTx,
  key: string,
  studentId: UserId,
  requestHash: string,
  schema: ZodType<T>,
): Promise<{ status: number; body: T } | null> {
  const claim = await tx.claimIdempotency(key, studentId, requestHash);
  if (claim.kind === 'replay')
    return { status: 200, body: schema.parse(claim.body) };
  if (claim.kind === 'reused') {
    throw new ApiError(
      'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY',
      'Idempotency-Key was reused with a different request body.',
    );
  }
  if (claim.kind === 'in_progress') {
    throw new ApiError(
      'IDEMPOTENCY_KEY_IN_PROGRESS',
      'A request with this Idempotency-Key is still being processed.',
    );
  }
  return null;
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === '23505';

const isActiveEnrollment = (state: EnrollmentState): boolean =>
  state === 'Active' || state === 'AwaitingCertification';

/** Staff may act only on assigned cohorts, and never on their own enrollment. */
async function assertStaffCanAct(
  tx: EnrollmentTx,
  enrollment: { studentId: string; cohortId: string },
  staffId: UserId,
  role: Role,
): Promise<void> {
  if (enrollment.studentId === staffId) {
    throw new ApiError(
      'ACCESS_NOT_GRANTED',
      'You cannot act on your own enrollment.',
    );
  }
  if (role === 'admin') return;
  if (!(await tx.isCohortInstructor(enrollment.cohortId, staffId))) {
    throw new ApiError(
      'ACCESS_NOT_GRANTED',
      'You are not assigned to this cohort.',
    );
  }
}

/**
 * Issues the certificate when every mandatory gate is approved.
 * The enrollment row is already locked by the caller.
 */
async function ensureCertificate(
  tx: EnrollmentTx,
  enrollment: { id: string; contentVersionId: string },
): Promise<string | null> {
  const snapshot = await tx.readProgress(enrollment.id);
  if (
    snapshot.mandatoryGates === 0 ||
    snapshot.approvedGates !== snapshot.mandatoryGates
  ) {
    return null;
  }

  const existing = await tx.findCertificate(enrollment.id);
  if (existing) return existing.id;

  const issuedAt = new Date().toISOString();
  const certificate = await tx.insertCertificate({
    id: newId('crt'),
    enrollmentId: enrollment.id,
    contentVersionId: enrollment.contentVersionId,
    verificationHash: hash(
      `${enrollment.id}:${enrollment.contentVersionId}:${issuedAt}`,
    ),
    issuedAt,
  });

  const completed = await tx.markEnrollmentCompleted(enrollment.id);
  if (!completed) {
    throw new ApiError('ENROLLMENT_NOT_ACTIVE', 'Enrollment is not active.');
  }

  await tx.recordEvent({
    eventType: 'CertificateIssued',
    aggregateType: 'Certificate',
    aggregateId: certificate.id,
    aggregateVersion: 1,
    data: {
      certificateId: certificate.id,
      enrollmentId: enrollment.id,
      contentVersionId: enrollment.contentVersionId,
    },
    actorType: 'system',
    actorId: 'system',
  });

  return certificate.id;
}

export interface SubmitEvidenceInput {
  studentId: UserId;
  request: SubmitEvidenceRequest;
  idempotencyKey: string;
  requestHash: string;
}

export async function submitEvidence(
  store: EnrollmentStore,
  input: SubmitEvidenceInput,
) {
  return store.withTransaction(async (tx) => {
    const enrollment = await tx.lockEnrollment(input.request.enrollmentId);
    if (!enrollment || enrollment.studentId !== input.studentId) {
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    }
    const replay = await claimOrReplay(
      tx,
      input.idempotencyKey,
      input.studentId,
      input.requestHash,
      SubmitEvidenceResponse,
    );
    if (replay) return replay;

    if (!isActiveEnrollment(enrollment.state)) {
      throw new ApiError('ENROLLMENT_NOT_ACTIVE', 'Enrollment is not active.');
    }

    const mission = await tx.findMission(
      enrollment.contentVersionId,
      input.request.missionId,
    );
    if (!mission) {
      throw new ApiError(
        'MISSION_NOT_IN_VERSION',
        'Mission is not in the enrollment version.',
      );
    }

    const evidence = await tx.insertEvidence({
      id: newId('evd'),
      enrollmentId: enrollment.id,
      contentVersionId: enrollment.contentVersionId,
      missionId: mission.id,
      commit: input.request.commit,
      artifact: input.request.artifact,
      summary: input.request.summary,
      confidence: input.request.confidence,
    });

    const body = SubmitEvidenceResponse.parse({
      id: evidence.id,
      enrollmentId: evidence.enrollmentId,
      missionId: evidence.missionId,
      version: evidence.version,
      submittedAt: evidence.submittedAt,
    });

    await tx.recordEvent({
      eventType: 'EvidenceSubmitted',
      aggregateType: 'Evidence',
      aggregateId: evidence.id,
      aggregateVersion: evidence.version,
      data: {
        evidenceId: evidence.id,
        enrollmentId: evidence.enrollmentId,
        missionId: evidence.missionId,
        version: evidence.version,
      },
      actorType: 'user',
      actorId: input.studentId,
    });
    await tx.completeIdempotency(
      input.idempotencyKey,
      input.studentId,
      201,
      body,
    );
    return { status: 201, body };
  });
}

export interface AssessEvidenceInput {
  staffId: UserId;
  staffRole: Role;
  evidenceId: string;
  request: AssessEvidenceRequest;
  idempotencyKey: string;
  requestHash: string;
}

export async function assessEvidence(
  store: EnrollmentStore,
  input: AssessEvidenceInput,
) {
  return store.withTransaction(async (tx) => {
    const evidence = await tx.findEvidence(input.evidenceId);
    if (!evidence)
      throw new ApiError('EVIDENCE_NOT_FOUND', 'Evidence not found.');
    const enrollment = await tx.findEnrollment(evidence.enrollmentId, null);
    if (!enrollment)
      throw new ApiError('EVIDENCE_NOT_FOUND', 'Evidence not found.');
    await assertStaffCanAct(tx, enrollment, input.staffId, input.staffRole);

    const replay = await claimOrReplay(
      tx,
      input.idempotencyKey,
      input.staffId,
      input.requestHash,
      AssessEvidenceResponse,
    );
    if (replay) return replay;

    let assessment: Awaited<ReturnType<EnrollmentTx['insertAssessment']>>;
    try {
      assessment = await tx.insertAssessment({
        id: newId('asm'),
        evidenceId: evidence.id,
        enrollmentId: enrollment.id,
        contentVersionId: enrollment.contentVersionId,
        missionId: evidence.missionId,
        verdict: input.request.verdict,
        assessorType: input.request.assessorType,
        assessorId: input.staffId,
        rubricVersion: input.request.rubricVersion,
        rationale: input.request.rationale,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          'EVIDENCE_ALREADY_ASSESSED',
          'Evidence already has a final approved assessment.',
        );
      }
      throw error;
    }

    const body = AssessEvidenceResponse.parse({
      id: assessment.id,
      evidenceId: assessment.evidenceId,
      verdict: assessment.verdict,
      assessorType: assessment.assessorType,
      createdAt: assessment.createdAt,
    });
    await tx.completeIdempotency(
      input.idempotencyKey,
      input.staffId,
      201,
      body,
    );
    return { status: 201, body };
  });
}

export interface ApproveGateInput {
  staffId: UserId;
  staffRole: Role;
  enrollmentId: string;
  missionId: string;
  request: ApproveGateRequest;
  idempotencyKey: string;
  requestHash: string;
}

export async function approveGate(
  store: EnrollmentStore,
  input: ApproveGateInput,
) {
  return store.withTransaction(async (tx) => {
    const enrollment = await tx.lockEnrollment(input.enrollmentId);
    if (!enrollment)
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    await assertStaffCanAct(tx, enrollment, input.staffId, input.staffRole);

    const replay = await claimOrReplay(
      tx,
      input.idempotencyKey,
      input.staffId,
      input.requestHash,
      ApproveGateResponse,
    );
    if (replay) return replay;

    if (!isActiveEnrollment(enrollment.state)) {
      throw new ApiError('ENROLLMENT_NOT_ACTIVE', 'Enrollment is not active.');
    }

    const assessment = await tx.findAssessment(input.request.assessmentId);
    if (
      !assessment ||
      assessment.enrollmentId !== input.enrollmentId ||
      assessment.missionId !== input.missionId
    ) {
      throw new ApiError(
        'ASSESSMENT_NOT_FOUND',
        'Assessment not found for this gate.',
      );
    }
    if (
      assessment.verdict !== 'Approved' ||
      assessment.assessorType === 'ai_advisory'
    ) {
      throw new ApiError(
        'ASSESSMENT_NOT_APPROVED',
        'The assessment is not a final approval.',
      );
    }
    if (await tx.findGateResult(input.enrollmentId, input.missionId)) {
      throw new ApiError(
        'GATE_ALREADY_APPROVED',
        'This gate already has a result.',
      );
    }

    const verifiedBy =
      assessment.assessorType === 'human' ? 'human' : 'automated';
    const gate = await tx.insertGateResult({
      enrollmentId: input.enrollmentId,
      contentVersionId: enrollment.contentVersionId,
      missionId: input.missionId,
      evidenceId: assessment.evidenceId,
      assessmentId: assessment.id,
      verifiedBy,
      actorId: verifiedBy === 'human' ? input.staffId : null,
    });

    await tx.recordEvent({
      eventType: 'GateApproved',
      aggregateType: 'Gate',
      aggregateId: `${input.enrollmentId}:${input.missionId}`,
      aggregateVersion: 1,
      data: {
        enrollmentId: input.enrollmentId,
        missionId: input.missionId,
        evidenceId: assessment.evidenceId,
        verifiedBy,
      },
      actorType: 'user',
      actorId: input.staffId,
    });

    const certificateId = await ensureCertificate(tx, enrollment);

    const body = ApproveGateResponse.parse({
      enrollmentId: gate.enrollmentId,
      missionId: gate.missionId,
      state: gate.state,
      verifiedAt: gate.verifiedAt,
      certificateId,
    });
    await tx.completeIdempotency(
      input.idempotencyKey,
      input.staffId,
      201,
      body,
    );
    return { status: 201, body };
  });
}

export interface IssueCertificateInput {
  callerId: UserId;
  callerRole: string;
  enrollmentId: string;
  idempotencyKey: string;
  requestHash: string;
}

export async function issueCertificate(
  store: EnrollmentStore,
  input: IssueCertificateInput,
) {
  return store.withTransaction(async (tx) => {
    const enrollment = await tx.lockEnrollment(input.enrollmentId);
    if (!enrollment)
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    const isOwner = enrollment.studentId === input.callerId;
    if (!isOwner && input.callerRole === 'student') {
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    }
    if (
      !isOwner &&
      input.callerRole !== 'admin' &&
      !(await tx.isCohortInstructor(enrollment.cohortId, input.callerId))
    ) {
      throw new ApiError(
        'ACCESS_NOT_GRANTED',
        'You are not assigned to this cohort.',
      );
    }
    if (enrollment.state === 'Cancelled' || enrollment.state === 'Expired') {
      throw new ApiError('ENROLLMENT_NOT_ACTIVE', 'Enrollment is not active.');
    }

    const replay = await claimOrReplay(
      tx,
      input.idempotencyKey,
      input.callerId,
      input.requestHash,
      IssueCertificateResponse,
    );
    if (replay) return replay;

    // Recovery re-checks the gates before returning an existing certificate.
    const snapshot = await tx.readProgress(enrollment.id);
    if (
      snapshot.mandatoryGates === 0 ||
      snapshot.approvedGates !== snapshot.mandatoryGates
    ) {
      throw new ApiError(
        'GATES_INCOMPLETE',
        'Not every mandatory gate is approved.',
      );
    }

    const existing = await tx.findCertificate(enrollment.id);
    if (existing) {
      const body = IssueCertificateResponse.parse(existing);
      await tx.completeIdempotency(
        input.idempotencyKey,
        input.callerId,
        200,
        body,
      );
      return { status: 200, body };
    }

    const issuedAt = new Date().toISOString();
    const certificate = await tx.insertCertificate({
      id: newId('crt'),
      enrollmentId: input.enrollmentId,
      contentVersionId: enrollment.contentVersionId,
      verificationHash: hash(
        `${input.enrollmentId}:${enrollment.contentVersionId}:${issuedAt}`,
      ),
      issuedAt,
    });

    if (enrollment.state !== 'Completed') {
      const completed = await tx.markEnrollmentCompleted(enrollment.id);
      if (!completed) {
        throw new ApiError(
          'ENROLLMENT_NOT_ACTIVE',
          'Enrollment is not active.',
        );
      }
    }

    await tx.recordEvent({
      eventType: 'CertificateIssued',
      aggregateType: 'Certificate',
      aggregateId: certificate.id,
      aggregateVersion: 1,
      data: {
        certificateId: certificate.id,
        enrollmentId: input.enrollmentId,
        contentVersionId: enrollment.contentVersionId,
      },
      actorType: 'system',
      actorId: 'system',
    });

    const body = IssueCertificateResponse.parse(certificate);
    await tx.completeIdempotency(
      input.idempotencyKey,
      input.callerId,
      201,
      body,
    );
    return { status: 201, body };
  });
}

export interface ListCohortInput {
  cohortId: string;
  limit: number;
}

/** Staff-only roster; RLS restricts rows to the caller's cohort scope. */
export async function listCohortEnrollments(
  store: EnrollmentStore,
  input: ListCohortInput,
) {
  const rows = await store.withTransaction((tx) =>
    tx.listCohortEnrollments(input.cohortId, input.limit + 1),
  );
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}
