import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  askMenuAssistant,
  assistantProposalSchema,
  fixtureMenuAssistant,
  isSafetyQuestion,
  menuQuestionSchema,
  type MenuAssistantProvider,
} from '@/server/agent/menu-assistant';
import { loadAssistantGrounding } from '@/server/domain/menu';
import { createTestDb, seedFixture, type Fixture, type TestDb } from './helpers/db';
import { fixedClock } from '@/server/clock';

const AT = fixedClock('2026-06-01T12:00:00Z').now();

/** A provider that returns whatever a test tells it to. */
function stub(result: unknown): MenuAssistantProvider {
  return { label: 'Stub', propose: async () => result as never };
}

describe('menu assistant', () => {
  let testDb: TestDb;
  let fixture: Fixture;

  beforeAll(async () => {
    testDb = await createTestDb();
    fixture = await seedFixture(testDb.prisma, AT);
  });

  afterAll(async () => {
    await testDb.cleanup();
  });

  const ask = (question: string, provider: MenuAssistantProvider) =>
    askMenuAssistant(
      { restaurantId: fixture.restaurantId, question },
      { provider, prisma: testDb.prisma },
    );

  describe('grounding', () => {
    it('only ever offers items that are available right now', async () => {
      const grounding = await loadAssistantGrounding(fixture.restaurantId, { prisma: testDb.prisma });
      const ids = grounding.map((item) => item.id);

      expect(ids).toContain(fixture.itemIds.main);
      expect(ids).toContain(fixture.itemIds.side);
      // Sold out today, so the assistant must not be able to suggest it at all.
      expect(ids).not.toContain(fixture.itemIds.unavailable);
    });

    it('rejects the whole proposal when the provider invents an item id', async () => {
      const result = await ask(
        'what pasta do you have',
        stub({ answer: 'Try the truffle risotto.', itemIds: ['does-not-exist'], needsStaff: false }),
      );

      // Fail closed: no partial answer, no quietly dropped id.
      expect(result.items).toEqual([]);
      expect(result.needsStaff).toBe(true);
      expect(result.answer).not.toContain('risotto');
    });

    it('rejects a proposal naming an item that exists but is unavailable', async () => {
      const result = await ask(
        'anything sweet',
        stub({ answer: 'The torta is lovely.', itemIds: [fixture.itemIds.unavailable], needsStaff: false }),
      );

      expect(result.items).toEqual([]);
      expect(result.needsStaff).toBe(true);
    });

    it('resolves suggested items from the database, not from provider text', async () => {
      const result = await ask(
        'what pasta do you have',
        stub({ answer: 'The tagliatelle is good.', itemIds: [fixture.itemIds.main], needsStaff: false }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0]!.name).toBe('Tagliatelle');
      // Price comes from the record, so a provider cannot quote a discount.
      expect(result.items[0]!.priceMinor).toBe(1680);
    });

    it('rejects a malformed proposal rather than repairing it', async () => {
      const result = await ask('what pasta', stub({ answer: '', itemIds: [], needsStaff: 'maybe' }));

      expect(result.needsStaff).toBe(true);
      expect(result.items).toEqual([]);
    });

    it('rejects an answer containing a link, address or phone number', async () => {
      for (const answer of [
        'Book at https://example.com/offers',
        'Email chef@example.com for the full list',
        'Call +44 7700 900123 to pre-order',
      ]) {
        const result = await ask('what pasta', stub({ answer, itemIds: [], needsStaff: false }));
        expect(result.answer).not.toContain('example.com');
        expect(result.answer).not.toContain('900123');
        expect(result.needsStaff).toBe(true);
      }
    });
  });

  describe('safety questions', () => {
    it('recognises allergy, cross-contact and medical phrasing', () => {
      for (const question of [
        'Is the pasta gluten free?',
        'Do you have anything without nuts?',
        'I have a dairy allergy, what can I eat?',
        'Is there a risk of cross contamination?',
        'Is this safe to eat while pregnant?',
        'I am coeliac — what do you recommend?',
      ]) {
        expect(isSafetyQuestion(question), question).toBe(true);
      }
    });

    it('does not treat an ordinary preference question as a safety question', () => {
      for (const question of ['Something light to start?', 'What pasta do you have?', 'Is the soup warm?']) {
        expect(isSafetyQuestion(question), question).toBe(false);
      }
    });

    it('escalates to staff without calling the provider at all', async () => {
      let called = false;
      const provider: MenuAssistantProvider = {
        label: 'Should not run',
        propose: async () => {
          called = true;
          return { answer: 'It is completely safe.', itemIds: [], needsStaff: false };
        },
      };

      const result = await ask('is the tagliatelle gluten free?', provider);

      expect(called).toBe(false);
      expect(result.needsStaff).toBe(true);
      expect(result.items).toEqual([]);
      // No safety guarantee of any kind reaches the guest.
      expect(result.answer).toMatch(/ask your server/i);
      expect(result.answer).not.toMatch(/\bsafe\b/i);
    });
  });

  describe('fixture provider', () => {
    it('is labelled so a guest cannot mistake it for a live model', () => {
      expect(fixtureMenuAssistant.label).toMatch(/fixture/i);
    });

    it('suggests real matching items', async () => {
      const result = await ask('do you have tagliatelle', fixtureMenuAssistant);

      expect(result.items.map((item) => item.name)).toContain('Tagliatelle');
      expect(result.needsStaff).toBe(false);
    });

    it('says so honestly when nothing matches', async () => {
      const result = await ask('do you serve sushi', fixtureMenuAssistant);

      expect(result.items).toEqual([]);
      expect(result.needsStaff).toBe(true);
    });

    it('never returns more ids than the cap allows', async () => {
      const proposal = await fixtureMenuAssistant.propose({
        question: 'test test test',
        items: await loadAssistantGrounding(fixture.restaurantId, { prisma: testDb.prisma }),
      });
      expect(assistantProposalSchema.parse(proposal)).toBeTruthy();
    });
  });

  describe('question validation', () => {
    it('rejects an empty or oversized question', () => {
      expect(menuQuestionSchema.safeParse({ question: '  ' }).success).toBe(false);
      expect(menuQuestionSchema.safeParse({ question: 'x'.repeat(301) }).success).toBe(false);
      expect(menuQuestionSchema.safeParse({ question: 'what pasta?' }).success).toBe(true);
    });
  });
});
