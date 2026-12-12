import { createMiddleware } from 'hono/factory';
import type { Pool } from 'pg';
import type { AppEnv } from './auth';
import { ApiError } from './errors';
import { remainingMs } from './timeout';

export interface RateLimitOptions {
  writes: number;
  reads: number;
  windowMs: number;
}

interface Window {
  start: number;
  count: number;
}

export type TakeQuota = (
  key: string,
  limit: number,
  windowMs: number,
) => Promise<number>;

export function sharedQuota(pool: Pool): TakeQuota {
  return async (key, limit, windowMs) => {
    remainingMs();
    const client = await pool.connect();
    let broken = false;
    const onError = () => {
      broken = true;
    };
    client.on('error', onError);
    try {
      remainingMs();
      await client.query('BEGIN');
      const budget = remainingMs();
      if (budget !== undefined) {
        await client.query("SELECT set_config('statement_timeout', $1, true)", [
          String(budget),
        ]);
        remainingMs();
      }
      const result = await client.query<{ retry: number }>(
        'SELECT public.api_take_quota($1, $2, $3) AS retry',
        [key, limit, windowMs],
      );
      remainingMs();
      const retry = result.rows[0]?.retry;
      if (retry === undefined) throw new Error('Missing quota result');
      await client.query('COMMIT');
      return retry;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      throw error;
    } finally {
      client.removeListener('error', onError);
      client.release(broken);
    }
  };
}

function localQuota(): TakeQuota {
  const windows = new Map<string, Window>();
  return async (key, limit, windowMs) => {
    const now = Date.now();

    const current = windows.get(key);
    const window =
      !current || now - current.start >= windowMs
        ? { start: now, count: 1 }
        : { start: current.start, count: current.count + 1 };
    windows.set(key, window);

    if (windows.size > 10_000) {
      for (const [id, entry] of windows) {
        if (now - entry.start >= windowMs) windows.delete(id);
      }
    }

    return window.count > limit
      ? Math.max(1, Math.ceil((window.start + windowMs - now) / 1000))
      : 0;
  };
}

function enforce(retryAfterSeconds: number) {
  if (retryAfterSeconds > 0)
    throw new ApiError('RATE_LIMITED', 'Too many requests. Retry later.', {
      retryAfterSeconds,
    });
}

/**
 * Sheds overload locally before touching the pool. Client addresses are not
 * trusted here: behind the load balancer the X-Forwarded-For chain cannot be
 * attributed safely, so per-client pre-auth limits belong to Cloud Armor at
 * the edge (infra/edge.tf), not to this process.
 */
export function admission(limit: number, windowMs: number, shared?: TakeQuota) {
  const local = localQuota();
  return createMiddleware<AppEnv>(async (c, next) => {
    // Liveness and metrics must never depend on attacker-controllable counters.
    if (
      ['/healthz', '/metrics'].includes(c.req.path) &&
      ['GET', 'HEAD'].includes(c.req.method)
    ) {
      await next();
      return;
    }
    enforce(await local('preauth', limit, windowMs));
    if (shared) enforce(await shared('preauth', limit, windowMs));
    remainingMs();
    await next();
  });
}

export function rateLimitMiddleware(
  options: RateLimitOptions,
  take = localQuota(),
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    remainingMs();
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
    const key = `${c.get('user').userId}:${write ? 'w' : 'r'}`;
    enforce(
      await take(key, write ? options.writes : options.reads, options.windowMs),
    );
    remainingMs();
    await next();
  });
}
