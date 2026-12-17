import { NextResponse } from 'next/server';
import { z } from 'zod';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { guestContext } from '@/server/http/guest-context';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit } from '@/server/http/rate-limit';
import { getLocale } from '@/i18n/server';

const bodySchema = enrolmentSchema.extend({ tableSlug: z.string().trim().min(1).max(64) });

/** Optional enrolment. Browsing and ordering never reach this route. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    checkRateLimit('guestJoin', clientKey(request), RATE_LIMITS.guestJoin);

    const { tableSlug, ...input } = await readJson(request, bodySchema);
    const { table, session } = await guestContext(tableSlug);

    // The guest's own interface language at the moment of enrolment — not the
    // operator's, and never inferred from the address.
    const result = await enrolGuest({
      restaurantId: table.restaurantId,
      sessionId: session.id,
      input,
      locale: await getLocale(),
    });

    return NextResponse.json({
      guestId: result.guestId,
      reward: {
        code: result.reward.code,
        terms: result.reward.terms,
        expiresAt: result.reward.expiresAt.toISOString(),
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
