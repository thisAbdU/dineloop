import { expect, test, type Page } from '@playwright/test';
import { firstTableSlug } from './helpers/demo-db';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * The operator workspace against a real browser and a real database.
 *
 * The centrepiece is the full round trip the phase requires: a guest joins at a
 * table, orders, staff complete it, the guest leaves feedback, a case opens,
 * the guest returns, and staff redeem the reward — with the overview figures
 * moving by the amounts those actions actually produced.
 */

const TABLE = firstTableSlug();
const PASSWORD = E2E_STAFF_PASSWORD;

function freshEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

/**
 * Opens the workspace navigation when it is collapsed.
 *
 * The sidebar is permanent on desktop and sits behind a disclosure on a phone,
 * so anything reaching for a nav control has to go through here.
 */
async function openNav(page: Page) {
  const toggle = page.getByRole('button', { name: 'Menu' });
  if (await toggle.isVisible().catch(() => false)) await toggle.click();
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('manager');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Joins at the table and returns the reward code shown in the wallet. */
async function joinAsGuest(page: Page, name: string): Promise<string> {
  await page.goto(`/r/${TABLE}`);
  await page.getByRole('button', { name: 'Add my reward' }).click();

  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('textbox', { name: 'First name' }).fill(name);
  await sheet.getByRole('textbox', { name: 'Email' }).fill(freshEmail(name.toLowerCase()));
  await sheet.getByRole('button', { name: 'Add my reward' }).click();

  await expect(page).toHaveURL(new RegExp(`/r/${TABLE}/rewards$`));
  const code = await page.getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/).textContent();
  return code!.trim();
}

async function placeOrder(page: Page): Promise<void> {
  await page.goto(`/r/${TABLE}`);
  await page.locator('main').getByRole('button', { name: /^Add / }).first().click();
  await page.getByRole('button', { name: 'Review order' }).click();

  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'Send order to staff' }).click();
  await expect(sheet.getByText('Order request sent to staff.')).toBeVisible();
}

