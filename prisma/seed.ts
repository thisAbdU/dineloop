/**
 * Synthetic demo data for Bella Casa.
 *
 * Rules this seed follows:
 *   - Every address uses the reserved example.com domain (RFC 2606). No real
 *     mailbox is ever seeded, so no seeded guest can receive a live message.
 *   - Every row has an explicit `seed-*` id and is written with upsert, so the
 *     seed is idempotent and never deletes or resets anything.
 *   - Timestamps are relative to the seed clock, so the demo scenario stays
 *     valid whenever it is run — no stale hardcoded dates.
 *   - It refuses to touch a database whose name does not look like a demo or
 *     test database.
 */
import { createHash } from 'node:crypto';
import { loadLocalEnv } from '../src/server/load-env.ts';

loadLocalEnv();

const { createPrismaClient } = await import('../src/server/db/client.ts');
const { addDays } = await import('../src/server/domain/dates.ts');
const { hashToken } = await import('../src/server/auth/tokens.ts');

const databaseUrl = process.env.DATABASE_URL ?? '';
const fileName = databaseUrl.split('/').pop() ?? '';
if (!/demo|test/i.test(fileName)) {
  console.error(
    `Refusing to seed "${fileName}".\n` +
      'The seed only writes to a database whose filename contains "demo" or "test".\n' +
      'Point DATABASE_URL at a demo database (see .env.example).',
  );
  process.exit(1);
}

const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH;
if (!adminPasswordHash) {
  console.error(
    'ADMIN_PASSWORD_HASH is not set, so no staff user can be created.\n' +
      'Generate one with: npm run staff:password -- "your-password"',
  );
  process.exit(1);
}

const prisma = createPrismaClient(databaseUrl);
const now = new Date();
const ago = (days: number) => addDays(now, -days);

/**
 * Demo reward codes are derived from the guest id so the seed stays idempotent
 * and the scenario is reproducible. Real issuance uses a random code from
 * createRewardCode() — this shortcut exists only for synthetic seed data.
 */
function demoRewardCode(guestId: string): string {
  const digest = createHash('sha256').update(`dineloop-demo-seed:${guestId}`).digest('hex').toUpperCase();
  const body = digest.replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '').slice(0, 10).padEnd(10, 'J');
  return `${body.slice(0, 5)}-${body.slice(5)}`;
}

const RESTAURANT_ID = 'seed-restaurant-bella-casa';
const OFFER_TERMS = 'Complimentary bruschetta with any main course, on your next completed visit.';

const CATEGORIES = [
  { id: 'seed-cat-starters', name: 'Starters', sortOrder: 1 },
  { id: 'seed-cat-mains', name: 'Mains', sortOrder: 2 },
  { id: 'seed-cat-sides', name: 'Sides', sortOrder: 3 },
  { id: 'seed-cat-desserts', name: 'Desserts', sortOrder: 4 },
] as const;

type SeedMenuItem = {
  externalKey: string;
  categoryId: string;
  name: string;
  description: string;
  ingredients: string;
  allergenStatus: 'VERIFIED' | 'UNKNOWN';
  allergenNotes: string;
  priceMinor: number;
  available?: boolean;
  rewardEligible?: boolean;
};

