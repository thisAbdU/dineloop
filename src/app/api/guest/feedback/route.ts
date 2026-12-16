import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getGuestSession } from '@/server/auth/guards';
import { feedbackSchema, submitFeedback } from '@/server/domain/feedback';
import { toErrorResponse, unauthenticated } from '@/server/http/errors';
import { assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit } from '@/server/http/rate-limit';

const bodySchema = feedbackSchema.extend({ orderId: z.string().trim().min(1).max(64) });

/**
 * Feedback for one completed order. Ownership is checked against the session
 * that placed the order, not against anything in the request.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    checkRateLimit('feedback', clientKey(request), RATE_LIMITS.feedback);

    const { orderId, ...input } = await readJson(request, bodySchema);

    const session = await getGuestSession();
    if (!session) throw unauthenticated('Your session has expired. Reopen the menu from the table QR code.');

    const result = await submitFeedback({ orderId, sessionId: session.id, input });
    return NextResponse.json({ feedbackId: result.feedbackId, caseOpened: result.serviceCaseId !== null });
  } catch (error) {
    return toErrorResponse(error);
  }
}
