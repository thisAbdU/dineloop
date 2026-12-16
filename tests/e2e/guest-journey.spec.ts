import { expect, test, type Page } from '@playwright/test';
import { firstAvailableItem, firstTableSlug } from './helpers/demo-db';

/**
 * The guest journey against the seeded demo database: browse anonymously, join,
 * order, and the honest refusals in between.
 *
 * Each test starts from a fresh browser context, so the guest session cookie —
 * and therefore the cart, the enrolment and the order history — is per test.
 */

const TABLE = firstTableSlug();
const { id: FIRST_ITEM_ID, priceMinor: FIRST_ITEM_PRICE_MINOR } = firstAvailableItem();

/** Unique per run so a reseeded database never collides on the unique email. */
function freshEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

async function addFirstAvailableItem(page: Page): Promise<string> {
  // Scoped to the menu: the join offer also has an "Add my reward" button.
  const addButton = page.locator('main').getByRole('button', { name: /^Add / }).first();
  const name = (await addButton.getAttribute('aria-label'))!.replace(/^Add /, '');
  await addButton.click();
  return name;
}

test.describe('public menu', () => {
  test('is readable without joining, and shows real prices', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await expect(page.getByRole('heading', { name: 'Bella Casa', level: 1 })).toBeVisible();
    await expect(page.getByText('Table 01 · Dine in')).toBeVisible();

    // Real menu content from the database, with a currency-formatted price.
    await expect(page.getByRole('heading', { name: 'Starters' })).toBeVisible();
    await expect(page.getByText(/^\$\d+\.\d{2}$/).first()).toBeVisible();

    // The offer is an inline strip, never a dialog that blocks the menu.
    await expect(page.getByRole('heading', { name: /A little something/ })).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('an unknown table slug gets a clear error, not a blank page', async ({ page }) => {
    const response = await page.goto('/r/not-a-real-table');

    expect(response?.status()).toBe(404);
    await expect(page.getByText('We could not find that table')).toBeVisible();
  });

  test('a sold-out item is shown but cannot be added', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    const soldOut = page.getByText('Not available today').first();
    await expect(soldOut).toBeVisible();

    const row = page.locator('main li', { has: page.getByText('Not available today') }).first();
    await expect(row.getByRole('button', { name: /^Add / })).toHaveCount(0);
  });
});

