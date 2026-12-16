import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { getConfig, providerReadiness } from '@/server/config';
import { loadPolicy } from '@/server/domain/policy';
import { EmptyState, Panel, StatusLabel, type StatusTone } from '@/components/ui';
import { RunControls } from './run-controls';
import { ApprovalControls } from './approval-controls';

export const dynamic = 'force-dynamic';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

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
  const restaurant = await getDemoRestaurant();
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
          <h1 className="text-xl">Guest follow-ups</h1>
          <p className="mt-1 text-base text-secondary">
            Automatic mode is {policy.autoMode ? 'on' : 'off'} · cooldown {policy.cooldownDays} days ·
            at most {policy.maxPromosPerRun} per run, {policy.maxPromosPerDay} per day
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
            ? 'A Gemini key is configured, so a run calls the live model for each eligible guest.'
            : 'No Gemini key is configured, so runs use the labelled fixture decider. A fixture decision is never presented as a model decision.'}{' '}
          {config.liveSendingAllowed
            ? 'Live sending is enabled: an approved reminder may reach the allowlisted test recipient.'
            : 'Live sending is disabled, so an approved reminder is recorded as simulated and nothing leaves this machine.'}
        </p>
      </div>

      <div className="flex flex-col gap-5">
        <Panel title={`Needs approval${pending.length > 0 ? ` (${pending.length})` : ''}`}>
          {pending.length === 0 ? (
            <EmptyState
              title="Nothing waiting for approval"
              description="Run a check to evaluate guests against the current policy."
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {pending.map((row) => (
                <li key={row.id}>
                  <ActionCard row={row} approvable />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Last run"
          action={
            latest ? (
              <span className="text-sm text-secondary">
                {latest.trigger === 'SCHEDULED' ? 'Scheduled' : 'Manual'} ·{' '}
                {WHEN.format(latest.startedAt)}
              </span>
            ) : undefined
          }
        >
          {!latest ? (
            <EmptyState
              title="No runs yet"
              description="Press Run check, or start the scheduler with npm run worker."
            />
          ) : (
            <>
              <p className="text-base text-secondary">
                {latest.candidateCount} evaluated · {latest.actionCount} proposed ·{' '}
                {latest.skippedCount} skipped · model {latest.modelId ?? 'none (fixture)'} · mode{' '}
                {latest.mode.toLowerCase()}
                {latest.error ? ` · error: ${latest.error}` : ''}
              </p>

              {latest.candidates.length === 0 ? (
                <p className="mt-3 text-base text-secondary">This run evaluated no guests.</p>
              ) : (
                <ul className="mt-4 divide-y divide-border border-t border-border">
                  {latest.candidates.map((candidate) => (
                    <li key={candidate.id} className="py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-base text-ink">
                          <Link
                            href={`/app/guests/${candidate.guest.id}`}
                            className="font-medium underline underline-offset-4"
                          >
                            {candidate.guest.name}
                          </Link>
                          <span className="text-secondary">
                            {' '}
                            — {candidate.actionType.toLowerCase().replace(/_/g, ' ')}
                          </span>
                        </p>
                        <StatusLabel tone={OUTCOME_TONE[candidate.outcome] ?? 'neutral'}>
                          {candidate.outcome.toLowerCase()} · decided by{' '}
                          {candidate.decidedBy === 'POLICY'
                            ? 'policy'
                            : // "model" only when a model actually ran. With no
                              // key the fixture decided, and saying otherwise
                              // would overstate what happened.
                              (latest.modelId ?? 'the fixture decider')}
                        </StatusLabel>
                      </div>
                      <p className="mt-0.5 text-sm text-secondary">{candidate.rationale}</p>
                      <p className="mt-0.5 text-xs text-secondary">
                        {(JSON.parse(candidate.reasonCodes) as string[]).join(', ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Panel>

        <Panel title="Activity">
          {actions.length === 0 ? (
            <EmptyState title="No follow-ups recorded" />
          ) : (
            <ul className="flex flex-col gap-4">
              {actions.map((row) => (
                <li key={row.id}>
                  <ActionCard row={row} approvable={false} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Runs">
          {runs.length === 0 ? (
            <EmptyState title="No runs yet" />
          ) : (
            <ul className="divide-y divide-border">
              {runs.map((run) => (
                <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                  <span className="text-base">
                    {run.trigger === 'SCHEDULED' ? 'Scheduled' : 'Manual'} · {run.mode.toLowerCase()} ·{' '}
                    {run.candidateCount} evaluated, {run.actionCount} proposed, {run.skippedCount} skipped
                  </span>
                  <span className="shrink-0 text-sm text-secondary">{WHEN.format(run.startedAt)}</span>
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
}) {
  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            {row.type === 'REMIND_REWARD' ? 'Reward reminder' : 'Recovery review'} ·{' '}
            <Link href={`/app/guests/${row.guest.id}`} className="underline underline-offset-4">
              {row.guest.name}
            </Link>
          </p>
          <p className="mt-0.5 text-sm text-secondary">{WHEN.format(row.createdAt)}</p>
        </div>
        <StatusLabel tone={ACTION_TONE[row.status] ?? 'neutral'}>
          {row.status.toLowerCase().replace(/_/g, ' ')}
        </StatusLabel>
      </header>

      <div className="px-4 py-3">
        {row.type === 'RECOVERY_REVIEW' ? (
          <p className="text-base text-secondary">
            An internal task for staff. No promotional email is sent for a recovery review, whatever
            the automatic setting says.
          </p>
        ) : row.previewSubject || row.previewBody ? (
          <>
            {row.previewSubject ? (
              <p className="break-words text-base font-medium text-ink">{row.previewSubject}</p>
            ) : null}
            {row.previewBody ? (
              // break-words: the body ends with an unsubscribe URL, which is one
              // unbreakable string and pushed the page sideways at 375px.
              <p className="mt-1 break-words whitespace-pre-line text-base text-secondary">
                {row.previewBody}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-base text-secondary">No message was drafted for this action.</p>
        )}

        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-border pt-3 text-sm text-secondary">
          <div>
            <dt className="inline font-medium">Recipient: </dt>
            <dd className="inline">{row.recipientMasked ?? 'not applicable'}</dd>
          </div>
          <div>
            <dt className="inline font-medium">Provider receipt: </dt>
            <dd className="inline">{row.providerCampaignId ?? 'none'}</dd>
          </div>
          {row.approvedBy ? (
            <div>
              <dt className="inline font-medium">Approved by: </dt>
              <dd className="inline">{row.approvedBy}</dd>
            </div>
          ) : null}
          {row.rejectedBy ? (
            <div>
              <dt className="inline font-medium">Rejected by: </dt>
              <dd className="inline">{row.rejectedBy}</dd>
            </div>
          ) : null}
          {row.failureMessage ? (
            <div>
              <dt className="inline font-medium">{row.failureCode ?? 'Error'}: </dt>
              <dd className="inline text-danger">{row.failureMessage}</dd>
            </div>
          ) : null}
        </dl>

        {row.status === 'ACCEPTED' && row.providerCampaignId === null ? (
          <p className="mt-2 text-sm text-warning">
            Marked accepted but carries no provider receipt, so no send can be evidenced. This is seeded
            demo data, not a message that left this machine.
          </p>
        ) : null}

        {row.status === 'SIMULATED' ? (
          <p className="mt-2 text-sm text-secondary">
            Simulated: recorded for the demo, never sent, and never counted as provider acceptance.
          </p>
        ) : null}

        {approvable && row.status === 'PENDING_APPROVAL' ? <ApprovalControls actionId={row.id} /> : null}
      </div>
    </article>
  );
}
