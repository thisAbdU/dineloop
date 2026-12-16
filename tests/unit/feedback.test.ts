import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { feedbackSchema, resolveServiceCase, submitFeedback } from '@/server/domain/feedback';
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

let counter = 0;

async function completedOrder(label: string, { identified = true } = {}) {
  counter += 1;
  const session = await createSession(prisma, fixture.restaurantId, clock.now(), `${label}-${counter}`);
  let guestId: string | null = null;

  if (identified) {
    const result = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: label, email: `${label}-${counter}@example.com` }),
      },
      { prisma, clock },
    );
    guestId = result.guestId;
  }

  const order = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId: session.id,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
        idempotencyKey: `feedback-${label}-${counter}`,
      }),
    },
    { prisma, clock },
  );

  return { orderId: order.id, sessionId: session.id, guestId };
}

describe('feedback validation', () => {
  it('accepts ratings 1 to 5 and rejects anything else', () => {
    for (const rating of [1, 2, 3, 4, 5]) {
      expect(feedbackSchema.safeParse({ rating }).success).toBe(true);
    }
    for (const rating of [0, 6, -1, 2.5]) {
      expect(feedbackSchema.safeParse({ rating }).success).toBe(false);
    }
  });

  it('bounds the comment length', () => {
    expect(feedbackSchema.safeParse({ rating: 5, comment: 'x'.repeat(1000) }).success).toBe(true);
    expect(feedbackSchema.safeParse({ rating: 5, comment: 'x'.repeat(1001) }).success).toBe(false);
  });
});

describe('submitting feedback', () => {
  it('accepts one rating for a completed order', async () => {
    const { orderId, sessionId } = await completedOrder('happy');
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    const result = await submitFeedback(
      { orderId, sessionId, input: feedbackSchema.parse({ rating: 5, comment: 'Lovely evening.' }) },
      { prisma, clock },
    );

    expect(result.serviceCaseId).toBeNull();
    expect(await prisma.feedback.count({ where: { orderId } })).toBe(1);
  });

  it('refuses feedback before the order is completed', async () => {
    const { orderId, sessionId } = await completedOrder('too-early');

    await expect(
      submitFeedback({ orderId, sessionId, input: feedbackSchema.parse({ rating: 5 }) }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuses a second submission for the same order', async () => {
    const { orderId, sessionId } = await completedOrder('twice');
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    await submitFeedback({ orderId, sessionId, input: feedbackSchema.parse({ rating: 4 }) }, { prisma, clock });
    await expect(
      submitFeedback({ orderId, sessionId, input: feedbackSchema.parse({ rating: 1 }) }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(await prisma.feedback.count({ where: { orderId } })).toBe(1);
  });

  it("refuses feedback on another session's order", async () => {
    const mine = await completedOrder('mine');
    const stranger = await completedOrder('stranger');
    await completeOrder({ orderId: mine.orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    await expect(
      submitFeedback(
        { orderId: mine.orderId, sessionId: stranger.sessionId, input: feedbackSchema.parse({ rating: 1 }) },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(await prisma.feedback.count({ where: { orderId: mine.orderId } })).toBe(0);
  });

  it('opens a service case for a low rating, in the same transaction', async () => {
    const { orderId, sessionId, guestId } = await completedOrder('unhappy');
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    const result = await submitFeedback(
      {
        orderId,
        sessionId,
        input: feedbackSchema.parse({ rating: 2, comment: 'Waited forty minutes and the fish was cold.' }),
      },
      { prisma, clock },
    );

    expect(result.serviceCaseId).not.toBeNull();
    const openCase = await prisma.serviceCase.findUniqueOrThrow({ where: { id: result.serviceCaseId! } });
    expect(openCase.status).toBe('OPEN');
    expect(openCase.guestId).toBe(guestId);
    // The case summary carries the rating, not the raw complaint text.
    expect(openCase.summary).not.toContain('cold');
  });

  it('does not open a case for a middling rating', async () => {
    const { orderId, sessionId } = await completedOrder('middling');
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    const result = await submitFeedback(
      { orderId, sessionId, input: feedbackSchema.parse({ rating: 3 }) },
      { prisma, clock },
    );
    expect(result.serviceCaseId).toBeNull();
  });

  it('accepts anonymous feedback without opening a case it cannot route', async () => {
    const { orderId, sessionId } = await completedOrder('anon', { identified: false });
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });

    const result = await submitFeedback(
      { orderId, sessionId, input: feedbackSchema.parse({ rating: 1 }) },
      { prisma, clock },
    );

    expect(result.serviceCaseId).toBeNull();
    expect((await prisma.feedback.findUniqueOrThrow({ where: { orderId } })).guestId).toBeNull();
  });
});

describe('resolving a case', () => {
  it('closes an open case once and refuses a second close', async () => {
    const { orderId, sessionId } = await completedOrder('resolve');
    await completeOrder({ orderId, restaurantId: fixture.restaurantId }, { prisma, clock });
    const { serviceCaseId } = await submitFeedback(
      { orderId, sessionId, input: feedbackSchema.parse({ rating: 1 }) },
      { prisma, clock },
    );

    await resolveServiceCase(
      { caseId: serviceCaseId!, note: 'Called the guest and offered a table next week.', resolvedBy: 'manager' },
      { prisma, clock },
    );

    const closed = await prisma.serviceCase.findUniqueOrThrow({ where: { id: serviceCaseId! } });
    expect(closed.status).toBe('RESOLVED');
    expect(closed.resolutionNote).toContain('manager');

    await expect(
      resolveServiceCase(
        { caseId: serviceCaseId!, note: 'again', resolvedBy: 'manager' },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
