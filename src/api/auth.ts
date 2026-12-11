import { createMiddleware } from 'hono/factory';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { UserId } from '../contracts/enrollment';
import type { Config } from './config';
import { ApiError } from './errors';

export type Role = 'student' | 'instructor' | 'admin';

export interface AuthUser {
  userId: UserId;
  role: Role;
}

export type AppEnv = {
  Variables: {
    user: AuthUser;
    requestId: string;
  };
};

const USER_ID = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
const DEV_TOKEN =
  /^dev:(usr_[0-9A-HJKMNP-TV-Z]{26})(?::(student|instructor|admin))?$/;

/**
 * v1 auth. `dev` mode accepts `dev:<user id>[:role]` for local tests.
 * `jwks` mode verifies a bearer JWT and currently maps every subject to `student`
 * (role claims are a phase 07 concern).
 */
export function authMiddleware(config: Config) {
  const jwks = config.JWKS_URL
    ? createRemoteJWKSet(new URL(config.JWKS_URL))
    : null;

  return createMiddleware<AppEnv>(async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token)
      throw new ApiError(
        'UNAUTHENTICATED',
        'A valid bearer token is required.',
      );

    if (config.AUTH_MODE === 'dev') {
      const match = DEV_TOKEN.exec(token);
      if (!match?.[1])
        throw new ApiError('UNAUTHENTICATED', 'Invalid dev token.');
      c.set('user', {
        userId: match[1] as UserId,
        role: (match[2] as Role | undefined) ?? 'student',
      });
      await next();
      return;
    }

    if (!jwks)
      throw new ApiError(
        'UNAUTHENTICATED',
        'Authentication is not configured.',
      );

    try {
      const { payload } = await jwtVerify(token, jwks, {
        ...(config.JWT_ISSUER ? { issuer: config.JWT_ISSUER } : {}),
        ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
      });
      const sub = payload.sub;
      if (!sub || !USER_ID.test(sub)) throw new Error('Invalid subject');
      c.set('user', { userId: sub as UserId, role: 'student' });
      await next();
    } catch {
      throw new ApiError('UNAUTHENTICATED', 'Invalid or expired token.');
    }
  });
}
