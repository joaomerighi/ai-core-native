import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clerkScopes, FIRST_PARTY_SCOPES, toScopes } from '../src/api/auth';
import { FEATURE_FLAGS, parseFlags } from '../src/api/feature-flags';
import { ERROR_STATUS } from '../src/contracts/enrollment';
import { progressPercent } from '../src/domain/progress';

describe('properties', () => {
  it('never returns a scope outside the first-party registry', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string()),
        fc.array(fc.constantFrom(...FIRST_PARTY_SCOPES)),
        (values, fallback) => {
          const result = toScopes(values, fallback);
          return result.every((scope) => FIRST_PARTY_SCOPES.includes(scope));
        },
      ),
    );
  });

  it('fails closed for any explicit Clerk scope claim that is not a clean token list', () => {
    const registry = new Set<string>(FIRST_PARTY_SCOPES);
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const result = clerkScopes({ scope: raw });
        const clean =
          (typeof raw === 'string' &&
            raw.split(' ').every((s) => s.length > 0)) ||
          (Array.isArray(raw) &&
            raw.length > 0 &&
            raw.every((s) => typeof s === 'string' && /^\S+$/.test(s)));
        if (!clean) return result.length === 0;
        return result.every((scope) => registry.has(scope));
      }),
    );
  });

  it('parses only registered flags, or throws', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        try {
          const flags = parseFlags(raw);
          return [...flags].every((flag) =>
            (FEATURE_FLAGS as readonly string[]).includes(flag),
          );
        } catch {
          return raw
            .split(',')
            .map((part) => part.trim())
            .some(
              (part) =>
                part && !(FEATURE_FLAGS as readonly string[]).includes(part),
            );
        }
      }),
    );
  });

  it('floors exactly like integer math', () => {
    expect(progressPercent(29, 100)).toBe(29);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 1, max: 500 }),
        (raw, mandatory) => {
          const approved = Math.min(raw, mandatory);
          return (
            progressPercent(approved, mandatory) ===
            Math.floor((approved * 100) / mandatory)
          );
        },
      ),
    );
  });

  it('maps every error code to a valid HTTP error status', () => {
    for (const [code, status] of Object.entries(ERROR_STATUS)) {
      expect(code).toMatch(/^[A-Z_]+$/);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(600);
    }
  });
});
