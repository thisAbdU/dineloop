import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { findTableBySlug, loadMenu, requireTableBySlug } from '@/server/domain/menu';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { listGuestRewards } from '@/server/domain/rewards';
import { createSession, createTestDb, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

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

describe('table resolution', () => {
  it('resolves a known slug to its venue', async () => {
    const table = await findTableBySlug(fixture.tableSlug, { prisma });

    expect(table).not.toBeNull();
    expect(table!.restaurantId).toBe(fixture.restaurantId);
    expect(table!.label).toBe('Table 01');
  });

  it('returns null for an unknown slug rather than guessing a venue', async () => {
    expect(await findTableBySlug('no-such-table', { prisma })).toBeNull();
  });

  it('throws NOT_FOUND from the route-handler variant', async () => {
    await expect(requireTableBySlug('no-such-table', { prisma })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('public menu', () => {
  it('lists items with prices and allergen status from the database', async () => {
    const menu = await loadMenu(fixture.restaurantId, { prisma });
    const items = menu.flatMap((category) => category.items);

    const main = items.find((item) => item.id === fixture.itemIds.main);
    expect(main).toMatchObject({ name: 'Tagliatelle', priceMinor: 1680, available: true });
    expect(main!.allergenStatus).toBe('VERIFIED');
  });

  it('still shows a sold-out item, marked unavailable', async () => {
    const menu = await loadMenu(fixture.restaurantId, { prisma });
    const soldOut = menu.flatMap((c) => c.items).find((item) => item.id === fixture.itemIds.unavailable);

    // Visible like a crossed-off line on a real menu, but not orderable — the
    // server rejects it regardless of what the page rendered.
    expect(soldOut).toBeDefined();
    expect(soldOut!.available).toBe(false);
  });

  it('shows one venue nothing from another', async () => {
    const other = await seedFixture(prisma, clock.now());
    const menu = await loadMenu(fixture.restaurantId, { prisma });
    const ids = menu.flatMap((category) => category.items).map((item) => item.id);

    expect(ids).not.toContain(other.itemIds.main);
  });
});

describe('wallet reward code', () => {
  it('is readable by the owning guest after enrolment, not only at issuance', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'wallet-code');
    const { guestId, reward } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Wallet', email: 'wallet@example.com' }),
      },
      { prisma, clock },
    );

    const [stored] = await listGuestRewards(guestId, { prisma, clock });

    expect(stored!.code).toBe(reward.code);
    expect(stored!.usable).toBe(true);
  });

  it('reports no code for a row migrated from before codes were stored', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'legacy-code');
    const { guestId } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Legacy', email: 'legacy@example.com' }),
      },
      { prisma, clock },
    );
    await prisma.reward.updateMany({ where: { guestId }, data: { code: '' } });

    const [stored] = await listGuestRewards(guestId, { prisma, clock });

    // Null, never an empty string rendered as if it were a usable code.
    expect(stored!.code).toBeNull();
  });
});
