import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getGuestSession } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug } from '@/server/domain/menu';
import { getT } from '@/i18n/server';
import { withNode } from '@/i18n/rich';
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
  const t = await getT();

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
      <h1 className="mt-2 font-serif text-xl">{t('guest.feedback.title')}</h1>

      {!owned ? (
        <p className="mt-4 text-base text-secondary">
          {withNode(
            t('guest.feedback.notYours'),
            'link',
            <Link href={`/r/${tableSlug}/orders`} className="text-accent underline underline-offset-4">
              {t('guest.feedback.notYours.link')}
            </Link>,
          )}
        </p>
      ) : order.status !== 'COMPLETED' ? (
        <p className="mt-4 text-base text-secondary">{t('guest.feedback.notCompleted')}</p>
      ) : order.feedback ? (
        <p className="mt-4 text-base text-secondary">{t('guest.feedback.alreadyLeft')}</p>
      ) : (
        <FeedbackForm orderId={order.id} tableSlug={tableSlug} />
      )}

      <p className="mt-8">
        <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
          {t('guest.cart.backToMenu')}
        </Link>
      </p>
    </main>
  );
}