const MENU: SeedMenuItem[] = [
  {
    externalKey: 'bruschetta-pomodoro',
    categoryId: 'seed-cat-starters',
    name: 'Bruschetta al pomodoro',
    description: 'Grilled sourdough, vine tomatoes, basil, olive oil.',
    ingredients: 'Sourdough bread, tomato, basil, garlic, olive oil, sea salt',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains gluten. No dairy, egg or nuts in this preparation.',
    priceMinor: 650,
    rewardEligible: true,
  },
  {
    externalKey: 'arancini-saffron',
    categoryId: 'seed-cat-starters',
    name: 'Saffron arancini',
    description: 'Three fried risotto balls, taleggio centre, lemon aioli.',
    ingredients: 'Arborio rice, saffron, taleggio, egg, breadcrumb, lemon, rapeseed oil',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains gluten, dairy and egg. Fried in shared oil.',
    priceMinor: 890,
  },
  {
    externalKey: 'minestrone',
    categoryId: 'seed-cat-starters',
    name: 'Minestrone of the day',
    description: 'Seasonal vegetables, borlotti beans, small pasta.',
    ingredients: 'Seasonal vegetables, borlotti beans, ditalini pasta, vegetable stock, herbs',
    allergenStatus: 'UNKNOWN',
    allergenNotes: 'Stock supplier varies by day — ask staff before ordering.',
    priceMinor: 720,
  },
  {
    externalKey: 'tagliatelle-ragu',
    categoryId: 'seed-cat-mains',
    name: 'Tagliatelle al ragù',
    description: 'Slow-cooked beef and pork ragù, fresh tagliatelle, parmesan.',
    ingredients: 'Egg tagliatelle, beef, pork, soffritto, tomato, red wine, parmesan',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains gluten, egg and dairy.',
    priceMinor: 1680,
  },
  {
    externalKey: 'cacio-e-pepe',
    categoryId: 'seed-cat-mains',
    name: 'Cacio e pepe',
    description: 'Tonnarelli, pecorino romano, cracked black pepper.',
    ingredients: 'Tonnarelli pasta, pecorino romano, black pepper',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains gluten and dairy. Vegetarian.',
    priceMinor: 1450,
  },
  {
    externalKey: 'branzino-griglia',
    categoryId: 'seed-cat-mains',
    name: 'Grilled branzino',
    description: 'Whole sea bass, salmoriglio, charred lemon.',
    ingredients: 'Sea bass, olive oil, lemon, oregano, garlic, parsley',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains fish. Grilled on a shared surface.',
    priceMinor: 2250,
  },
  {
    externalKey: 'melanzane-parmigiana',
    categoryId: 'seed-cat-mains',
    name: 'Melanzane alla parmigiana',
    description: 'Layered aubergine, tomato, basil, mozzarella.',
    ingredients: 'Aubergine, tomato, mozzarella, parmesan, basil, olive oil',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains dairy. Vegetarian.',
    priceMinor: 1520,
  },
  {
    externalKey: 'pollo-limone',
    categoryId: 'seed-cat-mains',
    name: 'Chicken al limone',
    description: 'Free-range chicken breast, lemon and caper butter.',
    ingredients: 'Chicken breast, butter, lemon, capers, white wine, flour',
    allergenStatus: 'UNKNOWN',
    allergenNotes: 'Butter supplier changed recently — ask staff to confirm dairy details.',
    priceMinor: 1790,
  },
  {
    externalKey: 'patate-rosmarino',
    categoryId: 'seed-cat-sides',
    name: 'Rosemary potatoes',
    description: 'Roasted new potatoes, rosemary, flaked salt.',
    ingredients: 'New potatoes, olive oil, rosemary, salt',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'No declared allergens. Vegan.',
    priceMinor: 520,
  },
  {
    externalKey: 'insalata-tricolore',
    categoryId: 'seed-cat-sides',
    name: 'Insalata tricolore',
    description: 'Tomato, avocado, mozzarella, basil.',
    ingredients: 'Tomato, avocado, mozzarella, basil, olive oil',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains dairy. Vegetarian.',
    priceMinor: 780,
  },
  {
    externalKey: 'tiramisu',
    categoryId: 'seed-cat-desserts',
    name: 'Tiramisù',
    description: 'Mascarpone, espresso-soaked savoiardi, cocoa.',
    ingredients: 'Mascarpone, egg, sugar, savoiardi biscuits, espresso, cocoa',
    allergenStatus: 'VERIFIED',
    allergenNotes: 'Contains gluten, egg and dairy. Contains raw egg.',
    priceMinor: 760,
  },
  {
    externalKey: 'torta-nocciola',
    categoryId: 'seed-cat-desserts',
    name: 'Hazelnut torta',
    description: 'Piedmont hazelnut cake, crème fraîche.',
    ingredients: 'Hazelnut, egg, sugar, butter, flour, crème fraîche',
    allergenStatus: 'UNKNOWN',
    allergenNotes: 'Contains nuts. Prepared in a kitchen handling other nuts — ask staff.',
    priceMinor: 820,
    available: false,
  },
];

type SeedGuest = {
  key: string;
  name: string;
  email: string;
  enrolledDaysAgo: number;
  marketingOptIn: boolean;
  /** Extra consent events beyond the one written at enrolment. */
  revokedDaysAgo?: number;
  reward: {
    issuedDaysAgo: number;
    expiresInDays: number;
    status: 'ACTIVE' | 'EXPIRED' | 'REDEEMED';
    redeemedOnVisit?: number;
  };
  /** Completed visits, oldest first, as [daysAgo, menu external keys]. */
  visits: Array<{ daysAgo: number; items: Array<[string, number]> }>;
  feedback?: { onVisit: number; rating: number; comment?: string };
  /** A previously accepted promotional contact, for cooldown scenarios. */
  contactedDaysAgo?: number;
  note: string;
};

