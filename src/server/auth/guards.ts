import { cookies } from 'next/headers';
import { getConfig } from '@/server/config';
import { db } from '@/server/db/client';
import { unauthenticated } from '@/server/http/errors';
import {
  GUEST_COOKIE,
  STAFF_COOKIE,
  createGuestSession,
  resolveGuestSession,
  resolveStaffSession,
  sessionCookieOptions,
  type GuestSessionRecord,
  type StaffSessionRecord,
} from './session';

/**
 * Authorisation is resolved from the HttpOnly session cookie on every request.
 * No handler ever accepts a role, guest id or restaurant id from the client.
 */

export async function getStaffSession(): Promise<StaffSessionRecord | null> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  return resolveStaffSession(token);
}

/** Throws UNAUTHENTICATED. Every staff route handler starts with this. */
export async function requireStaff(): Promise<StaffSessionRecord> {
  const session = await getStaffSession();
  if (!session) throw unauthenticated('Sign in to use the workspace.');
  return session;
}

export async function getGuestSession(): Promise<GuestSessionRecord | null> {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  return resolveGuestSession(token);
}

/**
 * Returns the caller's session, creating an anonymous one if needed.
 *
 * Route handlers only: this sets a cookie, which Next forbids during a server
 * component render. Pages read with getGuestSession() and treat null as "has
 * not done anything yet", so browsing the menu sets no cookie at all.
 */
export async function getOrCreateGuestSession(restaurantId: string): Promise<GuestSessionRecord> {
  const jar = await cookies();
  const existing = await resolveGuestSession(jar.get(GUEST_COOKIE)?.value);
  if (existing && existing.restaurantId === restaurantId) return existing;

  const { token, session } = await createGuestSession(restaurantId);
  jar.set(GUEST_COOKIE, token, sessionCookieOptions(session.expiresAt, getConfig().APP_BASE_URL));
  return session;
}

/**
 * Resolves the enrolled guest behind the current session. The guest id comes
 * from the session row, never from a request parameter, so one guest cannot
 * read another's wallet by changing an id in the URL.
 */
export async function getSessionGuest(): Promise<{ session: GuestSessionRecord; guestId: string } | null> {
  const session = await getGuestSession();
  if (!session?.guestId) return null;
  return { session, guestId: session.guestId };
}

export async function getDemoRestaurant() {
  const restaurant = await db().restaurant.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!restaurant) throw new Error('No restaurant found. Run `npm run db:migrate && npm run db:seed`.');
  return restaurant;
}
