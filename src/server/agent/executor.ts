import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { getConfig } from '@/server/config';
import { conflict, notFound } from '@/server/http/errors';
import type { AgentActionType, ReasonCode } from '@/server/domain/enums';
import { createUnsubscribeToken } from '@/server/domain/consent';
import { buildCandidateSnapshot, type EligibilityPolicy } from './candidates';
import { renderReminder, type Decision } from './decision';
import { claimActionForDispatch, settleAction, transitionAction } from './outbox';

/**
 * The executor owns every trusted parameter.
 *
 * Recipient, offer wording, reward id and unsubscribe link are read from the
 * database at dispatch time. The model contributes a subject and a body and
 * nothing else — it cannot name a recipient, an amount or a link.
 */

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export type DispatchOutcome =
  | { status: 'ACCEPTED'; providerId?: string; providerCampaignId?: string }
  | { status: 'SIMULATED' }
  | { status: 'FAILED'; code: string; message: string }
  | { status: 'UNKNOWN'; code: string; message: string };

export interface DispatchHooks {
  /**
   * Called with the provider's id for this attempt *before* anything is sent.
   *
   * This is what makes an ambiguous result reconcilable: if the send then
   * times out, an operator still has the id to go and look up.
   */
  onProviderId?: (id: string) => Promise<void>;
}

export interface Dispatcher {
  readonly label: string;
  /** True only for an adapter that can actually reach a provider. */
  readonly live: boolean;
  send(
    message: { to: string; subject: string; body: string },
    hooks?: DispatchHooks,
  ): Promise<DispatchOutcome>;
}

/**
 * Demo dispatcher. Returns SIMULATED, which the lifecycle treats as terminal
 * and which must never be counted as provider acceptance.
 */
