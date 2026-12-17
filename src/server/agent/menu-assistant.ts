import { z } from 'zod';
import { DEFAULT_LOCALE, type Locale } from '@/i18n/locale';
import { getTranslator } from '@/i18n/translate';
import type { PrismaClient } from '@/server/db/client';
import { loadAssistantGrounding, type PublicMenuItem } from '@/server/domain/menu';

/**
 * Grounded menu assistant.
 *
 * The provider only ever sees the menu records below and only ever returns item
 * ids from that same set. Everything the guest reads — names, prices, allergen
 * notes — is rendered from the database by the caller, not from provider text.
 * The Gemini adapter arrives in phase 04 and plugs in behind this interface;
 * every guard in this file applies to it unchanged.
 */

export const MAX_QUESTION_LENGTH = 300;
export const MAX_ANSWER_LENGTH = 400;
export const MAX_SUGGESTIONS = 3;

export const menuQuestionSchema = z.object({
  question: z.string().trim().min(3, 'errors.validation.question').max(MAX_QUESTION_LENGTH),
});

/** What a provider is allowed to return. Anything else is rejected, not repaired. */
export const assistantProposalSchema = z.object({
  answer: z.string().trim().min(1).max(MAX_ANSWER_LENGTH),
  itemIds: z.array(z.string().min(1).max(64)).max(MAX_SUGGESTIONS),
  needsStaff: z.boolean(),
});

export type AssistantProposal = z.infer<typeof assistantProposalSchema>;

export interface MenuAssistantProvider {
  /** Shown to the guest verbatim, so a fixture can never be mistaken for a model. */
  readonly label: string;
  propose(request: {
    question: string;
    items: PublicMenuItem[];
    /** The diner's selected language. Never the operator's. */
    locale?: Locale;
  }): Promise<AssistantProposal>;
}

export interface AssistantAnswer {
  answer: string;
  /** Resolved from the database, so price and description are always trusted. */
  items: PublicMenuItem[];
  needsStaff: boolean;
  providerLabel: string;
}

/**
 * Anything touching allergies, intolerance, contamination or medical need is
 * answered by staff. The check runs before the provider, so no model is ever in
 * the path of a safety claim.
 */
/** Allergy, intolerance or medical framing, whatever food is named. */
const EXPLICIT_SAFETY =
  /\b(allerg\w*|anaphyla\w*|coeliac|celiac|intoleran\w*|cross[-\s]?(contact|contamination)|pregnan\w*|diabet\w*|medication|safe to eat|make me (ill|sick))\b/i;

const ALLERGEN =
  'gluten|lactose|dairy|peanuts?|nuts?|shellfish|crustaceans?|molluscs?|sesame|soya?|wheat|eggs?|milk|fish|vegan|vegetarian|halal|kosher';

/** "gluten free", "nut-free". */
const FREE_FROM = new RegExp(`\\b(${ALLERGEN})[-\\s]?free\\b`, 'i');

/** "without nuts", "no dairy", "does it contain egg", "suitable for vegans". */
const RESTRICTION = new RegExp(
  `\\b(without|free of|free from|no|avoid|contains?|cannot eat|can.?t eat|suitable for)\\b[^.?!]{0,24}?\\b(${ALLERGEN})`,
  'i',
);

/** No link, address or phone number may reach a guest from generated text. */
const CONTACT_PATTERN = /(https?:\/\/|www\.|\b[\w.+-]+@[\w-]+\.[\w.]+\b|\+?\d[\d\s().-]{7,}\d)/i;

/**
 * The two answers no model is ever in the path of.
 *
 * Both are dictionary messages rather than generated text, so the safety
 * refusal reads identically in every language and cannot drift with a model.
 */
const staffAnswer = (locale: Locale) => getTranslator(locale)('assistant.staffAnswer');
const unavailableAnswer = (locale: Locale) => getTranslator(locale)('assistant.unavailable');

export function isSafetyQuestion(question: string): boolean {
  return EXPLICIT_SAFETY.test(question) || FREE_FROM.test(question) || RESTRICTION.test(question);
}

