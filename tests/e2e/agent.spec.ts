import { expect, test, type Page } from '@playwright/test';
import { E2E_STAFF_PASSWORD } from './global-setup';

/**
 * The retention agent through the workspace.
 *
 * The seeded venue is built so one run exercises the whole decision surface:
 * Mary is eligible, Noah needs recovery, Lina withheld consent, Sam is inside
 * the cooldown, and several rewards are expired or already redeemed.
 */

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('manager');
  await page.getByLabel('Password').fill(E2E_STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test.describe('retention agent', () => {
  test('a run decides, explains every skip, and proposes only what policy allows', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    await page.getByRole('button', { name: 'Run check' }).click();
    await expect(page.getByText(/guests evaluated ·/)).toBeVisible({ timeout: 30_000 });

    // The provider identifies itself, so a fixture decision cannot pass as a model one.
    await expect(page.getByText(/Fixture \(no model\)/)).toBeVisible();

    // Mary is the eligible guest; Noah is the recovery case.
    await expect(page.getByRole('heading', { name: /Needs approval \(/ })).toBeVisible();
    const pending = page.locator('article').filter({ hasText: 'pending approval' });
    await expect(pending.filter({ hasText: 'Reward reminder · Mary' }).first()).toBeVisible();
    await expect(pending.filter({ hasText: 'Recovery review · Noah' }).first()).toBeVisible();

    // Every skip carries a concrete, enumerated reason.
    const lastRun = page.locator('section').filter({ hasText: 'Last run' });
    await expect(lastRun.getByText(/NO_CONSENT/).first()).toBeVisible();
    await expect(lastRun.getByText(/COOLDOWN/).first()).toBeVisible();
    await expect(lastRun.getByText(/REWARD_NOT_ACTIVE/).first()).toBeVisible();

    // The recovery review is an internal task with no message and no recipient.
    const recovery = pending.filter({ hasText: 'Recovery review · Noah' }).first();
    await expect(recovery.getByText(/No promotional email is sent for a recovery review/)).toBeVisible();
    await expect(recovery.getByText('Recipient: not applicable')).toBeVisible();
  });

  test('the drafted reminder carries approved terms and an unsubscribe link, never an invented offer', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/app/automation');

    const reminder = page.locator('article').filter({ hasText: 'Reward reminder · Mary' }).first();
    await expect(reminder).toBeVisible();

    // Offer wording and expiry come from the policy and the reward row.
    await expect(reminder.getByText(/Complimentary bruschetta/)).toBeVisible();
    await expect(reminder.getByText(/To stop these emails: http/)).toBeVisible();

    // The recipient is masked, and no provider has been involved.
    await expect(reminder.getByText(/Recipient: \w+\*+@/)).toBeVisible();
    await expect(reminder.getByText('Provider receipt: none')).toBeVisible();

    const body = (await reminder.textContent())!;
    expect(body).not.toMatch(/\d+\s*%/);
    expect(body).not.toMatch(/\$\s*\d/);
  });

  test('a rerun proposes nothing new', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    await page.getByRole('button', { name: 'Run check' }).click();
    await expect(page.getByText(/guests evaluated ·/)).toBeVisible({ timeout: 30_000 });

    // Dedupe is semantic, so a second run over the same state adds nothing.
    await expect(page.getByText(/· 0 proposed ·/)).toBeVisible();
    await expect(page.getByText(/Proposing nothing is a normal result/)).toBeVisible();
  });

  test('approving records a simulated send, never a provider acceptance', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    const reminder = page.locator('article').filter({ hasText: 'Reward reminder · Mary' }).first();
    await reminder.getByRole('button', { name: 'Approve' }).click();

    await expect(page.getByText(/Recorded as simulated\. Nothing left this machine\./)).toBeVisible();

    await page.reload();
    const after = page.locator('article').filter({ hasText: 'Reward reminder · Mary' }).first();
    await expect(after.getByText('simulated', { exact: true })).toBeVisible();
    await expect(
      after.getByText(/never sent, and never counted as provider acceptance/),
    ).toBeVisible();
  });

  test('rejecting a recovery review sends nothing and is recorded against the operator', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    const recovery = page.locator('article').filter({ hasText: 'Recovery review · Noah' }).first();
    await recovery.getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText(/Rejected\. Nothing was sent\./)).toBeVisible();

    await page.reload();
    const after = page.locator('article').filter({ hasText: 'Recovery review · Noah' }).first();
    await expect(after.getByText('rejected', { exact: true })).toBeVisible();
    await expect(after.getByText(/Rejected by: Bella Casa manager/)).toBeVisible();
  });

  test('the page never shows private reasoning or an AI persona', async ({ page }) => {
    await signIn(page);
    await page.goto('/app/automation');

    const text = (await page.locator('main').textContent())!;
    for (const banned of ['AI-powered', 'thinking', 'Let me', 'As an AI', '✨', 'magic', 'unlock']) {
      expect(text, banned).not.toContain(banned);
    }
  });
});
