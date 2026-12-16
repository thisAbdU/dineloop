import { z } from 'zod';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { conflict, forbidden, notFound } from '@/server/http/errors';

/** A rating at or below this opens a service case and suppresses promotion. */
export const LOW_RATING_THRESHOLD = 2;
export const MAX_COMMENT_LENGTH = 1000;

export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(MAX_COMMENT_LENGTH).optional(),
});

export type FeedbackInput = z.infer<typeof feedbackSchema>;

export interface FeedbackResult {
  feedbackId: string;
  serviceCaseId: string | null;
}

/**
 * Accepts feedback for one completed order, once.
 *
 * Authorisation is by session ownership of the order, not by a guest id in the
 * request. A low rating opens a service case in the same transaction, which is
 * what later suppresses promotional contact for that guest.
 */
export async function submitFeedback(
  params: { orderId: string; sessionId: string; input: FeedbackInput },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<FeedbackResult> {
  const now = clock.now();

  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    select: { id: true, sessionId: true, guestId: true, status: true, feedback: { select: { id: true } } },
  });
  if (!order) throw notFound('That order was not found.');
  if (order.sessionId !== params.sessionId) throw forbidden('You can only leave feedback for your own order.');
  if (order.status !== 'COMPLETED') throw conflict('Feedback opens once your order has been completed.');
  if (order.feedback) throw conflict('Feedback has already been submitted for this order.');

  const comment = params.input.comment && params.input.comment.length > 0 ? params.input.comment : null;

  return prisma.$transaction(async (tx) => {
    const feedback = await tx.feedback.create({
      data: {
        orderId: order.id,
        guestId: order.guestId,
        rating: params.input.rating,
        comment,
        createdAt: now,
      },
      select: { id: true },
    });

    let serviceCaseId: string | null = null;
    if (params.input.rating <= LOW_RATING_THRESHOLD && order.guestId) {
      const serviceCase = await tx.serviceCase.create({
        data: {
          feedbackId: feedback.id,
          guestId: order.guestId,
          status: 'OPEN',
          // Summary records the rating only. The raw comment stays on the
          // feedback row and is shown to staff, never copied into model input.
          summary: `Rated ${params.input.rating}/5 after a completed visit.`,
          createdAt: now,
        },
        select: { id: true },
      });
      serviceCaseId = serviceCase.id;
    }

    return { feedbackId: feedback.id, serviceCaseId };
  });
}

export async function resolveServiceCase(
  params: { caseId: string; note: string; resolvedBy: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  const claimed = await prisma.serviceCase.updateMany({
    where: { id: params.caseId, status: 'OPEN' },
    data: {
      status: 'RESOLVED',
      resolvedAt: clock.now(),
      resolutionNote: `${params.note} — ${params.resolvedBy}`.slice(0, 500),
    },
  });
  if (claimed.count !== 1) throw conflict('That case is already resolved.');
}

export interface FeedbackQueueRow {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: Date;
  guest: { id: string; name: string } | null;
  orderId: string;
  tableLabel: string;
  orderTotalMinor: number;
  serviceCase: { id: string; status: string; summary: string; resolutionNote: string | null } | null;
}

/**
 * The feedback queue, unresolved issues first, then by recency.
 *
 * Ordering is done here rather than in SQL because "unresolved issue" spans two
 * tables; the queue is small enough that one read and a sort is the honest
 * cheapest thing.
 */
export async function listFeedbackQueue(
  restaurantId: string,
  { prisma = db(), limit = 50 }: { prisma?: PrismaClient; limit?: number } = {},
): Promise<FeedbackQueueRow[]> {
  const rows = await prisma.feedback.findMany({
    where: { order: { restaurantId } },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      rating: true,
      comment: true,
      createdAt: true,
      guest: { select: { id: true, name: true } },
      order: { select: { id: true, totalMinor: true, table: { select: { label: true } } } },
      serviceCase: { select: { id: true, status: true, summary: true, resolutionNote: true } },
    },
  });

  return rows
    .map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt,
      guest: row.guest,
      orderId: row.order.id,
      tableLabel: row.order.table.label,
      orderTotalMinor: row.order.totalMinor,
      serviceCase: row.serviceCase,
    }))
    .sort((a, b) => {
      const openA = a.serviceCase?.status === 'OPEN' ? 0 : 1;
      const openB = b.serviceCase?.status === 'OPEN' ? 0 : 1;
      if (openA !== openB) return openA - openB;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
}
