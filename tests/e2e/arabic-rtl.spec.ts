import { expect, test, type Page } from '@playwright/test';
import { firstTableSlug } from './helpers/demo-db';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * Arabic and right-to-left.
 *
 * Two things are being checked, and they are not the same thing. The first is
 * that Arabic copy is actually rendered — no raw keys, no leftover English.
 * The second is that the layout genuinely mirrors: `dir` on the document, the
 * sidebar on the inline-start edge, sticky table columns on the right, and no
 * horizontal overflow at any supported width.
 *
 * Screenshots land in tmp/screens/ar-*.png for the visual review the
 * acceptance checklist asks for; they are git-ignored.
 */

const TABLE = firstTableSlug();
const WIDTHS = [375, 390, 768, 1440];
const LOCALE_COOKIE = 'dineloop_locale';

/** Sets the language the way the selector does: a scoped cookie, no reload trick. */
async function useArabic(page: Page) {
  await page.context().addCookies([
    { name: LOCALE_COOKIE, value: 'ar', domain: 'localhost', path: '/' },
  ]);
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/اسم المستخدم|Username/).fill('manager');
  await page.getByLabel(/كلمة المرور|Password/).fill(E2E_STAFF_PASSWORD);
  await page.getByRole('button', { name: /تسجيل الدخول|Sign in/ }).click();
  await page.waitForURL('**/app');
}

/** The page must never scroll sideways: that is the classic RTL layout bug. */
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  // One pixel of slack for sub-pixel rounding on scaled viewports.
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe('guest surfaces in Arabic', () => {
  test.beforeEach(async ({ page }) => {
    await useArabic(page);
  });

  for (const width of WIDTHS) {
    test(`the menu mirrors and does not overflow at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/r/${TABLE}`);

      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(page.getByRole('button', { name: 'اسأل عن قائمة الطعام' })).toBeVisible();

      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `tmp/screens/ar-menu-${width}.png`, fullPage: true, caret: 'initial' });
    });
  }

  test('the basket, the order sheet and the assistant are all in Arabic', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);

    await page.locator('main').getByRole('button', { name: /^أضف / }).first().click();
    // The singular Arabic form, not "1 صنف".
    await expect(page.getByText('صنف واحد')).toBeVisible();
    await page.screenshot({ path: 'tmp/screens/ar-basket-390.png' });

    await page.getByRole('button', { name: 'مراجعة الطلب' }).click();
    const sheet = page.locator('dialog[open]');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('المجموع الفرعي التقديري')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'أرسل الطلب إلى طاقم المطعم' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'tmp/screens/ar-order-sheet-390.png' });
  });

  test('the welcome offer renders the operator’s own terms untranslated', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await expect(page.getByRole('heading', { name: 'هدية صغيرة بانتظارك في زيارتك القادمة' })).toBeVisible();
    // The approved offer wording is the restaurant's own text, shown exactly
    // as written and never machine-translated into the interface language.
    await expect(page.getByText(/Complimentary bruschetta/).first()).toBeVisible();
  });

  test('the menu assistant answers and keeps the allergen refusal in Arabic', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'اسأل عن قائمة الطعام' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByLabel('ما الذي تودّ معرفته؟').fill('do you have anything without nuts?');
    await sheet.getByRole('button', { name: 'اسأل' }).click();

    // The safety path runs before any provider and is a dictionary message, so
    // it is in Arabic and makes no claim about the food.
    await expect(sheet.getByText(/يرجى سؤال من يخدم طاولتك/)).toBeVisible();
    await expect(sheet.getByText(/خالٍ من|آمن/)).toHaveCount(0);
    await page.screenshot({ path: 'tmp/screens/ar-assistant-390.png' });
  });

  test('a reward code stays left to right inside the Arabic wallet', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.getByRole('button', { name: 'أضف مكافأتي' }).click();

    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('textbox', { name: 'الاسم الأول' }).fill('مريم');
    await sheet
      .getByRole('textbox', { name: 'البريد الإلكتروني' })
      .fill(`ar-${Date.now()}@example.com`);
    await sheet.getByRole('button', { name: 'أضف مكافأتي' }).click();

    await page.waitForURL('**/rewards', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'مكافأتك' })).toBeVisible();

    // The exact code: isolated LTR so the characters a guest reads aloud are
    // in the order staff will type them.
    const code = page.locator('bdi[dir="ltr"]').filter({ hasText: /^[A-Z0-9]{5}-[A-Z0-9]{5}$/ });
    await expect(code).toBeVisible();
    await expect(code).toHaveAttribute('dir', 'ltr');

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'tmp/screens/ar-wallet-390.png', fullPage: true });
  });
});

