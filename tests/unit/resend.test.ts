import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ResendError,
  createBroadcast,
  isSuppressed,
  listContacts,
  probeResend,
  redact,
  sendBroadcastNow,
  type ResendConfig,
} from '@/server/integrations/resend';
import { resendDispatcher, escapeHtml, renderBroadcastHtml } from '@/server/integrations/resend-dispatcher';
import { resetConfigCache } from '@/server/config';

/**
 * Resend adapter, against a mocked transport.
 *
 * No test here reaches the network. The live path has never run — see
 * docs/BUILD_STATUS.md.
 */

const SEGMENT = '78261eea-8f8b-4381-83c6-79fa7120f1cf';
const BROADCAST = '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794';

const CONFIG: ResendConfig = {
  apiKey: 're_secret_value_that_must_never_be_logged',
  senderEmail: 'venue@example.com',
  segmentId: SEGMENT,
  testRecipient: 'owner-test@example.com',
  // Short so the timeout paths below are exercised without a real 15s wait.
  timeoutMs: 200,
};

/** Queues canned responses in call order. */
function mockFetch(responses: Array<{ status: number; body?: unknown; delayMs?: number }>) {
  const calls: Array<{ url: string; method: string; body: unknown; headers: Headers }> = [];
  let index = 0;

  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const next = responses[index++] ?? { status: 500, body: { message: 'no response queued' } };
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
      headers: new Headers(init?.headers),
    });

    if (next.delayMs) {
      // Honour the abort signal so the timeout path is genuinely exercised.
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, next.delayMs);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          const error = new Error('Aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    }

    // 204 carries no body; Response rejects one outright, as the real API would.
    const payload =
      next.status === 204 || next.body === undefined ? null : JSON.stringify(next.body);
    return new Response(payload, {
      status: next.status,
      statusText: next.status >= 400 ? 'Error' : 'OK',
    });
  }) as unknown as typeof fetch;

  return { fetcher, calls };
}

const ONE_CONTACT = { object: 'list', data: [{ email: 'owner-test@example.com', unsubscribed: false }] };
const NO_SUPPRESSIONS = { object: 'list', data: [] };

beforeEach(() => {
  process.env.DEMO_MODE = 'live';
  process.env.LIVE_SENDING_ENABLED = 'true';
  resetConfigCache();
});

afterEach(() => {
  delete process.env.DEMO_MODE;
  delete process.env.LIVE_SENDING_ENABLED;
  resetConfigCache();
  vi.restoreAllMocks();
});

describe('redaction', () => {
  it('removes keys, long tokens and addresses from anything stored', () => {
    const text = redact(
      'failed with key re_abc123def456ghi789 for chef@example.com token ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
    );

    expect(text).not.toContain('re_abc123def456ghi789');
    expect(text).not.toContain('chef@example.com');
    expect(text).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345');
    expect(text).toContain('[redacted');
  });
});

