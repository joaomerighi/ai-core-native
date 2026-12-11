import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './auth';
import { ApiError } from './errors';

/**
 * Bounds the response time per request.
 * Note: the handler keeps running after the timeout; the client gets a 504.
 */
export function timeoutMiddleware(getTimeoutMs: () => number) {
  return createMiddleware<AppEnv>(async (_c, next) => {
    const timeoutMs = getTimeoutMs();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ApiError('REQUEST_TIMEOUT', 'Request timed out.')),
        timeoutMs,
      );
    });

    const work = next();
    // The timeout already answered; do not surface the late rejection.
    void work.catch(() => {});

    try {
      await Promise.race([work, expired]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}
