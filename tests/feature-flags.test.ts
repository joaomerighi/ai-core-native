import { describe, expect, it } from 'vitest';
import { isEnabled, parseFlags } from '../src/api/feature-flags';

describe('feature flags', () => {
  it('is off by default', () => {
    expect(parseFlags(undefined).size).toBe(0);
    expect(isEnabled('mentor_hints', {})).toBe(false);
  });

  it('enables only listed flags, trimming and deduplicating', () => {
    const flags = parseFlags(' mentor_hints , mentor_hints,agent_delegation ');
    expect([...flags]).toEqual(['mentor_hints', 'agent_delegation']);
    expect(
      isEnabled('agent_delegation', { FEATURE_FLAGS: 'agent_delegation' }),
    ).toBe(true);
  });

  it('fails closed on an unknown flag', () => {
    expect(() => parseFlags('mentor_hints,mentor_hint')).toThrow(
      /Unknown feature flag/,
    );
    expect(() =>
      isEnabled('mentor_hints', { FEATURE_FLAGS: 'typo' }),
    ).toThrow();
  });

  it('kills every flag when the allowlist is emptied', () => {
    const env = { FEATURE_FLAGS: 'mentor_hints' };
    expect(isEnabled('mentor_hints', env)).toBe(true);
    env.FEATURE_FLAGS = '';
    expect(isEnabled('mentor_hints', env)).toBe(false);
  });
});
