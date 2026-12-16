import { expect, test, type Page } from '@playwright/test';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * The integration surface with no credentials configured — which is the state
 * this environment is actually in.
 *
 * The point of these tests is that an unconfigured provider says so plainly and
 * refuses to act, rather than appearing to work.
 */

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('manager');
  await page.getByLabel('Password').fill(E2E_STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test.describe('integrations without credentials', () => {
  test('reports not configured and never claims a connection', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    await expect(page.getByText('Not configured').first()).toBeVisible();
    await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/A key being present is not a working connection/)).toBeVisible();
  });

  test('the read-only check runs and reports the absence honestly', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    await page.getByRole('button', { name: 'Check connections' }).click();

    // Still not configured afterwards — the probe cannot invent a connection.
    await expect(page.getByText(/NOT_CONFIGURED/).first()).toBeVisible();
    await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
  });

  test('menu import is disabled and explains what is missing', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    await expect(page.getByRole('button', { name: 'Preview import' })).toBeDisabled();
    await expect(
      page.getByText(/Set GOOGLE_APPLICATION_CREDENTIALS and GOOGLE_SHEET_ID/),
    ).toBeVisible();
  });

  test('the import endpoint refuses rather than half-importing', async ({ page }) => {
    await signIn(page);

    const response = await page.request.post('/api/staff/integrations/menu-import', {
      data: { mode: 'apply' },
    });

    expect(response.status()).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toMatch(/not configured/i);
  });

  test('staff endpoints refuse an unauthenticated caller', async ({ request }) => {
    const calls = [
      request.post('/api/staff/integrations/probe'),
      request.post('/api/staff/integrations/menu-import', { data: { mode: 'preview' } }),
      request.post('/api/staff/integrations/report-export', { data: { mode: 'preview', days: 7 } }),
    ];

    for (const response of await Promise.all(calls)) {
      expect(response.status(), response.url()).toBe(401);
    }
  });
});

test.describe('report export', () => {
  test('previews real rows without any spreadsheet configured', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    await page.getByLabel('Days', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Preview rows' }).click();

    // The report is built from the database, so a preview works with no provider.
    // The preview shows the exported header verbatim, not a JS-shaped one.
    await expect(page.getByRole('columnheader', { name: 'completed_orders' })).toBeVisible();
    await expect(page.locator('table tbody tr')).toHaveCount(3);
  });

  test('the previewed rows carry no guest identity', async ({ page }) => {
    await signIn(page);

    const response = await page.request.post('/api/staff/integrations/report-export', {
      data: { mode: 'preview', days: 7 },
    });
    expect(response.ok()).toBeTruthy();

    const text = await response.text();
    expect(text).not.toContain('@');
    expect(text).not.toMatch(/[A-Z0-9]{5}-[A-Z0-9]{5}/);
    // Accepted and simulated are reported as separate columns, never merged.
    expect(text).toContain('accepted_promotions');
    expect(text).toContain('simulated_promotions');
  });

  test('exporting without a spreadsheet is refused, not faked', async ({ page }) => {
    await signIn(page);

    const response = await page.request.post('/api/staff/integrations/report-export', {
      data: { mode: 'export', days: 3 },
    });

    expect(response.status()).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toMatch(/not configured/i);
  });

  test('refuses a day count outside the supported range', async ({ page }) => {
    await signIn(page);

    for (const days of [0, 91]) {
      const response = await page.request.post('/api/staff/integrations/report-export', {
        data: { mode: 'preview', days },
      });
      expect(response.status(), String(days)).toBe(422);
    }
  });
});