test.describe('staff workspace in Arabic', () => {
  test.beforeEach(async ({ page }) => {
    await useArabic(page);
    await signIn(page);
  });

  test('the sidebar sits on the inline-start edge, which is the right in RTL', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('اليوم في');

    const nav = await page.getByRole('navigation', { name: 'مساحة العمل' }).boundingBox();
    const main = await page.locator('main').boundingBox();
    // Native direction reverses the inline axis; nothing adds flex-row-reverse
    // to fake it, so this asserts the real layout.
    expect(nav!.x).toBeGreaterThan(main!.x);

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'tmp/screens/ar-overview-1440.png', fullPage: true, caret: 'initial' });
  });

  for (const width of [768, 1440]) {
    test(`the guests table mirrors its sticky column at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/app/guests');

      await expect(page.getByRole('columnheader', { name: 'الضيف' })).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'آخر زيارة' })).toBeVisible();

      const guestHeader = await page.getByRole('columnheader', { name: 'الضيف' }).boundingBox();
      const visitsHeader = await page.getByRole('columnheader', { name: 'الزيارات' }).boundingBox();
      // First column is the rightmost one when the table reads right to left.
      expect(guestHeader!.x).toBeGreaterThan(visitsHeader!.x);

      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `tmp/screens/ar-guests-${width}.png`, fullPage: true, caret: 'initial' });
    });
  }

  test('an email address is isolated left to right in the guests table', async ({ page }) => {
    await page.goto('/app/guests');
    const email = page.locator('bdi[dir="ltr"]').filter({ hasText: '@' }).first();
    await expect(email).toBeVisible();
  });

  test('follow-ups show Arabic statuses without overstating what happened', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/automation');

    await expect(page.getByRole('heading', { name: 'متابعة الضيوف', level: 1 })).toBeVisible();
    // "Accepted by the provider", never "delivered".
    await expect(page.getByText(/تم التسليم/)).toHaveCount(0);

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'tmp/screens/ar-automation-1440.png', fullPage: true, caret: 'initial' });
  });

  test('settings renders every panel in Arabic at a phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/settings');

    await expect(page.getByRole('heading', { name: 'الإعدادات', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'سياسة المكافآت والمتابعة' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'رموز الطاولات' })).toBeVisible();

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: 'tmp/screens/ar-settings-390.png', fullPage: true, caret: 'initial' });
  });

  test('the phone disclosure opens the Arabic navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');

    await page.getByRole('button', { name: 'قائمة التنقل' }).click();
    await page.getByRole('link', { name: 'الطلبات' }).click();
    await page.waitForURL('**/app/orders');
    await expect(page.getByRole('heading', { name: 'الطلبات', level: 1 })).toBeVisible();
  });
});

test.describe('switching language', () => {
  test('persists across a refresh and a deep link, and keeps the table', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // Still the same table, with the slug intact: the QR link is untouched.
    await expect(page).toHaveURL(new RegExp(`/r/${TABLE}$`));

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // A deep link to another guest page keeps the choice.
    await page.goto(`/r/${TABLE}/orders`);
    await expect(page.getByRole('heading', { name: 'طلباتك' })).toBeVisible();

    await page.getByRole('button', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { name: 'Your orders' })).toBeVisible();
  });

  test('English is untouched and still renders left to right', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('button', { name: 'Ask about the menu' })).toBeVisible();
    await expect(page.getByText(/^\$\d+\.\d{2}$/).first()).toBeVisible();
  });

  test('a cart survives the language switch', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);
    await page.locator('main').getByRole('button', { name: /^Add / }).first().click();
    await expect(page.getByText('1 item')).toBeVisible();

    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    // The basket is client state; a server action must not throw it away.
    await expect(page.getByText('صنف واحد')).toBeVisible();
  });
});
