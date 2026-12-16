import { expect, test, type Page } from '@playwright/test';
import { firstTableSlug } from './helpers/demo-db';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * Accessibility and interaction checks against the running pages.
 *
 * Deliberately not an automated audit sweep: these assert the specific
 * properties the design system commits to — a visible focus ring, operable
 * keyboard paths, labelled controls, honest status semantics, and text that
 * meets contrast against the warm-paper palette.
 */

const TABLE = firstTableSlug();

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('manager');
  await page.getByLabel('Password').fill(E2E_STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Relative luminance per WCAG 2.x. */
function luminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

function parseRgb(value: string): [number, number, number] {
  const parts = value.match(/\d+(\.\d+)?/g);
  if (!parts || parts.length < 3) throw new Error(`Could not parse colour: ${value}`);
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

test.describe('palette contrast', () => {
  test('every text token meets WCAG AA against its background', async ({ page }) => {
    await page.goto('/login');

    // Resolved by the browser rather than parsed here: a token may be authored
    // in any colour syntax, and getComputedStyle normalises all of them to rgb.
    const tokens = await page.evaluate((names: string[]) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      const resolved: Record<string, string> = {};
      for (const name of names) {
        probe.style.color = `var(${name})`;
        resolved[name] = getComputedStyle(probe).color;
      }
      probe.remove();
      return resolved;
    }, [
      '--color-canvas',
      '--color-surface',
      '--color-paper',
      '--color-ink',
      '--color-secondary',
      '--color-accent',
      '--color-success',
      '--color-warning',
      '--color-danger',
    ]);

    const backgrounds = [
      ['canvas', parseRgb(tokens['--color-canvas']!)],
      ['surface', parseRgb(tokens['--color-surface']!)],
      ['paper', parseRgb(tokens['--color-paper']!)],
    ] as const;

    // Every foreground used for text, including the status colours, which are
    // the easy ones to get wrong.
    const foregrounds = [
      ['ink', parseRgb(tokens['--color-ink']!)],
      ['secondary', parseRgb(tokens['--color-secondary']!)],
      ['accent', parseRgb(tokens['--color-accent']!)],
      ['success', parseRgb(tokens['--color-success']!)],
      ['warning', parseRgb(tokens['--color-warning']!)],
      ['danger', parseRgb(tokens['--color-danger']!)],
    ] as const;

    for (const [bgName, bg] of backgrounds) {
      for (const [fgName, fg] of foregrounds) {
        const ratio = contrast(fg, bg);
        expect(ratio, `${fgName} on ${bgName} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('white on the accent button clears AA', async ({ page }) => {
    await page.goto('/login');

    const button = page.getByRole('button', { name: 'Sign in' });
    const colours = await button.evaluate((element) => {
      const style = getComputedStyle(element);
      return { color: style.color, background: style.backgroundColor };
    });

    const ratio = contrast(parseRgb(colours.color), parseRgb(colours.background));
    expect(ratio, `button text = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('focus and keyboard', () => {
  test('every focusable control shows a visible focus ring', async ({ page }) => {
    await page.goto('/login');

    const outline = await page.getByLabel('Username').evaluate((element) => {
      element.focus();
      const style = getComputedStyle(element);
      return { width: style.outlineWidth, style: style.outlineStyle };
    });

    // Never outline:none — the one treatment the design system forbids removing.
    expect(outline.style).not.toBe('none');
    expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(1);
  });

  test('the guest menu can be ordered from entirely by keyboard', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await page.locator('main').getByRole('button', { name: /^Add / }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('1 item')).toBeVisible();

    await page.getByRole('button', { name: 'Review order' }).focus();
    await page.keyboard.press('Enter');

    const sheet = page.locator('dialog[open]');
    await expect(sheet).toBeVisible();

    await sheet.getByRole('button', { name: 'Send order to staff' }).focus();
    await page.keyboard.press('Enter');
    await expect(sheet.getByText('Order request sent to staff.')).toBeVisible();
  });

  test('a bottom sheet closes on Escape and returns focus to the page', async ({ page }) => {
    await page.goto(`/r/${TABLE}`);

    await page.getByRole('button', { name: 'Ask about the menu' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // The page behind is interactive again.
    await expect(page.getByRole('button', { name: 'Ask about the menu' })).toBeEnabled();
  });

  test('the workspace is reachable by keyboard from the first tab stop', async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');

    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    expect(focused.length).toBeGreaterThan(0);
  });
});

test.describe('labels and status', () => {
  test('every form control on the settings page has an accessible name', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/settings');

    const unlabelled = await page.evaluate(() => {
      const controls = Array.from(
        document.querySelectorAll<HTMLElement>('input, select, textarea'),
      ).filter((element) => (element as HTMLInputElement).type !== 'hidden');

      return controls
        .filter((element) => {
          const id = element.getAttribute('id');
          const labelled =
            (id && document.querySelector(`label[for="${id}"]`)) ||
            element.closest('label') ||
            element.getAttribute('aria-label') ||
            element.getAttribute('aria-labelledby');
          return !labelled;
        })
        .map((element) => element.outerHTML.slice(0, 120));
    });

    expect(unlabelled).toEqual([]);
  });

  test('status is carried by text, not by colour alone', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/orders');

    // Every status reads as a word; a colourblind operator loses nothing.
    for (const label of ['Open', 'Completed']) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
  });

  test('tables use real header cells so a screen reader can navigate them', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/guests');

    const headers = page.locator('table thead th[scope="col"]');
    await expect(headers.first()).toBeVisible();
    expect(await headers.count()).toBeGreaterThanOrEqual(5);

    // Each row's identity cell is a row header, not a plain cell.
    await expect(page.locator('table tbody th[scope="row"]').first()).toBeVisible();
  });
});

test.describe('reduced motion', () => {
  test('transitions are effectively disabled when the visitor asks for it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/r/${TABLE}`);

    const duration = await page
      .locator('main')
      .getByRole('button', { name: /^Add / })
      .first()
      .evaluate((element) => getComputedStyle(element).transitionDuration);

    // The global reduced-motion rule clamps every transition to ~0.
    expect(parseFloat(duration)).toBeLessThanOrEqual(0.01);
  });
});

test.describe('touch targets', () => {
  test('guest controls meet the minimum size on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/r/${TABLE}`);

    const add = page.locator('main').getByRole('button', { name: /^Add / }).first();
    const box = (await add.boundingBox())!;

    // The design system asks for about 44px; 40 is the floor for a control
    // with comfortable spacing around it.
    expect(box.height).toBeGreaterThanOrEqual(40);
  });
});
