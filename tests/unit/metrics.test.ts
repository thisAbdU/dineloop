import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { loadNeedsAttention, loadOverviewMetrics, loadRecentActivity } from '@/server/domain/metrics';
import { submitFeedback, feedbackSchema } from '@/server/domain/feedback';
import { createSession, createTestDb, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;

/** Fixed point in time so "today" is unambiguous in every assertion below. */
const clock = mutableClock('2026-06-15T12:00:00Z');
const TZ = 'Africa/Addis_Ababa';

const MAIN_PRICE = 1680;

let counter = 0;

async function guest(name: string) {
  counter += 1;
  const session = await createSession(prisma, fixture.restaurantId, clock.now(), `metrics-${counter}`);
  const { guestId } = await enrolGuest(
    {
      restaurantId: fixture.restaurantId,
      sessionId: session.id,
      input: enrolmentSchema.parse({ name, email: `metrics-${counter}@example.com` }),
    },
    { prisma, clock },
  );
  return { guestId, sessionId: session.id };
}

/** Places and optionally completes an order of one main. */
async function order(
  sessionId: string,
  guestId: string | null,
  { complete = true, quantity = 1 }: { complete?: boolean; quantity?: number } = {},
) {
  counter += 1;
  const placed = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity }],
        idempotencyKey: `metrics-order-${counter}`,
      }),
    },
    { prisma, clock },
  );
  if (complete) {
    await completeOrder({ orderId: placed.id, restaurantId: fixture.restaurantId }, { prisma, clock });
  }
  return placed;
}

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('overview metrics', () => {
  it('reports real zeros before anything has happened', async () => {
    const metrics = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });

    expect(metrics.today.completedOrders).toBe(0);
    expect(metrics.today.completedSalesMinor).toBe(0);
    expect(metrics.today.visits).toBe(0);
    // A share of no guests is not 0% — it is "no data".
    expect(metrics.window.repeatShare).toBeNull();
    expect(metrics.window.guestsWithVisits).toBe(0);
  });

  it('sums completed sales from committed orders only', async () => {
    const mary = await guest('Mary');
    await order(mary.sessionId, mary.guestId, { quantity: 2 });
    await order(mary.sessionId, mary.guestId, { complete: false });

    const metrics = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });

    // One completed order of two mains; the open one contributes nothing.
    expect(metrics.today.completedOrders).toBe(1);
    expect(metrics.today.completedSalesMinor).toBe(MAIN_PRICE * 2);
    expect(metrics.today.openOrders).toBe(1);
    expect(metrics.today.visits).toBe(1);
  });

  it('excludes an anonymous order from visits but not from sales', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'metrics-anon');
    await order(session.id, null);

    const metrics = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });

    expect(metrics.today.completedOrders).toBe(2);
    expect(metrics.today.completedSalesMinor).toBe(MAIN_PRICE * 2 + MAIN_PRICE);
    // Anonymous spend is real money but never enters a retention denominator.
    expect(metrics.today.visits).toBe(1);
  });

  it('counts a repeat guest only on a genuinely separate visit', async () => {
    const noah = await guest('Noah');
    await order(noah.sessionId, noah.guestId);

    let metrics = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });
    // Mary and Noah have one visit each: nobody has repeated.
    expect(metrics.window.guestsWithVisits).toBe(2);
    expect(metrics.window.repeatGuests).toBe(0);
    expect(metrics.window.repeatShare).toBe(0);

    await order(noah.sessionId, noah.guestId);

    metrics = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });
    expect(metrics.window.guestsWithVisits).toBe(2);
    expect(metrics.window.repeatGuests).toBe(1);
    expect(metrics.window.repeatShare).toBe(0.5);
  });

  it('drops a visit out of the window once it is old enough', async () => {
    const before = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });
    expect(before.window.guestsWithVisits).toBe(2);

    clock.advanceDays(31);
    const after = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });

    expect(after.window.guestsWithVisits).toBe(0);
    expect(after.window.repeatShare).toBeNull();
    // And "today" has moved on too.
    expect(after.today.completedOrders).toBe(0);
    expect(after.businessDate).not.toBe(before.businessDate);

    clock.advanceDays(-31);
  });

  it('never counts another venue', async () => {
    const before = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });
    const other = await seedFixture(prisma, clock.now());
    const session = await createSession(prisma, other.restaurantId, clock.now(), 'metrics-other');
    const { guestId } = await enrolGuest(
      {
        restaurantId: other.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Elsewhere', email: 'elsewhere@example.com' }),
      },
      { prisma, clock },
    );
    const placed = await placeOrder(
      {
        restaurantId: other.restaurantId,
        tableId: other.tableId,
        sessionId: session.id,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: other.itemIds.main, quantity: 5 }],
          idempotencyKey: 'metrics-other-order',
        }),
      },
      { prisma, clock },
    );
    await completeOrder({ orderId: placed.id, restaurantId: other.restaurantId }, { prisma, clock });

    const after = await loadOverviewMetrics(fixture.restaurantId, TZ, { prisma, clock });
    const theirs = await loadOverviewMetrics(other.restaurantId, TZ, { prisma, clock });

    // Asserted as a delta rather than a running total, so this does not break
    // every time a test above adds another order.
    expect(after.today.completedSalesMinor).toBe(before.today.completedSalesMinor);
    expect(after.today.completedOrders).toBe(before.today.completedOrders);
    expect(after.window.guestsWithVisits).toBe(before.window.guestsWithVisits);

    expect(theirs.today.completedSalesMinor).toBe(MAIN_PRICE * 5);
    expect(theirs.window.guestsWithVisits).toBe(1);
  });
});

describe('needs attention', () => {
  it('lists an open order and an open complaint, oldest first', async () => {
    const lina = await guest('Lina');
    const completed = await order(lina.sessionId, lina.guestId);
    await submitFeedback(
      {
        orderId: completed.id,
        sessionId: lina.sessionId,
        input: feedbackSchema.parse({ rating: 1, comment: 'Cold food.' }),
      },
      { prisma, clock },
    );

    const items = await loadNeedsAttention(fixture.restaurantId, { prisma });

    expect(items.some((item) => item.kind === 'OPEN_CASE')).toBe(true);
    expect(items.some((item) => item.kind === 'OPEN_ORDER')).toBe(true);

    const times = items.map((item) => item.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('does not list a venue\'s work on another venue\'s queue', async () => {
    const items = await loadNeedsAttention(fixture.restaurantId, { prisma });
    const other = await seedFixture(prisma, clock.now());
    const theirs = await loadNeedsAttention(other.restaurantId, { prisma });

    expect(items.length).toBeGreaterThan(0);
    expect(theirs).toEqual([]);
  });
});

describe('recent activity', () => {
  it('interleaves visits, feedback and redemptions newest first', async () => {
    const items = await loadRecentActivity(fixture.restaurantId, { prisma });

    expect(items.length).toBeGreaterThan(0);
    const times = items.map((item) => item.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    // The row carries a key and its parameters, not a sentence: the page is
    // what words it, in whichever language the operator is reading.
    expect(
      items.some(
        (item) => typeof item.description === 'object' && item.description.key === 'staff.activity.FEEDBACK',
      ),
    ).toBe(true);
  });

  it('shows an anonymous visitor without inventing a name', async () => {
    const items = await loadRecentActivity(fixture.restaurantId, { prisma, limit: 50 });
    const anonymous = items.filter((item) => item.guestId === null);

    for (const item of anonymous) expect(item.guestName).toBeNull();
  });
});
