import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDemoRestaurant } from '@/server/auth/guards';
import { loadGuestDetail } from '@/server/domain/directory';
import { formatMinor } from '@/server/domain/money';
import { AppError } from '@/server/http/errors';
import { EmptyState, Panel, StatusLabel } from '@/components/ui';

export const dynamic = 'force-dynamic';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export default async function GuestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const restaurant = await getDemoRestaurant();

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
          Guests
        </Link>
      </p>

      <header className="mb-6">
        <h1 className="text-xl">{guest.name}</h1>
        <p className="mt-1 text-base text-secondary">
          {guest.email} · joined {DATE.format(guest.createdAt)}
        </p>
      </header>

      <section
        aria-label="Summary"
        className="flex flex-col divide-y divide-border rounded-[var(--radius-panel)] border border-border bg-surface sm:flex-row sm:divide-x sm:divide-y-0"
      >
        <Figure label="Visits" value={String(guest.visitCount)} />
        <Figure label="Lifetime spend" value={formatMinor(guest.lifetimeSpendMinor, restaurant.currency)} />
        <Figure
          label="Last visit"
          value={guest.lastVisitAt ? DATE.format(guest.lastVisitAt) : 'Never'}
        />
        <Figure label="Email consent" value={guest.marketingOptIn ? 'Opted in' : 'No consent'} />
      </section>

      {guest.openCases.length > 0 ? (
        <div className="mt-6">
          <Panel title="Open complaint">
            <ul className="flex flex-col gap-4">
              {guest.openCases.map((item) => (
                <li key={item.id}>
                  <p className="text-base font-medium text-ink">
                    Rated {item.rating}/5 on {DATE.format(item.createdAt)}
                  </p>
                  {item.comment ? <p className="mt-1 text-base text-secondary">{item.comment}</p> : null}
                  <p className="mt-2 text-sm text-secondary">
                    Resolve this from the{' '}
                    <Link href="/app/feedback" className="text-accent underline underline-offset-4">
                      feedback queue
                    </Link>
                    .
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel title="Rewards">
          {guest.rewards.length === 0 ? (
            <EmptyState title="No rewards issued" />
          ) : (
            <ul className="divide-y divide-border">
              {guest.rewards.map((reward) => (
                <li key={reward.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-base text-ink">{reward.terms}</p>
                    <StatusLabel
                      tone={reward.usable ? 'good' : reward.status === 'REDEEMED' ? 'neutral' : 'review'}
                    >
                      {reward.usable ? 'Unused' : reward.status === 'REDEEMED' ? 'Redeemed' : 'Expired'}
                    </StatusLabel>
                  </div>
                  <p className="mt-1 text-sm text-secondary">
                    Code ending {reward.codeLast4} · issued {DATE.format(reward.issuedAt)} ·{' '}
                    {reward.redeemedAt
                      ? `redeemed ${DATE.format(reward.redeemedAt)}`
                      : `expires ${DATE.format(reward.expiresAt)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm text-secondary">
            Only the last four characters are shown. Redeem from the order, using the code the guest shows
            you.
          </p>
        </Panel>

        <Panel title="History">
          {guest.timeline.length === 0 ? (
            <EmptyState title="Nothing recorded yet" />
          ) : (
            <ol className="divide-y divide-border">
              {guest.timeline.map((entry) => (
                <li key={entry.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-base font-medium text-ink">{entry.title}</p>
                    <span className="shrink-0 text-sm text-secondary">{WHEN.format(entry.at)}</span>
                  </div>
                  <p className="mt-0.5 text-sm text-secondary">{entry.detail}</p>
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
