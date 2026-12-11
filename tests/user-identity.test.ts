import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../src/api/in-memory-store';

const provision = (store: InMemoryStore, subject: string) =>
  store.withTransaction((tx) =>
    tx.findOrProvisionUser({ provider: 'clerk', subject, email: null }),
  );

describe('user identities', () => {
  it('provisions once and reuses the identity', async () => {
    const store = new InMemoryStore();
    const first = await provision(store, 'user_123');
    const second = await provision(store, 'user_123');

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.userId).toBe(first.userId);
  });

  it('isolates different subjects', async () => {
    const store = new InMemoryStore();
    const a = await provision(store, 'user_a');
    const b = await provision(store, 'user_b');

    expect(a.userId).not.toBe(b.userId);
  });

  it('rolls back a provisioning inside a failed transaction', async () => {
    const store = new InMemoryStore();
    await expect(
      store.withTransaction(async (tx) => {
        await tx.findOrProvisionUser({
          provider: 'clerk',
          subject: 'user_x',
          email: null,
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const after = await provision(store, 'user_x');
    expect(after.created).toBe(true);
  });
});
