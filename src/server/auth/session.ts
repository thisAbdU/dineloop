import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { addDays } from '@/server/domain/dates';
import { createOpaqueToken, hashToken } from './tokens';

export const GUEST_COOKIE = 'dl_guest';
export const STAFF_COOKIE = 'dl_staff';

export const GUEST_SESSION_DAYS = 30;
export const STAFF_SESSION_HOURS = 12;

export interface GuestSessionRecord {
  id: string;
  restaurantId: string;
  guestId: string | null;
  expiresAt: Date;
}

export interface StaffSessionRecord {
  id: string;
  staffId: string;
  username: string;
  displayName: string;
}

export async function createGuestSession(
  restaurantId: string,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<{ token: string; session: GuestSessionRecord }> {
  const token = createOpaqueToken();
  const session = await prisma.guestSession.create({
    data: {
      tokenHash: hashToken(token),
      restaurantId,
      createdAt: clock.now(),
      expiresAt: addDays(clock.now(), GUEST_SESSION_DAYS),
    },
    select: { id: true, restaurantId: true, guestId: true, expiresAt: true },
  });
  return { token, session };
}

/** Returns null for an unknown, revoked or expired token. Never throws on bad input. */
export async function resolveGuestSession(
  token: string | undefined,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<GuestSessionRecord | null> {
  if (!token) return null;
  const session = await prisma.guestSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, restaurantId: true, guestId: true, expiresAt: true, revokedAt: true },
  });
  if (!session || session.revokedAt !== null || session.expiresAt <= clock.now()) return null;
  const { revokedAt: _revokedAt, ...rest } = session;
  return rest;
}

/**
 * Binds a guest to a session exactly once. A session that already belongs to a
 * different guest is never rebound — that is the path a stranger would use to
 * take over a profile.
 */
export async function bindGuestToSession(
  sessionId: string,
  guestId: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<boolean> {
  const result = await prisma.guestSession.updateMany({
    where: { id: sessionId, guestId: null },
    data: { guestId },
  });
  return result.count === 1;
}

export async function createStaffSession(
  staffId: string,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = createOpaqueToken();
  const expiresAt = new Date(clock.now().getTime() + STAFF_SESSION_HOURS * 3_600_000);
  await prisma.staffSession.create({
    data: { tokenHash: hashToken(token), staffId, createdAt: clock.now(), expiresAt },
  });
  return { token, expiresAt };
}

export async function resolveStaffSession(
  token: string | undefined,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<StaffSessionRecord | null> {
  if (!token) return null;
  const session = await prisma.staffSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      staffId: true,
      expiresAt: true,
      revokedAt: true,
      staff: { select: { username: true, displayName: true } },
    },
  });
  if (!session || session.revokedAt !== null || session.expiresAt <= clock.now()) return null;
  return {
    id: session.id,
    staffId: session.staffId,
    username: session.staff.username,
    displayName: session.staff.displayName,
  };
}

export async function revokeStaffSession(
  token: string | undefined,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  if (!token) return;
  await prisma.staffSession.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: clock.now() },
  });
}

export function sessionCookieOptions(expiresAt: Date, baseUrl: string) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: baseUrl.startsWith('https://'),
    path: '/',
    expires: expiresAt,
  };
}
