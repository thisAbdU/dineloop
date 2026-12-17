import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { getConfig } from '@/server/config';
import { conflict } from '@/server/http/errors';
import type { ReasonCode, RunTrigger } from '@/server/domain/enums';
import { buildCandidateSnapshot, listCandidateGuestIds, type Candidate } from './candidates';
import {
  assertDecisionIsPermitted,
  checkDraft,
  fixtureDecisionProvider,
  type Decision,
  type DecisionProvider,
} from './decision';
import { dispatchAction, fixtureDispatcher, recordAction, type Dispatcher } from './executor';
import { acquireLease, releaseLease, transitionAction } from './outbox';

/**
 * One retention check.
 *
 * The manual button, `npm run agent:once` and the scheduled worker all call
 * this same function, so a scheduled run and a manual one persist identically
 * and differ only in `trigger`.
 */

export const RUN_LEASE_KEY = 'retention-run';
export const RUN_LEASE_TTL_MS = 5 * 60_000;

export interface RunOptions {
  trigger: RunTrigger;
  provider?: DecisionProvider;
  dispatcher?: Dispatcher;
  /** Bounds the number of model calls in one run, independent of policy budget. */
  maxModelCalls?: number;
}

export interface RunSummary {
  runId: string;
  trigger: RunTrigger;
  mode: 'FIXTURE' | 'LIVE';
  modelId: string | null;
  candidateCount: number;
  actionCount: number;
  skippedCount: number;
  outcome: 'COMPLETED' | 'FAILED';
  error: string | null;
}

/** Thrown when another run holds the lease. Not an error state for the run itself. */
export class RunBusyError extends Error {
  constructor() {
    super('Another retention check is already running.');
    this.name = 'RunBusyError';
  }
}

interface CandidateOutcome {
  outcome: 'PROPOSED' | 'SKIPPED' | 'BLOCKED' | 'FAILED';
  decidedBy: 'POLICY' | 'MODEL';
  actionType: string;
  reasonCodes: ReasonCode[];
  rationale: string;
}

