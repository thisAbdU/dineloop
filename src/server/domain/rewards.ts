import type { PrismaClient, Tx } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { addDays } from './dates';
import { OFFER_KEY_WELCOME, REWARD_TYPE_FREE_ITEM } from './enums';
import { createRewardCode, hashToken, normalizeRewardCode } from '@/server/auth/tokens';
import { conflict, notFound } from '@/server/http/errors';

export interface IssuedReward {
  id: string;
  /** Returned once, to the owning session only. Never stored in plaintext. */
  code: string;
  terms: string;
  expiresAt: Date;
}

/**
 * Issues the welcome reward. The unique (guestId, offerKey) constraint is the
 * real guard: a concurrent duplicate call loses at the database, not in a
 * read-then-write race.
 */
export async function issueWelcomeReward(
  params: { guestId: string; expirationDays: number; terms: string },
  { tx, clock = systemClock }: { tx: Tx; clock?: Clock },
): Promise<IssuedReward> {
  const now = clock.now();
  const code = createRewardCode();
  const expiresAt = addDays(now, params.expirationDays);

  const reward = await tx.reward.create({
    data: {
      guestId: params.guestId,
      offerKey: OFFER_KEY_WELCOME,
      type: REWARD_TYPE_FREE_ITEM,
      terms: params.terms,
      code,
      codeHash: hashToken(code),
      codeLast4: code.slice(-4),
      status: 'ACTIVE',
      issuedAt: now,
      expiresAt,
    },
    select: { id: true, terms: true, expiresAt: true },
  });

  return { id: reward.id, code, terms: reward.terms, expiresAt: reward.expiresAt };
}

export type RewardView = {
  id: string;
  offerKey: string;
  terms: string;
  /** Null for a row migrated from before codes were stored — the wallet then tells the guest to ask staff. */
  code: string | null;
  codeLast4: string;
  status: string;
  issuedAt: Date;
  expiresAt: Date;
  redeemedAt: Date | null;
  /** Derived at read time: a reward past its expiry is not usable even if the row still says ACTIVE. */
  usable: boolean;
};

export async function listGuestRewards(
  guestId: string,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<RewardView[]> {
  const rows = await prisma.reward.findMany({
    where: { guestId },
    orderBy: { issuedAt: 'desc' },
    select: {
      id: true,
      offerKey: true,
      terms: true,
      code: true,
      codeLast4: true,
      status: true,
      issuedAt: true,
      expiresAt: true,
      redeemedAt: true,
    },
  });
  const now = clock.now();
  return rows.map((row) => ({
    ...row,
    code: row.code.length > 0 ? row.code : null,
    usable: row.status === 'ACTIVE' && row.expiresAt > now,
  }));
}

export interface RedemptionResult {
  rewardId: string;
  guestId: string;
  redeemedAt: Date;
  orderId: string;
}

/**
 * Redeems a reward against a qualifying later completed order.
 *
 * Every rejection reason is checked against committed state inside one
 * transaction, and the final write is a conditional update whose row count
 * decides the winner — two concurrent redemptions cannot both succeed.
 */
export async function redeemReward(
  params: { code: string; orderId: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<RedemptionResult> {
  const now = clock.now();
  const codeHash = hashToken(normalizeRewardCode(params.code));

  return prisma.$transaction(async (tx) => {
    const reward = await tx.reward.findUnique({
      where: { codeHash },
      select: {
        id: true,
        guestId: true,
        status: true,
        issuedAt: true,
        expiresAt: true,
        redeemedOrderId: true,
      },
    });
    if (!reward) throw notFound('errors.reward.codeNotRecognised');

    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, guestId: true, status: true, completedAt: true },
    });
    if (!order) throw notFound('errors.order.notFound');

    if (order.status !== 'COMPLETED' || !order.completedAt) {
      throw conflict('errors.reward.completeOrderFirst');
    }
    if (order.guestId !== reward.guestId) {
      throw conflict('errors.reward.wrongGuest');
    }
    if (reward.status === 'REDEEMED' || reward.redeemedOrderId !== null) {
      throw conflict('errors.reward.alreadyRedeemed');
    }
    if (reward.status !== 'ACTIVE') {
      throw conflict('errors.reward.notActive');
    }
    if (reward.expiresAt <= now) {
      throw conflict('errors.reward.expired');
    }
    // The visit that earned the reward cannot also redeem it.
    if (order.completedAt <= reward.issuedAt) {
      throw conflict('errors.reward.laterVisitOnly');
    }

    const existingRedemption = await tx.reward.findUnique({
      where: { redeemedOrderId: order.id },
      select: { id: true },
    });
    if (existingRedemption) throw conflict('errors.reward.orderAlreadyRedeemed');

    const claimed = await tx.reward.updateMany({
      where: { id: reward.id, status: 'ACTIVE', redeemedOrderId: null },
      data: { status: 'REDEEMED', redeemedAt: now, redeemedOrderId: order.id },
    });
    if (claimed.count !== 1) throw conflict('errors.reward.alreadyRedeemed');

    return { rewardId: reward.id, guestId: reward.guestId, redeemedAt: now, orderId: order.id };
  });
}
