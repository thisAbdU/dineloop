import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import {
  acquireLease,
  canTransition,
  claimActionForDispatch,
  releaseLease,
  settleAction,
  transitionAction,
} from '@/server/agent/outbox';
import { ACTION_STATUS, type ActionStatus } from '@/server/domain/enums';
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

let counter = 0;

async function pendingAction(status: ActionStatus = 'PENDING_APPROVAL') {
  counter += 1;
  const session = await createSession(prisma, fixture.restaurantId, clock.now(), `outbox-${counter}`);
  const { guestId } = await enrolGuest(
    {
      restaurantId: fixture.restaurantId,
      sessionId: session.id,
      input: enrolmentSchema.parse({ name: 'Outbox', email: `outbox-${counter}@example.com` }),
    },
    { prisma, clock },
  );

  return prisma.agentAction.create({
    data: {
      guestId,
      type: 'REMIND_REWARD',
      dedupeKey: `REMIND_REWARD:${guestId}:reward-${counter}`,
      status,
      createdAt: clock.now(),
    },
  });
}

describe('status transitions', () => {
  it('permits only the documented moves', () => {
    expect(canTransition('PENDING_APPROVAL', 'READY')).toBe(true);
    expect(canTransition('PENDING_APPROVAL', 'REJECTED')).toBe(true);
    expect(canTransition('READY', 'SENDING')).toBe(true);
    expect(canTransition('SENDING', 'ACCEPTED')).toBe(true);

    // Approval cannot jump the queue straight to sent.
    expect(canTransition('PENDING_APPROVAL', 'ACCEPTED')).toBe(false);
    expect(canTransition('PENDING_APPROVAL', 'SENDING')).toBe(false);
  });

  it('treats every settled status as terminal, including UNKNOWN', () => {
    for (const status of ['ACCEPTED', 'FAILED', 'UNKNOWN', 'BLOCKED', 'SIMULATED', 'REJECTED'] as const) {
      for (const target of ACTION_STATUS) {
        expect(canTransition(status, target), `${status} -> ${target}`).toBe(false);
      }
    }
  });

  it('approves once; a second approval of the same action is refused', async () => {
    const action = await pendingAction();

    await transitionAction(
      { actionId: action.id, from: 'PENDING_APPROVAL', to: 'READY', by: 'manager' },
      { prisma, clock },
    );

    const approved = await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } });
    expect(approved.status).toBe('READY');
    expect(approved.approvedBy).toBe('manager');

    await expect(
      transitionAction(
        { actionId: action.id, from: 'PENDING_APPROVAL', to: 'READY', by: 'manager' },
        { prisma, clock },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuses an illegal transition before touching the database', async () => {
    const action = await pendingAction();

    await expect(
      transitionAction({ actionId: action.id, from: 'PENDING_APPROVAL', to: 'ACCEPTED' }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect((await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } })).status).toBe(
      'PENDING_APPROVAL',
    );
  });

  it('records a rejection with the operator who made it', async () => {
    const action = await pendingAction();
    await transitionAction(
      { actionId: action.id, from: 'PENDING_APPROVAL', to: 'REJECTED', by: 'manager' },
      { prisma, clock },
    );

    const rejected = await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } });
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.rejectedBy).toBe('manager');
    expect(rejected.rejectedAt).not.toBeNull();
  });
});

