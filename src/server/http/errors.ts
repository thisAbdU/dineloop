import { NextResponse } from 'next/server';
import type { MessageKey } from '@/i18n/en';
import { en } from '@/i18n/en';
import { getTranslator } from '@/i18n/translate';
import { DEFAULT_LOCALE, LOCALE_COOKIE, toLocale, type Locale } from '@/i18n/locale';

/**
 * Error codes are the only thing a client ever sees. Internal messages, stack
 * traces and database errors stay on the server.
 */
export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'UNPROCESSABLE'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/** Values substituted into a message, e.g. the maximum an order may contain. */
export type ErrorParams = Record<string, string | number>;

/**
 * An error carries a message *key*, never a sentence.
 *
 * Domain code throws long before a locale is known, and a handler that parsed
 * an English string back into meaning would be a bug waiting to happen. The
 * key and its parameters travel to the client in the response body, which
 * renders them in whatever language the reader has chosen.
 *
 * `publicMessage` stays on the class and in the payload, resolved to English.
 * It is what a log line, a script and a non-browser client read, and it keeps
 * the response shape unchanged for anything already consuming it.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly messageKey: MessageKey;
  readonly messageParams: ErrorParams | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    code: ErrorCode,
    messageKey: MessageKey,
    options: { params?: ErrorParams; details?: Record<string, unknown> } = {},
  ) {
    super(`${code}: ${messageKey}`);
    this.name = 'AppError';
    this.code = code;
    this.messageKey = messageKey;
    this.messageParams = options.params;
    this.details = options.details;
  }

  /** Safe to show a guest or operator. Must not contain internals or PII. */
  get publicMessage(): string {
    return this.messageIn(DEFAULT_LOCALE);
  }

  messageIn(locale: Locale): string {
    return getTranslator(locale)(this.messageKey, this.messageParams);
  }

  get status(): number {
    return STATUS[this.code];
  }
}

type Options = { params?: ErrorParams; details?: Record<string, unknown> };

export const badRequest = (key: MessageKey, options?: Options) =>
  new AppError('BAD_REQUEST', key, options);
export const unauthenticated = (key: MessageKey = 'errors.auth.signIn', options?: Options) =>
  new AppError('UNAUTHENTICATED', key, options);
export const forbidden = (key: MessageKey = 'errors.auth.noAccess', options?: Options) =>
  new AppError('FORBIDDEN', key, options);
export const notFound = (key: MessageKey = 'errors.auth.notFound', options?: Options) =>
  new AppError('NOT_FOUND', key, options);
export const conflict = (key: MessageKey, options?: Options) => new AppError('CONFLICT', key, options);

/**
 * Strips anything identifying from a message before it is logged.
 *
 * Covers email addresses, reward codes and long opaque strings (session tokens,
 * API keys). Not a parser — a deliberately blunt filter, because a log line is
 * the wrong place to be clever.
 */
export function redactForLog(message: string): string {
  return message
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[redacted-email]')
    .replace(/\b[A-Z0-9]{5}-[A-Z0-9]{5}\b/g, '[redacted-code]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .slice(0, 300);
}

/**
 * Single exit point for route handlers. Unknown errors become an opaque 500 —
 * the real error is logged with request bodies excluded and identifying values
 * redacted, so guest data cannot leak into logs.
 */
/**
 * The caller's language, without every route handler having to fetch it.
 *
 * `next/headers` is imported dynamically and the failure swallowed, because
 * the same domain code throws these errors from the scheduler and from tests,
 * where there is no request to read a cookie from.
 */
async function requestLocale(): Promise<Locale> {
  try {
    const { cookies } = await import('next/headers');
    return toLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  } catch {
    return DEFAULT_LOCALE;
  }
}

/** True for a string that is one of our message keys rather than free text. */
function isMessageKey(value: string): value is MessageKey {
  return Object.hasOwn(en, value);
}

/**
 * Field-level validation messages.
 *
 * A schema states its message as a key where we wrote one; Zod's own built-in
 * messages (a length or type mismatch the UI already prevents) pass through as
 * written rather than being mangled by a lookup that would fail.
 */
function localiseFields(details: Record<string, unknown>, locale: Locale): Record<string, unknown> {
  const fields = details.fields;
  if (fields === null || typeof fields !== 'object') return details;

  const t = getTranslator(locale);
  return {
    ...details,
    fields: Object.fromEntries(
      Object.entries(fields as Record<string, unknown>).map(([name, message]) => [
        name,
        typeof message === 'string' && isMessageKey(message) ? t(message) : message,
      ]),
    ),
  };
}

export async function toErrorResponse(
  error: unknown,
  requested?: Locale,
): Promise<NextResponse> {
  const locale = requested ?? (await requestLocale());

  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          // Already in the caller's language, so a client that simply shows
          // `message` is correct without knowing about keys at all.
          message: error.messageIn(locale),
          messageKey: error.messageKey,
          ...(error.messageParams ? { messageParams: error.messageParams } : {}),
          ...(error.details ? { details: localiseFields(error.details, locale) } : {}),
        },
      },
      { status: error.status },
    );
  }

  // The name and a redacted message: enough to debug, without an address or a
  // reward code reaching the log. A database error in particular tends to quote
  // the offending value, which may be a guest's email.
  console.error(
    '[unhandled]',
    error instanceof Error ? `${error.name}: ${redactForLog(error.message)}` : 'non-error thrown',
  );
  return NextResponse.json(
    {
      error: {
        code: 'INTERNAL',
        message: getTranslator(locale)('errors.INTERNAL'),
        messageKey: 'errors.INTERNAL',
      },
    },
    { status: 500 },
  );
}
