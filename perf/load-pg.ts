import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Pool } from 'pg';

const databaseUrl = process.env['DATABASE_URL'];
const baseUrl = process.env['PERF_BASE_URL'];
const enrollmentId = process.env['ENROLLMENT_ID'];
const token = process.env['PERF_TOKEN'] ?? 'dev:usr_00000000000000000000000001';

if (!databaseUrl || !baseUrl || !enrollmentId) {
  throw new Error('DATABASE_URL, PERF_BASE_URL and ENROLLMENT_ID are required');
}

const pool = new Pool({
  connectionString: databaseUrl,
  application_name: 'perf-script',
});
pool.on('error', (error) => {
  console.error(
    JSON.stringify({
      event: 'perf_pg_error',
      code: (error as { code?: string }).code,
    }),
  );
});

const headers = { authorization: `Bearer ${token}` };
const url = `${baseUrl}/v1/enrollments/${enrollmentId}/progress`;

interface PhaseResult {
  label: string;
  durationMs: number;
  concurrency: number;
  requests: number;
  failures: number;
  p50: number;
  p95: number;
  p99: number;
  errorSamples: string[];
}

async function phase(
  label: string,
  durationMs: number,
  concurrency: number,
): Promise<PhaseResult> {
  const latencies: number[] = [];
  let failures = 0;
  let requests = 0;
  const errorSamples: string[] = [];
  const endsAt = Date.now() + durationMs;

  const worker = async () => {
    while (Date.now() < endsAt) {
      const started = performance.now();
      try {
        const response = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(5000),
        });
        const text = await response.text();
        if (response.status === 200) {
          const body = JSON.parse(text);
          if (
            body.enrollmentId !== enrollmentId ||
            typeof body.progress?.percent !== 'number'
          ) {
            failures += 1;
          }
        } else {
          failures += 1;
          if (errorSamples.length < 5)
            errorSamples.push(`${response.status} ${text.slice(0, 120)}`);
        }
      } catch (error) {
        failures += 1;
        if (errorSamples.length < 5)
          errorSamples.push(`exception ${(error as Error).message}`);
      }
      latencies.push(performance.now() - started);
      requests += 1;
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));

  const sorted = [...latencies].sort((a, b) => a - b);
  const percentile = (p: number) =>
    sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;

  return {
    label,
    durationMs,
    concurrency,
    requests,
    failures,
    p50: percentile(50),
    p95: percentile(95),
    p99: percentile(99),
    errorSamples,
  };
}

const killApiConnections = () =>
  pool.query(
    `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
      WHERE application_name = 'core-api' AND pid <> pg_backend_pid()`,
  );

try {
  const baseline = await phase('baseline', 10_000, 20);
  const soak = await phase('soak-short', 30_000, 10);

  const killer = setInterval(() => {
    void killApiConnections().catch(() => {});
  }, 500);

  // Poll health WHILE the database connections are being killed.
  const healthStatuses: number[] = [];
  const healthPoll = setInterval(() => {
    void fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(2000) })
      .then((response) => healthStatuses.push(response.status))
      .catch(() => healthStatuses.push(0));
  }, 250);

  const chaos = await phase('chaos', 5_000, 10);
  clearInterval(killer);
  clearInterval(healthPoll);
  await new Promise((resolve) => setTimeout(resolve, 300));

  const healthOk =
    healthStatuses.length > 0 &&
    healthStatuses.every((status) => status === 200);

  await new Promise((resolve) => setTimeout(resolve, 1000));
  const recovery = await phase('recovery', 5_000, 10);

  assert.equal(
    baseline.failures,
    0,
    `baseline must have no failures: ${JSON.stringify(baseline.errorSamples)}`,
  );
  assert.ok(
    baseline.p95 < 200,
    `baseline p95 ${baseline.p95.toFixed(1)}ms must be < 200ms`,
  );
  assert.equal(soak.failures, 0, 'soak must have no failures');
  assert.ok(
    soak.p95 < 100,
    `soak p95 ${soak.p95.toFixed(1)}ms must be < 100ms`,
  );
  assert.ok(chaos.failures > 0, 'chaos must produce failures');
  assert.ok(
    healthOk,
    `health must stay 200 during chaos, got ${JSON.stringify(healthStatuses)}`,
  );
  assert.equal(
    recovery.failures,
    0,
    'the API must recover after the database returns',
  );
  assert.ok(
    recovery.p95 < 100,
    `recovery p95 ${recovery.p95.toFixed(1)}ms must be < 100ms`,
  );

  const report = {
    ranAt: new Date().toISOString(),
    baseline,
    soak,
    chaos,
    healthDuringChaos: healthStatuses,
    recovery,
  };

  console.log(JSON.stringify(report, null, 2));
  mkdirSync(new URL('./reports/', import.meta.url), { recursive: true });
  writeFileSync(
    new URL('./reports/latest-pg.json', import.meta.url),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log('PASS postgres load, short soak and chaos');
} finally {
  await pool.end();
}
