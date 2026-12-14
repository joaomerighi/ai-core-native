import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import { InMemoryStore } from '../src/api/in-memory-store';
import type { UserId } from '../src/contracts/enrollment';

const USERS = [
  'usr_01JABCDEFGHJKMNPQRSTVWXYZ1',
  'usr_01JABCDEFGHJKMNPQRSTVWXYZ2',
  'usr_01JABCDEFGHJKMNPQRSTVWXYZ3',
] as const;
const COURSE = 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7';
const COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const OTHER_COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ1';
const VERSION = 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3';
const ENROLLMENT = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ4';
const NOW = '2026-12-10T17:35:00Z';
const FUTURE = '2030-01-01T00:00:00Z';

function setup() {
  const store = new InMemoryStore();
  for (const cohort of [COHORT, OTHER_COHORT]) {
    store.cohorts.set(cohort, {
      id: cohort,
      courseId: COURSE,
      contentVersionId: VERSION,
      capacity: 10,
      endsAt: FUTURE,
      status: 'active',
    });
  }
  for (const user of USERS) store.access.add(`${user}:${COURSE}`);
  store.enrollments.set(ENROLLMENT, {
    id: ENROLLMENT,
    studentId: USERS[0] as UserId,
    cohortId: COHORT,
    contentVersionId: VERSION,
    state: 'Active',
    startedAt: NOW,
  });
  const app = createApp({
    store,
    config: loadConfig({ AUTH_MODE: 'dev' } as NodeJS.ProcessEnv),
  });
  return { app, store };
}

const post = (
  app: ReturnType<typeof setup>['app'],
  user: string,
  key: string,
  cohortId = COHORT,
) =>
  app.request('/v1/enrollments', {
    method: 'POST',
    headers: {
      authorization: `Bearer dev:${user}`,
      'content-type': 'application/json',
      'idempotency-key': key,
    },
    body: JSON.stringify({ cohortId }),
  });

const progress = (
  app: ReturnType<typeof setup>['app'],
  user: string,
  id = ENROLLMENT,
) =>
  app.request(`/v1/enrollments/${id}/progress`, {
    headers: { authorization: `Bearer dev:${user}` },
  });

describe('adversarial properties', () => {
  it('settles concurrent identical submissions to one enrollment', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 8 }), async (copies) => {
        const { app, store } = setup();
        const key = 'concurrent-key-123';
        const responses = await Promise.all(
          Array.from({ length: copies }, () => post(app, USERS[2], key)),
        );
        const statuses = responses.map((response) => response.status);
        const created = statuses.filter((status) => status === 201).length;
        const settled = statuses.filter((status) => status === 200).length;
        const inProgress = statuses.filter((status) => status === 409).length;
        if (created !== 1 || created + settled + inProgress !== copies) {
          return false;
        }
        const bodies = await Promise.all(
          responses
            .filter((response) => response.status !== 409)
            .map((response) => response.json()),
        );
        return (
          new Set(bodies.map((body) => body.id)).size === 1 &&
          store.enrollments.size === 2
        );
      }),
      { numRuns: 20 },
    );
  });

  it('never lets a reused key change the stored response', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(OTHER_COHORT), async (cohortId) => {
        const { app, store } = setup();
        const key = 'reuse-key-123456';
        expect((await post(app, USERS[1], key)).status).toBe(201);
        const reused = await post(app, USERS[1], key, cohortId);
        return reused.status === 422 && store.enrollments.size === 2;
      }),
      { numRuns: 5 },
    );
  });

  it('never leaks an enrollment across tenants', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...USERS), async (reader) => {
        const { app } = setup();
        const response = await progress(app, reader);
        if (reader === USERS[0]) return response.status === 200;
        return [403, 404].includes(response.status);
      }),
      { numRuns: 12 },
    );
  });
});
