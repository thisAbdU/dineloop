import { toLocale, type Locale } from '@/i18n/locale';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { daysBetween, daysUntil } from '@/server/domain/dates';
import type { DecisionAction, ReasonCode } from '@/server/domain/enums';
import { LOW_RATING_THRESHOLD } from '@/server/domain/feedback';

/**
 * Candidate evaluation: the deterministic half of the agent.
 *
 * Everything that decides whether a guest *may* be contacted is computed here
 * from committed rows. The model is only ever asked to choose among actions
 * this file has already declared permissible, so a model that returns garbage,
 * or is prompted into misbehaving, cannot widen what the system is allowed to
 * do — it can only narrow it by choosing SKIP.
 */

/** The only guest facts a model ever sees. No name, email, token or raw comment. */
export interface CandidateSnapshot {
  /** Stable pseudonym, derived from the guest id. Not reversible by the model. */
  ref: string;
  completedVisits: number;
  daysSinceLastVisit: number | null;
  rewardType: string | null;
  rewardDaysToExpiry: number | null;
  /** Most-ordered item name. Menu data, not personal data. */
  favouriteItem: string | null;
  /** Band, never the raw comment: a comment is untrusted guest-authored text. */
  ratingBand: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  openCase: boolean;
  contactsLast30Days: number;
  eligibleActions: DecisionAction[];
}

export interface Candidate {
  /** Server-side only. Deliberately absent from `snapshot`. */
  guestId: string;
  /**
   * The guest's stored communication language. Server-side only and kept out
   * of `snapshot` with everything else identifying: it decides which language
   * the model is asked to write in, and is never part of what the model sees.
   */
  locale: Locale;
  snapshot: CandidateSnapshot;
  /** Concrete, enumerated reasons — recorded whether or not a model is called. */
  reasonCodes: ReasonCode[];
  rewardId: string | null;
  serviceCaseId: string | null;
}

export interface EligibilityPolicy {
  reminderWindowDays: number;
  cooldownDays: number;
  maxPromosPerGuest30Days: number;
}

/** Statuses that mean a promotional attempt may already have reached the guest. */
const CONTACT_COUNTING_STATUSES = ['ACCEPTED', 'UNKNOWN', 'SENDING', 'SIMULATED'] as const;

export function pseudonymFor(guestId: string): string {
  return `guest_${createHash('sha256').update(`dineloop-ref:${guestId}`).digest('hex').slice(0, 10)}`;
}

function ratingBandFor(rating: number | null): CandidateSnapshot['ratingBand'] {
  if (rating === null) return null;
  if (rating <= LOW_RATING_THRESHOLD) return 'LOW';
  return rating >= 4 ? 'HIGH' : 'MEDIUM';
}

/**
 * Builds one candidate: the sanitised snapshot plus the deterministic verdict.
 *
 * A recovery case is created here when an unresolved low rating has none, so a
 * complaint becomes staff work even if the agent is never run again.
 */
