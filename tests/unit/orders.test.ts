import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { cancelOrder, completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { createTestDb, createSession, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-12-14T09:00:00Z');

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

const key = (label: string) => `idem-${label}-0000`;

describe('order input validation', () => {
  it('rejects zero, negative, fractional and excessive quantities', () => {
    for (const quantity of [0, -1, 1.5, 11]) {
      const parsed = placeOrderSchema.safeParse({
        lines: [{ menuItemId: 'x', quantity }],
        idempotencyKey: key('v'),
      });
      expect(parsed.success, `quantity ${quantity} should be rejected`).toBe(false);
    }
  });

  it('rejects an empty cart and an oversized one', () => {
    expect(placeOrderSchema.safeParse({ lines: [], idempotencyKey: key('v') }).success).toBe(false);
    expect(
      placeOrderSchema.safeParse({
        lines: Array.from({ length: 21 }, () => ({ menuItemId: 'x', quantity: 1 })),
        idempotencyKey: key('v'),
      }).success,
    ).toBe(false);
  });

  it('has no field through which a client could send a price or total', () => {
    const parsed = placeOrderSchema.parse({
      lines: [{ menuItemId: 'x', quantity: 1, priceMinor: 1, totalMinor: 1 }],
      idempotencyKey: key('v'),
      totalMinor: 1,
    });
    expect(parsed).not.toHaveProperty('totalMinor');
    expect(parsed.lines[0]).not.toHaveProperty('priceMinor');
  });
});

describe('placing an order', () => {
  it('computes the total from the database, ignoring anything the client claims', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());

    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId: null,
        input: placeOrderSchema.parse({
          lines: [
            { menuItemId: fixture.itemIds.main, quantity: 2, priceMinor: 1 },
            { menuItemId: fixture.itemIds.side, quantity: 1, priceMinor: 1 },
          ],
          idempotencyKey: key('total'),
          totalMinor: 1,
        }),
      },
      { prisma, clock },
    );

    expect(order.totalMinor).toBe(1680 * 2 + 520);

    const lines = await prisma.orderLine.findMany({ where: { orderId: order.id } });
    expect(lines.map((line) => line.priceMinorSnapshot).sort((a, b) => a - b)).toEqual([520, 1680]);
  });

  it('snapshots the price so a later menu change does not rewrite history', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId: null,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: key('snapshot'),
        }),
      },
      { prisma, clock },
    );

    await prisma.menuItem.update({ where: { id: fixture.itemIds.main }, data: { priceMinor: 9999 } });

    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { lines: true },
    });
    expect(stored.totalMinor).toBe(1680);
    expect(stored.lines[0]?.priceMinorSnapshot).toBe(1680);

    await prisma.menuItem.update({ where: { id: fixture.itemIds.main }, data: { priceMinor: 1680 } });
  });

  it('refuses an unavailable item and an item from another venue', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());

    await expect(
      placeOrder(
        {
          restaurantId: fixture.restaurantId,
          tableId: fixture.tableId,
          sessionId: session.id,
          guestId: null,
          input: placeOrderSchema.parse({
            lines: [{ menuItemId: fixture.itemIds.unavailable, quantity: 1 }],
            idempotencyKey: key('unavailable'),
          }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const otherVenue = await seedFixture(prisma, clock.now());
    await expect(
      placeOrder(
        {
          restaurantId: fixture.restaurantId,
          tableId: fixture.tableId,
          sessionId: session.id,
          guestId: null,
          input: placeOrderSchema.parse({
            lines: [{ menuItemId: otherVenue.itemIds.main, quantity: 1 }],
            idempotencyKey: key('cross-venue'),
          }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('caps total quantity even when the same item is split across lines', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());

    await expect(
      placeOrder(
        {
          restaurantId: fixture.restaurantId,
          tableId: fixture.tableId,
          sessionId: session.id,
          guestId: null,
          input: placeOrderSchema.parse({
            lines: [
              { menuItemId: fixture.itemIds.main, quantity: 6 },
              { menuItemId: fixture.itemIds.main, quantity: 6 },
            ],
            idempotencyKey: key('split'),
          }),
        },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('returns the first order when the same idempotency key is replayed', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const input = placeOrderSchema.parse({
      lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
      idempotencyKey: key('replay'),
    });
    const base = {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId: session.id,
      guestId: null,
      input,
    };

    const first = await placeOrder(base, { prisma, clock });
    const second = await placeOrder(base, { prisma, clock });

    expect(second.id).toBe(first.id);
    expect(second.replayed).toBe(true);
    expect(await prisma.order.count({ where: { sessionId: session.id } })).toBe(1);
  });

  it('keeps one winner when the same key is submitted concurrently', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const base = {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId: session.id,
      guestId: null,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.side, quantity: 1 }],
        idempotencyKey: key('concurrent'),
      }),
    };

    const results = await Promise.all([
      placeOrder(base, { prisma, clock }),
      placeOrder(base, { prisma, clock }),
      placeOrder(base, { prisma, clock }),
    ]);

    expect(new Set(results.map((order) => order.id)).size).toBe(1);
    expect(await prisma.order.count({ where: { sessionId: session.id } })).toBe(1);
  });

  it('lets a different session reuse the same idempotency key', async () => {
    const a = await createSession(prisma, fixture.restaurantId, clock.now());
    const b = await createSession(prisma, fixture.restaurantId, clock.now());
    const input = placeOrderSchema.parse({
      lines: [{ menuItemId: fixture.itemIds.side, quantity: 1 }],
      idempotencyKey: key('shared'),
    });

    const first = await placeOrder(
      { restaurantId: fixture.restaurantId, tableId: fixture.tableId, sessionId: a.id, guestId: null, input },
      { prisma, clock },
    );
    const second = await placeOrder(
      { restaurantId: fixture.restaurantId, tableId: fixture.tableId, sessionId: b.id, guestId: null, input },
      { prisma, clock },
    );

    expect(second.id).not.toBe(first.id);
  });
});

describe('completing an order', () => {
  async function enrolledSession(label: string) {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), label);
    const { guestId } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: label, email: `${label}@example.com` }),
      },
      { prisma, clock },
    );
    return { sessionId: session.id, guestId };
  }

  it('creates exactly one visit for an identified guest', async () => {
    const { sessionId, guestId } = await enrolledSession('complete-once');
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: key('complete'),
        }),
      },
      { prisma, clock },
    );

    const completed = await completeOrder(
      { orderId: order.id, restaurantId: fixture.restaurantId },
      { prisma, clock },
    );

    expect(completed.visitId).not.toBeNull();
    expect(completed.spendMinor).toBe(1680);
    expect(await prisma.visit.count({ where: { guestId } })).toBe(1);
  });

  it('rejects a second completion and does not create a second visit', async () => {
    const { sessionId, guestId } = await enrolledSession('complete-twice');
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: key('complete-2'),
        }),
      },
      { prisma, clock },
    );

    await completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock });
    await expect(
      completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(await prisma.visit.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('produces one visit when two operators complete the same order at once', async () => {
    const { sessionId, guestId } = await enrolledSession('complete-race');
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: key('complete-race'),
        }),
      },
      { prisma, clock },
    );

    const results = await Promise.allSettled([
      completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock }),
      completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.visit.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('records no visit for an anonymous order', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId: null,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.side, quantity: 1 }],
          idempotencyKey: key('anon'),
        }),
      },
      { prisma, clock },
    );

    const completed = await completeOrder(
      { orderId: order.id, restaurantId: fixture.restaurantId },
      { prisma, clock },
    );

    expect(completed.visitId).toBeNull();
    expect(await prisma.visit.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('refuses to complete an order belonging to another venue', async () => {
    const otherVenue = await seedFixture(prisma, clock.now());
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId: null,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.side, quantity: 1 }],
          idempotencyKey: key('venue-scope'),
        }),
      },
      { prisma, clock },
    );

    await expect(
      completeOrder({ orderId: order.id, restaurantId: otherVenue.restaurantId }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses to complete a cancelled order', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now());
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId: null,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.side, quantity: 1 }],
          idempotencyKey: key('cancelled'),
        }),
      },
      { prisma, clock },
    );

    await cancelOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock });
    await expect(
      completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
