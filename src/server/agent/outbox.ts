import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { conflict } from '@/server/http/errors';
import type { ActionStatus } from '@/server/domain/enums';

/**
 * Durable outbox primitives. The decision engine (phase 04) and the provider
 * adapters (phase 05) build on these; the transitions themselves live here so
 * there is exactly one place that moves an action's status.
 *
 * Lifecycle:
 *   PENDING_APPROVAL → READY → SENDING → ACCEPTED | FAILED | UNKNOWN
 *   PENDING_APPROVAL → REJECTED
 *   any → BLOCKED (policy refused at dispatch time)
 *   READY → SIMULATED (demo mode: nothing left the building)
 */

const ALLOWED_TRANSITIONS: Record<ActionStatus, readonly ActionStatus[]> = {
  PENDING_APPROVAL: ['READY', 'REJECTED', 'BLOCKED'],
  READY: ['SENDING', 'SIMULATED', 'BLOCKED'],
  SENDING: ['ACCEPTED', 'FAILED', 'UNKNOWN'],
  ACCEPTED: [],
  FAILED: [],
  // Terminal by design: an ambiguous send is reconciled by an operator, never
  // by an automatic retry that might send a second message.
  UNKNOWN: [],
  BLOCKED: [],
  SIMULATED: [],
  REJECTED: [],
};

export function canTransition(from: ActionStatus, to: ActionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Claims an action for dispatch. The conditional update is the lock: two
 * workers racing on the same action produce exactly one claim.
 */
export async function claimActionForDispatch(
  params: { actionId: string; owner: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<boolean> {
  const claimed = await prisma.agentAction.updateMany({
    where: { id: params.actionId, status: 'READY' },
    data: { status: 'SENDING', claimedBy: params.owner, claimedAt: clock.now() },
  });
  return claimed.count === 1;
}

/** Records the outcome of a dispatch attempt. Only SENDING may be settled. */
export async function settleAction(
  params: {
    actionId: string;
    status: Extract<ActionStatus, 'ACCEPTED' | 'FAILED' | 'UNKNOWN'>;
    providerId?: string;
    providerCampaignId?: string;
    failureCode?: string;
    failureMessage?: string;
  },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  const settled = await prisma.agentAction.updateMany({
    where: { id: params.actionId, status: 'SENDING' },
    data: {
      status: params.status,
      dispatchedAt: clock.now(),
      providerId: params.providerId ?? null,
      providerCampaignId: params.providerCampaignId ?? null,
      failureCode: params.failureCode ?? null,
      failureMessage: params.failureMessage ?? null,
    },
  });
  if (settled.count !== 1) throw conflict('That action is no longer awaiting a provider result.');
}

export async function transitionAction(
  params: { actionId: string; from: ActionStatus; to: ActionStatus; by?: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  if (!canTransition(params.from, params.to)) {
    throw conflict(`An action cannot move from ${params.from} to ${params.to}.`);
  }

  const now = clock.now();
  const extra =
    params.to === 'READY'
      ? { approvedBy: params.by ?? null, approvedAt: now }
      : params.to === 'REJECTED'
        ? { rejectedBy: params.by ?? null, rejectedAt: now }
        : {};

  const moved = await prisma.agentAction.updateMany({
    where: { id: params.actionId, status: params.from },
    data: { status: params.to, ...extra },
  });
  if (moved.count !== 1) throw conflict('That action has already been handled.');
}

/**
 * Cooperative lease so a scheduled worker and a manual run cannot evaluate at
 * the same time. Expiry means a crashed holder never blocks the next run.
 */
export async function acquireLease(
  params: { key: string; owner: string; ttlMs: number },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<boolean> {
  const now = clock.now();
  const expiresAt = new Date(now.getTime() + params.ttlMs);

  const existing = await prisma.jobLease.findUnique({ where: { key: params.key } });
  if (!existing) {
    try {
      await prisma.jobLease.create({ data: { key: params.key, owner: params.owner, expiresAt } });
      return true;
    } catch {
      return false; // Lost the create race.
    }
  }

  if (existing.expiresAt > now) return false;

  const taken = await prisma.jobLease.updateMany({
    where: { key: params.key, expiresAt: existing.expiresAt },
    data: { owner: params.owner, expiresAt },
  });
  return taken.count === 1;
}

export async function releaseLease(
  params: { key: string; owner: string },
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<void> {
  await prisma.jobLease.deleteMany({ where: { key: params.key, owner: params.owner } });
}
