import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import { InMemoryStore } from '../src/api/in-memory-store';
import { MAX_SERIES, metrics, routeLabel } from '../src/api/metrics';

const auth = {
  authorization: 'Bearer dev:usr_01JABCDEFGHJKMNPQRSTVWXYZ1',
};
const setup = (overrides: Record<string, string> = {}) =>
  createApp({
    store: new InMemoryStore(),
    quota: async () => 0,
    config: loadConfig({
      AUTH_MODE: 'dev',
      ...overrides,
    } as NodeJS.ProcessEnv),
  });

beforeEach(() => metrics.reset());

describe('metrics', () => {
  it('renders counters and histograms in the Prometheus format', () => {
    metrics.inc('x_total', { b: '2', a: '1' });
    metrics.observe('d_ms', 7, { route: '/r' });
    const out = metrics.render();
    expect(out).toContain('# TYPE x_total counter');
    expect(out).toContain('x_total{a="1",b="2"} 1');
    expect(out).toContain('d_ms_bucket{le="10",route="/r"} 1');
    expect(out).toContain('d_ms_bucket{le="5000",route="/r"} 1');
    expect(out).toContain('d_ms_bucket{le="+Inf",route="/r"} 1');
    expect(out).toContain('d_ms_sum{route="/r"} 7');
    expect(out).toContain('d_ms_count{route="/r"} 1');
  });

  it('caps the registry instead of growing without bound', () => {
    for (let index = 0; index < MAX_SERIES + 10; index += 1) {
      metrics.inc('c_total', { path: `/unique-${index}` });
    }
    const lines = metrics
      .render()
      .split('\n')
      .filter((line) => line.startsWith('c_total{'));
    expect(lines.length).toBeLessThanOrEqual(MAX_SERIES + 1);
    expect(lines.some((line) => line.includes('overflow="true"'))).toBe(true);
  });

  it('labels requests with the route pattern, not raw ids', async () => {
    expect(
      routeLabel(
        '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ4/gates/p01_1/approve',
      ),
    ).toBe('/v1/enrollments/:id/gates/:mission/approve');
    const app = setup();
    await app.request(
      '/v1/enrollments/enr_01JABCDEFGHJKMNPQRSTVWXYZ4/progress',
      { headers: auth },
    );
    const out = await (await app.request('/metrics')).text();
    expect(out).toContain('route="/v1/enrollments/:id/progress"');
    expect(out).not.toContain('enr_01JABCDEFGHJKMNPQRSTVWXYZ4');
  });

  it('hides or protects the endpoint in production', async () => {
    const prod = {
      AUTH_MODE: 'clerk',
      NODE_ENV: 'production',
      CLERK_SECRET_KEY: 'sk_test_placeholder',
      CLERK_PUBLISHABLE_KEY: 'pk_test_placeholder',
    };
    expect((await setup(prod).request('/metrics')).status).toBe(404);

    const withToken = setup({ ...prod, METRICS_TOKEN: '0123456789abcdef' });
    expect((await withToken.request('/metrics')).status).toBe(401);
    const res = await withToken.request('/metrics', {
      headers: { authorization: 'Bearer 0123456789abcdef' },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('# TYPE http_requests_total counter');
  });
});
