import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { listFeedbackQueue } from '@/server/domain/feedback';
import { EmptyState, Panel, StatusLabel } from '@/components/ui';
import { ResolveCase } from './resolve-case';

export const dynamic = 'force-dynamic';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export default async function FeedbackPage() {
  const restaurant = await getDemoRestaurant();
  const rows = await listFeedbackQueue(restaurant.id);

  const open = rows.filter((row) => row.serviceCase?.status === 'OPEN');
  const rest = rows.filter((row) => row.serviceCase?.status !== 'OPEN');

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">Feedback</h1>
        <p className="mt-1 text-base text-secondary">
          {open.length === 0
            ? 'No unresolved complaints.'
            : `${open.length} unresolved ${open.length === 1 ? 'complaint' : 'complaints'}.`}
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title="Needs a reply">
          {open.length === 0 ? (
            <EmptyState
              title="Nothing unresolved"
              description="A rating of 2 or below opens a case here automatically."
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {open.map((row) => (
                <li key={row.id}>
                  <FeedbackCard row={row} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="All feedback">
          {rest.length === 0 ? (
            <EmptyState title="No other feedback yet" />
          ) : (
            // A list, not cards: most feedback is a rating and a date, and a
            // card each turns seven short rows into a page of mostly padding.
            <ul className="divide-y divide-border">
              {rest.map((row) => (
                <li key={row.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-base text-ink">
                      <span className="font-medium tabular-nums">{row.rating}/5</span>
                      {' · '}
                      {row.guest ? (
                        <Link
                          href={`/app/guests/${row.guest.id}`}
                          className="underline underline-offset-4"
                        >
                          {row.guest.name}
                        </Link>
                      ) : (
                        <span className="text-secondary">Anonymous guest</span>
                      )}
                    </p>
                    <span className="shrink-0 text-sm text-secondary">
                      {row.tableLabel} · {WHEN.format(row.createdAt)}
                      {row.serviceCase ? ' · case resolved' : ''}
                    </span>
                  </div>
                  {row.comment ? (
                    <p className="mt-1 text-base text-secondary">{row.comment}</p>
                  ) : null}
                  {row.serviceCase?.resolutionNote ? (
                    <p className="mt-1 text-sm text-secondary">
                      Resolved: {row.serviceCase.resolutionNote}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function FeedbackCard({ row }: { row: Awaited<ReturnType<typeof listFeedbackQueue>>[number] }) {
  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            {row.rating}/5 ·{' '}
            {row.guest ? (
              <Link href={`/app/guests/${row.guest.id}`} className="underline underline-offset-4">
                {row.guest.name}
              </Link>
            ) : (
              <span className="text-secondary">Anonymous guest</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            {row.tableLabel} · {WHEN.format(row.createdAt)}
          </p>
        </div>
        <StatusLabel tone={row.serviceCase?.status === 'OPEN' ? 'bad' : row.serviceCase ? 'good' : 'neutral'}>
          {row.serviceCase?.status === 'OPEN' ? 'Open case' : row.serviceCase ? 'Resolved' : 'No case'}
        </StatusLabel>
      </header>

      <div className="px-4 py-3">
        {row.comment ? (
          <p className="text-base text-ink">{row.comment}</p>
        ) : (
          <p className="text-base text-secondary">No comment left.</p>
        )}

        {row.serviceCase?.status === 'OPEN' ? (
          <div className="mt-3 border-t border-border pt-3">
            <ResolveCase caseId={row.serviceCase.id} />
          </div>
        ) : row.serviceCase?.resolutionNote ? (
          <p className="mt-3 border-t border-border pt-3 text-sm text-secondary">
            Resolved: {row.serviceCase.resolutionNote}
          </p>
        ) : null}
      </div>
    </article>
  );
}
