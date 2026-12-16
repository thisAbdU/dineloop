import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { formatMinor } from '@/server/domain/money';
import { loadNeedsAttention, loadOverviewMetrics, loadRecentActivity } from '@/server/domain/metrics';
import { EmptyState, Panel } from '@/components/ui';

export const dynamic = 'force-dynamic';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Overview. Every figure is a count or a sum of committed rows over a stated
 * period — there is no modelled revenue and no attributed uplift, because the
 * data cannot support either.
 */
export default async function OverviewPage() {
  const restaurant = await getDemoRestaurant();

  const [metrics, attention, activity] = await Promise.all([
    loadOverviewMetrics(restaurant.id, restaurant.timezone),
    loadNeedsAttention(restaurant.id),
    loadRecentActivity(restaurant.id),
  ]);

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">Today at {restaurant.name}</h1>
        <p className="mt-1 text-base text-secondary">
          {metrics.businessDate} · {metrics.timezone}
        </p>
      </header>

      <section
        aria-label="Key figures"
        className="flex flex-col divide-y divide-border rounded-[var(--radius-panel)] border border-border bg-surface sm:flex-row sm:divide-x sm:divide-y-0"
      >
        <Figure
          label="Completed sales"
          value={formatMinor(metrics.today.completedSalesMinor, restaurant.currency)}
          note={`${metrics.today.completedOrders} completed ${metrics.today.completedOrders === 1 ? 'order' : 'orders'} today`}
        />
        <Figure
          label="Visits today"
          value={String(metrics.today.visits)}
          note="Completed orders by a known guest"
        />
        <Figure
          label="Repeat guests"
          value={
            metrics.window.repeatShare === null
              ? 'No visits yet'
              : `${Math.round(metrics.window.repeatShare * 100)}%`
          }
          note={
            metrics.window.repeatShare === null
              ? `Last ${metrics.window.days} days`
              : `${metrics.window.repeatGuests} of ${metrics.window.guestsWithVisits} guests, last ${metrics.window.days} days`
          }
        />
        <Figure
          label="Rewards redeemed"
          value={String(metrics.window.rewardsRedeemed)}
          note={`${metrics.window.rewardsIssued} issued, last ${metrics.window.days} days`}
        />
      </section>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel title="Needs attention">
          {attention.length === 0 ? (
            <EmptyState title="Nothing waiting" description="No open orders, complaints or approvals." />
          ) : (
            <ul className="divide-y divide-border">
              {attention.map((item) => (
                <li key={`${item.kind}-${item.id}`} className="py-3 first:pt-0 last:pb-0">
                  <Link href={item.href} className="block rounded-[var(--radius-control)] hover:bg-accent-pale">
                    <p className="text-base font-medium text-ink">{item.title}</p>
                    <p className="mt-0.5 text-sm text-secondary">
                      {item.detail} · {WHEN.format(item.at)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent guest activity">
          {activity.length === 0 ? (
            <EmptyState title="No activity yet" description="Visits, feedback and redemptions appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {activity.map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <p className="min-w-0 text-base">
                    {item.guestId ? (
                      <Link
                        href={`/app/guests/${item.guestId}`}
                        className="font-medium text-ink underline underline-offset-4"
                      >
                        {item.guestName}
                      </Link>
                    ) : (
                      <span className="font-medium text-secondary">Anonymous guest</span>
                    )}
                    <span className="text-secondary"> — {item.description}</span>
                  </p>
                  <span className="shrink-0 text-sm text-secondary">{WHEN.format(item.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex-1 px-5 py-4">
      <p className="text-sm text-secondary">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-ink">{value}</p>
      <p className="mt-1 text-sm text-secondary">{note}</p>
    </div>
  );
}
