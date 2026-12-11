import { z } from 'zod';
import { CohortId, ContentVersionId, EnrollmentId, UserId } from './enrollment';

const EventId = z.string().regex(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/);

const eventSchema = <
  Type extends string,
  Aggregate extends string,
  Data extends z.ZodType,
>(
  eventType: Type,
  aggregateType: Aggregate,
  data: Data,
) =>
  z
    .object({
      eventId: EventId,
      eventType: z.literal(eventType),
      eventVersion: z.literal(1),
      occurredAt: z.string().datetime(),
      aggregateType: z.literal(aggregateType),
      aggregateId: z.string().min(1),
      aggregateVersion: z.number().int().positive(),
      traceId: z.string().optional(),
      data,
    })
    .strict();

export const EnrollmentActivated = eventSchema(
  'EnrollmentActivated',
  'Enrollment',
  z
    .object({
      enrollmentId: EnrollmentId,
      studentId: UserId,
      cohortId: CohortId,
      contentVersionId: ContentVersionId,
    })
    .strict(),
);

export const EnrollmentCancelled = eventSchema(
  'EnrollmentCancelled',
  'Enrollment',
  z
    .object({
      enrollmentId: EnrollmentId,
      reason: z.enum(['Refund', 'Admin', 'Expired']),
    })
    .strict(),
);

export const EnrollmentCompleted = eventSchema(
  'EnrollmentCompleted',
  'Enrollment',
  z
    .object({
      enrollmentId: EnrollmentId,
      certificateId: z.string().min(1),
    })
    .strict(),
);

export const AccessGranted = eventSchema(
  'AccessGranted',
  'Access',
  z
    .object({
      userId: UserId,
      courseId: z.string().min(1),
      origin: z.enum(['payment', 'grant']),
      orderId: z.string().min(1).optional(),
    })
    .strict()
    .refine((value) => value.origin === 'grant' || Boolean(value.orderId), {
      message: 'orderId is required for payment access',
    }),
);

export const AccessRevoked = eventSchema(
  'AccessRevoked',
  'Access',
  z
    .object({
      userId: UserId,
      courseId: z.string().min(1),
      origin: z.enum(['payment', 'grant']),
      orderId: z.string().min(1).optional(),
      reason: z.enum(['Refund', 'Chargeback', 'Admin']),
    })
    .strict(),
);

export const ContentVersionPublished = eventSchema(
  'ContentVersionPublished',
  'ContentVersion',
  z
    .object({
      contentVersionId: ContentVersionId,
      courseId: z.string().min(1),
    })
    .strict(),
);

export const EvidenceSubmitted = eventSchema(
  'EvidenceSubmitted',
  'Evidence',
  z
    .object({
      evidenceId: z.string().min(1),
      enrollmentId: EnrollmentId,
      missionId: z.string().min(1),
      version: z.number().int().positive(),
    })
    .strict(),
);

export const GateApproved = eventSchema(
  'GateApproved',
  'Gate',
  z
    .object({
      enrollmentId: EnrollmentId,
      missionId: z.string().min(1),
      evidenceId: z.string().min(1),
      // AI can advise but never approve (AI-3).
      verifiedBy: z.enum(['automated', 'human']),
    })
    .strict(),
);

export const EnrollmentEligibleForCertification = eventSchema(
  'EnrollmentEligibleForCertification',
  'Enrollment',
  z
    .object({
      enrollmentId: EnrollmentId,
    })
    .strict(),
);

export const CertificateIssued = eventSchema(
  'CertificateIssued',
  'Certificate',
  z
    .object({
      certificateId: z.string().min(1),
      enrollmentId: EnrollmentId,
      contentVersionId: ContentVersionId,
    })
    .strict(),
);

export const EventType = z.enum([
  'EnrollmentActivated',
  'EnrollmentCancelled',
  'EnrollmentCompleted',
  'AccessGranted',
  'AccessRevoked',
  'ContentVersionPublished',
  'EvidenceSubmitted',
  'GateApproved',
  'EnrollmentEligibleForCertification',
  'CertificateIssued',
]);

export const DomainEvent = z.discriminatedUnion('eventType', [
  EnrollmentActivated,
  EnrollmentCancelled,
  EnrollmentCompleted,
  AccessGranted,
  AccessRevoked,
  ContentVersionPublished,
  EvidenceSubmitted,
  GateApproved,
  EnrollmentEligibleForCertification,
  CertificateIssued,
]);

export type EventType = z.infer<typeof EventType>;
export type DomainEvent = z.infer<typeof DomainEvent>;
