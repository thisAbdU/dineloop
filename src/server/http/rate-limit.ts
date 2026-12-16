import { AppError } from './errors';

/**
 * ponytail: in-process fixed-window counter. Correct for this single-node local
 * demo and nothing else — it resets on restart and does not coordinate across
 * processes. Move to a JobLease-style database row or Redis if the app is ever
 * run with more than one instance.
 */

type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();

export interface RateLimit {
  limit: number;
  windowMs: number;
}

/**
 * Guest limits are deliberately loose.
 *
 * Every diner in a venue reaches this app through the same Wi-Fi, so a guest
 * bucket keyed by IP is really a bucket per *restaurant*, not per person. Caps
 * tight enough to stop one abusive device would lock out a full dining room on
 * a busy evening. These bound scripted abuse while leaving real service alone.
 *
 * Staff login is the exception: few people, known devices, and brute force is
 * the actual threat — so it stays tight.
 */
export const RATE_LIMITS = {
  guestJoin: { limit: 40, windowMs: 10 * 60_000 },
  menuAssistant: { limit: 60, windowMs: 60_000 },
  orderSubmit: { limit: 60, windowMs: 60_000 },
  feedback: { limit: 30, windowMs: 60_000 },
  staffLogin: { limit: 10, windowMs: 15 * 60_000 },
} as const satisfies Record<string, RateLimit>;

export function checkRateLimit(bucket: string, key: string, limit: RateLimit, now = Date.now()): void {
  const id = `${bucket}:${key}`;
  const existing = windows.get(id);

  if (!existing || now >= existing.resetAt) {
    windows.set(id, { count: 1, resetAt: now + limit.windowMs });
    sweep(now);
    return;
  }

  if (existing.count >= limit.limit) {
    throw new AppError('RATE_LIMITED', 'Too many attempts. Please wait a moment and try again.');
  }
  existing.count += 1;
}

function sweep(now: number): void {
  if (windows.size < 1000) return;
  for (const [id, window] of windows) {
    if (now >= window.resetAt) windows.delete(id);
  }
}

/**
 * Forgets one key's window.
 *
 * Called after a *successful* login so the counter only ever accumulates
 * failures. Brute force is by definition repeated failure, so it is still
 * bounded; meanwhile a venue whose staff share one NAT address cannot lock
 * itself out by signing in legitimately.
 */
export function clearRateLimit(bucket: string, key: string): void {
  windows.delete(`${bucket}:${key}`);
}

/** Test helper. */
export function resetRateLimits(): void {
  windows.clear();
}
