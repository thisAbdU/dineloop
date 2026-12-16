import { NextResponse } from 'next/server';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin } from '@/server/http/request';
import { resendConfigFromEnv, probeResend } from '@/server/integrations/resend';
import { probeSheets, sheetsConfigFromEnv } from '@/server/integrations/sheets';

/**
 * Read-only readiness probe.
 *
 * This is the only thing that may upgrade a provider from "credentials
 * present" to "connected": an actual successful call. It sends nothing and
 * writes nothing.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();
    await getDemoRestaurant();

    const resendConfig = resendConfigFromEnv();
    const sheetsConfig = sheetsConfigFromEnv();

    const [resend, sheets] = await Promise.all([
      resendConfig ? probeResend(resendConfig) : Promise.resolve(null),
      sheetsConfig ? probeSheets(sheetsConfig) : Promise.resolve(null),
    ]);

    return NextResponse.json({
      resend: resend ?? { ok: false, code: 'NOT_CONFIGURED', message: 'No Resend credentials are configured.' },
      sheets: sheets ?? { ok: false, code: 'NOT_CONFIGURED', message: 'No Sheets credentials are configured.' },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
