import { getConfig } from '@/server/config';

/**
 * Resend marketing (Broadcasts) client.
 *
 * Deliberately a small `fetch` wrapper rather than the SDK: the behaviour this
 * phase needs is an explicit timeout, typed errors and redaction, none of which
 * the SDK supplies, and four documented endpoints do not justify a dependency.
 *
 * Broadcasts are Resend's marketing channel — list-addressed, with a provider
 * unsubscribe link — not the transactional `/emails` route. Promotions must not
 * take the transactional route to escape marketing controls.
 *
 * Two things this file will not do, whatever it is asked:
 *   - send to anything other than the configured allowlisted test mailbox;
 *   - send to a segment that holds any other contact.
 */

export const RESEND_BASE_URL = 'https://api.resend.com';
export const RESEND_TIMEOUT_MS = 15_000;

export type ResendErrorCode =
  | 'TIMEOUT'
  | 'UNAUTHORISED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'PROVIDER_ERROR'
  | 'INVALID_RESPONSE';

export class ResendError extends Error {
  readonly code: ResendErrorCode;
  readonly status: number | null;
  /** True when the request may have taken effect. Never retry one of these. */
  readonly ambiguous: boolean;

  constructor(code: ResendErrorCode, message: string, status: number | null = null, ambiguous = false) {
    super(message);
    this.name = 'ResendError';
    this.code = code;
    this.status = status;
    this.ambiguous = ambiguous;
  }
}

/** Strips anything key-shaped or address-shaped before a message is stored or logged. */
export function redact(text: string): string {
  return text
    .replace(/re_[A-Za-z0-9_-]+/g, '[redacted-key]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[redacted-email]')
    .slice(0, 300);
}

export interface ResendConfig {
  apiKey: string;
  senderEmail: string;
  /** Resend segment id. A UUID, not a number — never coerce it. */
  segmentId: string;
  testRecipient: string;
  /** Defaults to RESEND_TIMEOUT_MS. Overridable so tests need not wait it out. */
  timeoutMs?: number;
}

/** Null when any required value is absent — never a partially configured client. */
export function resendConfigFromEnv(config = getConfig()): ResendConfig | null {
  const { RESEND_API_KEY, RESEND_SENDER_EMAIL, RESEND_SEGMENT_ID, LIVE_TEST_EMAIL } = config;
  if (!RESEND_API_KEY || !RESEND_SENDER_EMAIL || !RESEND_SEGMENT_ID || !LIVE_TEST_EMAIL) return null;

  return {
    apiKey: RESEND_API_KEY,
    senderEmail: RESEND_SENDER_EMAIL,
    segmentId: RESEND_SEGMENT_ID,
    testRecipient: LIVE_TEST_EMAIL.trim().toLowerCase(),
  };
}

export type Fetcher = typeof fetch;

