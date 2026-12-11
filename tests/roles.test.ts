import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../src/api/in-memory-store';
import type { UserId } from '../src/contracts/enrollment';
import { highestRole } from '../src/contracts/roles';

const USER = 'usr_01JABCDEFGHJKMNPQRSTVWXYZ1' as UserId;

describe('roles', () => {
  it('defaults to student', () => {
    expect(highestRole([])).toBe('student');
  });

  it('returns the most privileged role', () => {
    expect(highestRole(['student', 'instructor'])).toBe('instructor');
    expect(highestRole(['instructor', 'admin', 'student'])).toBe('admin');
  });

  it('reads active roles from the store', async () => {
    const store = new InMemoryStore();
    store.roles.set(USER, ['instructor']);
    const roles = await store.withTransaction((tx) => tx.getRoles(USER));
    expect(roles).toEqual(['instructor']);
  });
});
