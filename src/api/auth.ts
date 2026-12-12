import { getAuth } from '@clerk/hono';
import { createMiddleware } from 'hono/factory';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AGENT_SCOPES } from '../a2a/agent-card';
import type { UserId } from '../contracts/enrollment';
import { highestRole, type Role } from '../contracts/roles';
import type { Config } from './config';
import type { EnrollmentStore } from './enrollment-store';
import { ApiError } from './errors';
import { runWithUser } from './request-context';

export type { Role };

export const FIRST_PARTY_SCOPES = [
  ...AGENT_SCOPES,
  'enrollment:write',
  'assessment:write',
] as const;
export type Scope = (typeof FIRST_PARTY_SCOPES)[number];

export interface AuthUser {
  userId: UserId;
  role: Role;
  scopes: Scope[];
}

export type AppEnv = {
  Variables: {
    user: AuthUser;
    requestId: string;
  };
};

const USER_ID = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
const DEV_TOKEN =
  /^dev:(usr_[0-9A-HJKMNP-TV-Z]{26})(?::(student|instructor|admin))?(?::([a-z]+:[a-z:]+(?:,[a-z:]+)*))?$/;

/**
 * Filters claim scopes to the registry.
 * The fallback is explicit: first-party sessions may default to every scope,
 * delegated tokens must fail closed.
 */
export const toScopes = (
  values: string[],
  fallback: readonly Scope[],
): Scope[] => {
  const filtered = values.filter((value): value is Scope =>
    (FIRST_PARTY_SCOPES as readonly string[]).includes(value),
  );
  return filtered.length > 0 ? filtered : [...fallback];
};

export function clerkScopes(
  claims: Record<string, unknown> | undefined,
): Scope[] {
  if (!claims) return [];
  const scope = Object.hasOwn(claims, 'scope');
  const scp = Object.hasOwn(claims, 'scp');
  if (!scope && !scp) return [...FIRST_PARTY_SCOPES];
  if (scope && scp) return [];
  const raw = scope ? claims['scope'] : claims['scp'];
  return explicitScopes(raw);
}

function explicitScopes(raw: unknown): Scope[] {
  const values = typeof raw === 'string' ? raw.split(' ') : raw;
  if (
    !Array.isArray(values) ||
    !values.every((s) => typeof s === 'string' && /^\S+$/.test(s))
  )
    return [];
  return toScopes(values, []);
}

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
        // An explicit dev scope list fails closed; only an absent one defaults.
        scopes:
          match[3] === undefined
            ? [...FIRST_PARTY_SCOPES]
            : toScopes(match[3].split(','), []),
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
    let scopes: Scope[] = [];
    try {
      const { payload } = await jwtVerify(token, jwks, {
        ...(config.JWT_ISSUER ? { issuer: config.JWT_ISSUER } : {}),
        ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
      });
      sub = payload.sub;
      const raw = payload['scope'] ?? payload['scp'];
      // Delegated tokens fail closed when the scope claim is absent or unknown.
      scopes = explicitScopes(raw);
    } catch {
      throw new ApiError('UNAUTHENTICATED', 'Invalid or expired token.');
    }

    // Never swallow downstream errors as 401.
    if (!sub || !USER_ID.test(sub))
      throw new ApiError('UNAUTHENTICATED', 'Invalid subject.');
    c.set('user', { userId: sub as UserId, role: 'student', scopes });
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

    if (!store.provisionClerk) throw new Error('Identity store required');
    const { userId } = await store.provisionClerk(auth.userId, email);
    const roles = await runWithUser(userId, () =>
      store.withTransaction((tx) => tx.getRoles(userId)),
    );
    const user = {
      userId,
      role: highestRole(roles),
      scopes: clerkScopes(claims),
    };

    c.set('user', user);
    await next();
  });
}
