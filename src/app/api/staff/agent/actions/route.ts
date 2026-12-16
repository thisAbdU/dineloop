import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/server/auth/guards';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';
import { approveAction, rejectAction } from '@/server/agent/run';

const bodySchema = z.object({
  actionId: z.string().trim().min(1).max(64),
  decision: z.enum(['approve', 'reject']),
});

/**
 * Approve or reject one proposed follow-up.
 *
 * Approval does not bypass policy: it moves the action to READY and dispatch
 * re-reads consent, cases, reward state and recipient from committed rows
 * before anything is sent.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const staff = await requireStaff();

    const { actionId, decision } = await readJson(request, bodySchema);

    if (decision === 'reject') {
      await rejectAction({ actionId, by: staff.displayName });
      return NextResponse.json({ status: 'REJECTED' });
    }

    const result = await approveAction({ actionId, by: staff.displayName });
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error);
  }
}
