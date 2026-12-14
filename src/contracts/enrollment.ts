/**
 * Enrollment slice V1 contracts.
 *
 * Source of truth for request/response types (see `02.1-executable-spec.md`).
 * This file is the canonical shared contract. Documentation references it;
 * never duplicate it under `docs/`.
 */
import { z } from 'zod';

const prefixedId = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`));

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export const CohortId = prefixedId('coh').brand<'CohortId'>();
export const EnrollmentId = prefixedId('enr').brand<'EnrollmentId'>();
export const UserId = prefixedId('usr').brand<'UserId'>();
export const ContentVersionId = prefixedId('cv').brand<'ContentVersionId'>();

export const IdempotencyKey = z.string().min(8).max(64);

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const EnrollmentState = z.enum([
  'Active',
  'AwaitingCertification',
  'Completed',
  'Cancelled',
  'Expired',
]);

export const GateState = z.enum([
  'Locked',
  'Available',
  'UnderVerification',
  'Approved',
  'Failed',
]);

export const Tier = z.union([z.literal(1), z.literal(2), z.literal(3)]);

// ---------------------------------------------------------------------------
// Requests and responses
// ---------------------------------------------------------------------------

export const CreateEnrollmentRequest = z
  .object({
    cohortId: CohortId,
  })
  .strict();

export const EnrollmentResponse = z
  .object({
    id: EnrollmentId,
    studentId: UserId,
    cohortId: CohortId,
    contentVersionId: ContentVersionId,
    state: EnrollmentState,
    startedAt: z.string().datetime(),
  })
  .strict();

export const CohortEnrollmentsResponse = z
  .object({
    items: z.array(EnrollmentResponse),
    hasMore: z.boolean(),
  })
  .strict();
export type CohortEnrollmentsResponse = z.infer<
  typeof CohortEnrollmentsResponse
>;

export const TierProgress = z
  .object({
    tier: Tier,
    approved: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  })
  .strict();

export const MissionProgress = z
  .object({
    missionId: z.string(),
    code: z.string(),
    title: z.string(),
    tier: Tier,
    gateState: GateState,
  })
  .strict();

export const Progress = z
  .object({
    mandatoryGates: z.number().int().nonnegative(),
    approvedGates: z.number().int().nonnegative(),
    percent: z.number().int().min(0).max(100),
    byTier: z.array(TierProgress),
    missions: z.array(MissionProgress),
  })
  .strict();

export const ProgressResponse = z
  .object({
    enrollmentId: EnrollmentId,
    state: EnrollmentState,
    contentVersionId: ContentVersionId,
    progress: Progress,
    updatedAt: z.string().datetime(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const ErrorCode = z.enum([
  'MALFORMED_JSON',
  'UNAUTHENTICATED',
  'ACCESS_NOT_GRANTED',
  'COHORT_NOT_FOUND',
  'COHORT_ENDED',
  'COHORT_FULL',
  'ENROLLMENT_ALREADY_ACTIVE',
  'IDEMPOTENCY_KEY_IN_PROGRESS',
  'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY',
  'VALIDATION_ERROR',
  'ENROLLMENT_NOT_FOUND',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'NOT_FOUND',
  'ENROLLMENT_NOT_ACTIVE',
  'MISSION_NOT_IN_VERSION',
  'EVIDENCE_NOT_FOUND',
  'ASSESSMENT_NOT_FOUND',
  'ASSESSMENT_NOT_APPROVED',
  'EVIDENCE_ALREADY_ASSESSED',
  'GATES_INCOMPLETE',
  'GATE_ALREADY_APPROVED',
  'REQUEST_TIMEOUT',
  'INTERNAL_ERROR',
]);

export const ErrorResponse = z
  .object({
    error: z
      .object({
        code: ErrorCode,
        message: z.string(),
        details: z.record(z.string(), z.unknown()).optional(),
        requestId: z.string(),
      })
      .strict(),
  })
  .strict();

export type UserId = z.infer<typeof UserId>;
export type CohortId = z.infer<typeof CohortId>;
export type EnrollmentId = z.infer<typeof EnrollmentId>;
export type ContentVersionId = z.infer<typeof ContentVersionId>;
export type EnrollmentState = z.infer<typeof EnrollmentState>;
export type GateState = z.infer<typeof GateState>;
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ERROR_STATUS: Record<z.infer<typeof ErrorCode>, number> = {
  MALFORMED_JSON: 400,
  UNAUTHENTICATED: 401,
  ACCESS_NOT_GRANTED: 403,
  COHORT_NOT_FOUND: 404,
  COHORT_ENDED: 409,
  COHORT_FULL: 409,
  ENROLLMENT_ALREADY_ACTIVE: 409,
  IDEMPOTENCY_KEY_IN_PROGRESS: 409,
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY: 422,
  VALIDATION_ERROR: 422,
  ENROLLMENT_NOT_FOUND: 404,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  NOT_FOUND: 404,
  ENROLLMENT_NOT_ACTIVE: 409,
  MISSION_NOT_IN_VERSION: 409,
  EVIDENCE_NOT_FOUND: 404,
  ASSESSMENT_NOT_FOUND: 404,
  ASSESSMENT_NOT_APPROVED: 409,
  EVIDENCE_ALREADY_ASSESSED: 409,
  GATES_INCOMPLETE: 409,
  GATE_ALREADY_APPROVED: 409,
  REQUEST_TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------

export type CreateEnrollmentRequest = z.infer<typeof CreateEnrollmentRequest>;
export type EnrollmentResponse = z.infer<typeof EnrollmentResponse>;
export type ProgressResponse = z.infer<typeof ProgressResponse>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
