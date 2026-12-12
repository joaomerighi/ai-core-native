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
  it('does not call the store after a late declared-length body', async () => {
    const transaction = vi.fn();
    const api = createApp({
      store: {
        withTransaction: async () => {
          transaction();
          throw new Error('Unexpected transaction');
        },
      },
      config: loadConfig({ REQUEST_TIMEOUT_MS: '15' }),
    });
    const bytes = new TextEncoder().encode(
      JSON.stringify({ cohortId: 'coh_00000000000000000000000001' }),
    );
    let finish = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finish = () => {
          controller.enqueue(bytes);
          controller.close();
        };
      },
    });
    const init = {
      method: 'POST',
      headers: {
        ...auth,
        'content-length': String(bytes.length),
        'idempotency-key': 'deadline-test',
      },
      body,
      duplex: 'half' as const,
    };
    const response = await api.request(
      new Request('http://localhost/v1/enrollments', init),
    );
    expect(response.status).toBe(504);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(transaction).not.toHaveBeenCalled();
  });
  it('limits anonymous requests before parsing, independently of forwarded headers and probes', async () => {
    const api = createApp({
      store: brokenStore,
      config: loadConfig({ RATE_LIMIT_PREAUTH: '1' }),
    });
    expect(
      (await api.request('/v1/enrollments', { method: 'POST' })).status,
    ).toBe(401);
    const denied = await api.request('/v1/enrollments', {
      method: 'POST',
      headers: { 'x-forwarded-for': '192.0.2.1' },
      body: 'x'.repeat(70000),
    });
    expect(denied.status).toBe(429);
    expect(Number(denied.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await api.request('/healthz')).status).toBe(200);
  });

  it('isolates the pre-auth budget per client address', async () => {
    const api = createApp({
      store: brokenStore,
      config: loadConfig({ RATE_LIMIT_PREAUTH: '10' }),
    });
    const call = (ip: string) =>
      api.request('/v1/enrollments', {
        method: 'POST',
        headers: { 'x-forwarded-for': `198.51.100.7, ${ip}` },
      });
    expect((await call('203.0.113.1')).status).toBe(401);
    expect((await call('203.0.113.1')).status).toBe(429);
    expect((await call('203.0.113.2')).status).toBe(401);
    expect(
      (
        await api.request('/healthz', {
          headers: { 'x-forwarded-for': '203.0.113.1' },
        })
      ).status,
    ).toBe(200);
  });

  it('includes stalled body reads in the request deadline', async () => {
    const api = createApp({
      store: brokenStore,
      config: loadConfig({ REQUEST_TIMEOUT_MS: '10' }),
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => controller.close(), 100);
      },
    });
    const init = { method: 'POST', body, duplex: 'half' as const };
    const request = new Request('http://localhost/v1/enrollments', init);
    expect((await api.request(request)).status).toBe(504);
  });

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
