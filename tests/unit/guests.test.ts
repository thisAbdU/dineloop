import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema, normalizeEmail } from '@/server/domain/guests';
import { setMarketingConsent } from '@/server/domain/consent';
import { resolveGuestSession, createGuestSession } from '@/server/auth/session';
import { createTestDb, createSession, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-12-14T09:00:00Z');

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('enrolment input validation', () => {
  it('rejects a malformed email and an empty name', () => {
    expect(enrolmentSchema.safeParse({ name: 'Mary', email: 'not-an-email' }).success).toBe(false);
    expect(enrolmentSchema.safeParse({ name: '   ', email: 'mary@example.com' }).success).toBe(false);
    expect(enrolmentSchema.safeParse({ name: 'M'.repeat(61), email: 'mary@example.com' }).success).toBe(false);
  });

  it('defaults marketing consent to off when the field is absent', () => {
    const parsed = enrolmentSchema.parse({ name: 'Mary', email: 'mary@example.com' });
    expect(parsed.marketingOptIn).toBe(false);
  });

  it('rejects an out-of-range birthday', () => {
    const base = { name: 'Mary', email: 'mary@example.com' };
    expect(enrolmentSchema.safeParse({ ...base, birthdayMonth: 13, birthdayDay: 1 }).success).toBe(false);
    expect(enrolmentSchema.safeParse({ ...base, birthdayMonth: 2, birthdayDay: 32 }).success).toBe(false);
  });

  it('normalises case and surrounding space but nothing else', () => {
    expect(normalizeEmail('  Mary.Osman@Example.COM ')).toBe('mary.osman@example.com');
    // No gmail-style dot stripping: two different addresses stay different.
    expect(normalizeEmail('m.osman@example.com')).not.toBe(normalizeEmail('mosman@example.com'));
  });
});

describe('enrolment', () => {
  it('creates the guest, one welcome reward and a consent event, and binds the session', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'enrol-happy');

    const result = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Mary', email: 'mary@example.com', marketingOptIn: true }),
      },
      { prisma, clock },
    );

    expect(result.reward.code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(result.reward.expiresAt.getTime()).toBe(clock.now().getTime() + 14 * 86_400_000);

    const rewards = await prisma.reward.findMany({ where: { guestId: result.guestId } });
    expect(rewards).toHaveLength(1);
    expect(rewards[0]?.status).toBe('ACTIVE');

    const consent = await prisma.consentEvent.findMany({ where: { guestId: result.guestId } });
    expect(consent).toHaveLength(1);
    expect(consent[0]?.allowed).toBe(true);

    const bound = await prisma.guestSession.findUnique({ where: { id: session.id } });
    expect(bound?.guestId).toBe(result.guestId);
  });

  it('stores the reward code hashed, never in plaintext', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'enrol-hash');
    const result = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Hash', email: 'hash@example.com' }),
      },
      { prisma, clock },
    );

    const reward = await prisma.reward.findUniqueOrThrow({ where: { id: result.reward.id } });
    expect(reward.codeHash).not.toContain(result.reward.code);
    expect(reward.codeHash).toHaveLength(64);
    expect(reward.codeLast4).toBe(result.reward.code.slice(-4));
  });

  it('records marketing opt-out at enrolment without withholding the reward', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'enrol-no-consent');
    const result = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Tsion', email: 'tsion@example.com', marketingOptIn: false }),
      },
      { prisma, clock },
    );

    const guest = await prisma.guest.findUniqueOrThrow({ where: { id: result.guestId } });
    expect(guest.marketingOptIn).toBe(false);
    expect(result.reward.code).toBeTruthy();
  });

  it('refuses an email already registered at the venue, from a second session', async () => {
    const first = await createSession(prisma, fixture.restaurantId, clock.now(), 'claim-first');
    await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: first.id,
        input: enrolmentSchema.parse({ name: 'Owner', email: 'owner@example.com' }),
      },
      { prisma, clock },
    );

    const attacker = await createSession(prisma, fixture.restaurantId, clock.now(), 'claim-second');
    await expect(
      enrolGuest(
        {
          restaurantId: fixture.restaurantId,
          sessionId: attacker.id,
          input: enrolmentSchema.parse({ name: 'Someone else', email: 'OWNER@example.com' }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // The second session is left anonymous: no implicit login, no profile data.
    const stillAnonymous = await prisma.guestSession.findUnique({ where: { id: attacker.id } });
    expect(stillAnonymous?.guestId).toBeNull();

    const guests = await prisma.guest.findMany({ where: { normalizedEmail: 'owner@example.com' } });
    expect(guests).toHaveLength(1);
  });

  it('gives the same neutral message whether or not the email exists', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'neutral');
    await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Taken', email: 'taken@example.com' }),
      },
      { prisma, clock },
    );

    const other = await createSession(prisma, fixture.restaurantId, clock.now(), 'neutral-2');

    // No "already registered", no name, no hint that the address is known.
    await expect(
      enrolGuest(
        {
          restaurantId: fixture.restaurantId,
          sessionId: other.id,
          input: enrolmentSchema.parse({ name: 'Other', email: 'taken@example.com' }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({
      publicMessage: 'We could not start a new profile with that email. Please ask a member of staff.',
    });
  });

  it('refuses a second enrolment from a session that already has a guest', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'double-enrol');
    await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'First', email: 'first@example.com' }),
      },
      { prisma, clock },
    );

    await expect(
      enrolGuest(
        {
          restaurantId: fixture.restaurantId,
          sessionId: session.id,
          input: enrolmentSchema.parse({ name: 'Second', email: 'second@example.com' }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(await prisma.guest.count({ where: { normalizedEmail: 'second@example.com' } })).toBe(0);
  });

  it('refuses an expired session', async () => {
    const expiring = mutableClock(clock.now());
    const { session } = await createGuestSession(fixture.restaurantId, { prisma, clock: expiring });
    expiring.advanceDays(31);

    await expect(
      enrolGuest(
        {
          restaurantId: fixture.restaurantId,
          sessionId: session.id,
          input: enrolmentSchema.parse({ name: 'Late', email: 'late@example.com' }),
        },
        { prisma, clock: expiring },
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('refuses a session belonging to another venue', async () => {
    const otherVenue = await seedFixture(prisma, clock.now());
    const session = await createSession(prisma, otherVenue.restaurantId, clock.now(), 'wrong-venue');

    await expect(
      enrolGuest(
        {
          restaurantId: fixture.restaurantId,
          sessionId: session.id,
          input: enrolmentSchema.parse({ name: 'Wrong', email: 'wrong@example.com' }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('consent changes', () => {
  it('appends an event and updates the denormalised flag together', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'consent');
    const { guestId } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Lina', email: 'lina@example.com', marketingOptIn: true }),
      },
      { prisma, clock },
    );

    await setMarketingConsent({ guestId, allowed: false, source: 'UNSUBSCRIBE_LINK' }, { prisma, clock });

    const guest = await prisma.guest.findUniqueOrThrow({ where: { id: guestId } });
    expect(guest.marketingOptIn).toBe(false);

    const events = await prisma.consentEvent.findMany({ where: { guestId }, orderBy: { createdAt: 'asc' } });
    expect(events.map((event) => event.allowed)).toEqual([true, false]);
    expect(events.at(-1)?.source).toBe('UNSUBSCRIBE_LINK');
  });
});

describe('session scope', () => {
  it('resolves a guest only through their own session token', async () => {
    const { token, session } = await createGuestSession(fixture.restaurantId, { prisma, clock });
    const { guestId } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Scoped', email: 'scoped@example.com' }),
      },
      { prisma, clock },
    );

    expect((await resolveGuestSession(token, { prisma, clock }))?.guestId).toBe(guestId);

    const { token: strangerToken } = await createGuestSession(fixture.restaurantId, { prisma, clock });
    expect((await resolveGuestSession(strangerToken, { prisma, clock }))?.guestId).toBeNull();
  });
});
