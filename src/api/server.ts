import { serve } from '@hono/node-server';
import { Pool } from 'pg';
import { createApp } from './app';
import { loadConfig } from './config';
import { PostgresStore } from './postgres-store';
import { sharedQuota } from './rate-limit';
import { assertRuntimeRole } from './runtime-role';

const config = loadConfig();
if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required');

const pool = new Pool({
  connectionString: config.DATABASE_URL,
  application_name: 'core-api',
  connectionTimeoutMillis: 5000,
  statement_timeout: config.REQUEST_TIMEOUT_MS,
});

// A terminated backend emits 'error' on an idle client; without this listener
// the whole Node process would crash. The pool discards the client and reconnects.
pool.on('error', (error) => {
  console.error(
    JSON.stringify({
      event: 'pg_pool_error',
      code: (error as { code?: string }).code ?? 'UNKNOWN',
    }),
  );
});
if (config.NODE_ENV === 'production') {
  try {
    await assertRuntimeRole(pool);
  } catch {
    await pool.end();
    throw new Error('Database runtime preflight failed');
  }
}
const app = createApp({
  store: new PostgresStore(pool),
  config,
  quota: sharedQuota(pool),
});

const server = serve(
  {
    fetch: app.fetch,
    port: config.PORT,
    ...(config.HOST ? { hostname: config.HOST } : {}),
  },
  (info) => {
    console.log(`API listening on :${info.port}`);
  },
);

let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  // Bound the drain below Cloud Run's 10 s termination grace; keep the timer
  // unref'd so the SDK can still flush while the loop is alive.
  setTimeout(() => process.exit(1), 8_000).unref();
  setTimeout(() => {
    (server as { closeAllConnections?: () => void }).closeAllConnections?.();
  }, 3_000).unref();
  server.close(() => {
    pool.end().then(
      () => {
        // The preloaded telemetry flushes on the same signal; let it finish.
        process.exitCode = 0;
      },
      () => {
        process.exitCode = 1;
      },
    );
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
