import { z } from 'zod';
import { DEFAULT_LOCALE, type Locale } from '@/i18n/locale';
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
  // The message is a dictionary key: the field error is worded where the
  // locale is known, not here.
  name: z.string().trim().min(1, 'errors.validation.firstName').max(60),
  email: z.email('errors.validation.email').max(254),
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
    /**
     * The language the guest was reading when they enrolled. Stored as their
     * communication preference, and the only thing that decides the language
     * of a later follow-up. Defaults when the caller does not supply one, so
     * nothing is ever guessed from a name or an address.
     */
    locale?: Locale;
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
    throw new AppError('UNAUTHENTICATED', 'errors.auth.sessionExpiredReload');
  }
  if (session.restaurantId !== restaurantId) {
    throw new AppError('FORBIDDEN', 'errors.auth.wrongVenue');
  }
  if (session.guestId) {
    throw conflict('errors.guest.sessionHasProfile');
  }

  const policy = await prisma.policy.findUnique({ where: { restaurantId } });
  if (!policy) throw notFound('errors.venue.notConfigured');

  const existing = await prisma.guest.findUnique({
    where: { restaurantId_normalizedEmail: { restaurantId, normalizedEmail } },
    select: { id: true },
  });
  if (existing) {
    // Neutral, non-enumerating: the same message is safe whether or not the
    // address is in use, and no profile data is returned.
    throw conflict('errors.guest.enrolmentFailed');
  }

  const result = await prisma.$transaction(async (tx) => {
    const guest = await tx.guest.create({
      data: {
        restaurantId,
        name: input.name.trim(),
        normalizedEmail,
        marketingOptIn: input.marketingOptIn,
        locale: params.locale ?? DEFAULT_LOCALE,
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
    throw conflict('errors.guest.sessionHasProfile');
  }

  return result;
}