export async function runRetentionCheck(
  options: RunOptions,
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<RunSummary> {
  const provider = options.provider ?? fixtureDecisionProvider;
  const dispatcher = options.dispatcher ?? fixtureDispatcher;
  const owner = `${options.trigger.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const now = clock.now();

  // A scheduled tick and an operator pressing the button must not evaluate at
  // the same time; the lease expires so a crashed holder blocks nothing.
  if (!(await acquireLease({ key: RUN_LEASE_KEY, owner, ttlMs: RUN_LEASE_TTL_MS }, { prisma, clock }))) {
    throw new RunBusyError();
  }

  const mode = dispatcher.live ? 'LIVE' : 'FIXTURE';
  const run = await prisma.agentRun.create({
    data: {
      trigger: options.trigger,
      mode,
      modelId: provider.modelId,
      evaluationAt: now,
      startedAt: now,
      outcome: 'RUNNING',
    },
    select: { id: true },
  });

  let candidateCount = 0;
  let actionCount = 0;
  let skippedCount = 0;
  let modelCalls = 0;
  let runError: string | null = null;

  try {
    const restaurant = await prisma.restaurant.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, policy: true },
    });
    if (!restaurant?.policy) throw new Error('No configured venue to evaluate.');

    const policy = restaurant.policy;
    const maxModelCalls = options.maxModelCalls ?? policy.maxPromosPerRun * 4;

    const guestIds = await listCandidateGuestIds(restaurant.id, { prisma });

    // Run and day budgets are counted across the whole run, not per guest.
    let proposedThisRun = 0;
    const dayStart = new Date(now.getTime() - 24 * 3_600_000);
    let proposedToday = await prisma.agentAction.count({
      where: { type: 'REMIND_REWARD', createdAt: { gte: dayStart } },
    });

    for (const guestId of guestIds) {
      candidateCount += 1;

      let candidate: Candidate | null;
      try {
        candidate = await buildCandidateSnapshot(guestId, policy, { prisma, clock });
      } catch (error) {
        // One bad candidate must not end the run.
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'FAILED',
          decidedBy: 'POLICY',
          actionType: 'SKIP',
          reasonCodes: ['NO_ELIGIBLE_ACTION'],
          rationale: safeMessage(error),
        }, clock);
        skippedCount += 1;
        continue;
      }

      if (!candidate) {
        skippedCount += 1;
        continue;
      }

      // --- Hard gates: no model call at all when nothing is permitted. -----
      if (candidate.snapshot.eligibleActions.length === 0) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'POLICY',
          actionType: 'SKIP',
          reasonCodes: candidate.reasonCodes,
          rationale: `Policy allows no action: ${candidate.reasonCodes.join(', ')}.`,
        }, clock);
        skippedCount += 1;
        continue;
      }

      const wantsPromo = candidate.snapshot.eligibleActions.includes('REMIND_REWARD');
      if (wantsPromo && proposedThisRun >= policy.maxPromosPerRun) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'POLICY',
          actionType: 'SKIP',
          reasonCodes: ['BUDGET_EXHAUSTED'],
          rationale: `Run budget of ${policy.maxPromosPerRun} reached.`,
        }, clock);
        skippedCount += 1;
        continue;
      }
      if (wantsPromo && proposedToday >= policy.maxPromosPerDay) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'POLICY',
          actionType: 'SKIP',
          reasonCodes: ['BUDGET_EXHAUSTED'],
          rationale: `Daily budget of ${policy.maxPromosPerDay} reached.`,
        }, clock);
        skippedCount += 1;
        continue;
      }

      if (modelCalls >= maxModelCalls) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'POLICY',
          actionType: 'SKIP',
          reasonCodes: ['NO_ELIGIBLE_ACTION'],
          rationale: `Model call limit of ${maxModelCalls} reached for this run.`,
        }, clock);
        skippedCount += 1;
        continue;
      }

      // --- The model decides only among permitted actions. -----------------
      let decision: Decision;
      try {
        modelCalls += 1;
        decision = await provider.decide({
          snapshot: candidate.snapshot,
          offerTerms: policy.offerTerms,
          restaurantName: restaurant.name,
          // The recipient's own language, never the operator's: the person
          // reading this message is the guest, and nobody else's interface
          // setting gets to choose what language they are written to in.
          locale: candidate.locale,
        });
        assertDecisionIsPermitted(decision, candidate.snapshot.eligibleActions);
      } catch (error) {
        // Fails closed: a provider error never becomes a fixture result and
        // never produces an action.
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'FAILED',
          decidedBy: 'MODEL',
          actionType: 'SKIP',
          reasonCodes: ['NO_ELIGIBLE_ACTION'],
          rationale: safeMessage(error),
        }, clock);
        skippedCount += 1;
        continue;
      }

      if (decision.action === 'SKIP') {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'MODEL',
          actionType: 'SKIP',
          reasonCodes: decision.reasonCodes,
          rationale: decision.rationale,
        }, clock);
        skippedCount += 1;
        continue;
      }

      const problem = checkDraft(decision);
      if (problem) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'BLOCKED',
          decidedBy: 'MODEL',
          actionType: decision.action,
          reasonCodes: decision.reasonCodes,
          rationale: `Draft rejected (${problem.code}): ${problem.message}`,
        }, clock);
        skippedCount += 1;
        continue;
      }

      const recorded = await recordAction(
        {
          guestId,
          runId: run.id,
          type: decision.action,
          rewardId: decision.action === 'REMIND_REWARD' ? candidate.rewardId : null,
          serviceCaseId: decision.action === 'RECOVERY_REVIEW' ? candidate.serviceCaseId : null,
          decision,
          restaurantName: restaurant.name,
          offerTerms: policy.offerTerms,
          autoMode: policy.autoMode,
        },
        { prisma, clock },
      );

      if (!recorded.created) {
        await recordCandidate(prisma, run.id, guestId, {
          outcome: 'SKIPPED',
          decidedBy: 'POLICY',
          actionType: decision.action,
          reasonCodes: ['DUPLICATE_ACTION'],
          rationale: 'An identical follow-up already exists for this guest and reward.',
        }, clock);
        skippedCount += 1;
        continue;
      }

      await recordCandidate(prisma, run.id, guestId, {
        outcome: 'PROPOSED',
        decidedBy: 'MODEL',
        actionType: decision.action,
        reasonCodes: decision.reasonCodes,
        rationale: decision.rationale,
      }, clock);

      actionCount += 1;
      if (decision.action === 'REMIND_REWARD') {
        proposedThisRun += 1;
        proposedToday += 1;
      }

      // autoMode put it straight to READY; dispatch it in the same run.
      if (recorded.status === 'READY') {
        try {
          await dispatchAction({ actionId: recorded.id, owner, dispatcher }, { prisma, clock });
        } catch (error) {
          await prisma.agentAction.updateMany({
            where: { id: recorded.id, status: 'READY' },
            data: { failureCode: 'DISPATCH_ERROR', failureMessage: safeMessage(error) },
          });
        }
      }
    }
  } catch (error) {
    runError = safeMessage(error);
  } finally {
    await releaseLease({ key: RUN_LEASE_KEY, owner }, { prisma });
  }

  const outcome = runError === null ? 'COMPLETED' : 'FAILED';
  await prisma.agentRun.update({
    where: { id: run.id },
    data: {
      completedAt: clock.now(),
      outcome,
      candidateCount,
      actionCount,
      skippedCount,
      error: runError,
    },
  });

  return {
    runId: run.id,
    trigger: options.trigger,
    mode,
    modelId: provider.modelId,
    candidateCount,
    actionCount,
    skippedCount,
    outcome,
    error: runError,
  };
}

async function recordCandidate(
  prisma: PrismaClient,
  runId: string,
  guestId: string,
  outcome: CandidateOutcome,
  clock: Clock,
): Promise<void> {
  await prisma.runCandidate.upsert({
    where: { runId_guestId: { runId, guestId } },
    update: {},
    create: {
      runId,
      guestId,
      actionType: outcome.actionType,
      reasonCodes: JSON.stringify(outcome.reasonCodes),
      rationale: outcome.rationale.slice(0, 240),
      outcome: outcome.outcome,
      decidedBy: outcome.decidedBy,
      createdAt: clock.now(),
    },
  });
}

/** Never a stack, a prompt, a key or any guest data. */
function safeMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : 'Unexpected error';
  return raw.replace(/[A-Za-z0-9_-]{25,}/g, '[redacted]').slice(0, 240);
}

/**
 * Resolves the decision provider from configuration.
 *
 * A missing key yields the fixture provider and says so in its label. It never
 * silently substitutes one for the other: the label and `modelId` are recorded
 * on the run and rendered in the workspace, so a reader can always tell which
 * one produced a decision.
 */
export async function resolveDecisionProvider(): Promise<DecisionProvider> {
  const config = getConfig();
  if (!config.GEMINI_API_KEY) return fixtureDecisionProvider;

  // Loaded only when a key exists, so an installation without one never pulls
  // the SDK into the server bundle.
  const { geminiDecisionProvider } = await import('./gemini');
  return geminiDecisionProvider();
}

/**
 * Resolves the dispatcher from configuration.
 *
 * The live Resend adapter is used only when the operator has enabled live
 * sending *and* every Resend value is configured. Anything short of that gets
 * the fixture, which records SIMULATED — there is no partial live mode.
 */
export async function resolveDispatcher(): Promise<Dispatcher> {
  const config = getConfig();
  if (!config.liveSendingAllowed) return fixtureDispatcher;

  const { resendConfigFromEnv } = await import('@/server/integrations/resend');
  const resend = resendConfigFromEnv(config);
  if (!resend) return fixtureDispatcher;

  const restaurant = await db().restaurant.findFirst({
    orderBy: { createdAt: 'asc' },
    select: { name: true },
  });

  const { resendDispatcher } = await import('@/server/integrations/resend-dispatcher');
  return resendDispatcher(resend, { restaurantName: restaurant?.name ?? 'The restaurant' });
}

export async function approveAction(
  params: { actionId: string; by: string; dispatcher?: Dispatcher },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
) {
  const action = await prisma.agentAction.findUnique({
    where: { id: params.actionId },
    select: { id: true, status: true, type: true },
  });
  if (!action) throw conflict('errors.action.notFound');
  if (action.status !== 'PENDING_APPROVAL') throw conflict('errors.action.alreadyHandled');

  // Approval moves it to READY; dispatchAction re-runs every policy check
  // against committed state, so approving cannot bypass policy.
  await transitionAction(
    { actionId: params.actionId, from: 'PENDING_APPROVAL', to: 'READY', by: params.by },
    { prisma, clock },
  );

  if (action.type === 'RECOVERY_REVIEW') {
    // An internal task: approving records that staff accepted it, and nothing
    // is ever sent to the guest.
    await prisma.agentAction.updateMany({
      where: { id: params.actionId, status: 'READY' },
      data: { status: 'SIMULATED', dispatchedAt: clock.now() },
    });
    return { status: 'SIMULATED', reasons: [] };
  }

  return dispatchAction(
    {
      actionId: params.actionId,
      owner: `approval-${randomUUID().slice(0, 8)}`,
      dispatcher: params.dispatcher ?? (await resolveDispatcher()),
    },
    { prisma, clock },
  );
}

export async function rejectAction(
  params: { actionId: string; by: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  await transitionAction(
    { actionId: params.actionId, from: 'PENDING_APPROVAL', to: 'REJECTED', by: params.by },
    { prisma, clock },
  );
}
