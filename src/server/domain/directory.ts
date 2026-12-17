import { z } from 'zod';
import { msg, type Message } from '@/i18n/message';
import type { MessageKey } from '@/i18n/en';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { notFound } from '@/server/http/errors';

/**
 * Staff-side guest reads.
 *
 * These are the only queries that return guest names and addresses, they are
 * reachable only behind requireStaff(), and nothing here is ever logged or put
 * in front of a model.
 */

export const PAGE_SIZE = 20;

export const GUEST_FILTERS = ['all', 'consented', 'unused-reward', 'open-case', 'repeat'] as const;
export const guestFilterSchema = z.enum(GUEST_FILTERS);
export type GuestFilter = z.infer<typeof guestFilterSchema>;

export const guestQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  filter: guestFilterSchema.default('all'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type GuestQuery = z.infer<typeof guestQuerySchema>;

export interface GuestRow {
  id: string;
  name: string;
  email: string;
  marketingOptIn: boolean;
  visitCount: number;
  lastVisitAt: Date | null;
  rewardState: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'REDEEMED';
  rewardExpiresAt: Date | null;
  openCase: boolean;
}

export interface GuestPage {
  rows: GuestRow[];
  total: number;
  page: number;
  pageCount: number;
}

function buildWhere(restaurantId: string, query: GuestQuery, now: Date) {
  const search = query.q
    ? {
        OR: [
          { name: { contains: query.q } },
          { normalizedEmail: { contains: query.q.toLowerCase() } },
        ],
      }
    : {};

  const filters = {
    all: {},
    consented: { marketingOptIn: true },
    'unused-reward': {
      rewards: { some: { status: 'ACTIVE' as const, expiresAt: { gt: now } } },
    },
    'open-case': { cases: { some: { status: 'OPEN' as const } } },
    repeat: {},
  }[query.filter];

  return { restaurantId, ...search, ...filters };
}

/**
 * One page of the guest directory.
 *
 * The `repeat` filter is applied after the query rather than in SQL: "visited
 * more than once" is a count over a relation, and expressing it in the ORM
 * would cost more than it saves at this scale.
 *
 * ponytail: filtering repeat guests in memory means its page counts are
 * approximate for very large directories. Move to a raw grouped query if a
 * venue ever has more guests than fit comfortably in one read.
 */
export async function listGuests(
  restaurantId: string,
  query: GuestQuery,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<GuestPage> {
  const now = clock.now();
  const where = buildWhere(restaurantId, query, now);

  const select = {
    id: true,
    name: true,
    normalizedEmail: true,
    marketingOptIn: true,
    visits: { orderBy: { completedAt: 'desc' as const }, select: { completedAt: true } },
    rewards: {
      orderBy: { issuedAt: 'desc' as const },
      take: 1,
      select: { status: true, expiresAt: true },
    },
    cases: { where: { status: 'OPEN' as const }, take: 1, select: { id: true } },
  };

  const toRow = (guest: {
    id: string;
    name: string;
    normalizedEmail: string;
    marketingOptIn: boolean;
    visits: { completedAt: Date }[];
    rewards: { status: string; expiresAt: Date }[];
    cases: { id: string }[];
  }): GuestRow => {
    const reward = guest.rewards[0];
    const rewardState: GuestRow['rewardState'] = !reward
      ? 'NONE'
      : reward.status === 'REDEEMED'
        ? 'REDEEMED'
        : reward.status === 'ACTIVE' && reward.expiresAt > now
          ? 'ACTIVE'
          : 'EXPIRED';

    return {
      id: guest.id,
      name: guest.name,
      email: guest.normalizedEmail,
      marketingOptIn: guest.marketingOptIn,
      visitCount: guest.visits.length,
      lastVisitAt: guest.visits[0]?.completedAt ?? null,
      rewardState,
      rewardExpiresAt: reward?.expiresAt ?? null,
      openCase: guest.cases.length > 0,
    };
  };

  if (query.filter === 'repeat') {
    const all = await prisma.guest.findMany({ where, orderBy: { createdAt: 'desc' }, select });
    const rows = all.map(toRow).filter((row) => row.visitCount > 1);
    const start = (query.page - 1) * PAGE_SIZE;
    return {
      rows: rows.slice(start, start + PAGE_SIZE),
      total: rows.length,
      page: query.page,
      pageCount: Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
    };
  }

  const [total, guests] = await Promise.all([
    prisma.guest.count({ where }),
    prisma.guest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select,
    }),
  ]);

  return {
    rows: guests.map(toRow),
    total,
    page: query.page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export interface GuestTimelineEntry {
  id: string;
  at: Date;
  kind: 'VISIT' | 'ORDER' | 'FEEDBACK' | 'REWARD_ISSUED' | 'REWARD_REDEEMED' | 'CONSENT' | 'FOLLOW_UP';
  /** Keys and parameters; the page words them. A bare string is the guest's
      or the restaurant's own text, shown as written. */
  title: Message;
  detail: Message;
}

export interface GuestDetail {
  id: string;
  name: string;
  email: string;
  marketingOptIn: boolean;
  createdAt: Date;
  visitCount: number;
  lifetimeSpendMinor: number;
  lastVisitAt: Date | null;
  rewards: Array<{
    id: string;
    terms: string;
    status: string;
    codeLast4: string;
    issuedAt: Date;
    expiresAt: Date;
    redeemedAt: Date | null;
    usable: boolean;
  }>;
  openCases: Array<{ id: string; summary: string; createdAt: Date; rating: number; comment: string | null }>;
  timeline: GuestTimelineEntry[];
}

/**
 * A guest's whole history in one chronological list.
 *
 * The reward code is deliberately reduced to its last four characters here:
 * staff redeem by having the guest show the code, not by reading it out of an
 * operator screen.
 */
export async function loadGuestDetail(
  restaurantId: string,
  guestId: string,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<GuestDetail> {
  const now = clock.now();

  const guest = await prisma.guest.findFirst({
    where: { id: guestId, restaurantId },
    select: {
      id: true,
      name: true,
      normalizedEmail: true,
      marketingOptIn: true,
      createdAt: true,
      visits: { orderBy: { completedAt: 'desc' }, select: { id: true, completedAt: true, spendMinor: true } },
      orders: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, status: true, totalMinor: true, table: { select: { label: true } } },
      },
      feedback: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, rating: true, comment: true },
      },
      rewards: {
        orderBy: { issuedAt: 'desc' },
        select: {
          id: true,
          terms: true,
          status: true,
          codeLast4: true,
          issuedAt: true,
          expiresAt: true,
          redeemedAt: true,
        },
      },
      consentEvents: { orderBy: { createdAt: 'desc' }, select: { id: true, createdAt: true, allowed: true, source: true } },
      cases: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          summary: true,
          status: true,
          createdAt: true,
          feedback: { select: { rating: true, comment: true } },
        },
      },
      actions: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, type: true, status: true },
      },
    },
  });
  if (!guest) throw notFound('errors.guest.notFound');

  const timeline: GuestTimelineEntry[] = [
    ...guest.visits.map((row) => ({
      id: `visit-${row.id}`,
      at: row.completedAt,
      kind: 'VISIT' as const,
      title: msg('staff.timeline.VISIT.title'),
      // Major units with two places, exactly as before: the figure itself does
      // not change with the interface language.
      detail: msg('staff.timeline.VISIT.detail', { amount: (row.spendMinor / 100).toFixed(2) }),
    })),
    ...guest.orders.map((row) => ({
      id: `order-${row.id}`,
      at: row.createdAt,
      kind: 'ORDER' as const,
      title: msg(`staff.timeline.ORDER.title.${row.status}` as MessageKey),
      // The operator's own table label, shown as written.
      detail: row.table.label,
    })),
    ...guest.feedback.map((row) => ({
      id: `feedback-${row.id}`,
      at: row.createdAt,
      kind: 'FEEDBACK' as const,
      title: msg('staff.timeline.FEEDBACK.title', { rating: row.rating }),
      detail: row.comment ?? msg('staff.timeline.FEEDBACK.noComment'),
    })),
    ...guest.rewards.map((row) => ({
      id: `reward-issued-${row.id}`,
      at: row.issuedAt,
      kind: 'REWARD_ISSUED' as const,
      title: msg('staff.timeline.REWARD_ISSUED.title'),
      detail: row.terms,
    })),
    ...guest.rewards
      .filter((row) => row.redeemedAt !== null)
      .map((row) => ({
        id: `reward-redeemed-${row.id}`,
        at: row.redeemedAt!,
        kind: 'REWARD_REDEEMED' as const,
        title: msg('staff.timeline.REWARD_REDEEMED.title'),
        detail: row.terms,
      })),
    ...guest.consentEvents.map((row) => ({
      id: `consent-${row.id}`,
      at: row.createdAt,
      kind: 'CONSENT' as const,
      title: msg(row.allowed ? 'staff.timeline.CONSENT_IN.title' : 'staff.timeline.CONSENT_OUT.title'),
      // Nested: the source is a translated noun inside a translated sentence.
      detail: msg('staff.timeline.CONSENT.detail', {
        source: msg(`staff.consentSource.${row.source}` as MessageKey),
      }),
    })),
    ...guest.actions.map((row) => ({
      id: `action-${row.id}`,
      at: row.createdAt,
      kind: 'FOLLOW_UP' as const,
      title: msg(
        row.type === 'REMIND_REWARD'
          ? 'staff.automation.type.REMIND_REWARD'
          : 'staff.automation.type.RECOVERY_REVIEW',
      ),
      detail: msg('staff.timeline.ACTION.detail', {
        status: msg(`staff.automation.status.${row.status}` as MessageKey),
      }),
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    id: guest.id,
    name: guest.name,
    email: guest.normalizedEmail,
    marketingOptIn: guest.marketingOptIn,
    createdAt: guest.createdAt,
    visitCount: guest.visits.length,
    lifetimeSpendMinor: guest.visits.reduce((total, visit) => total + visit.spendMinor, 0),
    lastVisitAt: guest.visits[0]?.completedAt ?? null,
    rewards: guest.rewards.map((row) => ({
      ...row,
      usable: row.status === 'ACTIVE' && row.expiresAt > now,
    })),
    openCases: guest.cases
      .filter((row) => row.status === 'OPEN')
      .map((row) => ({
        id: row.id,
        summary: row.summary,
        createdAt: row.createdAt,
        rating: row.feedback.rating,
        comment: row.feedback.comment,
      })),
    timeline,
  };
}
