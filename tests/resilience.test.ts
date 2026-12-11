import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import type { EnrollmentStore } from '../src/api/enrollment-store';

const auth = {
  authorization: 'Bearer dev:usr_01JABCDEFGHJKMNPQRSTVWXYZ1',
};

const brokenStore: EnrollmentStore = {
  withTransaction: async () => {
    throw new Error('database unavailable: connection refused');
  },
};

const app = () =>
  createApp({
    store: brokenStore,
    config: loadConfig({ AUTH_MODE: 'dev' } as NodeJS.ProcessEnv),
  });

describe('resilience', () => {
  it('returns a structured 500 without leaking the internal error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await app().request(
        '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ4/progress',
        { headers: auth },
      );
      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.error.code).toBe('INTERNAL_ERROR');
      expect(body.error.requestId).toMatch(/^req_/);
      expect(JSON.stringify(body)).not.toContain('connection refused');
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps the health probe independent of the database', async () => {
    const response = await app().request('/healthz');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('rejects unauthenticated calls in dev mode before touching the store', async () => {
    const response = await app().request(
      '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ4/progress',
    );
    expect(response.status).toBe(401);
  });

  it('returns 504 when the handler exceeds the request timeout', async () => {
    const slowStore: EnrollmentStore = {
      withTransaction: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        throw new Error('late failure');
      },
    };
    const app = createApp({
      store: slowStore,
      config: loadConfig({ AUTH_MODE: 'dev', REQUEST_TIMEOUT_MS: '10' }),
    });

    const response = await app.request(
      '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ4/progress',
      { headers: auth },
    );
    expect(response.status).toBe(504);
    expect((await response.json()).error.code).toBe('REQUEST_TIMEOUT');
  });
});
