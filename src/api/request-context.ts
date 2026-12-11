import { AsyncLocalStorage } from 'node:async_hooks';
import type { UserId } from '../contracts/enrollment';

interface RequestContext {
  userId: UserId;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs the rest of a request with the authenticated user in context. */
export function runWithUser<T>(userId: UserId, fn: () => T): T {
  return storage.run({ userId }, fn);
}

/** The acting user, when a request context is active. */
export function currentUserId(): UserId | undefined {
  return storage.getStore()?.userId;
}
