import { z } from 'zod';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import type { Clock } from '@/server/clock';
import { systemClock } from '@/server/clock';
import { badRequest, conflict, notFound } from '@/server/http/errors';
import { MAX_LINE_QUANTITY, MAX_ORDER_LINES, MAX_ORDER_TOTAL_MINOR, lineTotalMinor, sumMinor } from './money';

export const orderLineInputSchema = z.object({
  menuItemId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
});

export const placeOrderSchema = z.object({
  // Note: no totals, no prices. Anything the browser claims about money is ignored.
  lines: z.array(orderLineInputSchema).min(1).max(MAX_ORDER_LINES),
  idempotencyKey: z.string().min(8).max(64),
});

export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export interface PlacedOrder {
  id: string;
  totalMinor: number;
  status: string;
  /** True when this submit replayed an existing idempotency key. */
  replayed: boolean;
}

/**
 * Places an order. Prices and availability are read from the database at submit
 * time and snapshotted onto the lines; the client sends item ids and quantities
 * and nothing else.
 */
export async function placeOrder(
  params: { restaurantId: string; tableId: string; sessionId: string; guestId: string | null; input: PlaceOrderInput },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<PlacedOrder> {
  const { restaurantId, tableId, sessionId, guestId, input } = params;
  const now = clock.now();

  const existing = await prisma.order.findUnique({
    where: { sessionId_idempotencyKey: { sessionId, idempotencyKey: input.idempotencyKey } },
    select: { id: true, totalMinor: true, status: true },
  });
  if (existing) return { ...existing, replayed: true };

  // Collapse duplicate ids so a client cannot bypass the per-line quantity cap
  // by repeating the same item across lines.
  const quantities = new Map<string, number>();
  for (const line of input.lines) {
    quantities.set(line.menuItemId, (quantities.get(line.menuItemId) ?? 0) + line.quantity);
  }
  for (const [menuItemId, quantity] of quantities) {
    if (quantity > MAX_LINE_QUANTITY) {
      throw badRequest(`You can order at most ${MAX_LINE_QUANTITY} of any one item.`, { menuItemId });
    }
  }

  const items = await prisma.menuItem.findMany({
    where: { id: { in: [...quantities.keys()] }, restaurantId, available: true },
    select: { id: true, name: true, priceMinor: true },
  });
  if (items.length !== quantities.size) {
    throw badRequest('One of those items is no longer available. Please refresh the menu.');
  }

  const table = await prisma.restaurantTable.findFirst({
    where: { id: tableId, restaurantId },
    select: { id: true },
  });
  if (!table) throw notFound('That table was not found.');

  const lines = items.map((item) => {
    const quantity = quantities.get(item.id) ?? 0;
    return {
      menuItemId: item.id,
      titleSnapshot: item.name,
      priceMinorSnapshot: item.priceMinor,
      quantity,
      lineTotal: lineTotalMinor(item.priceMinor, quantity),
    };
  });

  const totalMinor = sumMinor(lines.map((line) => line.lineTotal));
  if (totalMinor > MAX_ORDER_TOTAL_MINOR) throw badRequest('That order is too large to submit here.');

  try {
    const order = await prisma.order.create({
      data: {
        restaurantId,
        tableId,
        sessionId,
        guestId,
        status: 'PLACED',
        totalMinor,
        idempotencyKey: input.idempotencyKey,
        createdAt: now,
        lines: {
          create: lines.map(({ menuItemId, titleSnapshot, priceMinorSnapshot, quantity }) => ({
            menuItemId,
            titleSnapshot,
            priceMinorSnapshot,
            quantity,
          })),
        },
      },
      select: { id: true, totalMinor: true, status: true },
    });
    return { ...order, replayed: false };
  } catch (error) {
    // Lost a concurrent race on the same idempotency key: return the winner.
    const winner = await prisma.order.findUnique({
      where: { sessionId_idempotencyKey: { sessionId, idempotencyKey: input.idempotencyKey } },
      select: { id: true, totalMinor: true, status: true },
    });
    if (winner) return { ...winner, replayed: true };
    throw error;
  }
}

export interface CompletedOrder {
  orderId: string;
  visitId: string | null;
  completedAt: Date;
  spendMinor: number;
}

/**
 * Staff marks an order complete. The conditional update is what makes this
 * idempotent under double-click or concurrent operators: only the transition
 * out of PLACED succeeds, and only that path creates the visit.
 *
 * An anonymous order completes normally but produces no Visit, so anonymous
 * spend never enters retention denominators.
 */
export async function completeOrder(
  params: { orderId: string; restaurantId: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<CompletedOrder> {
  const now = clock.now();

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: params.orderId, restaurantId: params.restaurantId },
      select: { id: true, guestId: true, status: true, totalMinor: true },
    });
    if (!order) throw notFound('That order was not found.');
    if (order.status === 'COMPLETED') throw conflict('That order is already completed.');
    if (order.status === 'CANCELLED') throw conflict('That order was cancelled.');

    const claimed = await tx.order.updateMany({
      where: { id: order.id, status: 'PLACED' },
      data: { status: 'COMPLETED', completedAt: now },
    });
    if (claimed.count !== 1) throw conflict('That order is already completed.');

    let visitId: string | null = null;
    if (order.guestId) {
      const visit = await tx.visit.create({
        data: {
          orderId: order.id,
          guestId: order.guestId,
          completedAt: now,
          spendMinor: order.totalMinor,
        },
        select: { id: true },
      });
      visitId = visit.id;
    }

    return { orderId: order.id, visitId, completedAt: now, spendMinor: order.totalMinor };
  });
}