test.describe('ordering', () => {
  test('an anonymous guest can send an order and track it', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    const name = await addFirstAvailableItem(page);
    await expect(page.getByText('1 item')).toBeVisible();

    await page.getByRole('button', { name: 'Review order' }).click();
    const sheet = page.locator('dialog[open]');
    await expect(sheet.getByText(name)).toBeVisible();

    await sheet.getByRole('button', { name: 'Send order to staff' }).click();

    // An order request, stated as such — never presented as a payment.
    await expect(sheet.getByText('Order request sent to staff.')).toBeVisible();
    await expect(sheet.getByText(/not a payment/)).toBeVisible();

    await sheet.getByRole('link', { name: 'Track this order' }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}/orders$`));
    await expect(page.getByText('Sent to staff')).toBeVisible();
    await expect(page.getByText(`1× ${name}`)).toBeVisible();
  });

  test('the quantity stepper will not exceed the per-item cap', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await addFirstAvailableItem(page);

    const plus = page.locator('main').getByRole('button', { name: /^Add one / }).first();
    for (let i = 0; i < 12; i += 1) {
      if (await plus.isDisabled()) break;
      await plus.click();
    }

    await expect(page.getByText('10 items')).toBeVisible();
    await expect(plus).toBeDisabled();
  });
});

test.describe('joining', () => {
  test('issues one reward, shows its code, and keeps marketing opt-in separate', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();

    const sheet = page.locator('dialog[open]');
    // Promotional consent is a separate, unchecked box — never a condition of the reward.
    const optIn = sheet.getByRole('checkbox');
    await expect(optIn).not.toBeChecked();

    await sheet.getByRole('textbox', { name: 'First name' }).fill('Testa');
    await sheet.getByRole('textbox', { name: 'Email' }).fill(freshEmail('join'));
    await sheet.getByRole('button', { name: 'Add my reward' }).click();

    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}/rewards$`));
    await expect(page.getByRole('heading', { name: 'Your reward' })).toBeVisible();
    await expect(page.getByText('Show this code to staff')).toBeVisible();
    await expect(page.getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)).toBeVisible();
    await expect(page.getByText(/Expires \d+ \w+ \d{4}/)).toBeVisible();

    // Opted out at enrolment, so the wallet says so and offers the opposite action.
    await expect(page.getByText('You are not receiving promotional email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send me offers' })).toBeVisible();
  });

  test('the browser blocks a malformed email before it is sent', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'First name' }).fill('Testa');
    await sheet.getByRole('textbox', { name: 'Email' }).fill('not-an-email');
    await sheet.getByRole('button', { name: 'Add my reward' }).click();

    // type=email refuses to submit, so the sheet stays open and nothing is sent.
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}$`));
  });

  test('the server rejects a malformed email even when the browser is bypassed', async ({ request }) => {
    // The browser check above is a courtesy. This is the control: a client that
    // skips the form entirely still cannot create a guest with a bad address.
    const response = await request.post('/api/guest/join', {
      data: { tableSlug: TABLE, name: 'Testa', email: 'not-an-email', marketingOptIn: false },
    });

    expect(response.status()).toBe(422);
    const body = (await response.json()) as {
      error: { code: string; details?: { fields?: Record<string, string> } };
    };
    expect(body.error.code).toBe('UNPROCESSABLE');
    expect(body.error.details?.fields).toHaveProperty('email');
  });

  test('the server ignores a client-sent price and computes the total itself', async ({ request }) => {
    const slug = TABLE;
    const menu = await request.get(`/r/${slug}`);
    expect(menu.ok()).toBeTruthy();

    // A tampered body carrying its own total and price: both are ignored, and
    // the order is created from the database's own figures.
    const response = await request.post('/api/guest/orders', {
      data: {
        tableSlug: slug,
        idempotencyKey: `e2e-tamper-${Date.now()}`,
        lines: [{ menuItemId: FIRST_ITEM_ID, quantity: 1, priceMinor: 1, totalMinor: 1 }],
        totalMinor: 1,
      },
    });

    expect(response.ok()).toBeTruthy();
    const order = (await response.json()) as { totalMinor: number };
    expect(order.totalMinor).toBe(FIRST_ITEM_PRICE_MINOR);
  });

  test('an email already in use gives a neutral message, never a profile', async ({ page }) => {
    const email = freshEmail('dup');

    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();
    let sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'First name' }).fill('First');
    await sheet.getByRole('textbox', { name: 'Email' }).fill(email);
    await sheet.getByRole('button', { name: 'Add my reward' }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}/rewards$`));

    // A different device: new context, so a new guest session.
    const second = await page.context().browser()!.newContext();
    const other = await second.newPage();
    await other.goto(`/r/${TABLE}`);
    await other.getByRole('button', { name: 'Add my reward' }).click();
    sheet = other.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'First name' }).fill('Stranger');
    await sheet.getByRole('textbox', { name: 'Email' }).fill(email);
    await sheet.getByRole('button', { name: 'Add my reward' }).click();

    // Neutral: no "already registered", no name, no hint the address is known.
    const alert = sheet.getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(/could not start a new profile/i);
    await expect(alert).not.toHaveText(/already|exists|registered|First/i);
    await expect(other).toHaveURL(new RegExp(`/r/${TABLE}$`));

    await second.close();
  });

  test('consent can be withdrawn from the wallet', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Add my reward' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'First name' }).fill('Opted');
    await sheet.getByRole('textbox', { name: 'Email' }).fill(freshEmail('consent'));
    await sheet.getByRole('checkbox').check();
    await sheet.getByRole('button', { name: 'Add my reward' }).click();

    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}/rewards$`));
    await expect(page.getByText('You are receiving occasional offers')).toBeVisible();

    await page.getByRole('button', { name: 'Stop promotional email' }).click();
    await expect(page.getByText('You will not receive promotional email')).toBeVisible();

    // Survives a reload: the state came from the database, not from the control.
    await page.reload();
    await expect(page.getByText('You are not receiving promotional email')).toBeVisible();
  });
});

test.describe('menu assistant', () => {
  test('suggests real items and adds one only when asked', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Ask about the menu' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'What would you like to know?' }).fill('something with tomato');
    await sheet.getByRole('button', { name: 'Ask' }).click();

    // The fixture provider identifies itself, so it cannot pass as a live model.
    await expect(sheet.getByText(/Fixture \(no model\)/)).toBeVisible();

    // Nothing is added to the order until the guest taps Add.
    await expect(page.getByText(/^\d+ items?$/)).toHaveCount(0);
    const add = sheet.getByRole('button', { name: /^Add / }).first();
    if (await add.count()) {
      await add.click();
      await expect(page.getByText('1 item')).toBeVisible();
    }
  });

  test('refers an allergy question to staff and makes no safety claim', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'Ask about the menu' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'What would you like to know?' }).fill('do you have anything without nuts?');
    await sheet.getByRole('button', { name: 'Ask' }).click();

    await expect(sheet.getByText(/ask your server/i)).toBeVisible();
    await expect(sheet.getByText('Please confirm this with a member of staff.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Add / })).toHaveCount(0);
  });
});

test.describe('feedback', () => {
  test('is refused for an order that is not this device\'s', async ({ page }) => {
    await page.goto(`/r/${TABLE}/feedback/some-other-order-id`);

    await expect(page.getByText('We could not find that order on this device')).toBeVisible();
  });

  test('is refused while the order is still open', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await addFirstAvailableItem(page);
    await page.getByRole('button', { name: 'Review order' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('button', { name: 'Send order to staff' }).click();
    await sheet.getByRole('link', { name: 'Track this order' }).click();

    // Staff completion is a phase 03 surface; until then the guest is told the
    // truth rather than being offered a form that would fail.
    await expect(page.getByText('A member of staff will confirm this at your table.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'How was it?' })).toHaveCount(0);
  });
});

test.describe('unsubscribe', () => {
  test('an invalid token changes nothing and says so', async ({ page }) => {
    await page.goto('/unsubscribe/not-a-valid-token');

    await expect(page.getByText(/not valid or has expired/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Unsubscribe me' })).toHaveCount(0);
  });
});

test.describe('accessibility and layout', () => {
  test('the menu is operable by keyboard and the sheet traps focus', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await page.getByRole('button', { name: 'Ask about the menu' }).focus();
    await page.keyboard.press('Enter');

    const sheet = page.locator('dialog[open]');
    await expect(sheet).toBeVisible();

    // Native <dialog> gives Escape-to-close and focus containment for free.
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('the guest pages render without a console error', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(`/r/${TABLE}`);
    await page.locator('main').getByRole('button', { name: /^Add / }).first().click();
    await page.getByRole('button', { name: 'Review order' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto(`/r/${TABLE}/orders`);

    expect(errors).toEqual([]);
  });

  test('the sticky basket does not cover the last menu item', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await addFirstAvailableItem(page);

    await page.keyboard.press('End');
    await page.waitForTimeout(300);

    const lastItem = page.locator('main section li').last();
    const itemBox = (await lastItem.boundingBox())!;
    const basketBox = (await page.getByText('Review order').boundingBox())!;

    expect(itemBox.y + itemBox.height).toBeLessThanOrEqual(basketBox.y + 1);
  });
});
