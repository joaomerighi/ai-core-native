import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/errors';
import type { ErrorCode } from '../src/contracts/enrollment';

// Independent oracle: if this diverges from the implementation, review the change.
const EXPECTED: Record<ErrorCode, number> = {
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

describe('ApiError', () => {
  it('maps every error code to its documented status', () => {
    for (const [code, status] of Object.entries(EXPECTED) as Array<
      [ErrorCode, number]
    >) {
      expect(new ApiError(code, 'test').status, code).toBe(status);
    }
  });

  it('keeps details optional and typed', () => {
    const plain = new ApiError('COHORT_FULL', 'full');
    expect(plain.details).toBeUndefined();

    const detailed = new ApiError('ENROLLMENT_ALREADY_ACTIVE', 'duplicate', {
      enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1',
    });
    expect(detailed.details).toEqual({
      enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1',
    });
  });
});
