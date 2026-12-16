import { expect, test } from '@playwright/test';
import { firstTableSlug } from './helpers/demo-db';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * Captures the guest surfaces at the widths the design system asks to compare.
 * Run with `npx playwright test screenshots --project=desktop`; the files land
 * in `tmp/screens/` and are git-ignored.
 */

const TABLE = firstTableSlug();
const WIDTHS = [375, 390, 768, 1440];

test.describe('visual capture', () => {
  for (const width of WIDTHS) {
    test(`guest menu at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/r/${TABLE}`);
      await expect(page.getByRole('heading', { name: 'Bella Casa', level: 1 })).toBeVisible();
      // caret: 'initial' leaves the page untouched; the default injects a
      // caret-color style that shows up as a hydration diff in the dev overlay.
      await page.screenshot({ path: `tmp/screens/menu-${width}.png`, fullPage: true, caret: 'initial' });
    });
  }

  test('guest menu with a full basket at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.locator('main').getByRole('button', { name: /^Add / }).first().click();
    await expect(page.getByText('1 item')).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/menu-basket-390.png' });

    await page.getByRole('button', { name: 'Review order' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/order-sheet-390.png' });
  });

  test('menu assistant sheet at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Ask about the menu' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'What would you like to know?' }).fill('something with tomato');
    await sheet.getByRole('button', { name: 'Ask' }).click();
    await expect(sheet.getByText(/Fixture \(no model\)/)).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/assistant-390.png' });
  });

  test('wallet at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'First name' }).fill('Screenshot');
    await sheet
      .getByRole('textbox', { name: 'Email' })
      .fill(`screens-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`);
    await sheet.getByRole('button', { name: 'Add my reward' }).click();

    await expect(page.getByRole('heading', { name: 'Your reward' })).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/wallet-390.png', fullPage: true });
  });

  test('join sheet at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/join-390.png' });
  });

  test('order status at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.locator('main').getByRole('button', { name: /^Add / }).first().click();
    await page.getByRole('button', { name: 'Review order' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('button', { name: 'Send order to staff' }).click();
    await sheet.getByRole('link', { name: 'Track this order' }).click();

    await expect(page.getByText('Sent to staff')).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/orders-390.png', fullPage: true });
  });

  test('unknown table at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/r/not-a-real-table');
    await page.screenshot({ path: 'tmp/screens/unknown-table-390.png' });
  });
});


test.describe('workspace capture', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Username').fill('manager');
    await page.getByLabel('Password').fill(E2E_STAFF_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app$/);
  });

  for (const [name, path] of [
    ['overview', '/app'],
    ['guests', '/app/guests'],
    ['orders', '/app/orders'],
    ['feedback', '/app/feedback'],
    ['automation', '/app/automation'],
    ['menu', '/app/menu'],
    ['settings', '/app/settings'],
  ] as const) {
    test(`${name} at 1440`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await page.screenshot({ path: `tmp/screens/staff-${name}-1440.png`, fullPage: true, caret: 'initial' });
    });
  }

  test('guest detail at 1440', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/guests');
    await page.locator('tbody tr').first().getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/staff-guest-detail-1440.png', fullPage: true, caret: 'initial' });
  });

  test('follow-ups after a run at 1440', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/automation');
    await page.getByRole('button', { name: 'Run check' }).click();
    await expect(page.getByText(/guests evaluated ·/)).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: 'tmp/screens/staff-followups-run-1440.png', fullPage: true, caret: 'initial' });
  });

  test('overview at 768 and 390', async ({ page }) => {
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/app');
      await expect(page.getByRole('heading', { name: /Today at/ })).toBeVisible();
      await page.screenshot({ path: `tmp/screens/staff-overview-${width}.png`, fullPage: true, caret: 'initial' });
    }
  });

  test('guests and orders at 768', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    for (const [name, path] of [
      ['guests', '/app/guests'],
      ['orders', '/app/orders'],
      ['settings', '/app/settings'],
    ] as const) {
      await page.goto(path);
      await page.screenshot({ path: `tmp/screens/staff-${name}-768.png`, fullPage: true, caret: 'initial' });
    }
  });

  /**
   * The body must never scroll sideways. A table that needs more width scrolls
   * inside its own container; the page itself does not.
   */
  test('no horizontal body overflow on any page', async ({ page }) => {
    const paths = [
      '/app',
      '/app/guests',
      '/app/orders',
      '/app/feedback',
      '/app/automation',
      '/app/menu',
      '/app/settings',
    ];

    for (const width of [375, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of paths) {
        await page.goto(path);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width}`).toBeLessThanOrEqual(0);
      }
    }
  });
});
