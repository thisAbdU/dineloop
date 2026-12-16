import { execFileSync } from 'node:child_process';
import { copyFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@/server/db/client';

/**
 * Runs the real seed script against a disposable database, so "the seed is
 * idempotent" is an observed fact rather than a claim about the code.
 */

const file = `tmp/seed-${randomUUID()}-demo.db`;
let prisma: PrismaClient;

function runSeed(databaseUrl: string) {
  return execFileSync('npx', ['tsx', 'prisma/seed.ts'], {
    stdio: 'pipe',
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      ADMIN_PASSWORD_HASH:
        'scrypt$16384$8$1$00112233445566778899aabbccddeeff$0000000000000000000000000000000000000000000000000000000000000000',
      APP_TIMEZONE: 'Africa/Addis_Ababa',
    },
  }).toString();
}

async function counts() {
  const [restaurants, tables, menuItems, guests, orders, visits, rewards, feedback, consent, cases, lines] =
    await Promise.all([
      prisma.restaurant.count(),
      prisma.restaurantTable.count(),
      prisma.menuItem.count(),
      prisma.guest.count(),
      prisma.order.count(),
      prisma.visit.count(),
      prisma.reward.count(),
      prisma.feedback.count(),
      prisma.consentEvent.count(),
      prisma.serviceCase.count(),
      prisma.orderLine.count(),
    ]);
  return { restaurants, tables, menuItems, guests, orders, visits, rewards, feedback, consent, cases, lines };
}

beforeAll(() => {
  copyFileSync('tmp/test-template.db', file);
  prisma = createPrismaClient(`file:./${file}`);
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });
});

describe('seed', () => {
  it('populates the demo venue and is unchanged by a second run', async () => {
    runSeed(`file:./${file}`);
    const first = await counts();

    expect(first.restaurants).toBe(1);
    expect(first.tables).toBe(6);
    expect(first.menuItems).toBe(12);
    expect(first.guests).toBe(10);
    expect(first.visits).toBeGreaterThan(0);

    runSeed(`file:./${file}`);
    expect(await counts()).toEqual(first);
  }, 120_000);

  it('seeds the contrasting scenarios the retention workflow is demonstrated on', async () => {
    const mary = await prisma.guest.findFirstOrThrow({
      where: { normalizedEmail: 'mary.osman@example.com' },
      include: { rewards: true, visits: true },
    });
    expect(mary.marketingOptIn).toBe(true);
    expect(mary.visits).toHaveLength(1);
    expect(mary.rewards[0]?.status).toBe('ACTIVE');

    const daysToExpiry = Math.ceil((mary.rewards[0]!.expiresAt.getTime() - Date.now()) / 86_400_000);
    expect(daysToExpiry).toBe(2);

    const noah = await prisma.guest.findFirstOrThrow({
      where: { normalizedEmail: 'noah.berhane@example.com' },
      include: { cases: true, feedback: true },
    });
    expect(noah.marketingOptIn).toBe(false);
    expect(noah.cases[0]?.status).toBe('OPEN');
    expect(noah.feedback[0]?.rating).toBeLessThanOrEqual(2);

    const lina = await prisma.guest.findFirstOrThrow({
      where: { normalizedEmail: 'lina.haile@example.com' },
      include: { consentEvents: { orderBy: { createdAt: 'asc' } } },
    });
    expect(lina.marketingOptIn).toBe(false);
    expect(lina.consentEvents.map((event) => event.allowed)).toEqual([true, false]);

    const sam = await prisma.guest.findFirstOrThrow({
      where: { normalizedEmail: 'sam.tesfaye@example.com' },
      include: { actions: true },
    });
    expect(sam.actions[0]?.status).toBe('ACCEPTED');
    expect(sam.actions[0]?.type).toBe('REMIND_REWARD');
  });

  it('includes redeemed and expired rewards for boundary cases', async () => {
    expect(await prisma.reward.count({ where: { status: 'REDEEMED' } })).toBeGreaterThanOrEqual(1);
    expect(await prisma.reward.count({ where: { status: 'EXPIRED' } })).toBeGreaterThanOrEqual(1);

    const redeemed = await prisma.reward.findFirstOrThrow({ where: { status: 'REDEEMED' } });
    expect(redeemed.redeemedOrderId).not.toBeNull();
  });

  it('records anonymous completed orders that produce no visit', async () => {
    const anonymous = await prisma.order.findMany({ where: { guestId: null, status: 'COMPLETED' } });
    expect(anonymous.length).toBeGreaterThanOrEqual(1);

    for (const order of anonymous) {
      expect(await prisma.visit.count({ where: { orderId: order.id } })).toBe(0);
    }
  });

  it('uses only reserved example addresses, so no seeded guest is reachable', async () => {
    const guests = await prisma.guest.findMany({ select: { normalizedEmail: true } });
    expect(guests.length).toBeGreaterThan(0);
    for (const guest of guests) {
      expect(guest.normalizedEmail).toMatch(/@example\.(com|org|net)$/);
    }
  });

  it('stores reward codes hashed, never in plaintext', async () => {
    const rewards = await prisma.reward.findMany({ select: { codeHash: true, codeLast4: true } });
    for (const reward of rewards) {
      expect(reward.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(reward.codeHash).not.toContain('-');
      expect(reward.codeLast4).toHaveLength(4);
    }
  });

  it('refuses to seed a database that is not a demo or test database', () => {
    const forbidden = `tmp/production-${randomUUID()}.db`;
    copyFileSync('tmp/test-template.db', forbidden);

    try {
      expect(() => runSeed(`file:./${forbidden}`)).toThrow();

      // And it refused before writing anything.
      const check = createPrismaClient(`file:./${forbidden}`);
      return check.restaurant.count().then(async (count) => {
        expect(count).toBe(0);
        await check.$disconnect();
      });
    } finally {
      for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${forbidden}${suffix}`, { force: true });
    }
  }, 60_000);
});
