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

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`API listening on :${info.port}`);
});

const shutdown = () => {
  // Bound the drain: Cloud Run terminates the instance after its grace period.
  const force = setTimeout(() => process.exit(1), 15_000);
  force.unref();
  server.close(() => {
    pool.end().then(
      () => {
        // The preloaded telemetry flushes on the same signal; let it finish.
        process.exitCode = 0;
        clearTimeout(force);
      },
      () => {
        process.exitCode = 1;
        clearTimeout(force);
      },
    );
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
