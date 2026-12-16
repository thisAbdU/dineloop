/**
 * Every time-dependent service takes a Clock rather than calling `new Date()`,
 * so reward expiry, cooldowns and business-date boundaries are testable without
 * touching the machine clock.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/** Deterministic clock for tests and seeding. */
export function fixedClock(instant: Date | string): Clock {
  const at = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(at.getTime())) throw new Error(`fixedClock: invalid instant ${String(instant)}`);
  return { now: () => new Date(at.getTime()) };
}

/** Advanceable clock for multi-step tests (issue reward, jump 12 days, assert). */
export function mutableClock(start: Date | string) {
  let current = typeof start === 'string' ? new Date(start) : new Date(start.getTime());
  return {
    now: () => new Date(current.getTime()),
    advanceDays(days: number) {
      current = new Date(current.getTime() + days * 86_400_000);
    },
    advanceMs(ms: number) {
      current = new Date(current.getTime() + ms);
    },
    set(instant: Date) {
      current = new Date(instant.getTime());
    },
  };
}
