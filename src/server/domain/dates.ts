/**
 * Timestamps are stored and compared in UTC. A "business date" is the calendar
 * date at the restaurant's configured timezone — the only place local time
 * exists, and it is derived, never stored.
 */

export const DAY_MS = 86_400_000;

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** Whole days between two instants, truncated toward zero. */
export function daysBetween(from: Date, to: Date): number {
  return Math.trunc((to.getTime() - from.getTime()) / DAY_MS);
}

/** Calendar days remaining until `target`, rounded up: an expiry later today is 1. */
export function daysUntil(now: Date, target: Date): number {
  return Math.ceil((target.getTime() - now.getTime()) / DAY_MS);
}

/** YYYY-MM-DD at the restaurant timezone. en-CA yields ISO-ordered parts. */
export function businessDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** UTC instants bounding one business date, for metric queries. */
export function businessDayRange(instant: Date, timeZone: string): { start: Date; end: Date } {
  const date = businessDate(instant, timeZone);
  const offsetMs = timezoneOffsetMs(instant, timeZone);
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - offsetMs);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
function timezoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);

  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '00';

  // Intl renders hour 24 for midnight in some locales/zones; normalise to 00.
  const hour = get('hour') === '24' ? '00' : get('hour');
  const asUtc = Date.parse(
    `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}Z`,
  );
  return asUtc - instant.getTime() + (instant.getTime() % 1000);
}

export function isValidTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}
