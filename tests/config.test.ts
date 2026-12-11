import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/api/config';

describe('config', () => {
  it('rejects dev auth in production', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', AUTH_MODE: 'dev' }),
    ).toThrow(/dev auth is forbidden/i);
  });

  it('requires the Clerk secret in Clerk mode', () => {
    expect(() => loadConfig({ AUTH_MODE: 'clerk' })).toThrow(
      /CLERK_SECRET_KEY/,
    );
  });

  it('requires issuer and audience in JWKS mode', () => {
    expect(() =>
      loadConfig({
        AUTH_MODE: 'jwks',
        JWKS_URL: 'https://idp.example/jwks.json',
      }),
    ).toThrow(/JWT_ISSUER/);
  });

  it('accepts an explicit production configuration', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      AUTH_MODE: 'clerk',
      CLERK_SECRET_KEY: 'sk_test_placeholder',
    });
    expect(config.AUTH_MODE).toBe('clerk');
  });
});
