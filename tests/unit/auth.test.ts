import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { createOpaqueToken, createRewardCode, hashToken, normalizeRewardCode, signPayload, verifySignedPayload } from '@/server/auth/tokens';
import {
  bindGuestToSession,
  createGuestSession,
  createStaffSession,
  resolveGuestSession,
  resolveStaffSession,
  revokeStaffSession,
  sessionCookieOptions,
} from '@/server/auth/session';
import { createUnsubscribeToken, readUnsubscribeToken } from '@/server/domain/consent';
import { createTestDb, mutableClock, seedFixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let restaurantId: string;
const clock = mutableClock('2026-12-14T09:00:00Z');

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  const fixture = await seedFixture(prisma, clock.now());
  restaurantId = fixture.restaurantId;
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('correct-horse-battery');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct-horse-battery', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  it('produces a different hash for the same password', async () => {
    expect(await hashPassword('same-password-twice')).not.toBe(await hashPassword('same-password-twice'));
  });

  it('refuses a short password rather than storing a weak one', async () => {
    await expect(hashPassword('short')).rejects.toThrow(/at least 8/);
  });

  it('returns false for a malformed stored hash instead of throwing', async () => {
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('anything', 'scrypt$1$2$3$zz$')).toBe(false);
  });
});

describe('opaque tokens', () => {
  it('never stores the raw token', () => {
    const token = createOpaqueToken();
    const stored = hashToken(token);
    expect(stored).toHaveLength(64);
    expect(stored).not.toContain(token);
    expect(hashToken(token)).toBe(stored);
  });

  it('normalises a reward code the way a person would type it', () => {
    const code = createRewardCode();
    expect(normalizeRewardCode(` ${code.toLowerCase()} `)).toBe(code);
    expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });
});

describe('signed payloads', () => {
  it('round-trips and rejects tampering', () => {
    const token = signPayload('unsub:v1:guest-123');
    expect(verifySignedPayload(token)).toBe('unsub:v1:guest-123');

    const [body, signature] = token.split('.');
    expect(verifySignedPayload(`${body}.${signature}x`)).toBeNull();
    expect(verifySignedPayload(`${Buffer.from('unsub:v1:guest-999').toString('base64url')}.${signature}`)).toBeNull();
    expect(verifySignedPayload('garbage')).toBeNull();
  });

  it('only accepts an unsubscribe token with the right prefix', () => {
    const guestId = 'guest-abc';
    expect(readUnsubscribeToken(createUnsubscribeToken(guestId))).toBe(guestId);
    expect(readUnsubscribeToken(signPayload('other:v1:guest-abc'))).toBeNull();
  });
});

describe('guest sessions', () => {
  it('resolves its own token and nothing else', async () => {
    const { token, session } = await createGuestSession(restaurantId, { prisma, clock });
    const resolved = await resolveGuestSession(token, { prisma, clock });
    expect(resolved?.id).toBe(session.id);

    expect(await resolveGuestSession('not-a-real-token', { prisma, clock })).toBeNull();
    expect(await resolveGuestSession(undefined, { prisma, clock })).toBeNull();
  });

  it('stops resolving once expired or revoked', async () => {
    const expiring = mutableClock(clock.now());
    const { token } = await createGuestSession(restaurantId, { prisma, clock: expiring });
    expiring.advanceDays(31);
    expect(await resolveGuestSession(token, { prisma, clock: expiring })).toBeNull();

    const { token: revokedToken, session } = await createGuestSession(restaurantId, { prisma, clock });
    await prisma.guestSession.update({ where: { id: session.id }, data: { revokedAt: clock.now() } });
    expect(await resolveGuestSession(revokedToken, { prisma, clock })).toBeNull();
  });

  it('binds a guest to a session exactly once', async () => {
    const guestA = await prisma.guest.create({
      data: { restaurantId, name: 'A', normalizedEmail: 'a@example.com', createdAt: clock.now() },
    });
    const guestB = await prisma.guest.create({
      data: { restaurantId, name: 'B', normalizedEmail: 'b@example.com', createdAt: clock.now() },
    });
    const { session } = await createGuestSession(restaurantId, { prisma, clock });

    expect(await bindGuestToSession(session.id, guestA.id, { prisma })).toBe(true);
    // A bound session is never rebound — this is the profile-takeover path.
    expect(await bindGuestToSession(session.id, guestB.id, { prisma })).toBe(false);

    const stored = await prisma.guestSession.findUnique({ where: { id: session.id } });
    expect(stored?.guestId).toBe(guestA.id);
  });
});

describe('staff sessions', () => {
  it('resolves, then stops resolving after revocation', async () => {
    const staff = await prisma.staffUser.create({
      data: { username: 'manager', passwordHash: await hashPassword('demo-password'), displayName: 'Manager' },
    });

    const { token } = await createStaffSession(staff.id, { prisma, clock });
    expect((await resolveStaffSession(token, { prisma, clock }))?.username).toBe('manager');

    await revokeStaffSession(token, { prisma, clock });
    expect(await resolveStaffSession(token, { prisma, clock })).toBeNull();
  });

  it('expires on its own', async () => {
    const staff = await prisma.staffUser.create({
      data: { username: 'chef', passwordHash: await hashPassword('demo-password'), displayName: 'Chef' },
    });
    const shortLived = mutableClock(clock.now());
    const { token } = await createStaffSession(staff.id, { prisma, clock: shortLived });

    shortLived.advanceMs(13 * 3_600_000);
    expect(await resolveStaffSession(token, { prisma, clock: shortLived })).toBeNull();
  });

  it('marks the cookie secure only over https', () => {
    const expires = new Date('2026-12-15T00:00:00Z');
    expect(sessionCookieOptions(expires, 'http://localhost:3000').secure).toBe(false);
    expect(sessionCookieOptions(expires, 'https://dineloop.example').secure).toBe(true);
    expect(sessionCookieOptions(expires, 'http://localhost:3000').httpOnly).toBe(true);
  });
});
