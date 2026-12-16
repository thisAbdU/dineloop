import { copyFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createPrismaClient, type PrismaClient } from '@/server/db/client';
import { mutableClock } from '@/server/clock';
import { hashToken } from '@/server/auth/tokens';
import { addDays } from '@/server/domain/dates';

export interface TestDb {
  prisma: PrismaClient;
  cleanup: () => Promise<void>;
}

/** Copies the migrated template so each suite gets an isolated database. */
export async function createTestDb(): Promise<TestDb> {
  const file = `tmp/test-${randomUUID()}.db`;
  copyFileSync('tmp/test-template.db', file);
  const prisma = createPrismaClient(`file:./${file}`);

  return {
    prisma,
    cleanup: async () => {
      await prisma.$disconnect();
      for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });
    },
  };
}

export const TEST_TIMEZONE = 'Africa/Addis_Ababa';
export const TEST_TERMS = 'Complimentary bruschetta with any main course, on your next completed visit.';

export interface Fixture {
  restaurantId: string;
  tableId: string;
  tableSlug: string;
  itemIds: { main: string; side: string; unavailable: string };
}

/** Minimal venue: one restaurant, policy, table and three menu items. */
export async function seedFixture(prisma: PrismaClient, at: Date): Promise<Fixture> {
  // Unique per call: slugs and external keys are globally unique, and some
  // suites create a second venue to prove cross-venue isolation.
  const tag = randomUUID().slice(0, 8);
  const restaurant = await prisma.restaurant.create({
    data: { name: 'Test Casa', currency: 'USD', timezone: TEST_TIMEZONE, createdAt: at },
  });

  await prisma.policy.create({ data: { restaurantId: restaurant.id, offerTerms: TEST_TERMS } });

  const table = await prisma.restaurantTable.create({
    data: { restaurantId: restaurant.id, label: 'Table 01', slug: `test-table-${tag}` },
  });

  const category = await prisma.menuCategory.create({
    data: { restaurantId: restaurant.id, name: 'Mains', sortOrder: 1 },
  });

  const main = await prisma.menuItem.create({
    data: {
      restaurantId: restaurant.id,
      externalKey: `test-main-${tag}`,
      categoryId: category.id,
      name: 'Tagliatelle',
      description: 'Test main',
      ingredients: 'pasta',
      allergenStatus: 'VERIFIED',
      allergenNotes: 'Contains gluten.',
      priceMinor: 1680,
      rewardEligible: true,
    },
  });

  const side = await prisma.menuItem.create({
    data: {
      restaurantId: restaurant.id,
      externalKey: `test-side-${tag}`,
      categoryId: category.id,
      name: 'Potatoes',
      description: 'Test side',
      ingredients: 'potato',
      allergenStatus: 'VERIFIED',
      allergenNotes: 'No declared allergens.',
      priceMinor: 520,
    },
  });

  const unavailable = await prisma.menuItem.create({
    data: {
      restaurantId: restaurant.id,
      externalKey: `test-unavailable-${tag}`,
      categoryId: category.id,
      name: 'Sold out torta',
      description: 'Not available',
      ingredients: 'hazelnut',
      allergenStatus: 'UNKNOWN',
      allergenNotes: 'Ask staff.',
      priceMinor: 820,
      available: false,
    },
  });

  return {
    restaurantId: restaurant.id,
    tableId: table.id,
    tableSlug: table.slug,
    itemIds: { main: main.id, side: side.id, unavailable: unavailable.id },
  };
}

/** Creates an anonymous guest session the way the app would. */
export async function createSession(prisma: PrismaClient, restaurantId: string, at: Date, label: string = randomUUID()) {
  return prisma.guestSession.create({
    data: {
      tokenHash: hashToken(`test-session:${label}`),
      restaurantId,
      createdAt: at,
      expiresAt: addDays(at, 30),
    },
  });
}

export { mutableClock };