const GUESTS: SeedGuest[] = [
  {
    key: 'mary',
    name: 'Mary',
    email: 'mary.osman@example.com',
    enrolledDaysAgo: 12,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 12, expiresInDays: 2, status: 'ACTIVE' },
    visits: [{ daysAgo: 12, items: [['tagliatelle-ragu', 1], ['insalata-tricolore', 1]] }],
    feedback: { onVisit: 0, rating: 5, comment: 'Lovely evening, the ragù was excellent.' },
    note: 'Eligible for a reward reminder: consent, one visit, unused reward expiring in 2 days.',
  },
  {
    key: 'noah',
    name: 'Noah',
    email: 'noah.berhane@example.com',
    enrolledDaysAgo: 6,
    marketingOptIn: false,
    reward: { issuedDaysAgo: 6, expiresInDays: 8, status: 'ACTIVE' },
    visits: [{ daysAgo: 6, items: [['branzino-griglia', 1], ['patate-rosmarino', 1]] }],
    feedback: {
      onVisit: 0,
      rating: 2,
      comment: 'Waited forty minutes for the fish and it arrived cold. Nobody checked on us.',
    },
    note: 'Recovery case: low rating opens a case and suppresses promotion.',
  },
  {
    key: 'lina',
    name: 'Lina',
    email: 'lina.haile@example.com',
    enrolledDaysAgo: 10,
    marketingOptIn: false,
    revokedDaysAgo: 3,
    reward: { issuedDaysAgo: 10, expiresInDays: 4, status: 'ACTIVE' },
    visits: [{ daysAgo: 10, items: [['cacio-e-pepe', 1], ['tiramisu', 1]] }],
    feedback: { onVisit: 0, rating: 4 },
    note: 'Opted in at enrolment then revoked: no promotional contact allowed.',
  },
  {
    key: 'sam',
    name: 'Sam',
    email: 'sam.tesfaye@example.com',
    enrolledDaysAgo: 9,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 9, expiresInDays: 5, status: 'ACTIVE' },
    visits: [{ daysAgo: 9, items: [['melanzane-parmigiana', 1]] }],
    feedback: { onVisit: 0, rating: 4 },
    contactedDaysAgo: 2,
    note: 'Inside the 7-day cooldown after an accepted reminder.',
  },
  {
    key: 'ruth',
    name: 'Ruth',
    email: 'ruth.girma@example.com',
    enrolledDaysAgo: 35,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 35, expiresInDays: -21, status: 'REDEEMED', redeemedOnVisit: 1 },
    visits: [
      { daysAgo: 35, items: [['tagliatelle-ragu', 2]] },
      { daysAgo: 20, items: [['pollo-limone', 1], ['bruschetta-pomodoro', 1]] },
    ],
    feedback: { onVisit: 1, rating: 5 },
    note: 'Repeat guest with a redeemed reward — the outcome the workflow is measured on.',
  },
  {
    key: 'abel',
    name: 'Abel',
    email: 'abel.mengistu@example.com',
    enrolledDaysAgo: 28,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 28, expiresInDays: -14, status: 'REDEEMED', redeemedOnVisit: 1 },
    visits: [
      { daysAgo: 28, items: [['cacio-e-pepe', 1]] },
      { daysAgo: 16, items: [['branzino-griglia', 1], ['patate-rosmarino', 2]] },
    ],
    note: 'Second repeat guest, so the repeat-guest share is not a single-row statistic.',
  },
  {
    key: 'senait',
    name: 'Senait',
    email: 'senait.wolde@example.com',
    enrolledDaysAgo: 15,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 15, expiresInDays: -1, status: 'EXPIRED' },
    visits: [{ daysAgo: 15, items: [['minestrone', 1], ['tiramisu', 1]] }],
    feedback: { onVisit: 0, rating: 5 },
    note: 'Expiry boundary: reward lapsed yesterday, so no reminder is possible.',
  },
  {
    key: 'yared',
    name: 'Yared',
    email: 'yared.kebede@example.com',
    enrolledDaysAgo: 2,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 2, expiresInDays: 12, status: 'ACTIVE' },
    visits: [{ daysAgo: 2, items: [['pollo-limone', 1]] }],
    feedback: { onVisit: 0, rating: 5 },
    note: 'Visited recently and the reward is nowhere near expiry — nothing to do yet.',
  },
  {
    key: 'helen',
    name: 'Helen',
    email: 'helen.tadesse@example.com',
    enrolledDaysAgo: 20,
    marketingOptIn: true,
    reward: { issuedDaysAgo: 20, expiresInDays: -6, status: 'EXPIRED' },
    visits: [],
    note: 'Enrolled but never completed a visit: ineligible, and never counted as a guest with visits.',
  },
  {
    key: 'tsion',
    name: 'Tsion',
    email: 'tsion.araya@example.com',
    enrolledDaysAgo: 4,
    marketingOptIn: false,
    reward: { issuedDaysAgo: 4, expiresInDays: 10, status: 'ACTIVE' },
    visits: [{ daysAgo: 4, items: [['arancini-saffron', 1], ['cacio-e-pepe', 1]] }],
    feedback: { onVisit: 0, rating: 3 },
    note: 'Joined for the reward but declined marketing email at enrolment.',
  },
];

