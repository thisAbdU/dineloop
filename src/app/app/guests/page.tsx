import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { GUEST_FILTERS, guestQuerySchema, listGuests, PAGE_SIZE } from '@/server/domain/directory';
import { EmptyState, StatusLabel, cx, type StatusTone } from '@/components/ui';

export const dynamic = 'force-dynamic';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const FILTER_LABELS: Record<(typeof GUEST_FILTERS)[number], string> = {
  all: 'All guests',
  consented: 'Email consent',
  'unused-reward': 'Unused reward',
  'open-case': 'Open complaint',
  repeat: 'Repeat visitors',
};

const REWARD_TONE: Record<string, StatusTone> = {
  ACTIVE: 'good',
  REDEEMED: 'neutral',
  EXPIRED: 'review',
  NONE: 'neutral',
};

const REWARD_LABEL: Record<string, string> = {
  ACTIVE: 'Unused',
  REDEEMED: 'Redeemed',
  EXPIRED: 'Expired',
  NONE: 'None',
};

export default async function GuestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const restaurant = await getDemoRestaurant();
  const raw = await searchParams;

  // Anything unparseable falls back to the default view rather than erroring:
  // a hand-edited query string should not break the page.
  const parsed = guestQuerySchema.safeParse({
    q: typeof raw.q === 'string' ? raw.q : undefined,
    filter: typeof raw.filter === 'string' ? raw.filter : undefined,
    page: typeof raw.page === 'string' ? raw.page : undefined,
  });
  const query = parsed.success ? parsed.data : guestQuerySchema.parse({});

  const page = await listGuests(restaurant.id, query);
  const hrefFor = (next: Partial<typeof query>) => {
    const params = new URLSearchParams();
    const merged = { ...query, ...next };
    if (merged.q) params.set('q', merged.q);
    if (merged.filter !== 'all') params.set('filter', merged.filter);
    if (merged.page > 1) params.set('page', String(merged.page));
    const search = params.toString();
    return search ? `/app/guests?${search}` : '/app/guests';
  };

  return (
    <>
      <header className="mb-5">
        <h1 className="text-xl">Guests</h1>
        <p className="mt-1 text-base text-secondary">
          {page.total} {page.total === 1 ? 'guest' : 'guests'}
          {query.filter === 'all' ? '' : ` · ${FILTER_LABELS[query.filter].toLowerCase()}`}
        </p>
      </header>

      <form method="get" action="/app/guests" className="mb-5 flex flex-wrap items-end gap-3">
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <label htmlFor="q" className="text-sm font-medium text-ink">
            Search by name or email
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query.q ?? ''}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base text-ink"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter" className="text-sm font-medium text-ink">
            Show
          </label>
          <select
            id="filter"
            name="filter"
            defaultValue={query.filter}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base text-ink"
          >
            {GUEST_FILTERS.map((value) => (
              <option key={value} value={value}>
                {FILTER_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="min-h-[44px] rounded-[var(--radius-control)] border border-accent bg-accent px-4 text-base font-medium text-white"
        >
          Apply
        </button>
      </form>

      {page.rows.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-border bg-surface">
          <EmptyState
            title="No guests match"
            description={query.q ? 'Try a different name or email.' : 'Guests appear here once they join at a table.'}
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-border bg-surface">
          <table className="w-full min-w-[760px] border-collapse text-base">
            <thead>
              <tr className="border-b border-border bg-surface text-left text-sm text-secondary">
                {/* Sticky: the name is the row's identity and must stay visible
                    when the table scrolls sideways on a narrow viewport. */}
                <th scope="col" className="sticky left-0 z-10 bg-inherit px-5 py-3 font-medium">
                  Guest
                </th>
                <th scope="col" className="px-5 py-3 font-medium">Last visit</th>
                <th scope="col" className="px-5 py-3 font-medium">Visits</th>
                <th scope="col" className="px-5 py-3 font-medium">Reward</th>
                <th scope="col" className="px-5 py-3 font-medium">Email</th>
                <th scope="col" className="px-5 py-3 font-medium">Next action</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-border bg-surface last:border-b-0 hover:bg-accent-pale"
                >
                  <th scope="row" className="sticky left-0 z-10 bg-inherit px-5 py-3 text-left font-normal">
                    <Link
                      href={`/app/guests/${row.id}`}
                      className="font-medium text-ink underline underline-offset-4"
                    >
                      {row.name}
                    </Link>
                    <span className="block text-sm text-secondary">{row.email}</span>
                  </th>
                  <td className="px-5 py-3 text-secondary">
                    {row.lastVisitAt ? DATE.format(row.lastVisitAt) : 'Never'}
                  </td>
                  <td className={cx('px-5 py-3 tabular-nums', row.visitCount === 0 && 'text-secondary')}>
                    {row.visitCount}
                  </td>
                  <td className="px-5 py-3">
                    <StatusLabel tone={REWARD_TONE[row.rewardState] ?? 'neutral'}>
                      {REWARD_LABEL[row.rewardState] ?? row.rewardState}
                    </StatusLabel>
                  </td>
                  <td className="px-5 py-3 text-secondary">
                    {row.marketingOptIn ? 'Opted in' : 'No consent'}
                  </td>
                  <td className="px-5 py-3 text-secondary">{nextAction(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page.pageCount > 1 ? (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-base">
          {query.page > 1 ? (
            <Link href={hrefFor({ page: query.page - 1 })} className="text-accent underline underline-offset-4">
              Previous
            </Link>
          ) : (
            <span className="text-secondary">Previous</span>
          )}
          <span className="text-secondary">
            Page {page.page} of {page.pageCount} · {PAGE_SIZE} per page
          </span>
          {query.page < page.pageCount ? (
            <Link href={hrefFor({ page: query.page + 1 })} className="text-accent underline underline-offset-4">
              Next
            </Link>
          ) : (
            <span className="text-secondary">Next</span>
          )}
        </nav>
      ) : null}
    </>
  );
}

/** Concrete and derived from this row only — never a generic prompt. */
function nextAction(row: { openCase: boolean; rewardState: string; visitCount: number; marketingOptIn: boolean }) {
  if (row.openCase) return 'Reply to complaint';
  if (row.visitCount === 0) return 'Has not visited yet';
  if (row.rewardState === 'ACTIVE') return row.marketingOptIn ? 'Reward unused' : 'Reward unused, no email consent';
  return '—';
}
