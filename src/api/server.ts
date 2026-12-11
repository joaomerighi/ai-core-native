import { serve } from '@hono/node-server';
import { Pool } from 'pg';
import { createApp } from './app';
import { loadConfig } from './config';
import { PostgresStore } from './postgres-store';

const config = loadConfig();
if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required');

const pool = new Pool({ connectionString: config.DATABASE_URL });
const app = createApp({ store: new PostgresStore(pool), config });

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`API listening on :${info.port}`);
});

const shutdown = () => {
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
