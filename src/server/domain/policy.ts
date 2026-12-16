import { z } from 'zod';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { notFound } from '@/server/http/errors';

/**
 * Agent and reward policy.
 *
 * Ranges are enforced here, not in the form: a policy that allowed 500 promos
 * per run would be a way to turn the budget cap off. Every change writes a
 * PolicyAudit row in the same transaction, so "who widened the cooldown" is
 * always answerable.
 */

export const policyUpdateSchema = z.object({
  autoMode: z.boolean(),
  rewardExpirationDays: z.number().int().min(1).max(90),
  reminderWindowDays: z.number().int().min(1).max(30),
  cooldownDays: z.number().int().min(1).max(90),
  maxPromosPerGuest30Days: z.number().int().min(1).max(10),
  maxPromosPerRun: z.number().int().min(1).max(50),
  maxPromosPerDay: z.number().int().min(1).max(200),
  offerTerms: z.string().trim().min(10).max(300),
});

export type PolicyUpdate = z.infer<typeof policyUpdateSchema>;

const AUDITED_FIELDS = Object.keys(policyUpdateSchema.shape) as Array<keyof PolicyUpdate>;

export async function loadPolicy(restaurantId: string, { prisma = db() }: { prisma?: PrismaClient } = {}) {
  const policy = await prisma.policy.findUnique({ where: { restaurantId } });
  if (!policy) throw notFound('This venue has no policy configured.');
  return policy;
}

export interface PolicyChange {
  field: string;
  from: string;
  to: string;
}

/**
 * Applies a validated policy change and records exactly what moved. Returns the
 * changed fields so the UI can report the truth rather than "Saved".
 */
export async function updatePolicy(
  params: { restaurantId: string; input: PolicyUpdate; changedBy: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<PolicyChange[]> {
  return prisma.$transaction(async (tx) => {
    const policy = await tx.policy.findUnique({ where: { restaurantId: params.restaurantId } });
    if (!policy) throw notFound('This venue has no policy configured.');

    const changes: PolicyChange[] = [];
    for (const field of AUDITED_FIELDS) {
      const before = policy[field];
      const after = params.input[field];
      if (before !== after) changes.push({ field, from: String(before), to: String(after) });
    }

    if (changes.length === 0) return [];

    await tx.policy.update({ where: { id: policy.id }, data: { ...params.input } });
    await tx.policyAudit.create({
      data: {
        policyId: policy.id,
        changedBy: params.changedBy,
        changes: JSON.stringify(changes),
        createdAt: clock.now(),
      },
    });

    return changes;
  });
}

export async function listPolicyAudits(
  restaurantId: string,
  { prisma = db(), limit = 10 }: { prisma?: PrismaClient; limit?: number } = {},
) {
  const policy = await prisma.policy.findUnique({ where: { restaurantId }, select: { id: true } });
  if (!policy) return [];

  const rows = await prisma.policyAudit.findMany({
    where: { policyId: policy.id },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return rows.map((row) => ({
    id: row.id,
    changedBy: row.changedBy,
    createdAt: row.createdAt,
    changes: JSON.parse(row.changes) as PolicyChange[],
  }));
}
