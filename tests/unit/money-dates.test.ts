import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_QUANTITY,
  assertMinorAmount,
  formatMinor,
  lineTotalMinor,
  sumMinor,
} from '@/server/domain/money';
import { addDays, businessDate, businessDayRange, daysBetween, daysUntil } from '@/server/domain/dates';

describe('money is integer minor units', () => {
  it('rejects a fractional amount', () => {
    expect(() => assertMinorAmount(10.5)).toThrow(/integer/);
  });

  it('rejects a negative amount', () => {
    expect(() => assertMinorAmount(-1)).toThrow(/negative/);
  });

  it('multiplies without floating point drift', () => {
    // 0.1 + 0.2 in cents, three times over: the failure mode integer money avoids.
    expect(sumMinor([10, 20, 10, 20, 10, 20])).toBe(90);
    expect(lineTotalMinor(1680, 3)).toBe(5040);
  });

  it('rejects a quantity outside the allowed range', () => {
    expect(() => lineTotalMinor(500, 0)).toThrow(/between 1 and/);
    expect(() => lineTotalMinor(500, MAX_LINE_QUANTITY + 1)).toThrow(/between 1 and/);
    expect(() => lineTotalMinor(500, 1.5)).toThrow(/between 1 and/);
  });

  it('formats for display without changing stored precision', () => {
    expect(formatMinor(1680)).toBe('$16.80');
    expect(formatMinor(0)).toBe('$0.00');
  });
});

describe('business dates derive from UTC at the restaurant timezone', () => {
  it('maps a late-evening UTC instant to the local next day in Addis Ababa', () => {
    // 21:30 UTC is 00:30 the following day at UTC+3.
    const instant = new Date('2026-12-14T21:30:00Z');
    expect(businessDate(instant, 'Africa/Addis_Ababa')).toBe('2026-12-15');
    expect(businessDate(instant, 'UTC')).toBe('2026-12-14');
  });

  it('brackets a business day with UTC instants', () => {
    const { start, end } = businessDayRange(new Date('2026-12-14T21:30:00Z'), 'Africa/Addis_Ababa');
    // The Addis business day 2026-12-15 starts at 21:00 UTC on the 14th.
    expect(start.toISOString()).toBe('2026-12-14T21:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(86_400_000);
    expect(start <= new Date('2026-12-14T21:30:00Z')).toBe(true);
  });

  it('handles a timezone with a half-hour offset', () => {
    const instant = new Date('2026-12-14T18:45:00Z');
    expect(businessDate(instant, 'Asia/Kolkata')).toBe('2026-12-15');
  });

  it('counts whole days and rounds expiry up', () => {
    const from = new Date('2026-12-01T10:00:00Z');
    expect(daysBetween(from, addDays(from, 12))).toBe(12);
    // Expiring in 36 hours is "2 days left", never 1.
    expect(daysUntil(from, new Date('2026-12-02T22:00:00Z'))).toBe(2);
    expect(daysUntil(from, new Date('2026-11-30T10:00:00Z'))).toBe(-1);
  });
});
