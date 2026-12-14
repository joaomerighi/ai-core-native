import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './auth';

/** Baseline HTTP security headers for an API surface. */
export function securityHeaders() {
  return createMiddleware<AppEnv>(async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );
    c.header(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
  });
}
