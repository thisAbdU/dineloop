import { NextResponse } from 'next/server';
import { z } from 'zod';
import { askMenuAssistant, fixtureMenuAssistant, menuQuestionSchema } from '@/server/agent/menu-assistant';
import type { MenuAssistantProvider } from '@/server/agent/menu-assistant';
import { getConfig } from '@/server/config';
import { requireTableBySlug } from '@/server/domain/menu';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit } from '@/server/http/rate-limit';
import { getLocale } from '@/i18n/server';

const bodySchema = menuQuestionSchema.extend({ tableSlug: z.string().trim().min(1).max(64) });

/**
 * Resolves the assistant provider from configuration.
 *
 * With no key the fixture answers and labels itself as such. There is no silent
 * substitution in either direction: a live failure surfaces as a failure.
 */
async function resolveProvider(): Promise<MenuAssistantProvider> {
  if (!getConfig().GEMINI_API_KEY) return fixtureMenuAssistant;
  const { geminiMenuAssistant } = await import('@/server/agent/gemini');
  return geminiMenuAssistant();
}

/**
 * Menu questions. Every guard in askMenuAssistant — the allergen escalation,
 * the grounding check, the contact-details check — applies to the live model
 * exactly as it applies to the fixture.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    checkRateLimit('menuAssistant', clientKey(request), RATE_LIMITS.menuAssistant);

    const { tableSlug, question } = await readJson(request, bodySchema);
    const table = await requireTableBySlug(tableSlug);

    const result = await askMenuAssistant(
      // The diner's own selected language, read from their cookie — not a
      // stored profile, and not the operator's workspace language.
      { restaurantId: table.restaurantId, question, locale: await getLocale() },
      { provider: await resolveProvider() },
    );

    return NextResponse.json({
      answer: result.answer,
      needsStaff: result.needsStaff,
      providerLabel: result.providerLabel,
      items: result.items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        priceMinor: item.priceMinor,
      })),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