describe('dispatch claim', () => {
  it('lets exactly one worker claim a ready action', async () => {
    const action = await pendingAction('READY');

    const claims = await Promise.all([
      claimActionForDispatch({ actionId: action.id, owner: 'worker-a' }, { prisma, clock }),
      claimActionForDispatch({ actionId: action.id, owner: 'worker-b' }, { prisma, clock }),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
    expect((await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } })).status).toBe('SENDING');
  });

  it('cannot claim an action still awaiting approval', async () => {
    const action = await pendingAction();
    expect(await claimActionForDispatch({ actionId: action.id, owner: 'worker' }, { prisma, clock })).toBe(false);
  });

  it('settles a claimed action and refuses to settle it twice', async () => {
    const action = await pendingAction('READY');
    await claimActionForDispatch({ actionId: action.id, owner: 'worker' }, { prisma, clock });

    await settleAction({ actionId: action.id, status: 'ACCEPTED', providerId: 'camp-123' }, { prisma, clock });

    const settled = await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } });
    expect(settled.status).toBe('ACCEPTED');
    expect(settled.providerId).toBe('camp-123');
    expect(settled.dispatchedAt).not.toBeNull();

    await expect(
      settleAction({ actionId: action.id, status: 'FAILED' }, { prisma, clock }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('leaves an ambiguous send as UNKNOWN and refuses an automatic retry', async () => {
    const action = await pendingAction('READY');
    await claimActionForDispatch({ actionId: action.id, owner: 'worker' }, { prisma, clock });
    await settleAction(
      { actionId: action.id, status: 'UNKNOWN', failureCode: 'TIMEOUT' },
      { prisma, clock },
    );

    // Nothing may move it back into the sending path without an operator.
    expect(await claimActionForDispatch({ actionId: action.id, owner: 'worker' }, { prisma, clock })).toBe(false);
    expect(canTransition('UNKNOWN', 'READY')).toBe(false);
  });
});

describe('semantic dedupe', () => {
  it('refuses a second action for the same guest, reward and type', async () => {
    const action = await pendingAction();
    const existing = await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } });

    await expect(
      prisma.agentAction.create({
        data: {
          guestId: existing.guestId,
          // A different run id must not create a second contact for one event.
          runId: null,
          type: 'REMIND_REWARD',
          dedupeKey: existing.dedupeKey,
          status: 'PENDING_APPROVAL',
          createdAt: clock.now(),
        },
      }),
    ).rejects.toThrow();
  });
});

describe('job lease', () => {
  it('grants to one holder and refuses while it is live', async () => {
    const leaseClock = mutableClock(clock.now());
    expect(await acquireLease({ key: 'retention', owner: 'a', ttlMs: 60_000 }, { prisma, clock: leaseClock })).toBe(
      true,
    );
    expect(await acquireLease({ key: 'retention', owner: 'b', ttlMs: 60_000 }, { prisma, clock: leaseClock })).toBe(
      false,
    );
  });

  it('is takeable once it has expired, so a crashed holder never blocks forever', async () => {
    const leaseClock = mutableClock(clock.now());
    await acquireLease({ key: 'expiring', owner: 'a', ttlMs: 60_000 }, { prisma, clock: leaseClock });

    leaseClock.advanceMs(61_000);
    expect(await acquireLease({ key: 'expiring', owner: 'b', ttlMs: 60_000 }, { prisma, clock: leaseClock })).toBe(
      true,
    );
  });

  it('is released only by its owner', async () => {
    const leaseClock = mutableClock(clock.now());
    await acquireLease({ key: 'owned', owner: 'a', ttlMs: 60_000 }, { prisma, clock: leaseClock });

    await releaseLease({ key: 'owned', owner: 'b' }, { prisma });
    expect(await acquireLease({ key: 'owned', owner: 'c', ttlMs: 60_000 }, { prisma, clock: leaseClock })).toBe(
      false,
    );

    await releaseLease({ key: 'owned', owner: 'a' }, { prisma });
    expect(await acquireLease({ key: 'owned', owner: 'c', ttlMs: 60_000 }, { prisma, clock: leaseClock })).toBe(
      true,
    );
  });

  it('grants to exactly one of several concurrent callers', async () => {
    const leaseClock = mutableClock(clock.now());
    const results = await Promise.all([
      acquireLease({ key: 'race', owner: 'a', ttlMs: 60_000 }, { prisma, clock: leaseClock }),
      acquireLease({ key: 'race', owner: 'b', ttlMs: 60_000 }, { prisma, clock: leaseClock }),
      acquireLease({ key: 'race', owner: 'c', ttlMs: 60_000 }, { prisma, clock: leaseClock }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});
