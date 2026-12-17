import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDemoRestaurant } from '@/server/auth/guards';
import { loadGuestDetail } from '@/server/domain/directory';
import { formatMinor } from '@/server/domain/money';
import { AppError } from '@/server/http/errors';
import { EmptyState, Panel, StatusLabel } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatDate, formatWhenWithYear } from '@/i18n/format';
import { isUserText, render } from '@/i18n/message';
import { withNode } from '@/i18n/rich';

export const dynamic = 'force-dynamic';

export default async function GuestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);

  let guest;
  try {
    guest = await loadGuestDetail(restaurant.id, id);
  } catch (error) {
    // A guest id from another venue is indistinguishable from one that does
    // not exist, which is what we want.
    if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
    throw error;
  }

  return (
    <>
      <p className="mb-2 text-base">
        <Link href="/app/guests" className="text-accent underline underline-offset-4">
          {t('staff.nav.guests')}
        </Link>
      </p>

      <header className="mb-6">
        <h1 dir="auto" className="text-xl">
          {guest.name}
        </h1>
        <p className="mt-1 text-base text-secondary">
          {withNode(
            t('staff.guest.joined', { email: '{email}', date: formatDate(guest.createdAt, locale) }),
            'email',
            <bdi dir="ltr">{guest.email}</bdi>,
          )}
        </p>
      </header>

      <section
        aria-label={t('staff.guest.summary')}
        className="flex flex-col divide-y divide-border rounded-[var(--radius-panel)] border border-border bg-surface sm:flex-row sm:divide-x sm:divide-y-0"
      >
        <Figure label={t('staff.guest.visits')} value={t.number(guest.visitCount)} />
        <Figure
          label={t('staff.guest.lifetimeSpend')}
          value={formatMinor(guest.lifetimeSpendMinor, restaurant.currency, locale)}
        />
        <Figure
          label={t('staff.guest.lastVisit')}
          value={guest.lastVisitAt ? formatDate(guest.lastVisitAt, locale) : t('common.states.never')}
        />
        <Figure
          label={t('staff.guest.emailConsent')}
          value={guest.marketingOptIn ? t('staff.guests.consent.in') : t('staff.guests.consent.out')}
        />
      </section>

      {guest.openCases.length > 0 ? (
        <div className="mt-6">
          <Panel title={t('staff.guest.openComplaint')}>
            <ul className="flex flex-col gap-4">
              {guest.openCases.map((item) => (
                <li key={item.id}>
                  <p className="text-base font-medium text-ink">
                    {t('staff.guest.ratedOn', {
                      rating: item.rating,
                      date: formatDate(item.createdAt, locale),
                    })}
                  </p>
                  {/* The guest's own words: untranslated, in their direction. */}
                  {item.comment ? (
                    <p dir="auto" className="mt-1 text-base text-secondary">
                      {item.comment}
                    </p>
                  ) : null}
                  <p className="mt-2 text-sm text-secondary">
                    {withNode(
                      t('staff.guest.resolveFrom'),
                      'link',
                      <Link href="/app/feedback" className="text-accent underline underline-offset-4">
                        {t('staff.guest.resolveFrom.link')}
                      </Link>,
                    )}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel title={t('staff.guest.rewards')}>
          {guest.rewards.length === 0 ? (
            <EmptyState title={t('staff.guest.rewards.empty')} />
          ) : (
            <ul className="divide-y divide-border">
              {guest.rewards.map((reward) => (
                <li key={reward.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                    <p dir="auto" className="text-base text-ink">
                      {reward.terms}
                    </p>
                    <StatusLabel
                      tone={reward.usable ? 'good' : reward.status === 'REDEEMED' ? 'neutral' : 'review'}
                    >
                      {reward.usable
                        ? t('staff.guest.reward.unused')
                        : reward.status === 'REDEEMED'
                          ? t('staff.guest.reward.redeemed')
                          : t('staff.guest.reward.expired')}
                    </StatusLabel>
                  </div>
                  <p className="mt-1 text-sm text-secondary">
                    {withNode(
                      reward.redeemedAt
                        ? t('staff.guest.reward.meta.redeemed', {
                            last4: '{last4}',
                            issued: formatDate(reward.issuedAt, locale),
                            redeemed: formatDate(reward.redeemedAt, locale),
                          })
                        : t('staff.guest.reward.meta.expires', {
                            last4: '{last4}',
                            issued: formatDate(reward.issuedAt, locale),
                            expires: formatDate(reward.expiresAt, locale),
                          }),
                      'last4',
                      // Part of an exact code: never reordered by direction.
                      <bdi dir="ltr" className="font-mono">
                        {reward.codeLast4}
                      </bdi>,
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm text-secondary">{t('staff.guest.reward.codeNote')}</p>
        </Panel>

        <Panel title={t('staff.guest.history')}>
          {guest.timeline.length === 0 ? (
            <EmptyState title={t('staff.guest.history.empty')} />
          ) : (
            <ol className="divide-y divide-border">
              {guest.timeline.map((entry) => (
                <li key={entry.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-base font-medium text-ink">{render(t, entry.title)}</p>
                    <span className="shrink-0 text-sm text-secondary">
                      {formatWhenWithYear(entry.at, locale)}
                    </span>
                  </div>
                  {/* Only a detail the restaurant or guest wrote gets dir="auto";
                      a translated one already matches the page. */}
                  <p
                    dir={isUserText(entry.detail) ? 'auto' : undefined}
                    className="mt-0.5 text-sm text-secondary"
                  >
                    {render(t, entry.detail)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex-1 px-5 py-4">
      <p className="text-sm text-secondary">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</p>
    </div>
  );
}