async function main() {
  const restaurant = await prisma.restaurant.upsert({
    where: { id: RESTAURANT_ID },
    update: {},
    create: {
      id: RESTAURANT_ID,
      name: 'Bella Casa',
      currency: 'USD',
      timezone: process.env.APP_TIMEZONE ?? 'Africa/Addis_Ababa',
      createdAt: ago(60),
    },
  });

  await prisma.staffUser.upsert({
    where: { username: 'manager' },
    update: { passwordHash: adminPasswordHash! },
    create: {
      id: 'seed-staff-manager',
      username: 'manager',
      passwordHash: adminPasswordHash!,
      displayName: 'Bella Casa manager',
    },
  });

  await prisma.policy.upsert({
    where: { restaurantId: restaurant.id },
    update: {},
    create: { id: 'seed-policy', restaurantId: restaurant.id, offerTerms: OFFER_TERMS },
  });

  for (let index = 1; index <= 6; index += 1) {
    const label = `Table ${String(index).padStart(2, '0')}`;
    await prisma.restaurantTable.upsert({
      where: { id: `seed-table-${index}` },
      update: {},
      create: {
        id: `seed-table-${index}`,
        restaurantId: restaurant.id,
        label,
        // Opaque slug: a guest cannot guess another table's URL by counting.
        slug: createHash('sha256').update(`bella-casa-table-${index}`).digest('hex').slice(0, 12),
      },
    });
  }

  for (const category of CATEGORIES) {
    await prisma.menuCategory.upsert({
      where: { id: category.id },
      update: {},
      create: { ...category, restaurantId: restaurant.id },
    });
  }

  for (const [index, item] of MENU.entries()) {
    await prisma.menuItem.upsert({
      where: { id: `seed-item-${item.externalKey}` },
      update: {
        name: item.name,
        description: item.description,
        ingredients: item.ingredients,
        allergenStatus: item.allergenStatus,
        allergenNotes: item.allergenNotes,
        priceMinor: item.priceMinor,
        available: item.available ?? true,
        rewardEligible: item.rewardEligible ?? false,
      },
      create: {
        id: `seed-item-${item.externalKey}`,
        restaurantId: restaurant.id,
        externalKey: item.externalKey,
        categoryId: item.categoryId,
        name: item.name,
        description: item.description,
        ingredients: item.ingredients,
        allergenStatus: item.allergenStatus,
        allergenNotes: item.allergenNotes,
        priceMinor: item.priceMinor,
        available: item.available ?? true,
        rewardEligible: item.rewardEligible ?? false,
        sortOrder: index,
      },
    });
  }

  const priceOf = new Map(MENU.map((item) => [item.externalKey, item]));
  const rewardCodes: Array<{ guest: string; code: string; status: string }> = [];

  for (const guest of GUESTS) {
    const guestId = `seed-guest-${guest.key}`;
    const enrolledAt = ago(guest.enrolledDaysAgo);

    await prisma.guest.upsert({
      where: { id: guestId },
      update: { marketingOptIn: guest.marketingOptIn },
      create: {
        id: guestId,
        restaurantId: restaurant.id,
        name: guest.name,
        normalizedEmail: guest.email,
        marketingOptIn: guest.revokedDaysAgo ? false : guest.marketingOptIn,
        createdAt: enrolledAt,
      },
    });

    await prisma.consentEvent.upsert({
      where: { id: `seed-consent-${guest.key}-enrolment` },
      update: {},
      create: {
        id: `seed-consent-${guest.key}-enrolment`,
        guestId,
        channel: 'MARKETING',
        allowed: guest.revokedDaysAgo ? true : guest.marketingOptIn,
        source: 'ENROLMENT',
        createdAt: enrolledAt,
      },
    });

    if (guest.revokedDaysAgo !== undefined) {
      await prisma.consentEvent.upsert({
        where: { id: `seed-consent-${guest.key}-revoke` },
        update: {},
        create: {
          id: `seed-consent-${guest.key}-revoke`,
          guestId,
          channel: 'MARKETING',
          allowed: false,
          source: 'UNSUBSCRIBE_LINK',
          createdAt: ago(guest.revokedDaysAgo),
        },
      });
    }

    await prisma.guestSession.upsert({
      where: { id: `seed-session-${guest.key}` },
      update: {},
      create: {
        id: `seed-session-${guest.key}`,
        // Synthetic, unusable: no plaintext token for this hash is ever issued.
        tokenHash: hashToken(`dineloop-demo-seed-session:${guest.key}`),
        restaurantId: restaurant.id,
        guestId,
        createdAt: enrolledAt,
        expiresAt: addDays(now, 30),
      },
    });

    const visitOrderIds: string[] = [];
    for (const [visitIndex, visit] of guest.visits.entries()) {
      const orderId = `seed-order-${guest.key}-${visitIndex}`;
      visitOrderIds.push(orderId);
      const completedAt = ago(visit.daysAgo);

      const lines = visit.items.map(([externalKey, quantity]) => {
        const item = priceOf.get(externalKey);
        if (!item) throw new Error(`Seed references unknown menu item ${externalKey}`);
        return {
          menuItemId: `seed-item-${externalKey}`,
          titleSnapshot: item.name,
          priceMinorSnapshot: item.priceMinor,
          quantity,
        };
      });
      const totalMinor = lines.reduce((sum, line) => sum + line.priceMinorSnapshot * line.quantity, 0);

      await prisma.order.upsert({
        where: { id: orderId },
        update: {},
        create: {
          id: orderId,
          restaurantId: restaurant.id,
          tableId: `seed-table-${(visitIndex % 6) + 1}`,
          guestId,
          sessionId: `seed-session-${guest.key}`,
          status: 'COMPLETED',
          totalMinor,
          idempotencyKey: `seed-${guest.key}-${visitIndex}`,
          createdAt: new Date(completedAt.getTime() - 75 * 60_000),
          completedAt,
          lines: { create: lines.map((line, i) => ({ id: `${orderId}-line-${i}`, ...line })) },
        },
      });

      await prisma.visit.upsert({
        where: { orderId },
        update: {},
        create: { id: `seed-visit-${guest.key}-${visitIndex}`, orderId, guestId, completedAt, spendMinor: totalMinor },
      });
    }

    if (guest.feedback) {
      const orderId = visitOrderIds[guest.feedback.onVisit];
      if (!orderId) throw new Error(`Seed feedback for ${guest.key} references a visit that does not exist`);
      const visit = guest.visits[guest.feedback.onVisit]!;
      const createdAt = new Date(ago(visit.daysAgo).getTime() + 30 * 60_000);

      await prisma.feedback.upsert({
        where: { orderId },
        update: {},
        create: {
          id: `seed-feedback-${guest.key}`,
          orderId,
          guestId,
          rating: guest.feedback.rating,
          comment: guest.feedback.comment ?? null,
          createdAt,
        },
      });

      if (guest.feedback.rating <= 2) {
        await prisma.serviceCase.upsert({
          where: { feedbackId: `seed-feedback-${guest.key}` },
          update: {},
          create: {
            id: `seed-case-${guest.key}`,
            feedbackId: `seed-feedback-${guest.key}`,
            guestId,
            status: 'OPEN',
            summary: `Rated ${guest.feedback.rating}/5 after a completed visit.`,
            createdAt,
          },
        });
      }
    }

    const rewardId = `seed-reward-${guest.key}`;
    const code = demoRewardCode(guestId);
    const issuedAt = ago(guest.reward.issuedDaysAgo);
    const redeemedOrderId =
      guest.reward.redeemedOnVisit !== undefined ? (visitOrderIds[guest.reward.redeemedOnVisit] ?? null) : null;

    await prisma.reward.upsert({
      where: { id: rewardId },
      // The code is derived from the guest id, so rewriting it is idempotent and
      // backfills rows created before Reward.code existed.
      update: { code },
      create: {
        id: rewardId,
        guestId,
        offerKey: 'WELCOME',
        type: 'FREE_ITEM',
        terms: OFFER_TERMS,
        code,
        codeHash: hashToken(code),
        codeLast4: code.slice(-4),
        status: guest.reward.status,
        issuedAt,
        expiresAt: addDays(now, guest.reward.expiresInDays),
        redeemedAt:
          guest.reward.status === 'REDEEMED' && guest.reward.redeemedOnVisit !== undefined
            ? ago(guest.visits[guest.reward.redeemedOnVisit]!.daysAgo)
            : null,
        redeemedOrderId,
      },
    });
    rewardCodes.push({ guest: guest.name, code, status: guest.reward.status });

    if (guest.contactedDaysAgo !== undefined) {
      await prisma.agentAction.upsert({
        where: { id: `seed-action-${guest.key}` },
        update: {},
        create: {
          id: `seed-action-${guest.key}`,
          guestId,
          rewardId,
          type: 'REMIND_REWARD',
          dedupeKey: `REMIND_REWARD:${guestId}:${rewardId}`,
          status: 'ACCEPTED',
          previewSubject: 'Your bruschetta is waiting at Bella Casa',
          previewBody: 'A short reminder that the welcome offer is still open.',
          recipientMasked: maskEmail(guest.email),
          providerId: 'seed-demo-no-provider',
          createdAt: ago(guest.contactedDaysAgo),
          dispatchedAt: ago(guest.contactedDaysAgo),
        },
      });
    }
  }

  // Anonymous orders: completed spend that must never enter a retention
  // denominator, plus one still-open order for the orders queue.
  await prisma.guestSession.upsert({
    where: { id: 'seed-session-anonymous' },
    update: {},
    create: {
      id: 'seed-session-anonymous',
      tokenHash: hashToken('dineloop-demo-seed-session:anonymous'),
      restaurantId: restaurant.id,
      createdAt: ago(3),
      expiresAt: addDays(now, 30),
    },
  });

  const anonymousOrders = [
    { id: 'seed-order-anon-1', daysAgo: 3, status: 'COMPLETED', items: [['minestrone', 1], ['patate-rosmarino', 1]] },
    { id: 'seed-order-anon-2', daysAgo: 1, status: 'COMPLETED', items: [['cacio-e-pepe', 2]] },
    { id: 'seed-order-anon-3', daysAgo: 0, status: 'PLACED', items: [['bruschetta-pomodoro', 1], ['tiramisu', 1]] },
  ] as const;

  for (const [index, order] of anonymousOrders.entries()) {
    const lines = order.items.map(([externalKey, quantity]) => {
      const item = priceOf.get(externalKey)!;
      return {
        menuItemId: `seed-item-${externalKey}`,
        titleSnapshot: item.name,
        priceMinorSnapshot: item.priceMinor,
        quantity,
      };
    });
    const totalMinor = lines.reduce((sum, line) => sum + line.priceMinorSnapshot * line.quantity, 0);
    const createdAt = ago(order.daysAgo);

    await prisma.order.upsert({
      where: { id: order.id },
      update: {},
      create: {
        id: order.id,
        restaurantId: restaurant.id,
        tableId: `seed-table-${(index % 6) + 1}`,
        guestId: null,
        sessionId: 'seed-session-anonymous',
        status: order.status,
        totalMinor,
        idempotencyKey: `seed-anon-${index}`,
        createdAt,
        completedAt: order.status === 'COMPLETED' ? new Date(createdAt.getTime() + 55 * 60_000) : null,
        lines: { create: lines.map((line, i) => ({ id: `${order.id}-line-${i}`, ...line })) },
      },
    });
  }

  const counts = {
    tables: await prisma.restaurantTable.count(),
    menuItems: await prisma.menuItem.count(),
    guests: await prisma.guest.count(),
    orders: await prisma.order.count(),
    visits: await prisma.visit.count(),
    rewards: await prisma.reward.count(),
    feedback: await prisma.feedback.count(),
    openCases: await prisma.serviceCase.count({ where: { status: 'OPEN' } }),
  };

  console.log(`\nSeeded ${restaurant.name} (${fileName}) at ${now.toISOString()}`);
  console.table(counts);
  console.log('\nDemo reward codes (synthetic data — safe to show in a demo):');
  console.table(rewardCodes);
  console.log('Scenario notes:');
  for (const guest of GUESTS) console.log(`  ${guest.name.padEnd(8)} ${guest.note}`);
  console.log('');
}

function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(local.length - 2, 1))}@${domain}`;
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