test.describe('authorization', () => {
  const PAGES = ['/app', '/app/guests', '/app/orders', '/app/feedback', '/app/automation', '/app/menu', '/app/settings'];

  for (const path of PAGES) {
    test(`${path} redirects a signed-out visitor`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test('staff API handlers refuse an unauthenticated caller', async ({ request }) => {
    const calls = [
      request.post('/api/staff/orders', { data: { orderId: 'x', action: 'complete' } }),
      request.post('/api/staff/rewards/redeem', { data: { orderId: 'x', code: 'ABCDE-FGHIJ' } }),
      request.post('/api/staff/cases', { data: { caseId: 'x', note: 'handled' } }),
      request.patch('/api/staff/menu', { data: { menuItemId: 'x', priceMinor: 1, available: true, rewardEligible: false } }),
      request.get(`/api/staff/tables/${TABLE}/qr`),
    ];

    for (const response of await Promise.all(calls)) {
      expect(response.status(), response.url()).toBe(401);
    }
  });

  test('a revoked session stops working immediately', async ({ page }) => {
    await signIn(page);
    await openNav(page);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // The cookie is gone, so the guard sends us back rather than rendering.
    await page.goto('/app/guests');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('round trip', () => {
  test('enrol, order, complete, feedback, return visit, redeem — with real metrics', async ({ page, browser }) => {
    // --- Operator: figures before anything happens -------------------------
    await signIn(page);
    const before = await readFigures(page);

    // --- Guest: join and order from the table ------------------------------
    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    const code = await joinAsGuest(guest, 'Rosa');
    await placeOrder(guest);

    // --- Operator: complete the order --------------------------------------
    await page.goto('/app/orders');
    const firstOpen = page.locator('article', { has: page.getByText('Open') }).first();
    await firstOpen.getByRole('button', { name: 'Complete order' }).click();
    await firstOpen.getByRole('button', { name: 'Yes, complete' }).click();
    await expect(page.getByText('Completed. Visit recorded for this guest.')).toBeVisible();

    const afterVisit = await readFigures(page);
    expect(afterVisit.visits).toBe(before.visits + 1);
    expect(afterVisit.salesMinor).toBeGreaterThan(before.salesMinor);

    // --- Guest: leave a low rating, which opens a case ---------------------
    await guest.goto(`/r/${TABLE}/orders`);
    await guest.getByRole('link', { name: 'How was it?' }).click();
    await guest.getByText('Poor', { exact: true }).click();
    await guest.getByLabel('Anything you would like to add?').fill('The pasta arrived cold.');
    await guest.getByRole('button', { name: 'Send feedback' }).click();
    await expect(guest.getByText(/A manager will look at this personally/)).toBeVisible();

    // --- Operator: the complaint is queued and resolvable ------------------
    await page.goto('/app/feedback');
    await expect(page.getByText('The pasta arrived cold.').first()).toBeVisible();
    await expect(page.getByText('Open case').first()).toBeVisible();

    await page.goto('/app');
    await expect(page.getByText(/Rosa needs a reply/).first()).toBeVisible();

    // --- Guest: a second visit, which is what a reward may redeem on -------
    await placeOrder(guest);
    await page.goto('/app/orders');
    const secondOpen = page.locator('article', { has: page.getByText('Open') }).first();
    await secondOpen.getByRole('button', { name: 'Complete order' }).click();
    await secondOpen.getByRole('button', { name: 'Yes, complete' }).click();
    await expect(page.getByText('Completed. Visit recorded for this guest.')).toBeVisible();

    // --- Operator: redeem the reward against that later visit --------------
    await page.goto('/app/orders');
    const completed = page.locator('article', { has: page.getByText('Rosa') }).first();
    await completed.getByRole('textbox', { name: 'Redeem a reward' }).fill(code);
    await completed.getByRole('button', { name: 'Redeem' }).click();
    await expect(page.getByText('Reward redeemed against this order.')).toBeVisible();

    const afterRedeem = await readFigures(page);
    expect(afterRedeem.redeemed).toBe(before.redeemed + 1);
    expect(afterRedeem.visits).toBe(before.visits + 2);

    // --- Operator: the guest's own history tells the same story ------------
    await page.goto('/app/guests?q=Rosa');
    await page.getByRole('link', { name: 'Rosa' }).first().click();
    await expect(page.getByText('Reward redeemed').first()).toBeVisible();
    // Appears twice on purpose: once in the open-complaint panel, once in the
    // history timeline.
    await expect(page.getByText('Rated 1/5', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('The pasta arrived cold.').first()).toBeVisible();

    // --- Operator: resolve the case ----------------------------------------
    await page.goto('/app/feedback');
    const open = page.locator('article', { has: page.getByText('Open case') }).first();
    await open.getByLabel('How was this handled?').fill('Called the guest and replaced the dish.');
    await open.getByRole('button', { name: 'Mark resolved' }).click();
    await expect(page.getByText(/Resolved: Called the guest/).first()).toBeVisible();

    await guestContext.close();
  });

  test('the same reward cannot be redeemed twice', async ({ page, browser }) => {
    await signIn(page);

    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    const code = await joinAsGuest(guest, 'Dario');

    // Two completed visits: the first earns the reward, the second may redeem it.
    for (let round = 0; round < 2; round += 1) {
      await placeOrder(guest);
      await page.goto('/app/orders');
      const open = page.locator('article', { has: page.getByText('Open') }).first();
      await open.getByRole('button', { name: 'Complete order' }).click();
      await open.getByRole('button', { name: 'Yes, complete' }).click();
      await expect(page.getByText(/^Completed\./)).toBeVisible();
    }

    await page.goto('/app/orders');
    const cards = page.locator('article', { has: page.getByText('Dario') });
    await cards.first().getByRole('textbox', { name: 'Redeem a reward' }).fill(code);
    await cards.first().getByRole('button', { name: 'Redeem' }).click();
    await expect(page.getByText('Reward redeemed against this order.')).toBeVisible();

    // The second completed order refuses the same code, with the real reason.
    await page.goto('/app/orders');
    const other = page.locator('article', { has: page.getByText('Dario') }).nth(1);
    await other.getByRole('textbox', { name: 'Redeem a reward' }).fill(code);
    await other.getByRole('button', { name: 'Redeem' }).click();
    await expect(other.getByRole('alert')).toHaveText(/already been redeemed/i);

    await guestContext.close();
  });

  test('an unknown reward code is refused without revealing anything', async ({ page, browser }) => {
    await signIn(page);

    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    await joinAsGuest(guest, 'Pia');
    await placeOrder(guest);

    await page.goto('/app/orders');
    const open = page.locator('article', { has: page.getByText('Open') }).first();
    await open.getByRole('button', { name: 'Complete order' }).click();
    await open.getByRole('button', { name: 'Yes, complete' }).click();
    await expect(page.getByText(/^Completed\./)).toBeVisible();

    await page.goto('/app/orders');
    const card = page.locator('article', { has: page.getByText('Pia') }).first();
    await card.getByRole('textbox', { name: 'Redeem a reward' }).fill('ZZZZZ-ZZZZZ');
    await card.getByRole('button', { name: 'Redeem' }).click();
    await expect(card.getByRole('alert')).toHaveText(/not recognised/i);

    await guestContext.close();
  });

  test('cancelling an order records no visit', async ({ page, browser }) => {
    await signIn(page);
    const before = await readFigures(page);

    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    await joinAsGuest(guest, 'Bruno');
    await placeOrder(guest);

    await page.goto('/app/orders');
    const open = page.locator('article', { has: page.getByText('Open') }).first();
    await open.getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByText('Order cancelled.')).toBeVisible();

    const after = await readFigures(page);
    expect(after.visits).toBe(before.visits);
    expect(after.salesMinor).toBe(before.salesMinor);

    // And the guest is told the truth at the table.
    await guest.goto(`/r/${TABLE}/orders`);
    await expect(guest.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(guest.getByRole('link', { name: 'How was it?' })).toHaveCount(0);

    await guestContext.close();
  });
});

test.describe('workspace pages', () => {
  test('guests can be searched, filtered and opened', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/guests');

    await expect(page.getByRole('heading', { name: 'Guests' })).toBeVisible();

    await page.getByLabel('Search by name or email').fill('zzzz-definitely-nobody');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('No guests match')).toBeVisible();

    await page.goto('/app/guests?filter=open-case');
    await expect(page.getByRole('heading', { name: 'Guests' })).toBeVisible();

    // A hand-edited filter falls back to the default rather than erroring.
    await page.goto('/app/guests?filter=not-a-filter&page=abc');
    await expect(page.getByRole('heading', { name: 'Guests' })).toBeVisible();
  });

  test('a menu price change is saved and shown back from the server', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/menu');

    const row = page.locator('tbody tr').first();
    const price = row.getByRole('textbox').first();
    const original = await price.inputValue();
    const next = (Number(original) + 1).toFixed(2);

    await price.fill(next);
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(row.getByText(/^Saved · now /)).toBeVisible();

    await page.reload();
    await expect(page.locator('tbody tr').first().getByRole('textbox').first()).toHaveValue(next);

    // Put it back so the demo data is not left drifting.
    const restored = page.locator('tbody tr').first();
    await restored.getByRole('textbox').first().fill(original);
    await restored.getByRole('button', { name: 'Save' }).click();
    await expect(restored.getByText(/^Saved · now /)).toBeVisible();
  });

  test('a policy change is audited and an out-of-range value is refused', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    const cooldown = page.getByLabel('Cooldown between contacts (days)');
    const original = await cooldown.inputValue();
    const next = String(Number(original) + 1);

    await cooldown.fill(next);
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(page.getByText(new RegExp(`cooldownDays ${original} → ${next}`))).toBeVisible();
    await expect(page.getByText(new RegExp(`cooldownDays: ${original} → ${next}`))).toBeVisible();

    // Saving the same values again is reported as a no-op, not as a save.
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(page.getByText('Nothing changed.')).toBeVisible();

    // The server rejects a value the form's own min would have blocked.
    const response = await page.request.patch('/api/staff/policy', {
      data: {
        autoMode: false,
        rewardExpirationDays: 14,
        reminderWindowDays: 3,
        cooldownDays: 0,
        maxPromosPerGuest30Days: 2,
        maxPromosPerRun: 9999,
        maxPromosPerDay: 10,
        offerTerms: 'Complimentary bruschetta with any main course.',
      },
    });
    expect(response.status()).toBe(422);

    await cooldown.fill(original);
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(page.getByText(new RegExp(`cooldownDays ${next} → ${original}`))).toBeVisible();
  });

  test('follow-ups state which decider ran and whether anything can be sent', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    // Phase 04 built the decision service, so Run check is real.
    await expect(page.getByRole('button', { name: 'Run check' })).toBeVisible();

    // With no key configured, the page says the fixture decides and that
    // nothing can leave the machine — never that a model is involved.
    await expect(page.getByText(/labelled fixture decider/)).toBeVisible();
    await expect(page.getByText(/Live sending is disabled/)).toBeVisible();
  });

  test('settings never claims a provider is connected', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    await expect(page.getByText('Not configured').first()).toBeVisible();
    // Phase 05 replaced this panel with a probe-backed one; the wording moved
    // but the rule did not.
    await expect(page.getByText(/A key being present is not a working connection/)).toBeVisible();
    await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
  });

  test('the sidebar stays in view while a long table scrolls', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'The sidebar collapses into a disclosure on a phone.');

    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto('/app/guests');

    const nav = page.getByRole('navigation', { name: 'Workspace' });
    const before = (await nav.boundingBox())!;

    await page.mouse.wheel(0, 2000);
    await page.waitForFunction(() => window.scrollY > 100);

    // Sticky, not merely tall: it has not travelled up with the document, and
    // the operator block at its foot is still reachable.
    const after = (await nav.boundingBox())!;
    expect(after.y).toBeCloseTo(before.y, 0);
    await expect(nav.getByRole('link', { name: 'Overview' })).toBeInViewport();
    await expect(nav.getByText('Bella Casa manager')).toBeInViewport();
  });

  test('the overview names the signed-in operator', async ({ page }) => {
    await signIn(page);
    await page.goto('/app');

    // Initials of the real account name, not a stock face — and the mark
    // names itself rather than reading out a bare "BC".
    const avatar = page.getByRole('img', { name: 'Signed in as Bella Casa manager' });
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveText('BC');
  });

  test('a table QR code renders for staff', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    // Pinned by index: filtering on the button label would stop matching the
    // moment the label flips to "Hide code".
    const firstTable = page.locator('li', { has: page.getByRole('button', { name: /code$/ }) }).first();
    await firstTable.getByRole('button', { name: 'Show code' }).click();

    const image = firstTable.getByRole('img');
    await expect(image).toBeVisible();

    const response = await page.request.get((await image.getAttribute('src'))!);
    expect(response.headers()['content-type']).toContain('image/svg+xml');
    expect(await response.text()).toContain('<svg');
  });

  test('the workspace navigates on a phone through the disclosure', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'mobile layout only');

    await signIn(page);
    await openNav(page);
    await page.getByRole('link', { name: 'Guests' }).click();

    await expect(page).toHaveURL(/\/app\/guests$/);
    await expect(page.getByRole('heading', { name: 'Guests' })).toBeVisible();
  });
});

/**
 * Reads the overview metric strip as numbers.
 *
 * Each figure renders as label / value / note, so the value is read from its
 * own element. Reading the whole tile's text would splice the note into the
 * number — the note under "Rewards redeemed" begins with a digit.
 */
async function readFigures(page: Page): Promise<{ salesMinor: number; visits: number; redeemed: number }> {
  await page.goto('/app');
  const strip = page.getByRole('region', { name: 'Key figures' });

  const valueFor = async (label: string): Promise<string> => {
    const tile = strip.locator('div').filter({ hasText: new RegExp(`^${label}`) }).first();
    return (await tile.locator('p').nth(1).textContent())!.trim();
  };

  const sales = await valueFor('Completed sales');
  const visits = await valueFor('Visits today');
  const redeemed = await valueFor('Rewards redeemed');

  return {
    salesMinor: Math.round(Number(sales.replace(/[$,]/g, '')) * 100),
    visits: Number(visits),
    redeemed: Number(redeemed),
  };
}
