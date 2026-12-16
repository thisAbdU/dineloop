import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { businessDate, businessDayRange } from '@/server/domain/dates';
import { REPORT_TAB, formulaSafe } from './sheets';

/**
 * Daily retention report.
 *
 * Aggregate counts only. No name, no email, no raw comment and no reward code
 * ever reaches the spreadsheet — a shared sheet is the least private place in
 * the system, so nothing identifying is written there at all.
 *
 * Rows are deterministic: the same date range over the same data always
 * produces the same rows, so re-exporting overwrites rather than appends.
 */

export const REPORT_HEADER = [
  'date',
  'completed_orders',
  'completed_sales_minor',
  'identified_guests_with_visits',
  'repeat_guests',
  'rewards_issued',
  'rewards_redeemed',
  'accepted_promotions',
  'simulated_promotions',
  'open_cases',
] as const;

export interface ReportRow {
  date: string;
  completedOrders: number;
  completedSalesMinor: number;
  identifiedGuestsWithVisits: number;
  repeatGuests: number;
  rewardsIssued: number;
  rewardsRedeemed: number;
  /** Provider-accepted sends. Never includes simulated ones. */
  acceptedPromotions: number;
  /** Demo sends. Counted separately so the two can never be confused. */
  simulatedPromotions: number;
  openCases: number;
}

export const MAX_REPORT_DAYS = 90;

/**
 * Builds one row per business date at the restaurant's timezone.
 *
 * A day with no activity still gets a row of zeros: a gap would be ambiguous
 * between "closed" and "export failed".
 */
export async function buildReport(
  params: { restaurantId: string; timezone: string; days: number },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<ReportRow[]> {
  const days = Math.max(1, Math.min(MAX_REPORT_DAYS, Math.trunc(params.days)));
  const now = clock.now();

  const rows: ReportRow[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const instant = new Date(now.getTime() - offset * 86_400_000);
    const { start, end } = businessDayRange(instant, params.timezone);
    const window = { gte: start, lt: end };

    const [orders, visits, issued, redeemed, accepted, simulated, cases] = await Promise.all([
      prisma.order.findMany({
        where: { restaurantId: params.restaurantId, status: 'COMPLETED', completedAt: window },
        select: { totalMinor: true },
      }),
      prisma.visit.groupBy({
        by: ['guestId'],
        where: { guest: { restaurantId: params.restaurantId }, completedAt: window },
        _count: { _all: true },
      }),
      prisma.reward.count({
        where: { guest: { restaurantId: params.restaurantId }, issuedAt: window },
      }),
      prisma.reward.count({
        where: { guest: { restaurantId: params.restaurantId }, status: 'REDEEMED', redeemedAt: window },
      }),
      prisma.agentAction.count({
        where: {
          guest: { restaurantId: params.restaurantId },
          type: 'REMIND_REWARD',
          status: 'ACCEPTED',
          dispatchedAt: window,
        },
      }),
      prisma.agentAction.count({
        where: {
          guest: { restaurantId: params.restaurantId },
          type: 'REMIND_REWARD',
          status: 'SIMULATED',
          dispatchedAt: window,
        },
      }),
      prisma.serviceCase.count({
        where: { guest: { restaurantId: params.restaurantId }, status: 'OPEN', createdAt: window },
      }),
    ]);

    rows.push({
      date: businessDate(instant, params.timezone),
      completedOrders: orders.length,
      completedSalesMinor: orders.reduce((total, order) => total + order.totalMinor, 0),
      identifiedGuestsWithVisits: visits.length,
      repeatGuests: visits.filter((row) => row._count._all > 1).length,
      rewardsIssued: issued,
      rewardsRedeemed: redeemed,
      acceptedPromotions: accepted,
      simulatedPromotions: simulated,
      openCases: cases,
    });
  }

  return rows;
}

/** Header plus rows, every value a formula-safe string. */
export function reportToValues(rows: ReportRow[]): string[][] {
  return [
    [...REPORT_HEADER],
    ...rows.map((row) => [
      // The date is the only free-text-ish field; everything else is a number.
      formulaSafe(row.date),
      String(row.completedOrders),
      String(row.completedSalesMinor),
      String(row.identifiedGuestsWithVisits),
      String(row.repeatGuests),
      String(row.rewardsIssued),
      String(row.rewardsRedeemed),
      String(row.acceptedPromotions),
      String(row.simulatedPromotions),
      String(row.openCases),
    ]),
  ];
}

/** The exact A1 range an export writes, sized to the rows it carries. */
export function reportRange(rowCount: number): string {
  return `${REPORT_TAB}!A1:J${rowCount + 1}`;
}

/** The range cleared first, so a shorter export never leaves stale rows behind. */
export function reportClearRange(): string {
  return `${REPORT_TAB}!A1:J${MAX_REPORT_DAYS + 1}`;
}

/** Guard asserted by tests and before any write: nothing identifying may go out. */
export function assertReportHasNoPii(values: string[][]): void {
  const serialised = JSON.stringify(values);
  for (const pattern of [/@/, /[A-Z0-9]{5}-[A-Z0-9]{5}/]) {
    if (pattern.test(serialised)) {
      throw new Error('Report contains identifying data and must not be written to a spreadsheet.');
    }
  }
}