export const fixtureDispatcher: Dispatcher = {
  label: 'Fixture (nothing sent)',
  live: false,
  async send() {
    return { status: 'SIMULATED' };
  },
};

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(1, local.length - head.length))}@${domain}`;
}

/** Semantic, not run-scoped: a rerun cannot create a second action for one event. */
export function dedupeKeyFor(params: {
  type: AgentActionType;
  guestId: string;
  rewardId?: string | null;
  serviceCaseId?: string | null;
}): string {
  const subject = params.type === 'REMIND_REWARD' ? params.rewardId : params.serviceCaseId;
  return `${params.type}:${params.guestId}:${subject ?? 'none'}`;
}

export interface RecordedAction {
  id: string;
  status: string;
  /** False when an identical action already existed, so a rerun is a no-op. */
  created: boolean;
}

/**
 * Writes one action to the outbox.
 *
 * `autoMode` decides the starting state: PENDING_APPROVAL when a person must
 * look at it, READY when policy already permits dispatch. A recovery review is
 * always PENDING_APPROVAL — it is a task for staff and is never dispatched.
 */
export async function recordAction(
  params: {
    guestId: string;
    runId: string;
    type: AgentActionType;
    rewardId: string | null;
    serviceCaseId: string | null;
    decision: Decision;
    restaurantName: string;
    offerTerms: string;
    autoMode: boolean;
  },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<RecordedAction> {
  const now = clock.now();
  const dedupeKey = dedupeKeyFor(params);

  const existing = await prisma.agentAction.findUnique({
    where: { dedupeKey },
    select: { id: true, status: true },
  });
  if (existing) return { ...existing, created: false };

  let previewSubject: string | null = null;
  let previewBody: string | null = null;
  let recipientMasked: string | null = null;

  if (params.type === 'REMIND_REWARD') {
    const guest = await prisma.guest.findUnique({
      where: { id: params.guestId },
      select: { name: true, normalizedEmail: true, rewards: { where: { id: params.rewardId ?? '' }, select: { expiresAt: true } } },
    });
    if (!guest) throw notFound('Guest not found.');

    const expiresAt = guest.rewards[0]?.expiresAt ?? now;
    const rendered = renderReminder({
      decision: params.decision,
      guestName: guest.name,
      restaurantName: params.restaurantName,
      offerTerms: params.offerTerms,
      expiresOn: DATE.format(expiresAt),
      unsubscribeUrl: new URL(
        `/unsubscribe/${encodeURIComponent(createUnsubscribeToken(params.guestId))}`,
        getConfig().APP_BASE_URL,
      ).toString(),
    });

    previewSubject = rendered.subject;
    previewBody = rendered.body;
    recipientMasked = maskEmail(guest.normalizedEmail);
  }

  // Recovery reviews never dispatch, so they never start READY.
  const status =
    params.type === 'REMIND_REWARD' && params.autoMode ? 'READY' : 'PENDING_APPROVAL';

  try {
    const created = await prisma.agentAction.create({
      data: {
        guestId: params.guestId,
        runId: params.runId,
        rewardId: params.rewardId,
        serviceCaseId: params.serviceCaseId,
        type: params.type,
        dedupeKey,
        status,
        previewSubject,
        previewBody,
        recipientMasked,
        createdAt: now,
      },
      select: { id: true, status: true },
    });
    return { ...created, created: true };
  } catch {
    // Lost a race on the unique dedupe key: the winner is the action.
    const winner = await prisma.agentAction.findUnique({
      where: { dedupeKey },
      select: { id: true, status: true },
    });
    if (winner) return { ...winner, created: false };
    throw conflict('Could not record that follow-up.');
  }
}

export interface DispatchResult {
  status: string;
  reasons: ReasonCode[];
  message?: string;
}

/**
 * Dispatches one READY action.
 *
 * Policy is re-read here, immediately before sending, against committed state.
 * Consent revoked between proposal and dispatch blocks the send; so does a case
 * opened in the meantime. An ambiguous provider result becomes UNKNOWN and is
 * never retried automatically.
 */
export async function dispatchAction(
  params: { actionId: string; owner: string; dispatcher?: Dispatcher },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<DispatchResult> {
  const dispatcher = params.dispatcher ?? fixtureDispatcher;

  const action = await prisma.agentAction.findUnique({
    where: { id: params.actionId },
    select: {
      id: true,
      guestId: true,
      type: true,
      status: true,
      rewardId: true,
      previewSubject: true,
      previewBody: true,
      guest: {
        select: {
          normalizedEmail: true,
          restaurant: { select: { id: true, policy: { select: { reminderWindowDays: true, cooldownDays: true, maxPromosPerGuest30Days: true } } } },
        },
      },
    },
  });
  if (!action) throw notFound('That follow-up was not found.');
  if (action.status !== 'READY') throw conflict('Only an approved follow-up can be dispatched.');

  const policy: EligibilityPolicy = action.guest.restaurant.policy ?? {
    reminderWindowDays: 3,
    cooldownDays: 7,
    maxPromosPerGuest30Days: 2,
  };

  // Re-read eligibility from committed state. The proposal is not evidence.
  const candidate = await buildCandidateSnapshot(action.guestId, policy, { prisma, clock });
  const blockingReasons = (candidate?.reasonCodes ?? ['NO_ELIGIBLE_ACTION']).filter((reason) =>
    (['NO_CONSENT', 'ACTIVE_CASE', 'REWARD_NOT_ACTIVE', 'NO_VERIFIED_RECIPIENT'] as ReasonCode[]).includes(
      reason,
    ),
  );

  if (blockingReasons.length > 0) {
    await transitionAction({ actionId: action.id, from: 'READY', to: 'BLOCKED' }, { prisma, clock });
    await prisma.agentAction.update({
      where: { id: action.id },
      data: { failureCode: 'POLICY_BLOCKED', failureMessage: blockingReasons.join(', ') },
    });
    return { status: 'BLOCKED', reasons: blockingReasons };
  }

  if (!(await claimActionForDispatch({ actionId: action.id, owner: params.owner }, { prisma, clock }))) {
    throw conflict('That follow-up is already being sent.');
  }

  const outcome = await dispatcher.send(
    {
      to: action.guest.normalizedEmail,
      subject: action.previewSubject ?? '',
      body: action.previewBody ?? '',
    },
    {
      // Recorded while the action is still SENDING, so an id exists even if
      // the attempt never resolves.
      onProviderId: async (id) => {
        await prisma.agentAction.updateMany({
          where: { id: action.id },
          data: { providerId: id, providerCampaignId: id },
        });
      },
    },
  );

  if (outcome.status === 'SIMULATED') {
    // Not a provider result. Settled directly so it can never be read as one.
    await prisma.agentAction.updateMany({
      where: { id: action.id, status: 'SENDING' },
      data: { status: 'SIMULATED', dispatchedAt: clock.now() },
    });
    return { status: 'SIMULATED', reasons: [], message: dispatcher.label };
  }

  if (outcome.status === 'ACCEPTED') {
    await settleAction(
      {
        actionId: action.id,
        status: 'ACCEPTED',
        providerId: outcome.providerId,
        providerCampaignId: outcome.providerCampaignId,
      },
      { prisma, clock },
    );
    return { status: 'ACCEPTED', reasons: [] };
  }

  await settleAction(
    {
      actionId: action.id,
      status: outcome.status,
      failureCode: outcome.code,
      failureMessage: outcome.message,
    },
    { prisma, clock },
  );
  return { status: outcome.status, reasons: [], message: outcome.message };
}