describe('client', () => {
  it('sends the key as a bearer token and never puts it in a URL', async () => {
    const { fetcher, calls } = mockFetch([{ status: 200, body: ONE_CONTACT }]);
    await listContacts(CONFIG, fetcher);

    expect(calls[0]!.url).toContain(`/contacts?segment_id=${SEGMENT}`);
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${CONFIG.apiKey}`);
    expect(calls[0]!.url).not.toContain(CONFIG.apiKey);
  });

  it('maps provider status codes to typed errors', async () => {
    for (const [status, code] of [
      [401, 'UNAUTHORISED'],
      [403, 'UNAUTHORISED'],
      [404, 'NOT_FOUND'],
      [429, 'RATE_LIMITED'],
      [500, 'PROVIDER_ERROR'],
    ] as const) {
      const { fetcher } = mockFetch([{ status, body: { message: 'nope' } }]);
      await expect(listContacts(CONFIG, fetcher)).rejects.toMatchObject({ code });
    }
  });

  it('redacts the provider body in the error it raises', async () => {
    const { fetcher } = mockFetch([
      { status: 400, body: { message: 'bad key re_abc123def456ghi789xyz for chef@example.com' } },
    ]);

    const error = (await listContacts(CONFIG, fetcher).catch((caught: unknown) => caught)) as ResendError;

    expect(error.message).not.toContain('re_abc123def456ghi789xyz');
    expect(error.message).not.toContain('chef@example.com');
  });

  it('times out, and marks a timed-out mutation ambiguous but a read not', async () => {
    const slow = mockFetch([{ status: 200, body: {}, delayMs: 5_000 }]);
    const read = (await listContacts(CONFIG, slow.fetcher).catch((error: unknown) => error)) as ResendError;
    expect(read.code).toBe('TIMEOUT');
    // A read that timed out changed nothing.
    expect(read.ambiguous).toBe(false);

    const slowSend = mockFetch([{ status: 200, body: {}, delayMs: 5_000 }]);
    const send = (await sendBroadcastNow(CONFIG, BROADCAST, slowSend.fetcher).catch(
      (error: unknown) => error,
    )) as ResendError;
    expect(send.code).toBe('TIMEOUT');
    // A send that timed out may have taken effect, so it must never be retried.
    expect(send.ambiguous).toBe(true);
  });

  it('rejects a malformed list response rather than assuming it is empty', async () => {
    const { fetcher } = mockFetch([{ status: 200, body: { data: 'not-an-array' } }]);
    await expect(listContacts(CONFIG, fetcher)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('creates a draft broadcast against the configured segment and sender', async () => {
    const { fetcher, calls } = mockFetch([{ status: 201, body: { object: 'broadcast', id: BROADCAST } }]);

    const id = await createBroadcast(
      CONFIG,
      { name: 'n', subject: 's', htmlContent: '<p>hi</p>', senderName: 'Bella Casa' },
      fetcher,
    );

    expect(id).toBe(BROADCAST);
    const body = calls[0]!.body as { segment_id: string; from: string; send: boolean };
    expect(body.segment_id).toBe(SEGMENT);
    expect(body.from).toBe('Bella Casa <venue@example.com>');
    // Create must never send; the id is recorded first.
    expect(body.send).toBe(false);
  });

  it('refuses a broadcast response with no usable id rather than inventing one', async () => {
    const { fetcher } = mockFetch([{ status: 201, body: { object: 'broadcast' } }]);
    await expect(
      createBroadcast(CONFIG, { name: 'n', subject: 's', htmlContent: '<p>hi</p>', senderName: 'B' }, fetcher),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('detects a suppressed address', async () => {
    const suppressed = mockFetch([
      { status: 200, body: { data: [{ email: 'Owner-Test@Example.com', origin: 'bounce' }] } },
    ]);
    expect(await isSuppressed(CONFIG, 'owner-test@example.com', suppressed.fetcher)).toBe(true);

    const clean = mockFetch([{ status: 200, body: NO_SUPPRESSIONS }]);
    expect(await isSuppressed(CONFIG, 'owner-test@example.com', clean.fetcher)).toBe(false);
  });

  it('probes read-only and reports a failure as a failure', async () => {
    const ok = mockFetch([{ status: 200, body: ONE_CONTACT }]);
    expect(await probeResend(CONFIG, ok.fetcher)).toEqual({
      ok: true,
      listSize: 1,
      recipientPresent: true,
    });

    const bad = mockFetch([{ status: 401, body: { message: 'bad key' } }]);
    const result = await probeResend(CONFIG, bad.fetcher);
    expect(result.ok).toBe(false);
  });
});

describe('html rendering', () => {
  it('escapes everything that could be read as markup', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );

    const html = renderBroadcastHtml({
      body: 'Hello <b>there</b>\n\nSecond paragraph.',
      restaurantName: 'Bella & Co',
    });

    expect(html).toContain('Bella &amp; Co');
    expect(html).toContain('&lt;b&gt;there&lt;/b&gt;');
    expect(html).not.toContain('<b>there</b>');
    // Resend requires an unsubscribe link in every broadcast; the placeholder
    // must survive escaping intact or the provider rejects the send.
    expect(html).toContain('{{{RESEND_UNSUBSCRIBE_URL}}}');
    // No tracking pixel and no remote asset.
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/https?:\/\/(?!localhost)/);
  });

  it('renders an Arabic message right to left, inline as well as on the document', () => {
    const html = renderBroadcastHtml({
      body: 'مرحبًا مريم،\n\nمكافأتك بانتظارك.',
      restaurantName: 'Bella Casa',
      locale: 'ar',
    });

    expect(html).toContain('<html lang="ar" dir="rtl">');
    // The decisive part: Gmail's web view drops <html>, so direction has to be
    // on the blocks themselves or an Arabic message renders left-aligned.
    expect(html).toContain('direction:rtl;text-align:right;');
    expect(html).toContain('إلغاء الاشتراك');
    expect(html).toContain('{{{RESEND_UNSUBSCRIBE_URL}}}');
    // Still no remote asset: the Arabic face is named, never fetched.
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/https?:\/\/(?!localhost)/);
  });

  it('keeps English left to right and unchanged', () => {
    const html = renderBroadcastHtml({ body: 'Hello.', restaurantName: 'Bella Casa' });

    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('direction:ltr;text-align:left;');
    expect(html).toContain('Unsubscribe');
  });

  it('escapes an interpolated venue name in the Arabic footer too', () => {
    const html = renderBroadcastHtml({
      body: 'مرحبًا.',
      restaurantName: '<script>bad</script>',
      locale: 'ar',
    });

    expect(html).not.toContain('<script>bad</script>');
    expect(html).toContain('&lt;script&gt;bad&lt;/script&gt;');
  });
});

describe('dispatcher safety gates', () => {
  const dispatcher = (responses: Parameters<typeof mockFetch>[0]) => {
    const { fetcher, calls } = mockFetch(responses);
    return { dispatcher: resendDispatcher(CONFIG, { restaurantName: 'Bella Casa', fetcher }), calls };
  };

  const message = {
    to: 'owner-test@example.com',
    subject: 'Hello',
    body: 'A short note.',
    locale: 'en' as const,
  };

  it('refuses a recipient that is not the allowlisted mailbox, without calling the provider', async () => {
    const { dispatcher: send, calls } = dispatcher([]);

    const outcome = await send.send({ ...message, to: 'someone.else@example.com' });

    expect(outcome).toMatchObject({ status: 'FAILED', code: 'RECIPIENT_NOT_ALLOWLISTED' });
    // The decisive point: nothing was attempted at all.
    expect(calls).toHaveLength(0);
  });

  it('refuses when live sending is not enabled', async () => {
    process.env.LIVE_SENDING_ENABLED = 'false';
    resetConfigCache();

    const { dispatcher: send, calls } = dispatcher([]);
    const outcome = await send.send(message);

    expect(outcome).toMatchObject({ status: 'FAILED', code: 'LIVE_SENDING_DISABLED' });
    expect(calls).toHaveLength(0);
  });

  it('refuses a segment holding more than the test mailbox', async () => {
    const { dispatcher: send, calls } = dispatcher([
      {
        status: 200,
        body: {
          data: [
            { email: 'owner-test@example.com', unsubscribed: false },
            { email: 'a.real.guest@example.com', unsubscribed: false },
          ],
        },
      },
    ]);

    const outcome = await send.send(message);

    expect(outcome).toMatchObject({ status: 'FAILED', code: 'SEGMENT_HAS_EXTRA_RECIPIENTS' });
    // One read, then a stop: no broadcast was created.
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('refuses an empty segment and one whose single contact is someone else', async () => {
    const empty = dispatcher([{ status: 200, body: { data: [] } }]);
    expect(await empty.dispatcher.send(message)).toMatchObject({ status: 'FAILED', code: 'SEGMENT_EMPTY' });

    const wrong = dispatcher([
      { status: 200, body: { data: [{ email: 'other@example.com', unsubscribed: false }] } },
    ]);
    expect(await wrong.dispatcher.send(message)).toMatchObject({
      status: 'FAILED',
      code: 'SEGMENT_RECIPIENT_MISMATCH',
    });
  });

  it('never overrides suppression, whether flagged on the contact or on the block list', async () => {
    const unsubscribed = dispatcher([
      { status: 200, body: { data: [{ email: 'owner-test@example.com', unsubscribed: true }] } },
    ]);
    expect(await unsubscribed.dispatcher.send(message)).toMatchObject({
      status: 'FAILED',
      code: 'RECIPIENT_SUPPRESSED',
    });
    expect(unsubscribed.calls).toHaveLength(1);

    const suppressed = dispatcher([
      { status: 200, body: ONE_CONTACT },
      { status: 200, body: { data: [{ email: 'owner-test@example.com', origin: 'complaint' }] } },
    ]);
    expect(await suppressed.dispatcher.send(message)).toMatchObject({
      status: 'FAILED',
      code: 'RECIPIENT_SUPPRESSED',
    });
    // Two reads, then a stop.
    expect(suppressed.calls).toHaveLength(2);
  });

  it('accepts only after every gate passes, and reports acceptance not delivery', async () => {
    const { dispatcher: send, calls } = dispatcher([
      { status: 200, body: ONE_CONTACT },
      { status: 200, body: NO_SUPPRESSIONS },
      { status: 201, body: { object: 'broadcast', id: BROADCAST } },
      { status: 200, body: { id: BROADCAST } },
    ]);

    const seen: string[] = [];
    const outcome = await send.send(message, { onProviderId: async (id) => void seen.push(id) });

    expect(outcome).toEqual({ status: 'ACCEPTED', providerId: BROADCAST, providerCampaignId: BROADCAST });
    // The id was recorded before the send, so an ambiguous result stays traceable.
    expect(seen).toEqual([BROADCAST]);
    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'POST', 'POST']);
    expect(calls[3]!.url).toContain(`/broadcasts/${BROADCAST}/send`);
  });

  it('records the broadcast id before a send that then times out, and reports UNKNOWN', async () => {
    const { dispatcher: send } = dispatcher([
      { status: 200, body: ONE_CONTACT },
      { status: 200, body: NO_SUPPRESSIONS },
      { status: 201, body: { object: 'broadcast', id: BROADCAST } },
      { status: 200, body: { id: BROADCAST }, delayMs: 5_000 },
    ]);

    const seen: string[] = [];
    const outcome = await send.send(message, { onProviderId: async (id) => void seen.push(id) });

    expect(outcome.status).toBe('UNKNOWN');
    expect(seen).toEqual([BROADCAST]);
    expect('message' in outcome ? outcome.message : '').toContain(BROADCAST);
    expect('message' in outcome ? outcome.message : '').toMatch(/reconcile before retrying/i);
  });

  it('reports a quota refusal as FAILED, so it is safe to try again later', async () => {
    const { dispatcher: send } = dispatcher([
      { status: 200, body: ONE_CONTACT },
      { status: 200, body: NO_SUPPRESSIONS },
      { status: 429, body: { message: 'daily limit reached' } },
    ]);

    const outcome = await send.send(message);

    expect(outcome).toMatchObject({ status: 'FAILED', code: 'RATE_LIMITED' });
  });

  it('is marked live, so a run against it is recorded as LIVE mode', () => {
    const { dispatcher: send } = dispatcher([]);
    expect(send.live).toBe(true);
    expect(send.label).toContain('Resend');
  });
});
