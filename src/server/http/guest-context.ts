import { getOrCreateGuestSession } from '@/server/auth/guards';
import { requireTableBySlug, type PublicTable } from '@/server/domain/menu';
import type { GuestSessionRecord } from '@/server/auth/session';

/**
 * Every public guest mutation resolves the same way: the table comes from the
 * slug in the request, and the session comes from the HttpOnly cookie. The
 * browser never supplies a restaurant id, a guest id or a session id.
 */
export async function guestContext(
  tableSlug: string,
): Promise<{ table: PublicTable; session: GuestSessionRecord }> {
  const table = await requireTableBySlug(tableSlug);
  const session = await getOrCreateGuestSession(table.restaurantId);
  return { table, session };
}
