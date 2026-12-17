import Link from 'next/link';
import { getDemoRestaurant, getStaffSession } from '@/server/auth/guards';
import { formatMinor } from '@/server/domain/money';
import { loadNeedsAttention, loadOverviewMetrics, loadRecentActivity } from '@/server/domain/metrics';
import { EmptyState, Panel, cx } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { getLocale, getT } from '@/i18n/server';
import { formatWhen } from '@/i18n/format';
import { render } from '@/i18n/message';

export const dynamic = 'force-dynamic';

/**
 * Overview. Every figure is a count or a sum of committed rows over a stated
 * period — there is no modelled revenue and no attributed uplift, because the
 * data cannot support either.
 */
export default async function OverviewPage() {
  const [restaurant, session, locale, t] = await Promise.all([
    getDemoRestaurant(),
    getStaffSession(),
    getLocale(),
    getT(),
  ]);

  const [metrics, attention, activity] = await Promise.all([
    loadOverviewMetrics(restaurant.id, restaurant.timezone),
    loadNeedsAttention(restaurant.id),
    loadRecentActivity(restaurant.id),
  ]);

  return (
    <>
      {/* Compact context line, not a hero: who, where, which business day. */}
      <header className="mb-6 flex items-start gap-3.5">
        {session ? (
          <Avatar
            name={session.displayName}
            label={t('staff.overview.signedInAs', { name: session.displayName })}
            className="mt-0.5 size-11 text-base"
          />
        ) : null}
        <div className="min-w-0">
          <h1 className="text-xl">{t('staff.overview.title', { venue: restaurant.name })}</h1>
          {/* A business date and an IANA zone are identifiers, not prose. */}
          <p className="mt-1 text-base text-secondary">
            <bdi dir="ltr">{metrics.businessDate}</bdi> · <bdi dir="ltr">{metrics.timezone}</bdi>
          </p>
          {/* The brand mark already used on the guest header, carried across
              to the workspace so both sides share one device. */}
          <span aria-hidden className="mt-3 block h-[3px] w-10 rounded-full bg-accent" />
        </div>
      </header>

      <section
        aria-label={t('staff.overview.keyFigures')}
        className="flex flex-col divide-y divide-border rounded-[var(--radius-panel)] border border-border bg-surface sm:flex-row sm:divide-x sm:divide-y-0"
      >
        {/* One horizontal strip, not four floating cards. The headline figure
            carries the accent; the rest stay ink so the emphasis means
            something. */}
        <Figure
          label={t('staff.overview.completedSales')}
          value={formatMinor(metrics.today.completedSalesMinor, restaurant.currency, locale)}
          note={t.plural('staff.overview.completedOrdersNote', metrics.today.completedOrders)}
          lead
        />
        <Figure
          label={t('staff.overview.visitsToday')}
          value={t.number(metrics.today.visits)}
          note={t('staff.overview.visitsNote')}
        />
        <Figure
          label={t('staff.overview.repeatGuests')}
          value={
            metrics.window.repeatShare === null
              ? t('staff.overview.noVisitsYet')
              : t.number(metrics.window.repeatShare, { style: 'percent', maximumFractionDigits: 0 })
          }
          note={
            metrics.window.repeatShare === null
              ? t('staff.overview.windowDays', { days: metrics.window.days })
              : t('staff.overview.repeatNote', {
                  repeat: metrics.window.repeatGuests,
                  total: metrics.window.guestsWithVisits,
                  days: metrics.window.days,
                })
          }
        />
        <Figure
          label={t('staff.overview.rewardsRedeemed')}
          value={t.number(metrics.window.rewardsRedeemed)}
          note={t('staff.overview.rewardsIssuedNote', {
            count: metrics.window.rewardsIssued,
            days: metrics.window.days,
          })}
        />
      </section>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel title={t('staff.overview.attention')}>
          {attention.length === 0 ? (
            <EmptyState
              title={t('staff.overview.attention.empty.title')}
              description={t('staff.overview.attention.empty.description')}
            />
          ) : (
            <ul className="divide-y divide-border">
              {attention.map((item) => (
                <li key={`${item.kind}-${item.id}`} className="py-3 first:pt-0 last:pb-0">
                  <Link href={item.href} className="block rounded-[var(--radius-control)] hover:bg-accent-pale">
                    <p dir="auto" className="text-base font-medium text-ink">
                      {render(t, item.title)}
                    </p>
                    <p dir="auto" className="mt-0.5 text-sm text-secondary">
                      {render(t, item.detail)} · {formatWhen(item.at, locale)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('staff.overview.activity')}>
          {activity.length === 0 ? (
            <EmptyState
              title={t('staff.overview.activity.empty.title')}
              description={t('staff.overview.activity.empty.description')}
            />
          ) : (
            <ul className="divide-y divide-border">
              {activity.map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <p className="min-w-0 text-base">
                    {item.guestId ? (
                      <Link
                        href={`/app/guests/${item.guestId}`}
                        dir="auto"
                        className="font-medium text-ink underline underline-offset-4"
                      >
                        {item.guestName}
                      </Link>
                    ) : (
                      <span className="font-medium text-secondary">{t('common.anonymousGuest')}</span>
                    )}
                    <span className="text-secondary"> — {render(t, item.description)}</span>
                  </p>
                  <span className="shrink-0 text-sm text-secondary">{formatWhen(item.at, locale)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function Figure({
  label,
  value,
  note,
  lead = false,
}: {
  label: string;
  value: string;
  note: string;
  /** The headline figure, shown in the brand accent. At most one per strip. */
  lead?: boolean;
}) {
  return (
    <div className={cx('flex-1 px-5 py-4', lead && 'bg-accent-pale/40')}>
      <p className="text-sm text-secondary">{label}</p>
      <p
        className={cx(
          'mt-1 text-xl font-semibold tabular-nums',
          lead ? 'text-accent' : 'text-ink',
        )}
      >
        {value}
      </p>
      <p className="mt-1 text-sm text-secondary">{note}</p>
    </div>
  );
}
