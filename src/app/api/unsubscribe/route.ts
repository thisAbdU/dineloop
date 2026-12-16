import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readUnsubscribeToken, setMarketingConsent } from '@/server/domain/consent';
import { badRequest, toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = z.object({ token: z.string().trim().min(1).max(512) });

/**
 * Revocation is a POST. The link in an email only opens a confirmation page, so
 * a mail scanner or link preview cannot change a guest's consent.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { token } = await readJson(request, bodySchema);

    const guestId = readUnsubscribeToken(token);
    if (!guestId) throw badRequest('That unsubscribe link is not valid. Please ask a member of staff.');

    await setMarketingConsent({ guestId, allowed: false, source: 'UNSUBSCRIBE_LINK' });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
