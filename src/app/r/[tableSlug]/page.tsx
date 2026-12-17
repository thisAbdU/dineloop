import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getGuestSession } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug, loadMenu } from '@/server/domain/menu';
import { getT } from '@/i18n/server';
import { MenuBoard } from './menu-board';
import { JoinOffer } from './join-sheet';

export const dynamic = 'force-dynamic';

/**
 * The public table menu. Readable without a session of any kind, without
 * enrolment and without a single blocking dialog — joining is an offer, not a
 * gate.
 */
export default async function TablePage({ params }: { params: Promise<{ tableSlug: string }> }) {
  const { tableSlug } = await params;
  const t = await getT();

  const table = await findTableBySlug(tableSlug);
  if (!table) notFound();

  // Read-only: a session cookie is minted by the route handler that first needs
  // one, because a server component render may not set cookies. Browsing the
  // menu therefore sets no cookie at all until the guest actually does something.
  const session = await getGuestSession();
  const [menu, policy, openOrders] = await Promise.all([
    loadMenu(table.restaurantId),
    db().policy.findUnique({
      where: { restaurantId: table.restaurantId },
      select: { offerTerms: true, rewardExpirationDays: true },
    }),
    session ? db().order.count({ where: { sessionId: session.id } }) : Promise.resolve(0),
  ]);

  const enrolled = session?.guestId != null;

  return (
    <>
      <header className="px-5 pt-6 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          {table.label} · {t('guest.table.serviceMode')}
        </p>
        <h1 className="mt-2 font-serif text-3xl leading-[1.08] tracking-[-0.02em] text-ink">
          {table.restaurantName}
        </h1>
        {/* A short rule rather than a divider: it reads as a mark, not a seam. */}
        <span aria-hidden className="mt-4 block h-[3px] w-12 rounded-full bg-accent" />

        <div className="mt-5 flex flex-wrap gap-2">
          {enrolled ? (
            <Link
              href={`/r/${table.slug}/rewards`}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium text-ink transition-colors duration-150 hover:bg-accent-pale"
            >
              {t('guest.menu.yourReward')}
            </Link>
          ) : null}
          {openOrders > 0 ? (
            <Link
              href={`/r/${table.slug}/orders`}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium text-ink transition-colors duration-150 hover:bg-accent-pale"
            >
              {t('guest.menu.yourOrders')}
            </Link>
          ) : null}
        </div>
      </header>

      {!enrolled && policy ? (
        <JoinOffer
          tableSlug={table.slug}
          terms={policy.offerTerms}
          expirationDays={policy.rewardExpirationDays}
        />
      ) : null}

      <MenuBoard tableSlug={table.slug} currency={table.currency} categories={menu} />
    </>
  );
}
