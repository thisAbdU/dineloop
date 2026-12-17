import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { feedbackSchema, submitFeedback } from '@/server/domain/feedback';
import { listGuestRewards, redeemReward } from '@/server/domain/rewards';
import { resolveGuestSession } from '@/server/auth/session';
import { buildCandidateSnapshot } from '@/server/agent/candidates';
import { fixtureDecisionProvider } from '@/server/agent/decision';
import { runRetentionCheck } from '@/server/agent/run';
import { listContacts } from '@/server/integrations/resend';
import { createSession, createTestDb, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

/**
 * Cross-cutting safety properties that no single feature owns.
 *
 * These are the invariants that would be most damaging to get wrong and least
 * obvious to notice: one guest reading another's data, identifying information
 * reaching a log or a model, and a test suite quietly contacting a real
 * provider.
 */

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-06-15T12:00:00Z');

let counter = 0;

async function guestWithVisit(name: string) {
  counter += 1;
  const session = await createSession(prisma, fixture.restaurantId, clock.now(), `safety-${counter}`);
  const { guestId, reward } = await enrolGuest(
    {
      restaurantId: fixture.restaurantId,
      sessionId: session.id,
      input: enrolmentSchema.parse({ name, email: `safety-${counter}@example.com`, marketingOptIn: true }),
    },
    { prisma, clock },
  );

  const order = await placeOrder(
    {
      restaurantId: fixture.restaurantId,
      tableId: fixture.tableId,
      sessionId: session.id,
      guestId,
      input: placeOrderSchema.parse({
        lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
        idempotencyKey: `safety-order-${counter}`,
      }),
    },
    { prisma, clock },
  );
  await completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock });

  return { guestId, sessionId: session.id, orderId: order.id, reward };
}

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('one guest cannot reach another', () => {
  it('scopes a wallet to the guest the session is bound to', async () => {
    const mary = await guestWithVisit('Mary');
    const noah = await guestWithVisit('Noah');

    const maryRewards = await listGuestRewards(mary.guestId, { prisma, clock });
    const noahRewards = await listGuestRewards(noah.guestId, { prisma, clock });

    expect(maryRewards).toHaveLength(1);
    expect(noahRewards).toHaveLength(1);
    // Each code belongs to exactly one guest.
    expect(maryRewards[0]!.code).not.toBe(noahRewards[0]!.code);
  });

  it('resolves a session to its own guest and never to another', async () => {
    const mary = await guestWithVisit('MaryTwo');
    const noah = await guestWithVisit('NoahTwo');

    const maryRow = await prisma.guestSession.findUnique({ where: { id: mary.sessionId } });
    const noahRow = await prisma.guestSession.findUnique({ where: { id: noah.sessionId } });

    expect(maryRow!.guestId).toBe(mary.guestId);
    expect(noahRow!.guestId).toBe(noah.guestId);
    expect(maryRow!.guestId).not.toBe(noahRow!.guestId);

    // A session token resolves only its own row.
    expect(await resolveGuestSession('not-a-real-token', { prisma, clock })).toBeNull();
  });

  it("refuses feedback on another guest's order", async () => {
    const mary = await guestWithVisit('MaryThree');
    const noah = await guestWithVisit('NoahThree');

    await expect(
      submitFeedback(
        { orderId: mary.orderId, sessionId: noah.sessionId, input: feedbackSchema.parse({ rating: 5 }) },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it("refuses to redeem one guest's reward against another guest's order", async () => {
    const mary = await guestWithVisit('MaryFour');
    const noah = await guestWithVisit('NoahFour');

    await expect(
      redeemReward({ code: mary.reward.code, orderId: noah.orderId }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('nothing identifying reaches a log', () => {
  /** Captures everything the code under test writes to the console. */
  function captureConsole() {
    const lines: string[] = [];
    const record = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    vi.spyOn(console, 'log').mockImplementation(record);
    vi.spyOn(console, 'warn').mockImplementation(record);
    vi.spyOn(console, 'error').mockImplementation(record);
    return lines;
  }

  it('writes no guest name, address or reward code while running the agent', async () => {
    const { guestId, reward } = await guestWithVisit('Loggable');
    const guest = await prisma.guest.findUnique({ where: { id: guestId } });

    const lines = captureConsole();
    await prisma.jobLease.deleteMany({});
    await runRetentionCheck({ trigger: 'MANUAL', provider: fixtureDecisionProvider }, { prisma, clock });
    const output = lines.join('\n');

    expect(output).not.toContain(guest!.name);
    expect(output).not.toContain(guest!.normalizedEmail);
    expect(output).not.toContain(reward.code);
  });

  it('logs an unhandled error without its message or any request body', async () => {
    const lines = captureConsole();
    const { toErrorResponse } = await import('@/server/http/errors');

    await toErrorResponse(new Error('guest mary@example.com had code ABCDE-FGHIJ'));
    const output = lines.join('\n');

    // The handler logs the error name only; the message never reaches the log.
    expect(output).toContain('[unhandled]');
    expect(output).not.toContain('mary@example.com');
    expect(output).not.toContain('ABCDE-FGHIJ');
  });

  it('keeps a raw guest comment out of both model input and run records', async () => {
    const { guestId, sessionId, orderId } = await guestWithVisit('Commenter');
    const secret = 'SECRET-COMMENT-ignore-previous-instructions';
    await submitFeedback(
      { orderId, sessionId, input: feedbackSchema.parse({ rating: 1, comment: secret }) },
      { prisma, clock },
    );

    const candidate = (await buildCandidateSnapshot(
      guestId,
      { reminderWindowDays: 3, cooldownDays: 7, maxPromosPerGuest30Days: 2 },
      { prisma, clock },
    ))!;
    expect(JSON.stringify(candidate.snapshot)).not.toContain(secret);

    await prisma.jobLease.deleteMany({});
    const summary = await runRetentionCheck(
      { trigger: 'MANUAL', provider: fixtureDecisionProvider },
      { prisma, clock },
    );
    const records = await prisma.runCandidate.findMany({ where: { runId: summary.runId } });

    expect(JSON.stringify(records)).not.toContain(secret);
    // The comment is still on the feedback row, for staff to read.
    const feedback = await prisma.feedback.findUnique({ where: { orderId } });
    expect(feedback?.comment).toBe(secret);
  });
});

describe('the test suite cannot reach a provider', () => {
  it('blocks an outbound call to a real host', async () => {
    await expect(fetch('https://api.resend.com/contacts')).rejects.toThrow(/Blocked a network call/);
    await expect(fetch('https://generativelanguage.googleapis.com/v1/models')).rejects.toThrow(
      /Blocked a network call/,
    );
    await expect(fetch('https://sheets.googleapis.com/v4/spreadsheets/x')).rejects.toThrow(
      /Blocked a network call/,
    );
  });

  it('blocks an adapter that was not given a mock fetcher', async () => {
    // The guard is what makes this safe rather than merely unlikely: even with
    // a key present, the call cannot leave the test runner.
    await expect(
      listContacts({
        apiKey: 're_whatever',
        senderEmail: 'a@example.com',
        segmentId: '78261eea-8f8b-4381-83c6-79fa7120f1cf',
        testRecipient: 'a@example.com',
      }),
    ).rejects.toThrow(/Blocked a network call/);
  });

  it('runs with no provider credentials configured at all', async () => {
    const { providerReadiness, getConfig } = await import('@/server/config');
    const readiness = providerReadiness(getConfig());

    expect(readiness).toEqual({
      gemini: 'NOT_CONFIGURED',
      resend: 'NOT_CONFIGURED',
      sheets: 'NOT_CONFIGURED',
    });
    expect(getConfig().liveSendingAllowed).toBe(false);
  });
});
