import { describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app';
import { clerkScopes, FIRST_PARTY_SCOPES, toScopes } from '../src/api/auth';
import { loadConfig } from '../src/api/config';
import { InMemoryStore } from '../src/api/in-memory-store';
import type { UserId } from '../src/contracts/enrollment';

const STUDENT = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1';
const OTHER = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ2';
const INSTRUCTOR = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ3';
const ADMIN = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ5';
const NO_ACCESS = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ9';
const COURSE = 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7';
const COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const VERSION = 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3';
const ENROLLMENT = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ4';
const NOW = '2026-12-10T17:35:00Z';
const FUTURE = '2030-01-01T00:00:00Z';

function setup(overrides: Record<string, string> = {}) {
  const store = new InMemoryStore();
  store.cohorts.set(COHORT, {
    id: COHORT,
    courseId: COURSE,
    contentVersionId: VERSION,
    capacity: 3,
    endsAt: FUTURE,
    status: 'active',
  });
  store.access.add(`${STUDENT}:${COURSE}`);
  store.access.add(`${OTHER}:${COURSE}`);
  store.cohortInstructors.add(`${COHORT}:${INSTRUCTOR}`);
  const app = createApp({
    store,
    config: loadConfig({ AUTH_MODE: 'dev', ...overrides } as NodeJS.ProcessEnv),
  });
  return { app, store };
}

const auth = (userId: string, role = 'student') => ({
  Authorization: `Bearer dev:${userId}:${role}`,
});

const postEnrollment = (
  app: ReturnType<typeof setup>['app'],
  options: {
    key?: string;
    cohortId?: string;
    userId?: string;
    body?: string;
  } = {},
) => {
  const {
    key = 'idem-key-12345678',
    cohortId = COHORT,
    userId = STUDENT,
    body,
  } = options;
  return app.request('/v1/enrollments', {
    method: 'POST',
    headers: {
      ...auth(userId),
      'content-type': 'application/json',
      'idempotency-key': key,
    },
    body: body ?? JSON.stringify({ cohortId }),
  });
};

const seedEnrollment = (store: InMemoryStore) => {
  store.enrollments.set(ENROLLMENT, {
    id: ENROLLMENT,
    studentId: STUDENT as UserId,
    cohortId: COHORT,
    contentVersionId: VERSION,
    state: 'Active',
    startedAt: NOW,
  });
  store.progress.set(ENROLLMENT, {
    mandatoryGates: 45,
    approvedGates: 12,
    byTier: [
      { tier: 1, approved: 8, total: 15 },
      { tier: 2, approved: 4, total: 16 },
      { tier: 3, approved: 0, total: 14 },
    ],
    missions: [
      {
        missionId: 'p01_1',
        code: '01.1',
        title: 'Problem, Pain & JTBD',
        tier: 1,
        gateState: 'Approved',
      },
    ],
    updatedAt: NOW,
  });
};

describe('enrollment API', () => {
  it('serves health', async () => {
    const { app } = setup();
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('rejects an unauthenticated request', async () => {
    const { app } = setup();
    const res = await app.request('/v1/enrollments', { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rejects an oversized body', async () => {
    const { app } = setup();
    const res = await postEnrollment(app, {
      body: JSON.stringify({ cohortId: COHORT, pad: 'x'.repeat(70_000) }),
    });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON', async () => {
    const { app } = setup();
    const res = await postEnrollment(app, { body: '{' });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('MALFORMED_JSON');
  });

  it('rejects an invalid body', async () => {
    const { app } = setup();
    const res = await postEnrollment(app, { body: '{}' });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a missing access grant', async () => {
    const { app } = setup();
    const res = await postEnrollment(app, { userId: NO_ACCESS });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('ACCESS_NOT_GRANTED');
  });

  it('returns 404 for an unknown cohort', async () => {
    const { app } = setup();
    const res = await postEnrollment(app, {
      cohortId: 'coh_01JABCDEFGHJKMNPQRSTVWXYZA',
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('COHORT_NOT_FOUND');
  });

  it('rejects an ended cohort', async () => {
    const { app, store } = setup();
    const cohort = store.cohorts.get(COHORT);
    if (cohort) cohort.endsAt = '2020-01-01T00:00:00Z';
    const res = await postEnrollment(app);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('COHORT_ENDED');
  });

  it('rejects a full cohort', async () => {
    const { app, store } = setup();
    const cohort = store.cohorts.get(COHORT);
    if (cohort) cohort.capacity = 1;
    store.enrollments.set('enr_01JABCDEFGHJKMNPQRSTVWXYZ8', {
      id: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ8',
      studentId: OTHER as UserId,
      cohortId: COHORT,
      contentVersionId: VERSION,
      state: 'Active',
      startedAt: NOW,
    });
    const res = await postEnrollment(app);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('COHORT_FULL');
  });

  it('creates an enrollment', async () => {
    const { app, store } = setup();
    const res = await postEnrollment(app);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.state).toBe('Active');
    expect(body.contentVersionId).toBe(VERSION);
    expect(body.id).toMatch(/^enr_/);
    expect(
      store.events.some((event) => event.eventType === 'EnrollmentActivated'),
    ).toBe(true);
  });

  it('replays the same idempotency key and body', async () => {
    const { app } = setup();
    const first = await postEnrollment(app);
    const second = await postEnrollment(app);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
  });

  it('rejects a reused key with a different body', async () => {
    const { app, store } = setup();
    store.cohorts.set('coh_01JABCDEFGHJKMNPQRSTVWXYZ5', {
      id: 'coh_01JABCDEFGHJKMNPQRSTVWXYZ5',
      courseId: COURSE,
      contentVersionId: VERSION,
      capacity: 3,
      endsAt: FUTURE,
      status: 'active',
    });
    await postEnrollment(app);
    const res = await postEnrollment(app, {
      cohortId: 'coh_01JABCDEFGHJKMNPQRSTVWXYZ5',
    });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe(
      'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY',
    );
  });

  it('rejects a duplicate active enrollment with a new key', async () => {
    const { app } = setup();
    await postEnrollment(app, { key: 'first-key-1234' });
    const res = await postEnrollment(app, { key: 'second-key-1234' });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('ENROLLMENT_ALREADY_ACTIVE');
  });

  it('returns derived progress, an ETag and 304 on revalidation', async () => {
    const { app, store } = setup();
    seedEnrollment(store);

    const res = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: auth(STUDENT),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.progress.percent).toBe(26);
    expect(body.progress.mandatoryGates).toBe(45);
    expect(body.progress.approvedGates).toBe(12);

    const etag = res.headers.get('etag');
    expect(etag).toBeTruthy();
    const cached = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: { ...auth(STUDENT), 'if-none-match': etag ?? '' },
    });
    expect(cached.status).toBe(304);
  });

  it('hides another student enrollment behind 404', async () => {
    const { app, store } = setup();
    seedEnrollment(store);
    const res = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: auth(OTHER),
    });
    expect(res.status).toBe(404);
  });

  it('lets staff list a cohort roster with a bounded limit', async () => {
    const { app, store } = setup();
    seedEnrollment(store);
    const listed = await app.request(`/v1/cohorts/${COHORT}/enrollments`, {
      headers: auth(INSTRUCTOR, 'instructor'),
    });
    expect(listed.status).toBe(200);
    const body = await listed.json();
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([
      ENROLLMENT,
    ]);
    expect(body.hasMore).toBe(false);

    expect(
      (
        await app.request(`/v1/cohorts/${COHORT}/enrollments`, {
          headers: auth(STUDENT),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request(`/v1/cohorts/${COHORT}/enrollments?limit=101`, {
          headers: auth(ADMIN, 'admin'),
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await app.request('/v1/cohorts/not-a-cohort/enrollments', {
          headers: auth(ADMIN, 'admin'),
        })
      ).status,
    ).toBe(404);
  });

  it('lets an assigned instructor read progress and hides other cohorts', async () => {
    const { app, store } = setup();
    seedEnrollment(store);
    const assigned = await app.request(
      `/v1/enrollments/${ENROLLMENT}/progress`,
      { headers: auth(INSTRUCTOR, 'instructor') },
    );
    expect(assigned.status).toBe(200);

    store.cohortInstructors.clear();
    const unassigned = await app.request(
      `/v1/enrollments/${ENROLLMENT}/progress`,
      { headers: auth(INSTRUCTOR, 'instructor') },
    );
    expect(unassigned.status).toBe(404);

    const admin = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: auth(ADMIN, 'admin'),
    });
    expect(admin.status).toBe(200);
  });

  it('returns 404 for an unknown enrollment', async () => {
    const { app } = setup();
    const res = await app.request(
      '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ9/progress',
      {
        headers: auth(STUDENT),
      },
    );
    expect(res.status).toBe(404);
  });

  it('rate limits writes and sets Retry-After', async () => {
    const { app } = setup({ RATE_LIMIT_WRITES: '2' });
    expect((await postEnrollment(app, { key: 'rate-key-1' })).status).not.toBe(
      429,
    );
    expect((await postEnrollment(app, { key: 'rate-key-2' })).status).not.toBe(
      429,
    );

    const limited = await postEnrollment(app, { key: 'rate-key-3' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toMatch(/^\d+$/);
  });

  it('requires the enrollment:read scope for progress', async () => {
    const { app, store } = setup();
    seedEnrollment(store);

    const denied = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: { authorization: `Bearer dev:${STUDENT}:student:course:read` },
    });
    expect(denied.status).toBe(403);

    const allowed = await app.request(
      `/v1/enrollments/${ENROLLMENT}/progress`,
      {
        headers: {
          authorization: `Bearer dev:${STUDENT}:student:enrollment:read`,
        },
      },
    );
    expect(allowed.status).toBe(200);
  });

  it('requires enrollment:write to create an enrollment', async () => {
    const { app } = setup();
    const denied = await app.request('/v1/enrollments', {
      method: 'POST',
      headers: {
        authorization: `Bearer dev:${STUDENT}:student:course:read`,
        'content-type': 'application/json',
        'idempotency-key': 'scope-write-key-1',
      },
      body: JSON.stringify({ cohortId: COHORT }),
    });
    expect(denied.status).toBe(403);
  });

  it('only defaults Clerk scopes when both claims are absent', () => {
    expect(clerkScopes({})).toEqual(FIRST_PARTY_SCOPES);
    expect(clerkScopes(undefined)).toEqual([]);
    for (const scope of [
      null,
      '',
      [],
      'openid',
      1,
      [['course:read']],
      ['course:read', false],
      ['course:read', ''],
    ]) {
      expect(clerkScopes({ scope })).toEqual([]);
      expect(clerkScopes({ scp: scope })).toEqual([]);
    }
    expect(clerkScopes({ scope: '', scp: 'course:read' })).toEqual([]);
    expect(clerkScopes({ scp: ['course:read'] })).toEqual(['course:read']);
    expect(clerkScopes({ scope: 'openid course:read' })).toEqual([
      'course:read',
    ]);
  });

  it('fails closed for delegated scopes with no recognized value', () => {
    expect(toScopes(['openid', 'profile'], [])).toEqual([]);
    expect(toScopes(['course:read'], [])).toEqual(['course:read']);
    expect(toScopes([], ['course:read'])).toEqual(['course:read']);
  });

  it('returns a structured 404 for unknown routes', async () => {
    const { app } = setup();
    const res = await app.request('/nope');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toMatch(/^req_/);
  });

  const setupMutations = () => {
    const { app, store } = setup();
    store.missions.set(VERSION, [{ id: 'p01', mandatory: true }]);
    store.enrollments.set(ENROLLMENT, {
      id: ENROLLMENT,
      studentId: STUDENT as UserId,
      cohortId: COHORT,
      contentVersionId: VERSION,
      state: 'Active',
      startedAt: NOW,
    });
    store.progress.set(ENROLLMENT, {
      mandatoryGates: 1,
      approvedGates: 0,
      byTier: [
        { tier: 1, approved: 0, total: 1 },
        { tier: 2, approved: 0, total: 0 },
        { tier: 3, approved: 0, total: 0 },
      ],
      missions: [],
      updatedAt: NOW,
    });
    return { app, store };
  };

  const evidenceBody = {
    enrollmentId: ENROLLMENT,
    missionId: 'p01',
    commit: 'a1b2c3d',
    artifact: 'docs/SPEC.md',
    summary: 'A summary that is definitely longer than twenty five characters.',
    confidence: 2,
  };

  const postEvidence = (
    app: ReturnType<typeof setup>['app'],
    headers = auth(STUDENT),
    key = 'evidence-key-1',
  ) =>
    app.request('/v1/evidence', {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(evidenceBody),
    });

  const postAssessment = (
    app: ReturnType<typeof setup>['app'],
    evidenceId: string,
    verdict: 'Approved' | 'Rejected' = 'Approved',
    key = 'assess-key-1',
  ) =>
    app.request(`/v1/evidence/${evidenceId}/assessments`, {
      method: 'POST',
      headers: {
        ...auth(INSTRUCTOR, 'instructor'),
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify({
        verdict,
        assessorType: 'human',
        rubricVersion: 'v1',
        rationale: 'The evidence is complete and verifiable.',
      }),
    });

  it('submits evidence idempotently and hides it from others', async () => {
    const { app } = setupMutations();
    const first = await postEvidence(app);
    expect(first.status).toBe(201);
    const body = await first.json();
    expect(body.version).toBe(1);

    const replay = await postEvidence(app);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(body);

    const hidden = await postEvidence(app, auth(OTHER), 'evidence-key-2');
    expect(hidden.status).toBe(404);
  });

  it('rejects a mission outside the enrollment version', async () => {
    const { app } = setupMutations();
    const res = await app.request('/v1/evidence', {
      method: 'POST',
      headers: {
        ...auth(STUDENT),
        'content-type': 'application/json',
        'idempotency-key': 'evidence-key-3',
      },
      body: JSON.stringify({ ...evidenceBody, missionId: 'nope' }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('MISSION_NOT_IN_VERSION');
  });

  it('lets staff assess evidence but not students', async () => {
    const { app } = setupMutations();
    const evidence = await (await postEvidence(app)).json();

    const denied = await app.request(
      `/v1/evidence/${evidence.id}/assessments`,
      {
        method: 'POST',
        headers: {
          ...auth(STUDENT),
          'content-type': 'application/json',
          'idempotency-key': 'assess-key-1',
        },
        body: JSON.stringify({
          verdict: 'Approved',
          assessorType: 'human',
          rubricVersion: 'v1',
          rationale: 'The evidence is complete and verifiable.',
        }),
      },
    );
    expect(denied.status).toBe(403);

    expect((await postAssessment(app, evidence.id)).status).toBe(201);
  });

  it('approves a gate from an approved assessment and issues the certificate', async () => {
    const { app, store } = setupMutations();
    const evidence = await (await postEvidence(app)).json();
    const assessment = await (await postAssessment(app, evidence.id)).json();

    const gate = await app.request(
      `/v1/enrollments/${ENROLLMENT}/gates/p01/approve`,
      {
        method: 'POST',
        headers: {
          ...auth(INSTRUCTOR, 'instructor'),
          'content-type': 'application/json',
          'idempotency-key': 'gate-key-1',
        },
        body: JSON.stringify({ assessmentId: assessment.id }),
      },
    );
    expect(gate.status).toBe(201);
    const gateBody = await gate.json();
    expect(gateBody.certificateId).toMatch(/^crt_/);
    expect(store.enrollments.get(ENROLLMENT)?.state).toBe('Completed');

    const recovery = await app.request(
      `/v1/enrollments/${ENROLLMENT}/certificate`,
      {
        method: 'POST',
        headers: { ...auth(STUDENT), 'idempotency-key': 'cert-key-1' },
        body: '',
      },
    );
    expect(recovery.status).toBe(200);
    expect((await recovery.json()).id).toBe(gateBody.certificateId);
  });

  it('rejects a gate from a rejected assessment', async () => {
    const { app } = setupMutations();
    const evidence = await (await postEvidence(app)).json();
    const assessment = await (
      await postAssessment(app, evidence.id, 'Rejected', 'assess-key-2')
    ).json();

    const gate = await app.request(
      `/v1/enrollments/${ENROLLMENT}/gates/p01/approve`,
      {
        method: 'POST',
        headers: {
          ...auth(INSTRUCTOR, 'instructor'),
          'content-type': 'application/json',
          'idempotency-key': 'gate-key-2',
        },
        body: JSON.stringify({ assessmentId: assessment.id }),
      },
    );
    expect(gate.status).toBe(409);
    expect((await gate.json()).error.code).toBe('ASSESSMENT_NOT_APPROVED');
  });

  it('rejects a second final assessment for the same evidence', async () => {
    const { app } = setupMutations();
    const evidence = await (await postEvidence(app)).json();
    expect(
      (await postAssessment(app, evidence.id, 'Approved', 'assess-key-a'))
        .status,
    ).toBe(201);

    const duplicate = await postAssessment(
      app,
      evidence.id,
      'Approved',
      'assess-key-b',
    );
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error.code).toBe(
      'EVIDENCE_ALREADY_ASSESSED',
    );
  });

  it('blocks certificate issuance for a cancelled enrollment', async () => {
    const { app, store } = setupMutations();
    const enrollment = store.enrollments.get(ENROLLMENT);
    if (enrollment)
      store.enrollments.set(ENROLLMENT, { ...enrollment, state: 'Cancelled' });

    const res = await app.request(`/v1/enrollments/${ENROLLMENT}/certificate`, {
      method: 'POST',
      headers: { ...auth(STUDENT), 'idempotency-key': 'cert-cancelled-1' },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('ENROLLMENT_NOT_ACTIVE');
  });

  it('re-checks gates before replaying an existing certificate', async () => {
    const { app, store } = setupMutations();
    const evidence = await (await postEvidence(app)).json();
    const assessment = await (await postAssessment(app, evidence.id)).json();
    await app.request(`/v1/enrollments/${ENROLLMENT}/gates/p01/approve`, {
      method: 'POST',
      headers: {
        ...auth(INSTRUCTOR, 'instructor'),
        'content-type': 'application/json',
        'idempotency-key': 'gate-recheck-1',
      },
      body: JSON.stringify({ assessmentId: assessment.id }),
    });

    const snapshot = store.progress.get(ENROLLMENT);
    if (snapshot)
      store.progress.set(ENROLLMENT, { ...snapshot, mandatoryGates: 2 });

    const res = await app.request(`/v1/enrollments/${ENROLLMENT}/certificate`, {
      method: 'POST',
      headers: { ...auth(STUDENT), 'idempotency-key': 'cert-recheck-1' },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('GATES_INCOMPLETE');
  });

  it('blocks staff from approving gates in their own enrollment', async () => {
    const { app, store } = setupMutations();
    const enrollment = store.enrollments.get(ENROLLMENT);
    if (enrollment) {
      store.enrollments.set(ENROLLMENT, {
        ...enrollment,
        studentId: INSTRUCTOR as UserId,
      });
    }

    const res = await app.request(
      `/v1/enrollments/${ENROLLMENT}/gates/p01/approve`,
      {
        method: 'POST',
        headers: {
          ...auth(INSTRUCTOR, 'instructor'),
          'content-type': 'application/json',
          'idempotency-key': 'self-gate-1',
        },
        body: JSON.stringify({
          assessmentId: 'asm_01JABCDEFGHJKMNPQRSTVWXYZ9',
        }),
      },
    );
    expect(res.status).toBe(403);
  });

  it('denies staff who are not assigned to the cohort', async () => {
    const { app, store } = setupMutations();
    store.cohortInstructors.clear();
    const evidence = await (await postEvidence(app)).json();
    expect((await postAssessment(app, evidence.id)).status).toBe(403);
  });

  it('lets an admin bypass cohort assignment', async () => {
    const { app } = setupMutations();
    const evidence = await (await postEvidence(app)).json();

    const res = await app.request(`/v1/evidence/${evidence.id}/assessments`, {
      method: 'POST',
      headers: {
        ...auth(ADMIN, 'admin'),
        'content-type': 'application/json',
        'idempotency-key': 'admin-assess-1',
      },
      body: JSON.stringify({
        verdict: 'Approved',
        assessorType: 'human',
        rubricVersion: 'v1',
        rationale: 'The evidence is complete and verifiable.',
      }),
    });
    expect(res.status).toBe(201);
  });

  it.each([
    ['/healthz', 'GET', 200],
    ['/v1/enrollments', 'POST', 401],
    ['/missing', 'GET', 404],
  ] as const)('sets security headers on %s', async (path, method, status) => {
    const { app } = setup();
    const res = await app.request(path, { method });
    expect(res.status).toBe(status);
    expect(res.headers.get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=()',
    );
    expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain(
      "frame-ancestors 'none'",
    );
    expect(res.headers.get('strict-transport-security')).toContain('max-age=');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });
});