export async function cancelOrder(
  params: { orderId: string; restaurantId: string },
  { prisma = db(), clock = systemClock }: { prisma?: PrismaClient; clock?: Clock } = {},
): Promise<void> {
  const claimed = await prisma.order.updateMany({
    where: { id: params.orderId, restaurantId: params.restaurantId, status: 'PLACED' },
    data: { status: 'CANCELLED', cancelledAt: clock.now() },
  });
  if (claimed.count !== 1) throw conflict('Only an order that is still open can be cancelled.');
}

export interface OrderQueueRow {
  id: string;
  status: string;
  totalMinor: number;
  createdAt: Date;
  completedAt: Date | null;
  tableLabel: string;
  guest: { id: string; name: string } | null;
  lines: Array<{ id: string; title: string; priceMinor: number; quantity: number }>;
  /** A reward already redeemed against this order; at most one by constraint. */
  redeemedRewardLast4: string | null;
}

/** The staff order queue: open orders first, then the most recently closed. */
export async function listOrderQueue(
  restaurantId: string,
  { prisma = db(), limit = 40 }: { prisma?: PrismaClient; limit?: number } = {},
): Promise<OrderQueueRow[]> {
  const rows = await prisma.order.findMany({
    where: { restaurantId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      status: true,
      totalMinor: true,
      createdAt: true,
      completedAt: true,
      table: { select: { label: true } },
      guest: { select: { id: true, name: true } },
      lines: { select: { id: true, titleSnapshot: true, priceMinorSnapshot: true, quantity: true } },
      redeemed: { select: { codeLast4: true } },
    },
  });

  return rows
    .map((row) => ({
      id: row.id,
      status: row.status,
      totalMinor: row.totalMinor,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
      tableLabel: row.table.label,
      guest: row.guest,
      lines: row.lines.map((line) => ({
        id: line.id,
        title: line.titleSnapshot,
        priceMinor: line.priceMinorSnapshot,
        quantity: line.quantity,
      })),
      redeemedRewardLast4: row.redeemed?.codeLast4 ?? null,
    }))
    .sort((a, b) => {
      const openA = a.status === 'PLACED' ? 0 : 1;
      const openB = b.status === 'PLACED' ? 0 : 1;
      if (openA !== openB) return openA - openB;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
}
