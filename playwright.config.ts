import { defineConfig, devices } from '@playwright/test';
import { E2E_DATABASE_URL, E2E_STAFF_PASSWORD_HASH_ENV, buildE2eDatabase } from './tests/e2e/global-setup';

/**
 * Browser tests run against a real dev server and their own seeded demo
 * database. They never reach an external provider: the environment below
 * carries no provider keys.
 *
 * Setting DATABASE_URL here rather than only on the web server means the test
 * process reads the same database it is driving — loadLocalEnv() lets an
 * already-set variable win over .env.local.
 */
process.env.DATABASE_URL = E2E_DATABASE_URL;
buildE2eDatabase();

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      // Two specs run on desktop only:
      //   screenshots — a second pass would overwrite every capture with a
      //     Pixel-7 render, including the 1440 desktop one.
      //   agent — approval is terminal, so the suite cannot run twice against
      //     one database; the workspace's mobile layout is covered elsewhere.
      testIgnore: [/screenshots\.spec\.ts/, /agent\.spec\.ts/],
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000/api/health',
    // Never reuse a server that is pointing at the developer's demo database.
    reuseExistingServer: false,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      ADMIN_PASSWORD_HASH: E2E_STAFF_PASSWORD_HASH_ENV,
      // Every provider credential is blanked deliberately, even when the
      // developer has real ones in .env.local. Browser tests assert the
      // unconfigured and fixture behaviour; they must not depend on a third
      // party for their result, spend its quota, go red because a model is
      // briefly overloaded, or — for Sheets and Resend — reach a real account
      // at all. Live provider verification is `npm run verify:gemini` and the
      // Check connections button, never this suite.
      GEMINI_API_KEY: '',
      GOOGLE_APPLICATION_CREDENTIALS: '',
      GOOGLE_SHEET_ID: '',
      RESEND_API_KEY: '',
      RESEND_SENDER_EMAIL: '',
      RESEND_SEGMENT_ID: '',
      LIVE_TEST_EMAIL: '',
      // Belt and braces: even with a key present, no live send may be attempted.
      DEMO_MODE: 'demo',
      LIVE_SENDING_ENABLED: 'false',
    },
    timeout: 120_000,
  },
});
