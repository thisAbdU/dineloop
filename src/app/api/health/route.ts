import { NextResponse } from 'next/server';
import { getConfig, providerReadiness } from '@/server/config';
import { db } from '@/server/db/client';

export const dynamic = 'force-dynamic';

/**
 * Liveness plus an honest readiness report.
 *
 * `providers` reports whether credentials are *present*, never whether a
 * provider call has succeeded — the UI must not render "Connected" from this.
 * No secret, path or connection string appears in the response.
 */
export async function GET() {
  let database: 'ok' | 'error' = 'ok';
  let restaurantCount = 0;

  try {
    restaurantCount = await db().restaurant.count();
  } catch {
    database = 'error';
  }

  let config: ReturnType<typeof getConfig> | null = null;
  let configStatus: 'ok' | 'invalid' = 'ok';
  try {
    config = getConfig();
  } catch {
    configStatus = 'invalid';
  }

  const body = {
    status: database === 'ok' && configStatus === 'ok' ? 'ok' : 'degraded',
    time: new Date().toISOString(),
    config: configStatus,
    database,
    seeded: restaurantCount > 0,
    mode: config?.DEMO_MODE ?? 'unknown',
    liveSendingAllowed: config?.liveSendingAllowed ?? false,
    providers: config ? providerReadiness(config) : null,
  };

  return NextResponse.json(body, { status: body.status === 'ok' ? 200 : 503 });
}
