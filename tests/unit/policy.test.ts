import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { listPolicyAudits, loadPolicy, policyUpdateSchema, updatePolicy } from '@/server/domain/policy';
import { createTestDb, mutableClock, seedFixture, TEST_TERMS, type Fixture, type TestDb } from './helpers/db';

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-06-15T12:00:00Z');

const VALID = {
  autoMode: false,
  rewardExpirationDays: 14,
  reminderWindowDays: 3,
  cooldownDays: 7,
  maxPromosPerGuest30Days: 2,
  maxPromosPerRun: 5,
  maxPromosPerDay: 10,
  offerTerms: TEST_TERMS,
};

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('policy validation', () => {
  it('accepts the defaults', () => {
    expect(policyUpdateSchema.safeParse(VALID).success).toBe(true);
  });

  it('refuses values that would switch a safety cap off', () => {
    // Each of these is a way to make the budget or cooldown meaningless.
    const bad: Array<Partial<typeof VALID>> = [
      { maxPromosPerRun: 0 },
      { maxPromosPerRun: 500 },
      { maxPromosPerDay: 0 },
      { maxPromosPerGuest30Days: 0 },
      { cooldownDays: 0 },
      { rewardExpirationDays: 0 },
      { rewardExpirationDays: 365 },
      { reminderWindowDays: 0 },
    ];

    for (const override of bad) {
      const result = policyUpdateSchema.safeParse({ ...VALID, ...override });
      expect(result.success, JSON.stringify(override)).toBe(false);
    }
  });

  it('refuses a non-integer or non-numeric cap', () => {
    expect(policyUpdateSchema.safeParse({ ...VALID, cooldownDays: 7.5 }).success).toBe(false);
    expect(policyUpdateSchema.safeParse({ ...VALID, cooldownDays: Number.NaN }).success).toBe(false);
    expect(policyUpdateSchema.safeParse({ ...VALID, cooldownDays: '7' }).success).toBe(false);
  });

  it('refuses offer wording that is empty or absurdly long', () => {
    expect(policyUpdateSchema.safeParse({ ...VALID, offerTerms: '   ' }).success).toBe(false);
    expect(policyUpdateSchema.safeParse({ ...VALID, offerTerms: 'short' }).success).toBe(false);
    expect(policyUpdateSchema.safeParse({ ...VALID, offerTerms: 'x'.repeat(301) }).success).toBe(false);
  });
});

describe('policy updates', () => {
  it('records exactly which fields moved, and nothing else', async () => {
    const changes = await updatePolicy(
      {
        restaurantId: fixture.restaurantId,
        input: policyUpdateSchema.parse({ ...VALID, cooldownDays: 10, autoMode: true }),
        changedBy: 'Manager',
      },
      { prisma, clock },
    );

    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { field: 'cooldownDays', from: '7', to: '10' },
        { field: 'autoMode', from: 'false', to: 'true' },
      ]),
    );

    const policy = await loadPolicy(fixture.restaurantId, { prisma });
    expect(policy.cooldownDays).toBe(10);
    expect(policy.autoMode).toBe(true);
    // Untouched fields keep their value.
    expect(policy.maxPromosPerRun).toBe(5);
  });

  it('writes one audit row per real change', async () => {
    const audits = await listPolicyAudits(fixture.restaurantId, { prisma });

    expect(audits).toHaveLength(1);
    expect(audits[0]!.changedBy).toBe('Manager');
    expect(audits[0]!.changes.map((change) => change.field).sort()).toEqual(['autoMode', 'cooldownDays']);
  });

  it('reports a no-op as a no-op and writes no audit row', async () => {
    const current = await loadPolicy(fixture.restaurantId, { prisma });
    const changes = await updatePolicy(
      {
        restaurantId: fixture.restaurantId,
        input: policyUpdateSchema.parse({
          autoMode: current.autoMode,
          rewardExpirationDays: current.rewardExpirationDays,
          reminderWindowDays: current.reminderWindowDays,
          cooldownDays: current.cooldownDays,
          maxPromosPerGuest30Days: current.maxPromosPerGuest30Days,
          maxPromosPerRun: current.maxPromosPerRun,
          maxPromosPerDay: current.maxPromosPerDay,
          offerTerms: current.offerTerms,
        }),
        changedBy: 'Manager',
      },
      { prisma, clock },
    );

    expect(changes).toEqual([]);
    // Saving an unchanged form must not pad the audit trail.
    expect(await listPolicyAudits(fixture.restaurantId, { prisma })).toHaveLength(1);
  });

  it('refuses a venue with no policy', async () => {
    await expect(
      updatePolicy(
        { restaurantId: 'no-such-venue', input: policyUpdateSchema.parse(VALID), changedBy: 'Manager' },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
