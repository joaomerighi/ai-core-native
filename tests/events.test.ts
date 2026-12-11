import { describe, expect, it } from 'vitest';
import { DomainEvent, type EventType } from '../src/contracts/events';

const base = {
  eventId: 'evt_01JABCDEFGHJKMNPQRSTVWXYZ4',
  eventVersion: 1,
  occurredAt: '2026-12-10T17:30:00Z',
  aggregateVersion: 1,
};

const enrollmentId = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1';
const userId = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ2';
const cohortId = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const contentVersionId = 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3';

const EXAMPLES: Record<EventType, unknown> = {
  EnrollmentActivated: {
    ...base,
    eventType: 'EnrollmentActivated',
    aggregateType: 'Enrollment',
    aggregateId: enrollmentId,
    data: { enrollmentId, studentId: userId, cohortId, contentVersionId },
  },
  EnrollmentCancelled: {
    ...base,
    eventType: 'EnrollmentCancelled',
    aggregateType: 'Enrollment',
    aggregateId: enrollmentId,
    data: { enrollmentId, reason: 'Refund' },
  },
  EnrollmentCompleted: {
    ...base,
    eventType: 'EnrollmentCompleted',
    aggregateType: 'Enrollment',
    aggregateId: enrollmentId,
    data: { enrollmentId, certificateId: 'crt_01JABCDEFGHJKMNPQRSTVWXYZ6' },
  },
  AccessGranted: {
    ...base,
    eventType: 'AccessGranted',
    aggregateType: 'Access',
    aggregateId: userId,
    data: {
      userId,
      courseId: 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7',
      orderId: 'ord_01JABCDEFGHJKMNPQRSTVWXYZ8',
      origin: 'payment',
    },
  },
  AccessRevoked: {
    ...base,
    eventType: 'AccessRevoked',
    aggregateType: 'Access',
    aggregateId: userId,
    data: {
      userId,
      courseId: 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7',
      orderId: 'ord_01JABCDEFGHJKMNPQRSTVWXYZ8',
      origin: 'payment',
      reason: 'Refund',
    },
  },
  ContentVersionPublished: {
    ...base,
    eventType: 'ContentVersionPublished',
    aggregateType: 'ContentVersion',
    aggregateId: contentVersionId,
    data: { contentVersionId, courseId: 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7' },
  },
  EvidenceSubmitted: {
    ...base,
    eventType: 'EvidenceSubmitted',
    aggregateType: 'Evidence',
    aggregateId: 'evd_01JABCDEFGHJKMNPQRSTVWXYZ5',
    data: {
      evidenceId: 'evd_01JABCDEFGHJKMNPQRSTVWXYZ5',
      enrollmentId,
      missionId: 'p03_4',
      version: 1,
    },
  },
  GateApproved: {
    ...base,
    eventType: 'GateApproved',
    aggregateType: 'Gate',
    aggregateId: `${enrollmentId}:p03_4`,
    data: {
      enrollmentId,
      missionId: 'p03_4',
      evidenceId: 'evd_01JABCDEFGHJKMNPQRSTVWXYZ5',
      verifiedBy: 'automated',
    },
  },
  EnrollmentEligibleForCertification: {
    ...base,
    eventType: 'EnrollmentEligibleForCertification',
    aggregateType: 'Enrollment',
    aggregateId: enrollmentId,
    data: { enrollmentId },
  },
  CertificateIssued: {
    ...base,
    eventType: 'CertificateIssued',
    aggregateType: 'Certificate',
    aggregateId: 'crt_01JABCDEFGHJKMNPQRSTVWXYZ6',
    data: {
      certificateId: 'crt_01JABCDEFGHJKMNPQRSTVWXYZ6',
      enrollmentId,
      contentVersionId,
    },
  },
};

describe('domain events', () => {
  it('has a valid example for every event type', () => {
    for (const [type, example] of Object.entries(EXAMPLES)) {
      const result = DomainEvent.safeParse(example);
      expect(result.success, `${type} should parse`).toBe(true);
    }
  });

  it('rejects an unknown event type', () => {
    const unknown = {
      ...base,
      eventType: 'SomethingHappened',
      aggregateType: 'Enrollment',
      aggregateId: enrollmentId,
      data: {},
    };
    expect(DomainEvent.safeParse(unknown).success).toBe(false);
  });

  it('rejects an unsupported envelope version', () => {
    const example = {
      ...(EXAMPLES.EnrollmentActivated as object),
      eventVersion: 2,
    };
    expect(DomainEvent.safeParse(example).success).toBe(false);
  });

  it('rejects AI as a gate approver (AI-3)', () => {
    const example = {
      ...base,
      eventType: 'GateApproved',
      aggregateType: 'Gate',
      aggregateId: `${enrollmentId}:p03_4`,
      data: {
        enrollmentId,
        missionId: 'p03_4',
        evidenceId: 'evd_01JABCDEFGHJKMNPQRSTVWXYZ5',
        verifiedBy: 'ai_advisory',
      },
    };
    expect(DomainEvent.safeParse(example).success).toBe(false);
  });

  it('rejects extra fields inside event data', () => {
    const original = EXAMPLES.EnrollmentActivated as {
      data: Record<string, unknown>;
    };
    const withExtra = {
      ...(EXAMPLES.EnrollmentActivated as object),
      data: { ...original.data, extra: true },
    };
    expect(DomainEvent.safeParse(withExtra).success).toBe(false);
  });
});
