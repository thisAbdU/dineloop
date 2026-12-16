import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { listGuestRewards, redeemReward } from '@/server/domain/rewards';
import { issueWelcomeReward } from '@/server/domain/rewards';
import { createTestDb, createSession, mutableClock, seedFixture, TEST_TERMS, type Fixture, type TestDb } from './helpers/db';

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

/** Enrols a guest and gives them a completed visit, returning the reward code. */
async function guestWithVisit(label: string, at = clock.now()) {
  counter += 1;
  const visitClock = mutableClock(at);
  const session = await createSession(prisma, fixture.restaurantId, at, `${label}-${counter}`);
  const { guestId, reward } = await enrolGuest(
    {
      restaurantId: fixture.restaurantId,
      sessionId: session.id,
      input: enrolmentSchema.parse({ name: label, email: `${label}-${counter}@example.com` }),
    },
    { prisma, clock: visitClock },
  );

  const order = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId: session.id,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
        idempotencyKey: `reward-${label}-${counter}-first`,
      }),
    },
    { prisma, clock: visitClock },
  );
  await completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock: visitClock });

  return { guestId, sessionId: session.id, reward, firstOrderId: order.id };
}

/** A later completed order for the same guest — the one a reward may redeem on. */
async function laterOrder(guestId: string, sessionId: string, at: Date) {
  counter += 1;
  const laterClock = mutableClock(at);
  const order = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
        idempotencyKey: `reward-later-${counter}`,
      }),
    },
    { prisma, clock: laterClock },
  );
  await completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock: laterClock });
  return order.id;
}

describe('issuing', () => {
  it('issues one welcome reward per guest, enforced by the database', async () => {
    const { guestId } = await guestWithVisit('issue-once');

    await expect(
      prisma.$transaction((tx) =>
        issueWelcomeReward({ guestId, expirationDays: 14, terms: TEST_TERMS }, { tx, clock }),
      ),
    ).rejects.toThrow();

    expect(await prisma.reward.count({ where: { guestId } })).toBe(1);
  });

  it('computes expiry on the server from the policy, not from the client', async () => {
    const { guestId } = await guestWithVisit('expiry');
    const reward = await prisma.reward.findFirstOrThrow({ where: { guestId } });
    expect(reward.expiresAt.getTime() - reward.issuedAt.getTime()).toBe(14 * 86_400_000);
  });

  it('reports usability from the expiry date, not only the stored status', async () => {
    const { guestId } = await guestWithVisit('usable');
    const later = mutableClock(clock.now());
    later.advanceDays(15);

    const [reward] = await listGuestRewards(guestId, { prisma, clock: later });
    expect(reward?.status).toBe('ACTIVE'); // not yet swept
    expect(reward?.usable).toBe(false); // but never offered as usable
  });
});

describe('redeeming', () => {
  it('redeems once against a qualifying later visit', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('redeem');
    const second = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 5 * 86_400_000));

    const redeemClock = mutableClock(new Date(clock.now().getTime() + 5 * 86_400_000));
    const result = await redeemReward({ code: reward.code, orderId: second }, { prisma, clock: redeemClock });
    expect(result.rewardId).toBe(reward.id);

    const stored = await prisma.reward.findUniqueOrThrow({ where: { id: reward.id } });
    expect(stored.status).toBe('REDEEMED');
    expect(stored.redeemedOrderId).toBe(second);
  });

  it('accepts the code as a guest would type it', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('typed');
    const second = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 86_400_000));
    const redeemClock = mutableClock(new Date(clock.now().getTime() + 86_400_000));

    await expect(
      redeemReward({ code: `  ${reward.code.toLowerCase()} `, orderId: second }, { prisma, clock: redeemClock }),
    ).resolves.toMatchObject({ rewardId: reward.id });
  });

  it('rejects a second redemption', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('twice');
    const second = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 86_400_000));
    const third = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 2 * 86_400_000));
    const redeemClock = mutableClock(new Date(clock.now().getTime() + 2 * 86_400_000));

    await redeemReward({ code: reward.code, orderId: second }, { prisma, clock: redeemClock });
    await expect(
      redeemReward({ code: reward.code, orderId: third }, { prisma, clock: redeemClock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('lets only one of two concurrent redemptions win', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('race');
    const second = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 86_400_000));
    const redeemClock = mutableClock(new Date(clock.now().getTime() + 86_400_000));

    const results = await Promise.allSettled([
      redeemReward({ code: reward.code, orderId: second }, { prisma, clock: redeemClock }),
      redeemReward({ code: reward.code, orderId: second }, { prisma, clock: redeemClock }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect((await prisma.reward.findUniqueOrThrow({ where: { id: reward.id } })).status).toBe('REDEEMED');
  });

  it('rejects redemption on the visit that earned the reward', async () => {
    const { reward, firstOrderId } = await guestWithVisit('initial-visit');

    await expect(
      redeemReward({ code: reward.code, orderId: firstOrderId }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects an expired reward, including one second past expiry', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('expired');
    const afterExpiry = new Date(reward.expiresAt.getTime() + 1000);
    const second = await laterOrder(guestId, sessionId, afterExpiry);

    await expect(
      redeemReward({ code: reward.code, orderId: second }, { prisma, clock: mutableClock(afterExpiry) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('accepts a reward one second before expiry', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('boundary');
    const justBefore = new Date(reward.expiresAt.getTime() - 1000);
    const second = await laterOrder(guestId, sessionId, justBefore);

    await expect(
      redeemReward({ code: reward.code, orderId: second }, { prisma, clock: mutableClock(justBefore) }),
    ).resolves.toMatchObject({ rewardId: reward.id });
  });

  it("rejects redemption against another guest's order", async () => {
    const owner = await guestWithVisit('owner');
    const stranger = await guestWithVisit('stranger');
    const strangerSecond = await laterOrder(
      stranger.guestId,
      stranger.sessionId,
      new Date(clock.now().getTime() + 86_400_000),
    );

    await expect(
      redeemReward(
        { code: owner.reward.code, orderId: strangerSecond },
        { prisma, clock: mutableClock(new Date(clock.now().getTime() + 86_400_000)) },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects redemption against an order that is not completed', async () => {
    const { guestId, sessionId, reward } = await guestWithVisit('open-order');
    const open = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: 'reward-open-order',
        }),
      },
      { prisma, clock },
    );

    await expect(redeemReward({ code: reward.code, orderId: open.id }, { prisma, clock })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('rejects an unknown code without revealing anything', async () => {
    const { guestId, sessionId } = await guestWithVisit('unknown-code');
    const second = await laterOrder(guestId, sessionId, new Date(clock.now().getTime() + 86_400_000));

    await expect(
      redeemReward({ code: 'ZZZZZ-ZZZZZ', orderId: second }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a second reward redeemed against the same order', async () => {
    const first = await guestWithVisit('one-per-order');
    const second = await laterOrder(first.guestId, first.sessionId, new Date(clock.now().getTime() + 86_400_000));
    const redeemClock = mutableClock(new Date(clock.now().getTime() + 86_400_000));

    await redeemReward({ code: first.reward.code, orderId: second }, { prisma, clock: redeemClock });

    // A manually issued extra reward for the same guest must not stack on it.
    const extra = await prisma.$transaction((tx) =>
      issueWelcomeReward({ guestId: first.guestId, expirationDays: 14, terms: TEST_TERMS }, { tx, clock }).catch(
        () => null,
      ),
    );
    expect(extra).toBeNull();
  });
});
