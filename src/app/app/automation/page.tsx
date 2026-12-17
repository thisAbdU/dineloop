import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { getConfig, providerReadiness } from '@/server/config';
import { loadPolicy } from '@/server/domain/policy';
import { EmptyState, Panel, StatusLabel, type StatusTone } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatWhenWithYear } from '@/i18n/format';
import type { MessageKey } from '@/i18n/en';
import type { Translator } from '@/i18n/translate';
import type { Locale } from '@/i18n/locale';
import { RunControls } from './run-controls';
import { ApprovalControls } from './approval-controls';

export const dynamic = 'force-dynamic';

/** Falls back to the raw enum if a new status reaches the UI before a key does. */
function enumLabel(t: Translator, prefix: string, value: string, fallback: string): string {
  const key = `${prefix}.${value}` as MessageKey;
  const label = t(key);
  return label === key ? fallback : label;
}

const ACTION_TONE: Record<string, StatusTone> = {
  PENDING_APPROVAL: 'review',
  READY: 'review',
  SENDING: 'review',
  ACCEPTED: 'good',
  SIMULATED: 'neutral',
  FAILED: 'bad',
  UNKNOWN: 'bad',
  BLOCKED: 'bad',
  REJECTED: 'neutral',
};

const OUTCOME_TONE: Record<string, StatusTone> = {
  PROPOSED: 'good',
  SKIPPED: 'neutral',
  BLOCKED: 'bad',
  FAILED: 'bad',
};

/**
 * Guest follow-ups: an operational inbox over persisted rows.
 *
 * Everything here is read from the database. A run that proposed nothing shows
 * the reasons it skipped each guest, which is the point — the skip reasons are
 * the evidence that the policy gates actually ran.
 */
