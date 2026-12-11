import { z } from 'zod';
import { ContentVersionId, EnrollmentId } from './enrollment';

const MissionId = z.string().min(1).max(100);
const PrefixedId = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`));

// ---------------------------------------------------------------------------
// A6.1 Submit evidence
// ---------------------------------------------------------------------------

export const SubmitEvidenceRequest = z
  .object({
    enrollmentId: EnrollmentId,
    missionId: MissionId,
    commit: z.string().min(4).max(100),
    artifact: z.string().max(300).default(''),
    summary: z.string().min(25).max(2000),
    confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  })
  .strict();
export type SubmitEvidenceRequest = z.infer<typeof SubmitEvidenceRequest>;

export const SubmitEvidenceResponse = z
  .object({
    id: PrefixedId('evd'),
    enrollmentId: EnrollmentId,
    missionId: MissionId,
    version: z.number().int().positive(),
    submittedAt: z.string().datetime(),
  })
  .strict();
export type SubmitEvidenceResponse = z.infer<typeof SubmitEvidenceResponse>;

// ---------------------------------------------------------------------------
// A6.2 Record assessment (staff, never AI)
// ---------------------------------------------------------------------------

export const AssessEvidenceRequest = z
  .object({
    verdict: z.enum(['Approved', 'Rejected']),
    assessorType: z.enum(['human', 'automated']),
    rubricVersion: z.string().min(1).max(50),
    rationale: z.string().min(20).max(2000),
  })
  .strict();
export type AssessEvidenceRequest = z.infer<typeof AssessEvidenceRequest>;

export const AssessEvidenceResponse = z
  .object({
    id: PrefixedId('asm'),
    evidenceId: PrefixedId('evd'),
    verdict: z.enum(['Approved', 'Rejected']),
    assessorType: z.enum(['human', 'automated']),
    createdAt: z.string().datetime(),
  })
  .strict();
export type AssessEvidenceResponse = z.infer<typeof AssessEvidenceResponse>;

// ---------------------------------------------------------------------------
// A6.3 Approve gate
// ---------------------------------------------------------------------------

export const ApproveGateRequest = z
  .object({ assessmentId: PrefixedId('asm') })
  .strict();
export type ApproveGateRequest = z.infer<typeof ApproveGateRequest>;

export const ApproveGateResponse = z
  .object({
    enrollmentId: EnrollmentId,
    missionId: MissionId,
    state: z.literal('Approved'),
    verifiedAt: z.string().datetime(),
    certificateId: PrefixedId('crt').nullable(),
  })
  .strict();
export type ApproveGateResponse = z.infer<typeof ApproveGateResponse>;

// ---------------------------------------------------------------------------
// A6.4 Issue certificate (recovery path)
// ---------------------------------------------------------------------------

export const IssueCertificateResponse = z
  .object({
    id: PrefixedId('crt'),
    enrollmentId: EnrollmentId,
    contentVersionId: ContentVersionId,
    verificationHash: z.string().min(16),
    issuedAt: z.string().datetime(),
  })
  .strict();
export type IssueCertificateResponse = z.infer<typeof IssueCertificateResponse>;
