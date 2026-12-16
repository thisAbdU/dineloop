import { z } from 'zod';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { AppError, conflict, notFound } from '@/server/http/errors';
import { bindGuestToSession } from '@/server/auth/session';
import { issueWelcomeReward, type IssuedReward } from './rewards';

/**
 * Lowercase and trim only. Deliberately no provider-specific rewriting (no
 * gmail dot-stripping): two addresses that differ should stay different.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const enrolmentSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a first name.').max(60),
  email: z.email('Please enter a valid email address.').max(254),
  marketingOptIn: z.boolean().default(false),
  birthdayMonth: z.number().int().min(1).max(12).nullish(),
  birthdayDay: z.number().int().min(1).max(31).nullish(),
});

export type EnrolmentInput = z.infer<typeof enrolmentSchema>;

export interface EnrolmentResult {
  guestId: string;
  reward: IssuedReward;
}

/**
 * Enrols a guest and issues the single welcome reward in one transaction, then
 * binds the guest to the calling session.
 *
 * A session that already belongs to a guest cannot enrol again, and an email
 * already registered at this venue is refused with a neutral message — entering
 * someone else's address must never resume their profile. Recovery is an
 * operator-assisted flow, not an implicit login.
 */
export async function enrolGuest(
  params: {
    restaurantId: string;
    sessionId: string;
    input: EnrolmentInput;
  },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<EnrolmentResult> {
  const { restaurantId, sessionId, input } = params;
  const normalizedEmail = normalizeEmail(input.email);
  const now = clock.now();

  const session = await prisma.guestSession.findUnique({
    where: { id: sessionId },
    select: { id: true, guestId: true, restaurantId: true, revokedAt: true, expiresAt: true },
  });
  if (!session || session.revokedAt !== null || session.expiresAt <= now) {
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Reload the menu and try again.');
  }
  if (session.restaurantId !== restaurantId) {
    throw new AppError('FORBIDDEN', 'This session belongs to a different venue.');
  }
  if (session.guestId) {
    throw conflict('This device is already signed in to a guest profile.');
  }

  const policy = await prisma.policy.findUnique({ where: { restaurantId } });
  if (!policy) throw notFound('This venue is not configured yet.');

  const existing = await prisma.guest.findUnique({
    where: { restaurantId_normalizedEmail: { restaurantId, normalizedEmail } },
    select: { id: true },
  });
  if (existing) {
    // Neutral, non-enumerating: the same message is safe whether or not the
    // address is in use, and no profile data is returned.
    throw conflict('We could not start a new profile with that email. Please ask a member of staff.');
  }

  const result = await prisma.$transaction(async (tx) => {
    const guest = await tx.guest.create({
      data: {
        restaurantId,
        name: input.name.trim(),
        normalizedEmail,
        marketingOptIn: input.marketingOptIn,
        birthdayMonth: input.birthdayMonth ?? null,
        birthdayDay: input.birthdayDay ?? null,
        createdAt: now,
      },
      select: { id: true },
    });

    await tx.consentEvent.create({
      data: {
        guestId: guest.id,
        channel: 'MARKETING',
        allowed: input.marketingOptIn,
        source: 'ENROLMENT',
        createdAt: now,
      },
    });

    const reward = await issueWelcomeReward(
      { guestId: guest.id, expirationDays: policy.rewardExpirationDays, terms: policy.offerTerms },
      { tx, clock },
    );

    return { guestId: guest.id, reward };
  });

  const bound = await bindGuestToSession(sessionId, result.guestId, { prisma });
  if (!bound) {
    // Another request bound this session first. The guest row and reward are
    // already committed, so surface a conflict rather than silently continuing
    // with a session that points somewhere else.
    throw conflict('This device is already signed in to a guest profile.');
  }

  return result;
}
