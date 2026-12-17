import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { msg, type Message } from '@/i18n/message';
import { addDays, businessDate, businessDayRange } from './dates';

/**
 * Overview figures.
 *
 * Every number here is a count or a sum of committed rows over a stated
 * period. Nothing is modelled, attributed or projected: there is deliberately
 * no "revenue influenced by follow-ups" figure, because the data cannot
 * support one. A zero is a real zero.
 */

export const REPEAT_WINDOW_DAYS = 30;

export interface OverviewMetrics {
  /** Business date at the restaurant timezone, e.g. 2026-12-15. */
  businessDate: string;
  timezone: string;
  today: {
    completedOrders: number;
    completedSalesMinor: number;
    /** Completed orders by an identified guest. Anonymous orders are excluded. */
    visits: number;
    openOrders: number;
  };
  window: {
    days: number;
    guestsWithVisits: number;
    repeatGuests: number;
    /** Null when no guest has visited yet — a share of nothing is not 0%. */
    repeatShare: number | null;
    rewardsRedeemed: number;
    rewardsIssued: number;
  };
}

export async function loadOverviewMetrics(
  restaurantId: string,
  timezone: string,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<OverviewMetrics> {
  const now = clock.now();
  const day = businessDayRange(now, timezone);
  const windowStart = addDays(now, -REPEAT_WINDOW_DAYS);

  const [completedToday, openToday, visitsToday, visitsInWindow, redeemed, issued] = await Promise.all([
    prisma.order.findMany({
      where: {
        restaurantId,
        status: 'COMPLETED',
        completedAt: { gte: day.start, lt: day.end },
      },
      select: { totalMinor: true },
    }),
    prisma.order.count({
      where: { restaurantId, status: 'PLACED' },
    }),
    prisma.visit.count({
      where: { guest: { restaurantId }, completedAt: { gte: day.start, lt: day.end } },
    }),
    // Grouping by guest is what makes "repeat" mean a returning person rather
    // than a second order on one evening.
    prisma.visit.groupBy({
      by: ['guestId'],
      where: { guest: { restaurantId }, completedAt: { gte: windowStart } },
      _count: { _all: true },
    }),
    prisma.reward.count({
      where: { guest: { restaurantId }, status: 'REDEEMED', redeemedAt: { gte: windowStart } },
    }),
    prisma.reward.count({
      where: { guest: { restaurantId }, issuedAt: { gte: windowStart } },
    }),
  ]);

  const guestsWithVisits = visitsInWindow.length;
  const repeatGuests = visitsInWindow.filter((row) => row._count._all > 1).length;

  return {
    businessDate: businessDate(now, timezone),
    timezone,
    today: {
      completedOrders: completedToday.length,
      completedSalesMinor: completedToday.reduce((total, order) => total + order.totalMinor, 0),
      visits: visitsToday,
      openOrders: openToday,
    },
    window: {
      days: REPEAT_WINDOW_DAYS,
      guestsWithVisits,
      repeatGuests,
      repeatShare: guestsWithVisits === 0 ? null : repeatGuests / guestsWithVisits,
      rewardsRedeemed: redeemed,
      rewardsIssued: issued,
    },
  };
}

export interface AttentionItem {
  kind: 'OPEN_CASE' | 'OPEN_ORDER' | 'PENDING_APPROVAL';
  id: string;
  /** Worded by the page, not here: this function has no locale. */
  title: Message;
  detail: Message;
  at: Date;
  href: string;
}

/**
 * The Needs attention queue: real work waiting on a person, newest first within
 * each kind. An empty list means there is genuinely nothing to do.
 */
export async function loadNeedsAttention(
  restaurantId: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<AttentionItem[]> {
  const [cases, openOrders, pending] = await Promise.all([
    prisma.serviceCase.findMany({
      where: { status: 'OPEN', guest: { restaurantId } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        createdAt: true,
        // The rating, not the stored English summary line. The column stays as
        // the audit record of what was written when the case opened; the queue
        // renders the same fact in the reader's language.
        feedback: { select: { rating: true } },
        guest: { select: { id: true, name: true } },
      },
    }),
    prisma.order.findMany({
      where: { restaurantId, status: 'PLACED' },
      orderBy: { createdAt: 'asc' },
      take: 10,
      select: { id: true, createdAt: true, totalMinor: true, table: { select: { label: true } } },
    }),
    prisma.agentAction.findMany({
      where: { status: 'PENDING_APPROVAL', guest: { restaurantId } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, createdAt: true, type: true, guest: { select: { name: true } } },
    }),
  ]);

  const items: AttentionItem[] = [
    ...cases.map((row) => ({
      kind: 'OPEN_CASE' as const,
      id: row.id,
      title: msg('staff.attention.OPEN_CASE.title', { name: row.guest.name }),
      detail: msg('staff.feedback.caseSummary', { rating: row.feedback.rating }),
      at: row.createdAt,
      href: '/app/feedback',
    })),
    ...openOrders.map((row) => ({
      kind: 'OPEN_ORDER' as const,
      id: row.id,
      title: msg('staff.attention.OPEN_ORDER.title', { table: row.table.label }),
      detail: msg('staff.attention.OPEN_ORDER.detail'),
      at: row.createdAt,
      href: '/app/orders',
    })),
    ...pending.map((row) => ({
      kind: 'PENDING_APPROVAL' as const,
      id: row.id,
      title: msg('staff.attention.PENDING_APPROVAL.title', { name: row.guest.name }),
      detail: msg(
        row.type === 'REMIND_REWARD'
          ? 'staff.automation.type.REMIND_REWARD'
          : 'staff.automation.type.RECOVERY_REVIEW',
      ),
      at: row.createdAt,
      href: '/app/automation',
    })),
  ];

  // Oldest first: the table that has waited longest is the one to look at.
  return items.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 12);
}

export interface ActivityItem {
  id: string;
  at: Date;
  guestName: string | null;
  guestId: string | null;
  description: Message;
}

/** Recent guest activity: visits, feedback and redemptions as they happened. */
export async function loadRecentActivity(
  restaurantId: string,
  { prisma = db(), limit = 10 }: { prisma?: PrismaClient; limit?: number } = {},
): Promise<ActivityItem[]> {
  const [visits, feedback, redemptions] = await Promise.all([
    prisma.visit.findMany({
      where: { guest: { restaurantId } },
      orderBy: { completedAt: 'desc' },
      take: limit,
      select: { id: true, completedAt: true, spendMinor: true, guest: { select: { id: true, name: true } } },
    }),
    prisma.feedback.findMany({
      where: { order: { restaurantId } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, createdAt: true, rating: true, guest: { select: { id: true, name: true } } },
    }),
    prisma.reward.findMany({
      where: { guest: { restaurantId }, status: 'REDEEMED', redeemedAt: { not: null } },
      orderBy: { redeemedAt: 'desc' },
      take: limit,
      select: { id: true, redeemedAt: true, guest: { select: { id: true, name: true } } },
    }),
  ]);

  const items: ActivityItem[] = [
    ...visits.map((row) => ({
      id: `visit-${row.id}`,
      at: row.completedAt,
      guestId: row.guest.id,
      guestName: row.guest.name,
      description: msg('staff.activity.VISIT'),
    })),
    ...feedback.map((row) => ({
      id: `feedback-${row.id}`,
      at: row.createdAt,
      guestId: row.guest?.id ?? null,
      guestName: row.guest?.name ?? null,
      description: msg('staff.activity.FEEDBACK', { rating: row.rating }),
    })),
    ...redemptions.map((row) => ({
      id: `reward-${row.id}`,
      at: row.redeemedAt!,
      guestId: row.guest.id,
      guestName: row.guest.name,
      description: msg('staff.activity.REDEMPTION'),
    })),
  ];

  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}
