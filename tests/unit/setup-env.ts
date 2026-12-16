/**
 * Test environment. Deliberately contains no provider credentials: a unit test
 * must never be able to reach Gemini, Resend or Google.
 */
process.env.DATABASE_URL = 'file:./tmp/test-template.db';
process.env.APP_BASE_URL = 'http://localhost:3000';
process.env.APP_TIMEZONE = 'Africa/Addis_Ababa';
process.env.SESSION_SECRET = 'test-session-secret-at-least-32-characters-long';
process.env.ADMIN_PASSWORD_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$0000000000000000000000000000000000000000000000000000000000000000';
process.env.DEMO_MODE = 'demo';
process.env.LIVE_SENDING_ENABLED = 'false';

delete process.env.GEMINI_API_KEY;
delete process.env.RESEND_API_KEY;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.GOOGLE_SHEET_ID;

/**
 * Hard network guard.
 *
 * Credentials being absent makes a live call unlikely; this makes it
 * impossible. Any attempt to fetch a non-local address from a unit test throws
 * and names the URL, so a test that would have hit Gemini, Resend or Google
 * fails loudly instead of quietly costing money or sending email.
 *
 * Tests that exercise an adapter pass their own mock fetcher, so nothing
 * legitimate goes through this.
 */
const realFetch = globalThis.fetch;

globalThis.fetch = ((input: Parameters<typeof realFetch>[0], init?: Parameters<typeof realFetch>[1]) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();

  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
    // Rejected rather than thrown, so the guard behaves like a real network
    // failure and adapters take their normal error path.
    return Promise.reject(
      new Error(
        `Blocked a network call to ${url} from the unit test suite. ` +
          'Adapters must be given a mock fetcher; no test may contact a real provider.',
      ),
    );
  }

  return realFetch(input, init);
}) as typeof fetch;
