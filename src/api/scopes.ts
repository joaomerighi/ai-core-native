import { createMiddleware } from 'hono/factory';
import type { AppEnv, Scope } from './auth';
import { ApiError } from './errors';

/** Requires a staff role. */
export const requireStaff = createMiddleware<AppEnv>(async (c, next) => {
  const role = c.get('user').role;
  if (role !== 'instructor' && role !== 'admin') {
    throw new ApiError('ACCESS_NOT_GRANTED', 'Staff role required.');
  }
  await next();
});

/** Requires a delegated OAuth scope on the authenticated principal. */
export function requireScope(scope: Scope) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user.scopes.includes(scope)) {
      throw new ApiError(
        'ACCESS_NOT_GRANTED',
        `Missing required scope: ${scope}`,
      );
    }
    await next();
  });
}
