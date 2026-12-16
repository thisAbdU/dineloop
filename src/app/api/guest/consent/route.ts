import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionGuest } from '@/server/auth/guards';
import { setMarketingConsent } from '@/server/domain/consent';
import { toErrorResponse, unauthenticated } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = z.object({ allowed: z.boolean() });

/**
 * Marketing consent from the guest's own wallet. The guest id comes from the
 * session row, so a guest can only change their own consent.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { allowed } = await readJson(request, bodySchema);

    const current = await getSessionGuest();
    if (!current) throw unauthenticated('Join first to manage your email preferences.');

    await setMarketingConsent({ guestId: current.guestId, allowed, source: 'GUEST_WALLET' });
    return NextResponse.json({ allowed });
  } catch (error) {
    return toErrorResponse(error);
  }
}
