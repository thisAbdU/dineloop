import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSessionGuest } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug } from '@/server/domain/menu';
import { listGuestRewards } from '@/server/domain/rewards';
import { daysUntil } from '@/server/domain/dates';
import { cx } from '@/components/ui';
import { ConsentToggle } from './consent-toggle';

export const dynamic = 'force-dynamic';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * The guest wallet. The guest id is read from the session row, never from the
 * URL, so this page can only ever show the caller's own reward.
 */
export default async function WalletPage({ params }: { params: Promise<{ tableSlug: string }> }) {
  const { tableSlug } = await params;

  const table = await findTableBySlug(tableSlug);
  if (!table) notFound();

  const current = await getSessionGuest();
  if (!current) {
    return (
      <Shell tableSlug={tableSlug} venue={table.restaurantName}>
        <p className="text-base text-secondary">
          This device is not holding a reward. Add one from the menu, or ask a member of staff if you
          joined on another device.
        </p>
      </Shell>
    );
  }

  const [guest, rewards] = await Promise.all([
    db().guest.findUnique({
      where: { id: current.guestId },
      select: { name: true, marketingOptIn: true },
    }),
    listGuestRewards(current.guestId),
  ]);
  if (!guest) notFound();

  const now = new Date();

  return (
    <Shell tableSlug={tableSlug} venue={table.restaurantName}>
      <p className="text-base text-secondary">For {guest.name}</p>

      {rewards.length === 0 ? (
        <p className="mt-4 text-base text-secondary">You have no rewards yet.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {rewards.map((reward) => {
            const days = daysUntil(now, reward.expiresAt);
            return (
              <li
                key={reward.id}
                className={cx(
                  'overflow-hidden rounded-[var(--radius-guest)] border bg-surface',
                  reward.usable ? 'border-accent/30' : 'border-border',
                )}
              >
                <div className={cx('px-5 py-5', reward.usable && 'bg-accent-pale/60')}>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
                    {reward.usable ? 'Your reward' : 'Past reward'}
                  </p>
                  <p className="mt-2 font-serif text-lg leading-snug text-ink">{reward.terms}</p>
                  <p className="mt-2 text-sm text-secondary">
                    {reward.status === 'REDEEMED' && reward.redeemedAt
                      ? `Redeemed on ${DATE.format(reward.redeemedAt)}`
                      : reward.usable
                        ? `Expires ${DATE.format(reward.expiresAt)} · ${days === 1 ? 'tomorrow' : `in ${days} days`}`
                        : `Expired ${DATE.format(reward.expiresAt)}`}
                  </p>
                </div>

                {/* Perforation: two notches and a dashed rule, so the panel reads
                    as a ticket you tear rather than another rounded card. */}
                <div className="relative border-t border-dashed border-border px-5 py-5">
                  <span
                    aria-hidden
                    className="absolute -left-2.5 -top-2.5 size-5 rounded-full bg-paper"
                  />
                  <span
                    aria-hidden
                    className="absolute -right-2.5 -top-2.5 size-5 rounded-full bg-paper"
                  />
                  {reward.usable ? (
                    reward.code ? (
                      <>
                        <p className="text-sm text-secondary">Show this code to staff</p>
                        <p className="mt-2 font-mono text-2xl font-medium tracking-[0.1em] tabular-nums text-ink">
                          {reward.code}
                        </p>
                      </>
                    ) : (
                      <p className="text-base text-secondary">
                        Please ask a member of staff to look up this reward.
                      </p>
                    )
                  ) : (
                    <p className="text-base text-secondary">
                      {reward.status === 'REDEEMED'
                        ? 'This reward has been used.'
                        : 'This reward can no longer be used.'}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-8 border-t border-border pt-5">
        <h2 className="text-md font-semibold">Email preferences</h2>
        <ConsentToggle initial={guest.marketingOptIn} />
      </section>

      <p className="mt-8">
        <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
          Back to the menu
        </Link>
      </p>
    </Shell>
  );
}

function Shell({
  tableSlug,
  venue,
  children,
}: {
  tableSlug: string;
  venue: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-[560px] px-5 py-8">
      <p className="text-base text-secondary">
        <Link href={`/r/${tableSlug}`} className="underline underline-offset-4">
          {venue}
        </Link>
      </p>
      <h1 className="mt-2 font-serif text-2xl tracking-[-0.02em]">Your reward</h1>
      <div className="mt-4">{children}</div>
    </main>
  );
}