export async function buildCandidateSnapshot(
  guestId: string,
  policy: EligibilityPolicy,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<Candidate | null> {
  const now = clock.now();

  const guest = await prisma.guest.findUnique({
    where: { id: guestId },
    select: {
      id: true,
      marketingOptIn: true,
      normalizedEmail: true,
      locale: true,
      visits: { orderBy: { completedAt: 'desc' }, select: { id: true, completedAt: true } },
      rewards: {
        orderBy: { issuedAt: 'desc' },
        select: { id: true, type: true, status: true, issuedAt: true, expiresAt: true },
      },
      feedback: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, rating: true } },
      cases: {
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      },
      orders: {
        where: { status: 'COMPLETED' },
        select: { lines: { select: { titleSnapshot: true, quantity: true } } },
      },
      actions: {
        where: { type: 'REMIND_REWARD' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, createdAt: true, rewardId: true },
      },
    },
  });
  if (!guest) return null;

  const lastVisit = guest.visits[0] ?? null;
  const reward = guest.rewards[0] ?? null;
  const latestFeedback = guest.feedback[0] ?? null;
  const openCase = guest.cases[0] ?? null;

  const tally = new Map<string, number>();
  for (const order of guest.orders) {
    for (const line of order.lines) {
      tally.set(line.titleSnapshot, (tally.get(line.titleSnapshot) ?? 0) + line.quantity);
    }
  }
  const favouriteItem =
    [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;

  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
  const contacts = guest.actions.filter(
    (action) =>
      action.createdAt >= thirtyDaysAgo &&
      (CONTACT_COUNTING_STATUSES as readonly string[]).includes(action.status),
  );
  const lastContact = guest.actions.find((action) =>
    (CONTACT_COUNTING_STATUSES as readonly string[]).includes(action.status),
  );

  const reasonCodes: ReasonCode[] = [];
  const eligibleActions: DecisionAction[] = [];

  // --- Precedence 1: an unresolved complaint outranks every promotion. ------
  const lowRating = latestFeedback !== null && latestFeedback.rating <= LOW_RATING_THRESHOLD;
  let serviceCaseId = openCase?.id ?? null;

  if (lowRating && serviceCaseId === null) {
    // A complaint with no case is still staff work: open one rather than let it
    // fall through to a promotional branch.
    const created = await prisma.serviceCase.create({
      data: {
        feedbackId: latestFeedback.id,
        guestId: guest.id,
        status: 'OPEN',
        summary: `Rated ${latestFeedback.rating}/5 after a completed visit.`,
        createdAt: now,
      },
      select: { id: true },
    });
    serviceCaseId = created.id;
  }

  if (serviceCaseId !== null) {
    reasonCodes.push('ACTIVE_CASE');
    if (lowRating) reasonCodes.push('LOW_RATING');
    // Internal task only. Never a promotional email, and consent is irrelevant
    // because nothing is sent to the guest.
    eligibleActions.push('RECOVERY_REVIEW');

    return {
      guestId: guest.id,
      locale: toLocale(guest.locale),
      snapshot: {
        ref: pseudonymFor(guest.id),
        completedVisits: guest.visits.length,
        daysSinceLastVisit: lastVisit ? daysBetween(lastVisit.completedAt, now) : null,
        rewardType: reward?.type ?? null,
        rewardDaysToExpiry: reward ? daysUntil(now, reward.expiresAt) : null,
        favouriteItem,
        ratingBand: ratingBandFor(latestFeedback?.rating ?? null),
        openCase: true,
        contactsLast30Days: contacts.length,
        eligibleActions,
      },
      reasonCodes,
      rewardId: reward?.id ?? null,
      serviceCaseId,
    };
  }

  // --- Precedence 2: promotional eligibility, every gate independent. -------
  if (!guest.marketingOptIn) reasonCodes.push('NO_CONSENT');
  if (guest.normalizedEmail.length === 0) reasonCodes.push('NO_VERIFIED_RECIPIENT');
  if (guest.visits.length === 0) reasonCodes.push('NO_COMPLETED_VISIT');

  if (!reward) {
    reasonCodes.push('REWARD_NOT_ACTIVE');
  } else {
    const usable = reward.status === 'ACTIVE' && reward.expiresAt > now;
    if (!usable) {
      reasonCodes.push('REWARD_NOT_ACTIVE');
    } else if (daysUntil(now, reward.expiresAt) > policy.reminderWindowDays) {
      reasonCodes.push('REWARD_NOT_EXPIRING');
    }

    // A guest who already came back after earning the reward does not need a
    // reminder to come back.
    if (usable && lastVisit && lastVisit.completedAt > reward.issuedAt) {
      reasonCodes.push('RECENT_VISIT');
    }
  }

  if (lastContact && daysBetween(lastContact.createdAt, now) < policy.cooldownDays) {
    reasonCodes.push('COOLDOWN');
  }
  if (contacts.length >= policy.maxPromosPerGuest30Days) {
    reasonCodes.push('CONTACT_CAP');
  }
  // Semantic dedupe: one reminder per guest per reward, however many runs occur.
  if (reward && guest.actions.some((action) => action.rewardId === reward.id)) {
    reasonCodes.push('DUPLICATE_ACTION');
  }

  if (reasonCodes.length === 0) {
    eligibleActions.push('REMIND_REWARD');
    reasonCodes.push('REWARD_EXPIRING');
    if (ratingBandFor(latestFeedback?.rating ?? null) === 'HIGH') reasonCodes.push('SATISFIED_GUEST');
  } else {
    reasonCodes.push('NO_ELIGIBLE_ACTION');
  }

  return {
    guestId: guest.id,
    locale: toLocale(guest.locale),
    snapshot: {
      ref: pseudonymFor(guest.id),
      completedVisits: guest.visits.length,
      daysSinceLastVisit: lastVisit ? daysBetween(lastVisit.completedAt, now) : null,
      rewardType: reward?.type ?? null,
      rewardDaysToExpiry: reward ? daysUntil(now, reward.expiresAt) : null,
      favouriteItem,
      ratingBand: ratingBandFor(latestFeedback?.rating ?? null),
      openCase: false,
      contactsLast30Days: contacts.length,
      eligibleActions,
    },
    reasonCodes,
    rewardId: reward?.id ?? null,
    serviceCaseId: null,
  };
}

/**
 * Guests worth evaluating this run.
 *
 * Deliberately broad: a guest excluded here never gets a recorded skip reason,
 * so the only filter is "has ever been a guest of this venue".
 */
export async function listCandidateGuestIds(
  restaurantId: string,
  { prisma = db(), limit = 200 }: { prisma?: PrismaClient; limit?: number } = {},
): Promise<string[]> {
  const guests = await prisma.guest.findMany({
    where: { restaurantId },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  return guests.map((guest) => guest.id);
}

/** Asserts no identifying field ever reaches model input. Used by tests and the adapter. */
export function assertSnapshotIsSanitised(snapshot: CandidateSnapshot): void {
  const serialised = JSON.stringify(snapshot);
  for (const pattern of [/@/, /\bscrypt\$/, /[A-Z0-9]{5}-[A-Z0-9]{5}/]) {
    if (pattern.test(serialised)) {
      throw new Error('Candidate snapshot contains identifying data and must not be sent to a model.');
    }
  }
}
