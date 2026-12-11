import { describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import { InMemoryStore } from '../src/api/in-memory-store';
import type { UserId } from '../src/contracts/enrollment';

const STUDENT = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1';
const OTHER = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ2';
const INSTRUCTOR = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ3';
const NO_ACCESS = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ9';
const COURSE = 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7';
const COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const VERSION = 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3';
const ENROLLMENT = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ4';
const NOW = '2026-12-10T17:35:00Z';
const FUTURE = '2030-01-01T00:00:00Z';

function setup() {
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
  const app = createApp({
    store,
    config: loadConfig({ AUTH_MODE: 'dev' } as NodeJS.ProcessEnv),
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

  it('hides staff reads until cohort assignment exists', async () => {
    const { app, store } = setup();
    seedEnrollment(store);
    const res = await app.request(`/v1/enrollments/${ENROLLMENT}/progress`, {
      headers: auth(INSTRUCTOR, 'instructor'),
    });
    expect(res.status).toBe(404);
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
});
