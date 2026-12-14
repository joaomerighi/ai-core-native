import type { components } from '../../src/contracts/generated/api';
import { authHeader, type Identity } from './auth';

export type ProgressResponse = components['schemas']['ProgressResponse'];
export type TierProgress = components['schemas']['TierProgress'];
export type MissionProgress = components['schemas']['MissionProgress'];
export type GateState = components['schemas']['GateState'];
export type Enrollment = components['schemas']['Enrollment'];
export type EnrollmentState = components['schemas']['EnrollmentState'];
export type CohortEnrollmentsResponse =
  components['schemas']['CohortEnrollmentsResponse'];
export type EvidenceSubmitted = components['schemas']['EvidenceSubmitted'];
export type AssessmentRecorded = components['schemas']['AssessmentRecorded'];
export type GateApproved = components['schemas']['GateApproved'];
export type Certificate = components['schemas']['IssueCertificateResponse'];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiUrl = (): string =>
  import.meta.env['VITE_API_URL'] ?? 'http://127.0.0.1:8080';

export const newIdempotencyKey = (): string =>
  `ui-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;

interface RequestOptions {
  identity: Identity;
  method?: 'GET' | 'POST';
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  const headers: Record<string, string> = {
    authorization: authHeader(options.identity),
  };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.idempotencyKey)
    headers['idempotency-key'] = options.idempotencyKey;
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  if (options.signal) init.signal = options.signal;

  const response = await fetch(`${apiUrl()}${path}`, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.message ?? `Request failed (${response.status}).`,
      response.headers.get('x-request-id') ?? undefined,
      body?.error?.details,
    );
  }
  return body as T;
}

export interface SubmitEvidenceInput {
  enrollmentId: string;
  missionId: string;
  commit: string;
  artifact: string;
  summary: string;
  confidence: 1 | 2 | 3;
}

export interface AssessEvidenceInput {
  verdict: 'Approved' | 'Rejected';
  rubricVersion: string;
  rationale: string;
}

export const api = {
  getProgress: (
    identity: Identity,
    enrollmentId: string,
    signal?: AbortSignal,
  ) =>
    request<ProgressResponse>(`/v1/enrollments/${enrollmentId}/progress`, {
      identity,
      ...(signal ? { signal } : {}),
    }),

  createEnrollment: (
    identity: Identity,
    cohortId: string,
    idempotencyKey: string,
  ) =>
    request<Enrollment>('/v1/enrollments', {
      identity,
      method: 'POST',
      body: { cohortId },
      idempotencyKey,
    }),

  submitEvidence: (
    identity: Identity,
    input: SubmitEvidenceInput,
    idempotencyKey: string,
  ) =>
    request<EvidenceSubmitted>('/v1/evidence', {
      identity,
      method: 'POST',
      body: input,
      idempotencyKey,
    }),

  assessEvidence: (
    identity: Identity,
    evidenceId: string,
    input: AssessEvidenceInput,
    idempotencyKey: string,
  ) =>
    request<AssessmentRecorded>(`/v1/evidence/${evidenceId}/assessments`, {
      identity,
      method: 'POST',
      body: { ...input, assessorType: 'human' },
      idempotencyKey,
    }),

  approveGate: (
    identity: Identity,
    enrollmentId: string,
    missionId: string,
    assessmentId: string,
    idempotencyKey: string,
  ) =>
    request<GateApproved>(
      `/v1/enrollments/${enrollmentId}/gates/${missionId}/approve`,
      {
        identity,
        method: 'POST',
        body: { assessmentId },
        idempotencyKey,
      },
    ),

  issueCertificate: (
    identity: Identity,
    enrollmentId: string,
    idempotencyKey: string,
  ) =>
    request<Certificate>(`/v1/enrollments/${enrollmentId}/certificate`, {
      identity,
      method: 'POST',
      body: {},
      idempotencyKey,
    }),

  listCohortEnrollments: (
    identity: Identity,
    cohortId: string,
    limit: number,
    signal?: AbortSignal,
  ) =>
    request<CohortEnrollmentsResponse>(
      `/v1/cohorts/${cohortId}/enrollments?limit=${limit}`,
      { identity, ...(signal ? { signal } : {}) },
    ),
};
