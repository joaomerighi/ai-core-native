/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { assertGuard, installGuard } from './console-guard';

const URL = 'http://127.0.0.1:4173/prototypes/enrollment/index.html';

test.beforeEach(async ({ page }) => {
  installGuard(page);
  await page.goto(URL);
});

test.afterEach(async ({ page }) => {
  assertGuard(page);
});

test('skip link is the first tab stop', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
});

test('enrollment dialog: initial focus, focus trap and Esc return', async ({
  page,
}) => {
  const trigger = page.getByRole('button', { name: /enroll in this cohort/i });
  await trigger.focus();
  await page.keyboard.press('Enter');

  const dialog = page.locator('#enroll-dialog');
  await expect(dialog).toBeVisible();

  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const confirm = dialog.getByRole('button', { name: 'Enroll' });
  await expect(cancel).toBeFocused();

  await confirm.focus();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test('confirm moves focus to the undo control', async ({ page }) => {
  await page.getByRole('button', { name: /enroll in this cohort/i }).click();
  await page
    .locator('#enroll-dialog')
    .getByRole('button', { name: 'Enroll' })
    .click();

  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast-undo')).toBeFocused();

  await page.locator('#toast-undo').click();
  await expect(
    page.getByRole('button', { name: /enroll in this cohort/i }),
  ).toBeVisible();
});

test('leaving the cohort requires confirmation', async ({ page }) => {
  const trigger = page.locator('#enroll-btn');
  await trigger.click();
  await page
    .locator('#enroll-dialog')
    .getByRole('button', { name: 'Enroll' })
    .click();

  await trigger.click();
  const dialog = page.locator('#enroll-dialog');
  await expect(
    dialog.getByRole('heading', { name: /leave the cohort/i }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Leave cohort' }).click();

  await expect(trigger).toHaveText(/enroll in this cohort/i);
});

test('destructive delete requires typed confirmation', async ({ page }) => {
  await page.getByRole('button', { name: 'Delete draft' }).click();

  const dialog = page.locator('#delete-dialog');
  const confirm = dialog.getByRole('button', { name: 'Delete draft' });
  await expect(confirm).toBeDisabled();

  await page.getByLabel(/type “delete draft” to confirm/i).fill('delete draft');
  await expect(confirm).toBeEnabled();

  await confirm.click();
  await expect(page.locator('#draft-panel')).toBeHidden();
  await expect(page.locator('#evidence-title')).toBeFocused();
});

test('an expired confirmation fails closed', async ({ page }) => {
  await page.getByRole('button', { name: /enroll in this cohort/i }).click();
  await page.locator('#enroll-dialog').evaluate((el) => {
    (el as HTMLElement).dataset['expiresAt'] = '0';
  });
  await page
    .locator('#enroll-dialog')
    .getByRole('button', { name: 'Enroll' })
    .click();

  await expect(page.locator('#enroll-status')).toHaveText(/expired/i);
  await expect(
    page.getByRole('button', { name: /enroll in this cohort/i }),
  ).toBeVisible();
  await expect(page.locator('#toast')).toBeHidden();
});

test('theme toggle changes the rendered background (dark is the default)', async ({
  page,
}) => {
  const background = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  expect(await background()).toBe('rgb(2, 6, 23)');
  await page.getByRole('button', { name: /dark theme/i }).click();
  expect(await background()).toBe('rgb(248, 250, 252)');
});

test('reflows at 320px without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const overflows = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflows).toBe(false);
});

test('has no axe violations', async ({ page }) => {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('has no axe violations with the enrollment dialog open', async ({
  page,
}) => {
  await page.getByRole('button', { name: /enroll in this cohort/i }).click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
