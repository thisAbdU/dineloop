import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { feedbackSchema, submitFeedback } from '@/server/domain/feedback';
import { setMarketingConsent } from '@/server/domain/consent';
import { guestQuerySchema, listGuests, loadGuestDetail, PAGE_SIZE } from '@/server/domain/directory';
import { createSession, createTestDb, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-06-15T12:00:00Z');

let counter = 0;

async function enrol(name: string, email: string, marketingOptIn = false) {
  counter += 1;
  const session = await createSession(prisma, fixture.restaurantId, clock.now(), `dir-${counter}`);
  const { guestId } = await enrolGuest(
    {
      restaurantId: fixture.restaurantId,
      sessionId: session.id,
      input: enrolmentSchema.parse({ name, email, marketingOptIn }),
    },
    { prisma, clock },
  );
  return { guestId, sessionId: session.id };
}

async function visit(sessionId: string, guestId: string) {
  counter += 1;
  const placed = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
        idempotencyKey: `dir-order-${counter}`,
      }),
    },
    { prisma, clock },
  );
  await completeOrder({ orderId: placed.id, restaurantId: fixture.restaurantId }, { prisma, clock });
  return placed;
}

const query = (overrides: Record<string, unknown> = {}) => guestQuerySchema.parse(overrides);

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('guest directory', () => {
  it('reports an empty directory honestly', async () => {
    const page = await listGuests(fixture.restaurantId, query(), { prisma, clock });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.pageCount).toBe(1);
  });

  it('shows visit count, last visit and reward state from real rows', async () => {
    const mary = await enrol('Mary Adams', 'mary@example.com', true);
    await visit(mary.sessionId, mary.guestId);

    const page = await listGuests(fixture.restaurantId, query(), { prisma, clock });
    const row = page.rows.find((candidate) => candidate.id === mary.guestId)!;

    expect(row.name).toBe('Mary Adams');
    expect(row.visitCount).toBe(1);
    expect(row.lastVisitAt).not.toBeNull();
    expect(row.rewardState).toBe('ACTIVE');
    expect(row.marketingOptIn).toBe(true);
    expect(row.openCase).toBe(false);
  });

  it('finds a guest by partial name and by email', async () => {
    const byName = await listGuests(fixture.restaurantId, query({ q: 'adam' }), { prisma, clock });
    const byEmail = await listGuests(fixture.restaurantId, query({ q: 'MARY@example' }), { prisma, clock });

    expect(byName.rows.map((row) => row.name)).toContain('Mary Adams');
    expect(byEmail.rows.map((row) => row.name)).toContain('Mary Adams');
  });

  it('returns nothing for a search that matches nothing, rather than everything', async () => {
    const page = await listGuests(fixture.restaurantId, query({ q: 'zzzz-no-such-guest' }), {
      prisma,
      clock,
    });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  it('filters by consent, open case and repeat visits', async () => {
    const noah = await enrol('Noah Bell', 'noah@example.com', false);
    const order = await visit(noah.sessionId, noah.guestId);
    await submitFeedback(
      { orderId: order.id, sessionId: noah.sessionId, input: feedbackSchema.parse({ rating: 1 }) },
      { prisma, clock },
    );

    const ruth = await enrol('Ruth Clark', 'ruth@example.com', true);
    await visit(ruth.sessionId, ruth.guestId);
    await visit(ruth.sessionId, ruth.guestId);

    const consented = await listGuests(fixture.restaurantId, query({ filter: 'consented' }), { prisma, clock });
    expect(consented.rows.map((row) => row.name).sort()).toEqual(['Mary Adams', 'Ruth Clark']);

    const cases = await listGuests(fixture.restaurantId, query({ filter: 'open-case' }), { prisma, clock });
    expect(cases.rows.map((row) => row.name)).toEqual(['Noah Bell']);
    expect(cases.rows[0]!.openCase).toBe(true);

    const repeat = await listGuests(fixture.restaurantId, query({ filter: 'repeat' }), { prisma, clock });
    expect(repeat.rows.map((row) => row.name)).toEqual(['Ruth Clark']);
    expect(repeat.rows[0]!.visitCount).toBe(2);
  });

  it('stops listing an unused reward once it has expired', async () => {
    const before = await listGuests(fixture.restaurantId, query({ filter: 'unused-reward' }), {
      prisma,
      clock,
    });
    expect(before.rows.length).toBeGreaterThan(0);

    clock.advanceDays(15);
    const after = await listGuests(fixture.restaurantId, query({ filter: 'unused-reward' }), {
      prisma,
      clock,
    });

    expect(after.rows).toEqual([]);
    // The row still exists, it is simply no longer usable.
    const all = await listGuests(fixture.restaurantId, query(), { prisma, clock });
    expect(all.rows.every((row) => row.rewardState !== 'ACTIVE')).toBe(true);

    clock.advanceDays(-15);
  });

  it('paginates without dropping or repeating a guest', async () => {
    for (let index = 0; index < PAGE_SIZE; index += 1) {
      await enrol(`Filler ${index}`, `filler-${index}@example.com`);
    }

    const first = await listGuests(fixture.restaurantId, query({ page: 1 }), { prisma, clock });
    const second = await listGuests(fixture.restaurantId, query({ page: 2 }), { prisma, clock });

    expect(first.rows).toHaveLength(PAGE_SIZE);
    expect(first.pageCount).toBe(2);
    expect(first.total).toBe(second.total);

    const ids = [...first.rows, ...second.rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(first.total);
  });

  it('never lists a guest from another venue', async () => {
    const other = await seedFixture(prisma, clock.now());
    const session = await createSession(prisma, other.restaurantId, clock.now(), 'dir-other');
    await enrolGuest(
      {
        restaurantId: other.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Elsewhere', email: 'elsewhere@example.com' }),
      },
      { prisma, clock },
    );

    const mine = await listGuests(fixture.restaurantId, query({ q: 'Elsewhere' }), { prisma, clock });
    const theirs = await listGuests(other.restaurantId, query(), { prisma, clock });

    expect(mine.rows).toEqual([]);
    expect(theirs.rows.map((row) => row.name)).toEqual(['Elsewhere']);
  });
});

describe('guest detail', () => {
  it('builds one chronological history across every record type', async () => {
    const sam = await enrol('Sam Doyle', 'sam@example.com', true);
    const order = await visit(sam.sessionId, sam.guestId);
    await submitFeedback(
      {
        orderId: order.id,
        sessionId: sam.sessionId,
        input: feedbackSchema.parse({ rating: 5, comment: 'Lovely evening.' }),
      },
      { prisma, clock },
    );
    await setMarketingConsent({ guestId: sam.guestId, allowed: false, source: 'GUEST_WALLET' }, { prisma, clock });

    const detail = await loadGuestDetail(fixture.restaurantId, sam.guestId, { prisma, clock });

    expect(detail.name).toBe('Sam Doyle');
    expect(detail.visitCount).toBe(1);
    expect(detail.lifetimeSpendMinor).toBe(1680);
    expect(detail.marketingOptIn).toBe(false);

    const kinds = detail.timeline.map((entry) => entry.kind);
    expect(kinds).toContain('VISIT');
    expect(kinds).toContain('ORDER');
    expect(kinds).toContain('FEEDBACK');
    expect(kinds).toContain('REWARD_ISSUED');
    expect(kinds).toContain('CONSENT');

    const times = detail.timeline.map((entry) => entry.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('exposes only the last four characters of a reward code', async () => {
    const guestId = (await listGuests(fixture.restaurantId, query({ q: 'Mary' }), { prisma, clock }))
      .rows[0]!.id;
    const detail = await loadGuestDetail(fixture.restaurantId, guestId, { prisma, clock });

    const stored = await prisma.reward.findFirst({ where: { guestId }, select: { code: true } });
    const reward = detail.rewards[0]!;

    expect(reward.codeLast4).toHaveLength(4);
    expect(stored!.code).toMatch(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    expect(stored!.code.endsWith(reward.codeLast4)).toBe(true);
    // The full code is never part of the staff payload: staff redeem from the
    // code the guest shows them, not from an operator screen.
    expect(JSON.stringify(detail)).not.toContain(stored!.code);
  });

  it('refuses a guest id belonging to another venue', async () => {
    const other = await seedFixture(prisma, clock.now());
    const session = await createSession(prisma, other.restaurantId, clock.now(), 'dir-detail-other');
    const { guestId } = await enrolGuest(
      {
        restaurantId: other.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Outsider', email: 'outsider@example.com' }),
      },
      { prisma, clock },
    );

    // Indistinguishable from a guest id that does not exist.
    await expect(loadGuestDetail(fixture.restaurantId, guestId, { prisma, clock })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('query validation', () => {
  it('rejects an unknown filter and a page out of range', () => {
    expect(guestQuerySchema.safeParse({ filter: 'everyone' }).success).toBe(false);
    expect(guestQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(guestQuerySchema.safeParse({ page: '3' }).data?.page).toBe(3);
    expect(guestQuerySchema.parse({}).filter).toBe('all');
  });
});
