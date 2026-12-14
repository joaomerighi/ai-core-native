import { AsyncLocalStorage } from 'node:async_hooks';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './auth';
import { ApiError } from './errors';

const deadlines = new AsyncLocalStorage<{ end: number; signal: AbortSignal }>();
const timeoutError = () =>
  new ApiError('REQUEST_TIMEOUT', 'Request timed out.');

/** Check after waits and immediately before sending COMMIT. */
export function remainingMs(): number | undefined {
  const deadline = deadlines.getStore();
  if (!deadline) return undefined;
  const left = Math.ceil(deadline.end - performance.now());
  if (left <= 0 || deadline.signal.aborted) throw timeoutError();
  return left;
}

export function timeoutMiddleware(getTimeoutMs: () => number) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const timeoutMs = getTimeoutMs();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, c.req.raw.signal]);
    const end = performance.now() + timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let cancel: (() => void) | undefined;
    const expired = new Promise<never>((_, reject) => {
      cancel = () => reject(timeoutError());
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      await Promise.race([
        deadlines.run({ end, signal }, async () => {
          remainingMs();
          await next();
        }),
        expired,
      ]);
    } finally {
      clearTimeout(timer);
      if (cancel) signal.removeEventListener('abort', cancel);
    }
  });
}
