import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { describe, expect, it } from 'vitest';
import {
  type AppEnv,
  authMiddleware,
  FIRST_PARTY_SCOPES,
} from '../src/api/auth';
import { loadConfig } from '../src/api/config';
import { ApiError } from '../src/api/errors';

const UID = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1';

const run = async (token: string) => {
  const app = new Hono<AppEnv>();
  app.use('*', authMiddleware(loadConfig({ AUTH_MODE: 'dev' })));
  app.onError((error, c) =>
    c.json(
      { error: error.message },
      error instanceof ApiError ? (error.status as ContentfulStatusCode) : 500,
    ),
  );
  app.get('/', (c) => c.json(c.get('user')));
  const response = await app.request('/', {
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.json() };
};

describe('dev auth token', () => {
  it('defaults to a student with first-party scopes', async () => {
    const { status, body } = await run(`dev:${UID}`);
    expect(status).toBe(200);
    expect(body.userId).toBe(UID);
    expect(body.role).toBe('student');
    expect(body.scopes).toEqual(FIRST_PARTY_SCOPES);
  });

  it('parses a role and an explicit scope list', async () => {
    const { body } = await run(
      `dev:${UID}:instructor:course:read,enrollment:write`,
    );
    expect(body.role).toBe('instructor');
    expect(body.scopes).toEqual(['course:read', 'enrollment:write']);
  });

  it('fails closed on an explicit dev scope list with no known scope', async () => {
    const { body } = await run(`dev:${UID}:student:unknown:scope`);
    expect(body.scopes).toEqual([]);
  });

  it.each([
    ['short id', 'dev:usr_01JABCDEFGHJKMNPQRSTVWXYZ'],
    ['long id', 'dev:usr_01JABCDEFGHJKMNPQRSTVWXYZ12'],
    ['lowercase id', 'dev:usr_01jabcdefghjkmnpqrstvwxyz1'],
    ['excluded letter I', 'dev:usr_01JABCDEFGHJKMNPQRSTVWXYI1'],
    ['unknown role', `dev:${UID}:owner`],
    ['trailing colon', `dev:${UID}:`],
    ['no prefix', UID],
  ])('rejects %s', async (_label, token) => {
    expect((await run(token)).status).toBe(401);
  });

  it('rejects a missing or non-Bearer authorization header', async () => {
    const app = new Hono<AppEnv>();
    app.use('*', authMiddleware(loadConfig({ AUTH_MODE: 'dev' })));
    app.get('/', (c) => c.json({}));
    app.onError((error, c) =>
      c.json(
        { error: error.message },
        error instanceof ApiError
          ? (error.status as ContentfulStatusCode)
          : 500,
      ),
    );
    expect((await app.request('/')).status).toBe(401);
    expect(
      (
        await app.request('/', {
          headers: { authorization: `Basic ${UID}` },
        })
      ).status,
    ).toBe(401);
  });
});
