import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getConfig } from '@/server/config';

/**
 * Session and reward tokens are opaque high-entropy strings. Only their SHA-256
 * hash is persisted, so a database copy does not yield usable credentials.
 */
export function createOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Human-readable reward code, unambiguous alphabet (no O/0/I/1). */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function createRewardCode(length = 10): string {
  const bytes = randomBytes(length);
  let code = '';
  for (const byte of bytes) {
    code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

export function normalizeRewardCode(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Unsubscribe links carry a signed payload rather than a guest id, so a guessed
 * or edited URL cannot revoke a stranger's consent. The link only opens a
 * confirmation page; the revocation itself is a POST.
 */
export function signPayload(payload: string): string {
  const signature = createHmac('sha256', getConfig().SESSION_SECRET).update(payload).digest('base64url');
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${signature}`;
}

export function verifySignedPayload(token: string): string | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;

  const encoded = token.slice(0, dot);
  const provided = token.slice(dot + 1);

  let payload: string;
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }

  const expected = createHmac('sha256', getConfig().SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return payload;
}
