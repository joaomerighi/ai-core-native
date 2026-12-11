import { getAuth } from '@clerk/hono';
import { createMiddleware } from 'hono/factory';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { UserId } from '../contracts/enrollment';
import { highestRole, type Role } from '../contracts/roles';
import type { Config } from './config';
import type { EnrollmentStore } from './enrollment-store';
import { ApiError } from './errors';

export type { Role };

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

    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(token, jwks, {
        ...(config.JWT_ISSUER ? { issuer: config.JWT_ISSUER } : {}),
        ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
      });
      sub = payload.sub;
    } catch {
      throw new ApiError('UNAUTHENTICATED', 'Invalid or expired token.');
    }

    // Never swallow downstream errors as 401.
    if (!sub || !USER_ID.test(sub))
      throw new ApiError('UNAUTHENTICATED', 'Invalid subject.');
    c.set('user', { userId: sub as UserId, role: 'student' });
    await next();
  });
}

/**
 * Maps a verified Clerk session to an internal user.
 * JIT-provisions on first login; roles stay `student` until a role source exists.
 */
export function clerkUserMiddleware(store: EnrollmentStore) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const auth = getAuth(c);
    if (!auth.userId) {
      throw new ApiError(
        'UNAUTHENTICATED',
        'A valid Clerk session is required.',
      );
    }

    const claims = auth.sessionClaims as unknown as
      | Record<string, unknown>
      | undefined;
    const email =
      typeof claims?.['email'] === 'string' ? claims['email'] : null;

    const user = await store.withTransaction(async (tx) => {
      const provisioned = await tx.findOrProvisionUser({
        provider: 'clerk',
        subject: auth.userId as string,
        email,
      });
      const roles = await tx.getRoles(provisioned.userId);
      return { userId: provisioned.userId, role: highestRole(roles) };
    });

    c.set('user', user);
    await next();
  });
}
