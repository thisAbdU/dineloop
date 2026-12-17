import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { listFeedbackQueue } from '@/server/domain/feedback';
import { EmptyState, Panel, StatusLabel } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatWhenWithYear } from '@/i18n/format';
import type { Translator } from '@/i18n/translate';
import type { Locale } from '@/i18n/locale';
import { ResolveCase } from './resolve-case';

export const dynamic = 'force-dynamic';

export default async function FeedbackPage() {
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);
  const rows = await listFeedbackQueue(restaurant.id);

  const open = rows.filter((row) => row.serviceCase?.status === 'OPEN');
  const rest = rows.filter((row) => row.serviceCase?.status !== 'OPEN');

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">{t('staff.feedback.title')}</h1>
        <p className="mt-1 text-base text-secondary">
          {open.length === 0
            ? t('staff.feedback.noneOpen')
            : t.plural('staff.feedback.openCount', open.length)}
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title={t('staff.feedback.panel.open')}>
          {open.length === 0 ? (
            <EmptyState
              title={t('staff.feedback.empty.open.title')}
              description={t('staff.feedback.empty.open.description')}
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {open.map((row) => (
                <li key={row.id}>
                  <FeedbackCard row={row} locale={locale} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('staff.feedback.panel.all')}>
          {rest.length === 0 ? (
            <EmptyState title={t('staff.feedback.empty.all')} />
          ) : (
            // A list, not cards: most feedback is a rating and a date, and a
            // card each turns seven short rows into a page of mostly padding.
            <ul className="divide-y divide-border">
              {rest.map((row) => (
                <li key={row.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-base text-ink">
                      <bdi className="font-medium tabular-nums">{t.number(row.rating)}/5</bdi>
                      {' · '}
                      {row.guest ? (
                        <Link
                          href={`/app/guests/${row.guest.id}`}
                          dir="auto"
                          className="underline underline-offset-4"
                        >
                          {row.guest.name}
                        </Link>
                      ) : (
                        <span className="text-secondary">{t('common.anonymousGuest')}</span>
                      )}
                    </p>
                    <span className="shrink-0 text-sm text-secondary">
                      <span dir="auto">{row.tableLabel}</span> ·{' '}
                      {formatWhenWithYear(row.createdAt, locale)}
                      {row.serviceCase ? t('staff.feedback.caseResolvedSuffix') : ''}
                    </span>
                  </div>
                  {/* The guest wrote this. Never translated, never edited. */}
                  {row.comment ? (
                    <p dir="auto" className="mt-1 text-base text-secondary">
                      {row.comment}
                    </p>
                  ) : null}
                  {row.serviceCase?.resolutionNote ? (
                    <p dir="auto" className="mt-1 text-sm text-secondary">
                      {t('staff.feedback.resolvedNote', { note: row.serviceCase.resolutionNote })}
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

function FeedbackCard({
  row,
  locale,
  t,
}: {
  row: Awaited<ReturnType<typeof listFeedbackQueue>>[number];
  locale: Locale;
  t: Translator;
}) {
  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            <bdi className="tabular-nums">{t.number(row.rating)}/5</bdi> ·{' '}
            {row.guest ? (
              <Link
                href={`/app/guests/${row.guest.id}`}
                dir="auto"
                className="underline underline-offset-4"
              >
                {row.guest.name}
              </Link>
            ) : (
              <span className="text-secondary">{t('common.anonymousGuest')}</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            <span dir="auto">{row.tableLabel}</span> · {formatWhenWithYear(row.createdAt, locale)}
          </p>
        </div>
        <StatusLabel tone={row.serviceCase?.status === 'OPEN' ? 'bad' : row.serviceCase ? 'good' : 'neutral'}>
          {row.serviceCase?.status === 'OPEN'
            ? t('staff.feedback.case.open')
            : row.serviceCase
              ? t('staff.feedback.case.resolved')
              : t('staff.feedback.case.none')}
        </StatusLabel>
      </header>

      <div className="px-4 py-3">
        {row.comment ? (
          <p dir="auto" className="text-base text-ink">
            {row.comment}
          </p>
        ) : (
          <p className="text-base text-secondary">{t('staff.feedback.noComment')}</p>
        )}

        {row.serviceCase?.status === 'OPEN' ? (
          <div className="mt-3 border-t border-border pt-3">
            <ResolveCase caseId={row.serviceCase.id} />
          </div>
        ) : row.serviceCase?.resolutionNote ? (
          <p dir="auto" className="mt-3 border-t border-border pt-3 text-sm text-secondary">
            {t('staff.feedback.resolvedNote', { note: row.serviceCase.resolutionNote })}
          </p>
        ) : null}
      </div>
    </article>
  );
}
