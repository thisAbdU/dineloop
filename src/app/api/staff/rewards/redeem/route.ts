import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/server/auth/guards';
import { redeemReward } from '@/server/domain/rewards';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = z.object({
  code: z.string().trim().min(4).max(32),
  orderId: z.string().trim().min(1).max(64),
});

/**
 * Staff redeem a reward against a completed order. Every rejection reason —
 * wrong guest, expired, already used, same visit that earned it — is decided
 * inside redeemReward's transaction, never here.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const { code, orderId } = await readJson(request, bodySchema);
    const result = await redeemReward({ code, orderId });

    return NextResponse.json({ rewardId: result.rewardId, redeemedAt: result.redeemedAt.toISOString() });
  } catch (error) {
    return toErrorResponse(error);
  }
}
