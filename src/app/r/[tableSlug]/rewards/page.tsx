import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSessionGuest } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug } from '@/server/domain/menu';
import { listGuestRewards } from '@/server/domain/rewards';
import { daysUntil } from '@/server/domain/dates';
import { cx } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatDate } from '@/i18n/format';
import type { Translator } from '@/i18n/translate';
import { ConsentToggle } from './consent-toggle';

export const dynamic = 'force-dynamic';

/**
 * The guest wallet. The guest id is read from the session row, never from the
 * URL, so this page can only ever show the caller's own reward.
 */
export default async function WalletPage({ params }: { params: Promise<{ tableSlug: string }> }) {
  const { tableSlug } = await params;
  const [locale, t] = await Promise.all([getLocale(), getT()]);

  const table = await findTableBySlug(tableSlug);
  if (!table) notFound();

  const current = await getSessionGuest();
  if (!current) {
    return (
      <Shell tableSlug={tableSlug} venue={table.restaurantName} t={t}>
        <p className="text-base text-secondary">{t('guest.rewards.noDevice')}</p>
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
    <Shell tableSlug={tableSlug} venue={table.restaurantName} t={t}>
      {/* A guest's own name: shown exactly as entered, in its own direction. */}
      <p className="text-base text-secondary">
        {t('guest.rewards.forGuest', { name: guest.name })}
      </p>

      {rewards.length === 0 ? (
        <p className="mt-4 text-base text-secondary">{t('guest.rewards.none')}</p>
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
                    {reward.usable ? t('guest.rewards.current') : t('guest.rewards.past')}
                  </p>
                  {/* Approved offer wording from the policy record, verbatim. */}
                  <p dir="auto" className="mt-2 font-serif text-lg leading-snug text-ink">
                    {reward.terms}
                  </p>
                  <p className="mt-2 text-sm text-secondary">
                    {reward.status === 'REDEEMED' && reward.redeemedAt
                      ? t('guest.rewards.redeemedOn', {
                          date: formatDate(reward.redeemedAt, locale),
                        })
                      : reward.usable
                        ? days === 1
                          ? t('guest.rewards.expiresTomorrow', {
                              date: formatDate(reward.expiresAt, locale),
                            })
                          : t.plural('guest.rewards.expiresInDays', days, {
                              date: formatDate(reward.expiresAt, locale),
                            })
                        : t('guest.rewards.expiredOn', {
                            date: formatDate(reward.expiresAt, locale),
                          })}
                  </p>
                </div>

                {/* Perforation: two notches and a dashed rule, so the panel reads
                    as a ticket you tear rather than another rounded card. */}
                <div className="relative border-t border-dashed border-border px-5 py-5">
                  <span
                    aria-hidden
                    className="absolute -start-2.5 -top-2.5 size-5 rounded-full bg-paper"
                  />
                  <span
                    aria-hidden
                    className="absolute -end-2.5 -top-2.5 size-5 rounded-full bg-paper"
                  />
                  {reward.usable ? (
                    reward.code ? (
                      <>
                        <p className="text-sm text-secondary">{t('guest.rewards.showCode')}</p>
                        {/* The exact code. Isolated left-to-right so an RTL
                            page cannot reorder the characters a guest reads
                            out to staff. */}
                        <bdi
                          dir="ltr"
                          className="mt-2 block font-mono text-2xl font-medium tracking-[0.1em] tabular-nums text-ink"
                        >
                          {reward.code}
                        </bdi>
                      </>
                    ) : (
                      <p className="text-base text-secondary">
                        {t('guest.rewards.askStaffToLookUp')}
                      </p>
                    )
                  ) : (
                    <p className="text-base text-secondary">
                      {reward.status === 'REDEEMED'
                        ? t('guest.rewards.used')
                        : t('guest.rewards.noLongerValid')}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-8 border-t border-border pt-5">
        <h2 className="text-md font-semibold">{t('guest.rewards.emailPreferences')}</h2>
        <ConsentToggle initial={guest.marketingOptIn} />
      </section>

      <p className="mt-8">
        <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
          {t('guest.cart.backToMenu')}
        </Link>
      </p>
    </Shell>
  );
}

function Shell({
  tableSlug,
  venue,
  t,
  children,
}: {
  tableSlug: string;
  venue: string;
  t: Translator;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-[560px] px-5 py-8">
      <p className="text-base text-secondary">
        <Link href={`/r/${tableSlug}`} className="underline underline-offset-4">
          {venue}
        </Link>
      </p>
      <h1 className="mt-2 font-serif text-2xl tracking-[-0.02em]">{t('guest.rewards.title')}</h1>
      <div className="mt-4">{children}</div>
    </main>
  );
}
