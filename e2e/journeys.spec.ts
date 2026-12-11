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

test('J1 · course overview snapshot (desktop)', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot('course-overview.png', {
    fullPage: true,
  });
});

test('J2 · enrollment dialog snapshot', async ({ page }) => {
  await page.getByRole('button', { name: /enroll in this cohort/i }).click();
  const dialog = page.locator('#enroll-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveScreenshot('enroll-dialog.png', {
    mask: [page.locator('#enroll-expiry')],
  });
});

test('J3 · tabs move with the keyboard', async ({ page }) => {
  const missions = page.getByRole('tab', { name: 'Missions' });
  await missions.focus();
  await page.keyboard.press('ArrowRight');
  const notes = page.getByRole('tab', { name: 'Notes' });
  await expect(notes).toBeFocused();
  await expect(notes).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(missions).toBeFocused();
});

test('J4 · evidence form validates and saves', async ({ page }) => {
  await page.getByRole('button', { name: /save evidence draft/i }).click();
  await expect(page.locator('#commit')).toHaveAttribute('aria-invalid', 'true');

  await page.locator('#commit').fill('a1b2c3d');
  await page
    .locator('#summary')
    .fill('This summary is definitely longer than twenty five characters.');
  await page.getByRole('button', { name: /save evidence draft/i }).click();

  await expect(page.locator('#form-status')).toContainText(/draft saved/i);
});

test('J5 · mentor gives calibrated advice', async ({ page }) => {
  await page.getByRole('button', { name: /ask for a hint/i }).click();
  await expect(page.locator('#mentor-text')).toContainText(/hint/i);
  await expect(page.locator('#mentor-meta')).toContainText(/confidence/i);
  await expect(page.locator('#mentor-meta')).toContainText(/source/i);
});

test('J6 · light theme snapshot', async ({ page }) => {
  await page.getByRole('button', { name: /dark theme/i }).click();
  await expect(page).toHaveScreenshot('course-overview-light.png', {
    fullPage: true,
  });
});

test('J7 · mobile 320px snapshot', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(page).toHaveScreenshot('course-overview-320.png', {
    fullPage: true,
  });
});

test('J8 · destructive delete dialog has no axe violations', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(page.locator('#delete-dialog')).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('J9 · light theme has no axe violations', async ({ page }) => {
  await page.getByRole('button', { name: /dark theme/i }).click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('J10 · light theme dialog has no axe violations', async ({ page }) => {
  await page.getByRole('button', { name: /dark theme/i }).click();
  await page.getByRole('button', { name: /enroll in this cohort/i }).click();
  await expect(page.locator('#enroll-dialog')).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
