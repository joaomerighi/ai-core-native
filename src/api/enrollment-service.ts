import { createHash } from 'node:crypto';
import {
  EnrollmentResponse,
  ProgressResponse,
  type UserId,
} from '../contracts/enrollment';
import { progressPercent } from '../domain/progress';
import type { AuthUser } from './auth';
import type { EnrollmentStore } from './enrollment-store';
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
    // v1: only the owner can read. Staff access needs cohort assignment first.
    const ownerFilter = input.user.userId;
    const enrollment = await tx.findEnrollment(input.enrollmentId, ownerFilter);
    if (!enrollment)
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');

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
