import { expect, test } from '@playwright/test';

/**
 * Phase 01 smoke: the app boots, the health endpoint tells the truth, and the
 * workspace is closed to anyone without a session. Guest and operator journeys
 * arrive with the pages that serve them, in phases 02 and 03.
 */

test('health endpoint reports a seeded database and no live sending', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);

  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.database).toBe('ok');
  expect(body.seeded).toBe(true);
  expect(body.liveSendingAllowed).toBe(false);

  // No secret, path or connection string may appear in a public response.
  const serialised = JSON.stringify(body);
  expect(serialised).not.toContain('file:');
  expect(serialised).not.toMatch(/scrypt\$/);
  expect(serialised).not.toContain('SESSION_SECRET');
});

test('the workspace redirects an unauthenticated visitor to sign in', async ({ page }) => {
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in to the workspace' })).toBeVisible();
});

test('the sign-in form rejects wrong details without revealing whether the user exists', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username').fill('manager');
  await page.getByLabel('Password').fill('definitely-not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Scoped to the form: Next renders its own role="alert" route announcer on the page.
  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'Those details did not match. Please try again.',
  );
  await expect(page).toHaveURL(/\/login$/);
});

test('the sign-in form is reachable and operable by keyboard', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
});