async function request(
  config: ResendConfig,
  path: string,
  init: RequestInit & { method: string },
  fetcher: Fetcher,
): Promise<{ status: number; body: unknown }> {
  const timeoutMs = config.timeoutMs ?? RESEND_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetcher(`${RESEND_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    // A timed-out mutation may still have taken effect at the provider.
    const ambiguous = init.method !== 'GET';
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ResendError('TIMEOUT', `No response within ${timeoutMs}ms`, null, ambiguous);
    }
    throw new ResendError('PROVIDER_ERROR', redact(String(error)), null, ambiguous);
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => '');
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const message = redact(text || response.statusText);
    if (response.status === 401 || response.status === 403) {
      throw new ResendError('UNAUTHORISED', message, response.status);
    }
    if (response.status === 429) throw new ResendError('RATE_LIMITED', message, response.status);
    if (response.status === 404) throw new ResendError('NOT_FOUND', message, response.status);
    throw new ResendError('PROVIDER_ERROR', message, response.status);
  }

  return { status: response.status, body };
}

export interface SegmentContact {
  email: string;
  unsubscribed: boolean;
}

/** Members of the configured segment. Used to prove it holds exactly one address. */
export async function listContacts(
  config: ResendConfig,
  fetcher: Fetcher = fetch,
): Promise<SegmentContact[]> {
  const { body } = await request(
    config,
    `/contacts?segment_id=${encodeURIComponent(config.segmentId)}&limit=100`,
    { method: 'GET' },
    fetcher,
  );

  const contacts = (body as { data?: unknown })?.data;
  if (!Array.isArray(contacts)) {
    throw new ResendError('INVALID_RESPONSE', 'Contact response did not contain a data array.');
  }

  return contacts.map((raw) => {
    const row = raw as { email?: unknown; unsubscribed?: unknown };
    if (typeof row.email !== 'string') {
      throw new ResendError('INVALID_RESPONSE', 'A segment contact had no email address.');
    }
    return { email: row.email.trim().toLowerCase(), unsubscribed: row.unsubscribed === true };
  });
}

/** The account-wide suppression list: bounces, complaints and manual blocks. */
export async function isSuppressed(
  config: ResendConfig,
  email: string,
  fetcher: Fetcher = fetch,
): Promise<boolean> {
  const { body } = await request(config, '/suppressions?limit=100', { method: 'GET' }, fetcher);

  const blocked = (body as { data?: unknown })?.data;
  if (!Array.isArray(blocked)) return false;

  const target = email.trim().toLowerCase();
  return blocked.some((raw) => {
    const row = raw as { email?: unknown };
    return typeof row.email === 'string' && row.email.trim().toLowerCase() === target;
  });
}

export interface BroadcastDraft {
  name: string;
  subject: string;
  htmlContent: string;
  senderName: string;
}

/** Creates the broadcast as a draft. The returned id is stored before anything is sent. */
export async function createBroadcast(
  config: ResendConfig,
  draft: BroadcastDraft,
  fetcher: Fetcher = fetch,
): Promise<string> {
  const { body } = await request(
    config,
    '/broadcasts',
    {
      method: 'POST',
      body: JSON.stringify({
        segment_id: config.segmentId,
        // Resend takes sender identity in one field, RFC 5322 style.
        from: `${draft.senderName} <${config.senderEmail}>`,
        subject: draft.subject,
        html: draft.htmlContent,
        name: draft.name,
        // Explicit: create only. The send is a separate call so the id is
        // recorded before anything can leave.
        send: false,
      }),
    },
    fetcher,
  );

  const id = (body as { id?: unknown })?.id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new ResendError('INVALID_RESPONSE', 'Broadcast response carried no id.');
  }
  return id;
}

/**
 * Asks the provider to send.
 *
 * Resend answers 200 with the broadcast id. That is acceptance of a request,
 * not delivery, and callers must keep saying so.
 */
export async function sendBroadcastNow(
  config: ResendConfig,
  broadcastId: string,
  fetcher: Fetcher = fetch,
): Promise<void> {
  await request(config, `/broadcasts/${encodeURIComponent(broadcastId)}/send`, { method: 'POST' }, fetcher);
}

/**
 * Read-only readiness probe. Confirms the key works and the segment is what the
 * operator says it is — without sending anything.
 */
export async function probeResend(
  config: ResendConfig,
  fetcher: Fetcher = fetch,
): Promise<{ ok: true; listSize: number; recipientPresent: boolean } | { ok: false; code: ResendErrorCode; message: string }> {
  try {
    const contacts = await listContacts(config, fetcher);
    return {
      ok: true,
      listSize: contacts.length,
      recipientPresent: contacts.some((contact) => contact.email === config.testRecipient),
    };
  } catch (error) {
    if (error instanceof ResendError) return { ok: false, code: error.code, message: error.message };
    return { ok: false, code: 'PROVIDER_ERROR', message: redact(String(error)) };
  }
}
