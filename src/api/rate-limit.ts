import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './auth';
import { ApiError } from './errors';

export interface RateLimitOptions {
  writes: number;
  reads: number;
  windowMs: number;
}

interface Window {
  start: number;
  count: number;
}

/**
 * Fixed-window limiter per user and request class.
 * The window starts at the first request (not at an epoch boundary), so it is
 * deterministic and does not reset mid-burst.
 * v1 keeps windows in memory (per instance); a shared store is a phase 08 upgrade.
 */
export function rateLimitMiddleware(options: RateLimitOptions) {
  const windows = new Map<string, Window>();

  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
    const limit = isWrite ? options.writes : options.reads;
    const key = `${user.userId}:${isWrite ? 'w' : 'r'}`;
    const now = Date.now();

    const current = windows.get(key);
    const window =
      !current || now - current.start >= options.windowMs
        ? { start: now, count: 1 }
        : { start: current.start, count: current.count + 1 };
    windows.set(key, window);

    if (windows.size > 10_000) {
      for (const [id, entry] of windows) {
        if (now - entry.start >= options.windowMs) windows.delete(id);
      }
    }

    if (window.count > limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((window.start + options.windowMs - now) / 1000),
      );
      c.header('Retry-After', String(retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many requests. Retry later.', {
        retryAfterSeconds,
      });
    }

    await next();
  });
}
