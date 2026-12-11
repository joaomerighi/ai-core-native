import { expect, type Page } from '@playwright/test';

interface Guard {
  consoleErrors: string[];
  failedRequests: string[];
}

const guards = new WeakMap<Page, Guard>();

/** Collects console errors, page errors and failed requests for a page. */
export function installGuard(page: Page): void {
  const guard: Guard = { consoleErrors: [], failedRequests: [] };
  guards.set(page, guard);

  page.on('console', (message) => {
    if (message.type() === 'error') guard.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => guard.consoleErrors.push(error.message));
  page.on('requestfailed', (request) => {
    guard.failedRequests.push(`${request.method()} ${request.url()}`);
  });
}

/** Fails the test if anything was collected. */
export function assertGuard(page: Page): void {
  const guard = guards.get(page);
  expect(guard, 'guard installed').toBeTruthy();
  expect(guard?.consoleErrors ?? [], 'console errors').toEqual([]);
  expect(guard?.failedRequests ?? [], 'failed requests').toEqual([]);
}
