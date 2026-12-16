import { z } from 'zod';
import { getConfig } from '@/server/config';
import { AppError, badRequest, forbidden } from './errors';

/** Bodies here are small JSON documents; anything larger is rejected unread. */
export const MAX_BODY_BYTES = 16 * 1024;

/**
 * Same-origin guard for every mutating request. The app uses SameSite=Lax
 * cookies, so this is defence in depth rather than the only control — but a
 * cross-site form post must not reach a handler.
 */
export function assertSameOrigin(request: Request): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const origin = request.headers.get('origin');
  const expected = new URL(getConfig().APP_BASE_URL).origin;

  if (origin) {
    if (origin !== expected) throw forbidden('Request origin is not allowed.');
    return;
  }

  // No Origin header: fall back to Referer, then to Host, so same-origin
  // non-browser clients (curl in a local demo) still work while a cross-site
  // browser post, which always sends Origin, does not.
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      if (new URL(referer).origin !== expected) throw forbidden('Request origin is not allowed.');
      return;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw forbidden('Request origin is not allowed.');
    }
  }

  const host = request.headers.get('host');
  if (host && host !== new URL(getConfig().APP_BASE_URL).host) {
    throw forbidden('Request origin is not allowed.');
  }
}

/**
 * Reads, size-limits and validates a JSON body in one step. Nothing downstream
 * ever sees an unvalidated field.
 */
export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
  maxBytes = MAX_BODY_BYTES,
): Promise<z.infer<T>> {
  const declared = request.headers.get('content-length');
  if (declared && Number(declared) > maxBytes) {
    throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = raw.length === 0 ? {} : JSON.parse(raw);
  } catch {
    throw badRequest('Request body must be valid JSON.');
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    // Field names and messages only — never the submitted values.
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw new AppError('UNPROCESSABLE', 'Please check the highlighted fields.', { fields });
  }
  return result.data;
}

/** Best-effort client key for rate limiting in a local single-node demo. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first && first.length > 0 ? first : 'local';
}
