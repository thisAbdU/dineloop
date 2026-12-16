import { NextResponse } from 'next/server';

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

export class AppError extends Error {
  readonly code: ErrorCode;
  /** Safe to show a guest or operator. Must not contain internals or PII. */
  readonly publicMessage: string;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, publicMessage: string, details?: Record<string, unknown>) {
    super(`${code}: ${publicMessage}`);
    this.name = 'AppError';
    this.code = code;
    this.publicMessage = publicMessage;
    this.details = details;
  }

  get status(): number {
    return STATUS[this.code];
  }
}

export const badRequest = (message: string, details?: Record<string, unknown>) =>
  new AppError('BAD_REQUEST', message, details);
export const unauthenticated = (message = 'Sign in to continue.') => new AppError('UNAUTHENTICATED', message);
export const forbidden = (message = 'You do not have access to this.') => new AppError('FORBIDDEN', message);
export const notFound = (message = 'Not found.') => new AppError('NOT_FOUND', message);
export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AppError('CONFLICT', message, details);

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
export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.publicMessage, ...(error.details ? { details: error.details } : {}) } },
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
    { error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } },
    { status: 500 },
  );
}
