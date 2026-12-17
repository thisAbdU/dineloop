import { NextResponse } from 'next/server';
import { requireStaff } from '@/server/auth/guards';
import { AppError, toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin } from '@/server/http/request';
import { RunBusyError, resolveDecisionProvider, resolveDispatcher, runRetentionCheck } from '@/server/agent/run';

/**
 * The Run check action. Calls exactly the same service as the scheduled worker
 * and `npm run agent:once`, so a manual run and a scheduled one persist
 * identically and differ only in `trigger`.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const provider = await resolveDecisionProvider();
    const dispatcher = await resolveDispatcher();
    const summary = await runRetentionCheck({ trigger: 'MANUAL', provider, dispatcher });

    return NextResponse.json({
      ...summary,
      providerLabel: provider.label,
      dispatcherLabel: dispatcher.label,
    });
  } catch (error) {
    if (error instanceof RunBusyError) {
      return toErrorResponse(new AppError('CONFLICT', 'errors.agent.runBusy'));
    }
    return toErrorResponse(error);
  }
}
