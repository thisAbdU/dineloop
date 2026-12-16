'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { STAFF_COOKIE, revokeStaffSession } from '@/server/auth/session';

/**
 * Signing out, decided entirely on the server.
 *
 * Done as a server action rather than a fetch plus a client-side navigation:
 * the client router keeps a cached payload for the page being left, so a soft
 * navigation could leave the workspace on screen after the session was already
 * revoked. Redirecting from the server makes that impossible. Next verifies the
 * request origin for server actions, so this keeps the CSRF guard the API route
 * applied explicitly.
 */
export async function signOut(): Promise<void> {
  const jar = await cookies();
  await revokeStaffSession(jar.get(STAFF_COOKIE)?.value);
  jar.delete(STAFF_COOKIE);
  redirect('/login');
}