/**
 * Answers a menu question.
 *
 * Fails closed: an unparseable proposal, an item id that is not on today's
 * available menu, or generated contact details all produce the neutral
 * ask-staff answer rather than a repaired one. A provider cannot widen what the
 * guest sees by returning something unexpected.
 */
export async function askMenuAssistant(
  params: { restaurantId: string; question: string; locale?: Locale },
  deps: { provider: MenuAssistantProvider; prisma?: PrismaClient },
): Promise<AssistantAnswer> {
  const { provider } = deps;
  const locale = params.locale ?? DEFAULT_LOCALE;
  const items = await loadAssistantGrounding(params.restaurantId, { prisma: deps.prisma });

  if (isSafetyQuestion(params.question)) {
    return { answer: staffAnswer(locale), items: [], needsStaff: true, providerLabel: provider.label };
  }

  let proposal: AssistantProposal;
  try {
    proposal = assistantProposalSchema.parse(
      await provider.propose({ question: params.question, items, locale }),
    );
  } catch {
    return {
      answer: unavailableAnswer(locale),
      items: [],
      needsStaff: true,
      providerLabel: provider.label,
    };
  }

  if (CONTACT_PATTERN.test(proposal.answer)) {
    return {
      answer: unavailableAnswer(locale),
      items: [],
      needsStaff: true,
      providerLabel: provider.label,
    };
  }

  // An id outside the grounding set means the provider invented something.
  // Reject the whole proposal rather than silently dropping the bad id.
  const byId = new Map(items.map((item) => [item.id, item]));
  const resolved: PublicMenuItem[] = [];
  for (const id of proposal.itemIds) {
    const item = byId.get(id);
    if (!item) {
      return {
        answer: unavailableAnswer(locale),
        items: [],
        needsStaff: true,
        providerLabel: provider.label,
      };
    }
    if (!resolved.some((existing) => existing.id === item.id)) resolved.push(item);
  }

  return {
    answer: proposal.answer,
    items: resolved,
    needsStaff: proposal.needsStaff,
    providerLabel: provider.label,
  };
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'is', 'are', 'do', 'does', 'you', 'your', 'have', 'has', 'any',
  'what', 'which', 'with', 'without', 'for', 'to', 'of', 'in', 'on', 'me', 'my', 'i', 'we', 'can',
  'could', 'would', 'please', 'something', 'recommend', 'suggestion', 'suggestions', 'menu', 'eat',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

/**
 * Local fixture provider. Scores the real menu by word overlap — no model, no
 * network, no invented fact. Its label is shown to the guest so a fixture
 * answer is never mistaken for a live one.
 */
export const fixtureMenuAssistant: MenuAssistantProvider = {
  label: 'Fixture (no model) — local menu matching',

  async propose({ question, items, locale }) {
    const t = getTranslator(locale ?? DEFAULT_LOCALE);
    const words = tokenize(question);

    const scored = items
      .map((item) => {
        const haystack = `${item.name} ${item.description}`.toLowerCase();
        const ingredients = item.allergenStatus === 'VERIFIED' ? item.allergenNotes.toLowerCase() : '';
        let score = 0;
        for (const word of words) {
          if (haystack.includes(word)) score += 2;
          else if (ingredients.includes(word)) score += 1;
        }
        return { item, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
      .slice(0, MAX_SUGGESTIONS);

    if (scored.length === 0) {
      return { answer: t('assistant.fixture.noMatch'), itemIds: [], needsStaff: true };
    }

    // Dish names stay exactly as the kitchen wrote them — the list separator
    // is the only part that changes with the language.
    const names = scored.map((entry) => entry.item.name);

    return {
      answer: t.plural('assistant.fixture.match', names.length, {
        items: listFormat(t.locale, names),
      }),
      itemIds: scored.map((entry) => entry.item.id),
      needsStaff: false,
    };
  },
};

/** "a, b and c" / "أ وب وج", from Intl rather than a hand-built conjunction. */
function listFormat(locale: Locale, names: string[]): string {
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
}
