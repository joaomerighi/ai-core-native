import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { createApp } from '../src/api/app';
import { loadConfig } from '../src/api/config';
import type { EnrollmentStore } from '../src/api/enrollment-store';
import { InMemoryStore } from '../src/api/in-memory-store';
import type { UserId } from '../src/contracts/enrollment';

const PORT = Number(process.env['PERF_PORT'] ?? 8098);
const BASE = `http://127.0.0.1:${PORT}`;
const STUDENT = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1';
const COURSE = 'crs_01JABCDEFGHJKMNPQRSTVWXYZ7';
const COHORT = 'coh_01JABCDEFGHJKMNPQRSTVWXYZ0';
const VERSION = 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3';
const ENROLLMENT = 'enr_01JABCDEFGHJKMNPQRSTVWXYZ4';
const TIMEOUT_MS = 5000;

const store = new InMemoryStore();
store.cohorts.set(COHORT, {
  id: COHORT,
  courseId: COURSE,
  contentVersionId: VERSION,
  capacity: 10,
  endsAt: '2030-01-01T00:00:00Z',
  status: 'active',
});
store.access.add(`${STUDENT}:${COURSE}`);
store.enrollments.set(ENROLLMENT, {
  id: ENROLLMENT,
  studentId: STUDENT as UserId,
  cohortId: COHORT,
  contentVersionId: VERSION,
  state: 'Active',
  startedAt: '2026-12-10T17:00:00Z',
});
store.progress.set(ENROLLMENT, {
  mandatoryGates: 45,
  approvedGates: 12,
  byTier: [
    { tier: 1, approved: 8, total: 15 },
    { tier: 2, approved: 4, total: 16 },
    { tier: 3, approved: 0, total: 14 },
  ],
  missions: [],
  updatedAt: '2026-12-10T17:35:00Z',
});

let failing = false;
const flakyStore: EnrollmentStore = {
  withTransaction: async (fn) => {
    if (failing) throw new Error('database unavailable');
    return store.withTransaction(fn);
  },
};

const app = createApp({
  store: flakyStore,
  // The limiter has its own tests; this run measures latency.
  config: loadConfig({
    AUTH_MODE: 'dev',
    RATE_LIMIT_READS: '10000000',
    RATE_LIMIT_PREAUTH: '10000000',
    HOST: '127.0.0.1',
    RATE_LIMIT_WRITES: '10000000',
  }),
});
const server = serve({ fetch: app.fetch, port: PORT });

const headers = { authorization: `Bearer dev:${STUDENT}` };
const get = (path: string) =>
  fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });

interface PhaseResult {
  label: string;
  requests: number;
  concurrency: number;
  statuses: Record<number, number>;
  errorCodes: string[];
  bodyFailures: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

async function runPhase(
  label: string,
  requests: number,
  concurrency: number,
): Promise<PhaseResult> {
  const latencies: number[] = [];
  const statuses: Record<number, number> = {};
  const errorCodes: string[] = [];
  let bodyFailures = 0;
  let index = 0;

  const worker = async () => {
    while (index < requests) {
      index += 1;
      const started = performance.now();
      const response = await get(`/v1/enrollments/${ENROLLMENT}/progress`);
      const text = await response.text();
      latencies.push(performance.now() - started);
      statuses[response.status] = (statuses[response.status] ?? 0) + 1;

      if (response.status === 200) {
        try {
          const body = JSON.parse(text);
          if (body.enrollmentId !== ENROLLMENT || body.progress?.percent !== 26)
            bodyFailures += 1;
        } catch {
          bodyFailures += 1;
        }
      } else {
        try {
          errorCodes.push(JSON.parse(text).error?.code ?? 'NO_CODE');
        } catch {
          errorCodes.push('INVALID_JSON');
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));

  const sorted = [...latencies].sort((a, b) => a - b);
  // Nearest-rank percentile.
  const percentile = (p: number) =>
    sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;

  return {
    label,
    requests,
    concurrency,
    statuses,
    errorCodes,
    bodyFailures,
    p50: percentile(50),
    p95: percentile(95),
    p99: percentile(99),
    max: sorted.at(-1) ?? 0,
  };
}

try {
  // Readiness: do not measure until the server answers.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  await runPhase('warmup', 100, 10);
  const baseline = await runPhase(
    'baseline',
    1000,
    Number(process.env['PERF_CONCURRENCY'] ?? 20),
  );

  // Chaos: the store fails; the process, the health probe and recovery must survive.
  failing = true;
  const originalError = console.error;
  console.error = () => {};
  const chaos = await runPhase('chaos', 100, 10);
  const healthDuringChaos = await fetch(`${BASE}/healthz`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  console.error = originalError;
  failing = false;

  const recovery = await get(`/v1/enrollments/${ENROLLMENT}/progress`);

  assert.deepEqual(
    baseline.statuses,
    { 200: 1000 },
    'baseline must be all 200',
  );
  assert.equal(baseline.bodyFailures, 0, 'baseline body must be correct');
  assert.ok(
    baseline.p95 < 200,
    `p95 ${baseline.p95.toFixed(1)}ms must be under 200ms`,
  );
  assert.ok(
    baseline.p99 < 400,
    `p99 ${baseline.p99.toFixed(1)}ms must be under 400ms`,
  );

  // Committed baseline: catches real regressions without chasing CI jitter.
  const baselineFile = new URL('./baseline.json', import.meta.url);
  // Fail closed: a missing baseline must not silently disable the gate.
  assert.ok(existsSync(baselineFile), 'perf/baseline.json is required');
  const expected = JSON.parse(readFileSync(baselineFile, 'utf8')) as {
    p50: number;
    p95: number;
    p99: number;
    tolerance: number;
  };
  for (const key of ['p50', 'p95', 'p99'] as const) {
    const ceiling = expected[key] * expected.tolerance;
    assert.ok(
      baseline[key] < ceiling,
      `${key} ${baseline[key].toFixed(1)}ms regressed past ${ceiling.toFixed(1)}ms (baseline ${expected[key]}ms x${expected.tolerance})`,
    );
  }

  assert.deepEqual(
    chaos.statuses,
    { 500: 100 },
    'chaos must return 500 for every request',
  );
  assert.ok(
    chaos.errorCodes.every((code) => code === 'INTERNAL_ERROR'),
    'chaos errors must be structured INTERNAL_ERROR',
  );
  assert.equal(
    healthDuringChaos.status,
    200,
    'health must stay up during chaos',
  );
  assert.equal(recovery.status, 200, 'the core must recover after the fault');

  const report = {
    ranAt: new Date().toISOString(),
    baseline,
    chaos,
    healthDuringChaos: healthDuringChaos.status,
    recovery: recovery.status,
  };

  console.log(JSON.stringify(report, null, 2));
  mkdirSync(new URL('./reports/', import.meta.url), { recursive: true });
  writeFileSync(
    new URL('./reports/latest.json', import.meta.url),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log('PASS load and chaos checks');
} finally {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
