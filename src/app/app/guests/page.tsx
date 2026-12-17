import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { GUEST_FILTERS, guestQuerySchema, listGuests, PAGE_SIZE } from '@/server/domain/directory';
import { EmptyState, StatusLabel, cx, type StatusTone } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatDate } from '@/i18n/format';
import type { MessageKey } from '@/i18n/en';
import type { Translator } from '@/i18n/translate';

export const dynamic = 'force-dynamic';

const REWARD_TONE: Record<string, StatusTone> = {
  ACTIVE: 'good',
  REDEEMED: 'neutral',
  EXPIRED: 'review',
  NONE: 'neutral',
};

export default async function GuestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);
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
        <h1 className="text-xl">{t('staff.guests.title')}</h1>
        <p className="mt-1 text-base text-secondary">
          {query.filter === 'all'
            ? t.plural('staff.guests.count', page.total)
            : t('staff.guests.countFiltered', {
                count: t.plural('staff.guests.count', page.total),
                filter: t(`staff.guests.filter.${query.filter}` as MessageKey),
              })}
        </p>
      </header>

      <form method="get" action="/app/guests" className="mb-5 flex flex-wrap items-end gap-3">
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <label htmlFor="q" className="text-sm font-medium text-ink">
            {t('staff.guests.search')}
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query.q ?? ''}
            // A query may be a name in either script or a Latin address, so
            // the field follows what is typed rather than the page direction.
            dir="auto"
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base text-ink"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter" className="text-sm font-medium text-ink">
            {t('staff.guests.show')}
          </label>
          <select
            id="filter"
            name="filter"
            defaultValue={query.filter}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base text-ink"
          >
            {GUEST_FILTERS.map((value) => (
              <option key={value} value={value}>
                {t(`staff.guests.filter.${value}` as MessageKey)}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="min-h-[44px] rounded-[var(--radius-control)] border border-accent bg-accent px-4 text-base font-medium text-white"
        >
          {t('common.actions.apply')}
        </button>
      </form>

      {page.rows.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-border bg-surface">
          <EmptyState
            title={t('staff.guests.empty.title')}
            description={
              query.q ? t('staff.guests.empty.search') : t('staff.guests.empty.none')
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-border bg-surface">
          <table className="w-full min-w-[760px] border-collapse text-base">
            <thead>
              <tr className="border-b border-border bg-surface text-start text-sm text-secondary">
                {/* Sticky: the name is the row's identity and must stay visible
                    when the table scrolls sideways on a narrow viewport. */}
                <th scope="col" className="sticky start-0 z-10 bg-inherit px-5 py-3 font-medium">
                  {t('staff.guests.column.guest')}
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  {t('staff.guests.column.lastVisit')}
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  {t('staff.guests.column.visits')}
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  {t('staff.guests.column.reward')}
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  {t('staff.guests.column.email')}
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  {t('staff.guests.column.nextAction')}
                </th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-border bg-surface last:border-b-0 hover:bg-accent-pale"
                >
                  <th scope="row" className="sticky start-0 z-10 bg-inherit px-5 py-3 text-start font-normal">
                    <Link
                      href={`/app/guests/${row.id}`}
                      dir="auto"
                      className="font-medium text-ink underline underline-offset-4"
                    >
                      {row.name}
                    </Link>
                    {/* An address is always Latin and must not be reordered. */}
                    <bdi dir="ltr" className="block text-sm text-secondary">
                      {row.email}
                    </bdi>
                  </th>
                  <td className="px-5 py-3 text-secondary">
                    {row.lastVisitAt ? formatDate(row.lastVisitAt, locale) : t('common.states.never')}
                  </td>
                  <td className={cx('px-5 py-3 tabular-nums', row.visitCount === 0 && 'text-secondary')}>
                    {t.number(row.visitCount)}
                  </td>
                  <td className="px-5 py-3">
                    <StatusLabel tone={REWARD_TONE[row.rewardState] ?? 'neutral'}>
                      {row.rewardState in REWARD_TONE
                        ? t(`staff.guests.reward.${row.rewardState}` as MessageKey)
                        : row.rewardState}
                    </StatusLabel>
                  </td>
                  <td className="px-5 py-3 text-secondary">
                    {row.marketingOptIn ? t('staff.guests.consent.in') : t('staff.guests.consent.out')}
                  </td>
                  <td className="px-5 py-3 text-secondary">{nextAction(row, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page.pageCount > 1 ? (
        <nav aria-label={t('staff.guests.pages')} className="mt-4 flex items-center gap-3 text-base">
          {query.page > 1 ? (
            <Link href={hrefFor({ page: query.page - 1 })} className="text-accent underline underline-offset-4">
              {t('staff.guests.previous')}
            </Link>
          ) : (
            <span className="text-secondary">{t('staff.guests.previous')}</span>
          )}
          <span className="text-secondary">
            {t('staff.guests.pageOf', {
              page: t.number(page.page),
              pageCount: t.number(page.pageCount),
              size: t.number(PAGE_SIZE),
            })}
          </span>
          {query.page < page.pageCount ? (
            <Link href={hrefFor({ page: query.page + 1 })} className="text-accent underline underline-offset-4">
              {t('staff.guests.next')}
            </Link>
          ) : (
            <span className="text-secondary">{t('staff.guests.next')}</span>
          )}
        </nav>
      ) : null}
    </>
  );
}

/** Concrete and derived from this row only — never a generic prompt. */
function nextAction(
  row: { openCase: boolean; rewardState: string; visitCount: number; marketingOptIn: boolean },
  t: Translator,
) {
  if (row.openCase) return t('staff.guests.next.complaint');
  if (row.visitCount === 0) return t('staff.guests.next.noVisit');
  if (row.rewardState === 'ACTIVE') {
    return row.marketingOptIn
      ? t('staff.guests.next.rewardUnused')
      : t('staff.guests.next.rewardUnusedNoConsent');
  }
  return t('common.values.dash');
}