export default async function AutomationPage() {
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);
  const config = getConfig();

  const [policy, runs, actions] = await Promise.all([
    loadPolicy(restaurant.id),
    db().agentRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 5,
      include: {
        candidates: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            outcome: true,
            actionType: true,
            rationale: true,
            reasonCodes: true,
            decidedBy: true,
            guest: { select: { id: true, name: true } },
          },
        },
      },
    }),
    db().agentAction.findMany({
      where: { guest: { restaurantId: restaurant.id } },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true,
        type: true,
        status: true,
        createdAt: true,
        previewSubject: true,
        previewBody: true,
        recipientMasked: true,
        providerCampaignId: true,
        failureCode: true,
        failureMessage: true,
        approvedBy: true,
        rejectedBy: true,
        guest: { select: { id: true, name: true } },
      },
    }),
  ]);

  const geminiReady = providerReadiness(config).gemini === 'CONFIGURED';
  const pending = actions.filter((row) => row.status === 'PENDING_APPROVAL');
  const latest = runs[0];

  return (
    <>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl">{t('staff.automation.title')}</h1>
          <p className="mt-1 text-base text-secondary">
            {t('staff.automation.policyLine', {
              mode: policy.autoMode ? t('staff.automation.mode.on') : t('staff.automation.mode.off'),
              cooldown: t.number(policy.cooldownDays),
              perRun: t.number(policy.maxPromosPerRun),
              perDay: t.number(policy.maxPromosPerDay),
            })}
          </p>
        </div>
        <RunControls />
      </header>

      <div
        role="status"
        className="mb-6 rounded-[var(--radius-panel)] border border-border bg-surface px-5 py-4"
      >
        <p className="max-w-[75ch] text-base text-secondary">
          {geminiReady
            ? t('staff.automation.gemini.ready')
            : t('staff.automation.gemini.fixture')}{' '}
          {config.liveSendingAllowed
            ? t('staff.automation.sending.live')
            : t('staff.automation.sending.demo')}
        </p>
      </div>

      <div className="flex flex-col gap-5">
        <Panel
          title={
            pending.length > 0
              ? t('staff.automation.pendingCount', { count: t.number(pending.length) })
              : t('staff.automation.pending')
          }
        >
          {pending.length === 0 ? (
            <EmptyState
              title={t('staff.automation.pending.empty.title')}
              description={t('staff.automation.pending.empty.description')}
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {pending.map((row) => (
                <li key={row.id}>
                  <ActionCard row={row} approvable locale={locale} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title={t('staff.automation.lastRun')}
          action={
            latest ? (
              <span className="text-sm text-secondary">
                {enumLabel(t, 'staff.automation.trigger', latest.trigger, latest.trigger)} ·{' '}
                {formatWhenWithYear(latest.startedAt, locale)}
              </span>
            ) : undefined
          }
        >
          {!latest ? (
            <EmptyState
              title={t('staff.automation.noRuns.title')}
              description={t('staff.automation.noRuns.description')}
            />
          ) : (
            <>
              <p className="text-base text-secondary">
                {t('staff.automation.runSummary', {
                  candidates: t.number(latest.candidateCount),
                  actions: t.number(latest.actionCount),
                  skipped: t.number(latest.skippedCount),
                  // A model id is a provider identifier, not a word to translate.
                  model: latest.modelId ?? t('staff.automation.noModel'),
                  mode: enumLabel(t, 'staff.automation.runMode', latest.mode, latest.mode),
                })}
                {latest.error ? t('staff.automation.runError', { error: latest.error }) : ''}
              </p>

              {latest.candidates.length === 0 ? (
                <p className="mt-3 text-base text-secondary">{t('staff.automation.noCandidates')}</p>
              ) : (
                <ul className="mt-4 divide-y divide-border border-t border-border">
                  {latest.candidates.map((candidate) => (
                    <li key={candidate.id} className="py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-base text-ink">
                          <Link
                            href={`/app/guests/${candidate.guest.id}`}
                            dir="auto"
                            className="font-medium underline underline-offset-4"
                          >
                            {candidate.guest.name}
                          </Link>
                          <span className="text-secondary">
                            {' '}
                            —{' '}
                            {enumLabel(
                              t,
                              'staff.automation.type',
                              candidate.actionType,
                              candidate.actionType,
                            )}
                          </span>
                        </p>
                        <StatusLabel tone={OUTCOME_TONE[candidate.outcome] ?? 'neutral'}>
                          {t('staff.automation.decidedBy', {
                            outcome: enumLabel(
                              t,
                              'staff.automation.outcome',
                              candidate.outcome,
                              candidate.outcome,
                            ),
                            who:
                              candidate.decidedBy === 'POLICY'
                                ? t('staff.automation.decidedBy.policy')
                                : // "model" only when a model actually ran. With
                                  // no key the fixture decided, and saying
                                  // otherwise would overstate what happened.
                                  (latest.modelId ?? t('staff.automation.fixtureDecider')),
                          })}
                        </StatusLabel>
                      </div>
                      {/* Model-written evidence. Rendered as text, in whatever
                          language it was generated in. */}
                      <p dir="auto" className="mt-0.5 text-sm text-secondary">
                        {candidate.rationale}
                      </p>
                      {/* Reason codes are the audit contract, not prose. */}
                      <bdi dir="ltr" className="mt-0.5 block text-xs text-secondary">
                        {(JSON.parse(candidate.reasonCodes) as string[]).join(', ')}
                      </bdi>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Panel>

        <Panel title={t('staff.automation.activity')}>
          {actions.length === 0 ? (
            <EmptyState title={t('staff.automation.activity.empty')} />
          ) : (
            <ul className="flex flex-col gap-4">
              {actions.map((row) => (
                <li key={row.id}>
                  <ActionCard row={row} approvable={false} locale={locale} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('staff.automation.runs')}>
          {runs.length === 0 ? (
            <EmptyState title={t('staff.automation.noRuns.title')} />
          ) : (
            <ul className="divide-y divide-border">
              {runs.map((run) => (
                <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                  <span className="text-base">
                    {t('staff.automation.runLine', {
                      trigger: enumLabel(t, 'staff.automation.trigger', run.trigger, run.trigger),
                      mode: enumLabel(t, 'staff.automation.runMode', run.mode, run.mode),
                      candidates: t.number(run.candidateCount),
                      actions: t.number(run.actionCount),
                      skipped: t.number(run.skippedCount),
                    })}
                  </span>
                  <span className="shrink-0 text-sm text-secondary">
                    {formatWhenWithYear(run.startedAt, locale)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function ActionCard({
  row,
  approvable,
  locale,
  t,
}: {
  row: {
    id: string;
    type: string;
    status: string;
    createdAt: Date;
    previewSubject: string | null;
    previewBody: string | null;
    recipientMasked: string | null;
    providerCampaignId: string | null;
    failureCode: string | null;
    failureMessage: string | null;
    approvedBy: string | null;
    rejectedBy: string | null;
    guest: { id: string; name: string };
  };
  approvable: boolean;
  locale: Locale;
  t: Translator;
}) {
  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            {enumLabel(t, 'staff.automation.type', row.type, row.type)} ·{' '}
            <Link
              href={`/app/guests/${row.guest.id}`}
              dir="auto"
              className="underline underline-offset-4"
            >
              {row.guest.name}
            </Link>
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            {formatWhenWithYear(row.createdAt, locale)}
          </p>
        </div>
        <StatusLabel tone={ACTION_TONE[row.status] ?? 'neutral'}>
          {enumLabel(t, 'staff.automation.status', row.status, row.status)}
        </StatusLabel>
      </header>

      <div className="px-4 py-3">
        {row.type === 'RECOVERY_REVIEW' ? (
          <p className="text-base text-secondary">{t('staff.automation.recoveryNote')}</p>
        ) : row.previewSubject || row.previewBody ? (
          <>
            {/* The approved message, exactly as stored. dir="auto" so a draft
                written in the guest's language reads correctly in an operator
                workspace running the other one. */}
            {row.previewSubject ? (
              <p dir="auto" className="break-words text-base font-medium text-ink">
                {row.previewSubject}
              </p>
            ) : null}
            {row.previewBody ? (
              // break-words: the body ends with an unsubscribe URL, which is one
              // unbreakable string and pushed the page sideways at 375px.
              <p
                dir="auto"
                className="mt-1 break-words whitespace-pre-line text-base text-secondary"
              >
                {row.previewBody}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-base text-secondary">{t('staff.automation.noDraft')}</p>
        )}

        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-border pt-3 text-sm text-secondary">
          <div>
            <dt className="inline font-medium">{t('staff.automation.recipient')}</dt>
            {/* A masked address is still an address: left to right. */}
            <dd className="inline">
              {row.recipientMasked ? (
                <bdi dir="ltr">{row.recipientMasked}</bdi>
              ) : (
                t('staff.automation.notApplicable')
              )}
            </dd>
          </div>
          <div>
            <dt className="inline font-medium">{t('staff.automation.providerReceipt')}</dt>
            <dd className="inline">
              {row.providerCampaignId ? (
                <bdi dir="ltr">{row.providerCampaignId}</bdi>
              ) : (
                t('common.states.none')
              )}
            </dd>
          </div>
          {row.approvedBy ? (
            <div>
              <dt className="inline font-medium">{t('staff.automation.approvedBy')}</dt>
              <dd className="inline" dir="auto">
                {row.approvedBy}
              </dd>
            </div>
          ) : null}
          {row.rejectedBy ? (
            <div>
              <dt className="inline font-medium">{t('staff.automation.rejectedBy')}</dt>
              <dd className="inline" dir="auto">
                {row.rejectedBy}
              </dd>
            </div>
          ) : null}
          {row.failureMessage ? (
            <div>
              {/* A provider failure code and its message are diagnostics, not
                  product copy: reported verbatim rather than translated. */}
              <dt className="inline font-medium">
                <bdi dir="ltr">{row.failureCode ?? t('staff.automation.error')}</bdi>:{' '}
              </dt>
              <dd className="inline text-danger" dir="ltr">
                {row.failureMessage}
              </dd>
            </div>
          ) : null}
        </dl>

        {row.status === 'ACCEPTED' && row.providerCampaignId === null ? (
          <p className="mt-2 text-sm text-warning">{t('staff.automation.acceptedNoReceipt')}</p>
        ) : null}

        {row.status === 'SIMULATED' ? (
          <p className="mt-2 text-sm text-secondary">{t('staff.automation.simulatedNote')}</p>
        ) : null}

        {approvable && row.status === 'PENDING_APPROVAL' ? <ApprovalControls actionId={row.id} /> : null}
      </div>
    </article>
  );
}
