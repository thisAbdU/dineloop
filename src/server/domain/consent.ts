import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { notFound } from '@/server/http/errors';
import type { ConsentSource } from './enums';
import { signPayload, verifySignedPayload } from '@/server/auth/tokens';

/**
 * Consent is an append-only event log; Guest.marketingOptIn is a denormalised
 * copy written in the same transaction so eligibility checks are a single read.
 * The log is the record of truth for "when and how did this change".
 */
export async function setMarketingConsent(
  params: { guestId: string; allowed: boolean; source: ConsentSource },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    const guest = await tx.guest.findUnique({ where: { id: params.guestId }, select: { id: true } });
    if (!guest) throw notFound('errors.guest.notFound');

    await tx.consentEvent.create({
      data: {
        guestId: params.guestId,
        channel: 'MARKETING',
        allowed: params.allowed,
        source: params.source,
        createdAt: now,
      },
    });
    await tx.guest.update({ where: { id: params.guestId }, data: { marketingOptIn: params.allowed } });
  });
}

const UNSUBSCRIBE_PREFIX = 'unsub:v1:';

/**
 * Unsubscribe links carry a signed guest reference. The link itself only opens
 * a confirmation page — the revocation is a POST, so a link preview or scanner
 * cannot silently change consent.
 */
export function createUnsubscribeToken(guestId: string): string {
  return signPayload(`${UNSUBSCRIBE_PREFIX}${guestId}`);
}

export function readUnsubscribeToken(token: string): string | null {
  const payload = verifySignedPayload(token);
  if (!payload?.startsWith(UNSUBSCRIBE_PREFIX)) return null;
  const guestId = payload.slice(UNSUBSCRIBE_PREFIX.length);
  return guestId.length > 0 ? guestId : null;
}
