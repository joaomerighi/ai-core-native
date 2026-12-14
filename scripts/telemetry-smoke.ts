// Proves that OTel initializes before the instrumented libraries: the server
// must export at least one span for an incoming request.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const collectorPort = 4319;
const apiPort = 8097;
let traceRequests = 0;

const collector = createServer((request, response) => {
  if (process.env['SMOKE_DEBUG'])
    console.error('collector:', request.method, request.url);
  if (request.url === '/v1/traces') {
    traceRequests += 1;
    request.resume();
  }
  response.end('{}');
});
await new Promise<void>((resolve) => {
  collector.listen(collectorPort, '127.0.0.1', resolve);
});

const child = spawn(
  'node',
  ['--import', './dist/telemetry.js', 'dist/server.js'],
  {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      AUTH_MODE: 'dev',
      DATABASE_URL: 'postgres://127.0.0.1:1/smoke',
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${collectorPort}`,
      OTEL_SERVICE_NAME: 'telemetry-smoke',
      OTEL_TRACES_SAMPLE_RATIO: '1',
      OTEL_BSP_SCHEDULE_DELAY: '200',
    },
    stdio: 'ignore',
  },
);

try {
  let ready = false;
  let exited = false;
  child.once('exit', () => {
    exited = true;
  });
  for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
    if (exited) throw new Error('server exited before becoming ready');
    try {
      // Loopback-only test server; no data leaves the host.
      // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
      ready = (await fetch(`http://127.0.0.1:${apiPort}/healthz`)).ok;
    } catch {
      // not up yet
    }
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'server did not become ready');

  // Loopback-only test server; no data leaves the host.
  // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
  await fetch(`http://127.0.0.1:${apiPort}/v1/enrollments/smoke/progress`, {
    headers: {
      authorization: 'Bearer dev:usr_01JABCDEFGHJKMNPQRSTVWXYZ1',
      connection: 'close',
    },
  }).catch(() => {});
  // Give the batch processor time to export before shutdown.
  await new Promise((resolve) => setTimeout(resolve, 1000));

  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
} finally {
  child.kill('SIGKILL');
  collector.close();
}

assert.ok(
  traceRequests > 0,
  'no spans reached the collector: telemetry loaded after the instrumented libraries',
);
console.log(`PASS telemetry exported ${traceRequests} trace request(s)`);
