import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getGuestSession } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug } from '@/server/domain/menu';
import { FeedbackForm } from './feedback-form';

export const dynamic = 'force-dynamic';

/**
 * Feedback for one completed order.
 *
 * The page refuses anything that is not the caller's own completed order, and
 * the route handler checks the same conditions again — the UI state is a
 * courtesy, not the control.
 */
export default async function FeedbackPage({
  params,
}: {
  params: Promise<{ tableSlug: string; orderId: string }>;
}) {
  const { tableSlug, orderId } = await params;

  const table = await findTableBySlug(tableSlug);
  if (!table) notFound();

  const session = await getGuestSession();
  const order = session
    ? await db().order.findUnique({
        where: { id: orderId },
        select: { id: true, sessionId: true, status: true, feedback: { select: { id: true } } },
      })
    : null;

  // Same response for "not yours" and "does not exist": a guest cannot probe
  // for other people's order ids from here.
  const owned = order !== null && session !== null && order.sessionId === session.id;

  return (
    <main className="mx-auto max-w-[560px] px-5 py-8">
      <p className="text-base text-secondary">
        <Link href={`/r/${tableSlug}`} className="underline underline-offset-4">
          {table.restaurantName}
        </Link>
      </p>
      <h1 className="mt-2 font-serif text-xl">How was it?</h1>

      {!owned ? (
        <p className="mt-4 text-base text-secondary">
          We could not find that order on this device. Open it from{' '}
          <Link href={`/r/${tableSlug}/orders`} className="text-accent underline underline-offset-4">
            your orders
          </Link>
          .
        </p>
      ) : order.status !== 'COMPLETED' ? (
        <p className="mt-4 text-base text-secondary">
          Feedback opens once staff have completed your order.
        </p>
      ) : order.feedback ? (
        <p className="mt-4 text-base text-secondary">
          Thank you — you have already left feedback for this order.
        </p>
      ) : (
        <FeedbackForm orderId={order.id} tableSlug={tableSlug} />
      )}

      <p className="mt-8">
        <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
          Back to the menu
        </Link>
      </p>
    </main>
  );
}
