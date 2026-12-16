import { readUnsubscribeToken } from '@/server/domain/consent';
import { db } from '@/server/db/client';
import { UnsubscribeForm } from './unsubscribe-form';

export const dynamic = 'force-dynamic';

/**
 * Landing page for an unsubscribe link.
 *
 * Opening the link changes nothing — a mail scanner or link preview must not be
 * able to revoke consent. The guest confirms, which POSTs.
 */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const guestId = readUnsubscribeToken(decodeURIComponent(token));
  const guest = guestId
    ? await db().guest.findUnique({
        where: { id: guestId },
        select: { marketingOptIn: true, restaurant: { select: { name: true } } },
      })
    : null;

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <h1 className="font-serif text-xl">Promotional email</h1>

      {!guest ? (
        <p className="mt-4 text-base text-secondary">
          That unsubscribe link is not valid or has expired. Please ask a member of staff and they can
          update your preferences.
        </p>
      ) : !guest.marketingOptIn ? (
        <p className="mt-4 text-base text-secondary">
          You are already unsubscribed from promotional email from {guest.restaurant.name}.
        </p>
      ) : (
        <>
          <p className="mt-4 text-base text-secondary">
            Confirm below to stop promotional email from {guest.restaurant.name}. Any reward you already
            hold stays valid.
          </p>
          <UnsubscribeForm token={decodeURIComponent(token)} venue={guest.restaurant.name} />
        </>
      )}
    </main>
  );
}
