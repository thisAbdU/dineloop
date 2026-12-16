import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getConfig } from '@/server/config';
import { db } from '@/server/db/client';
import { verifyPassword } from '@/server/auth/password';
import { STAFF_COOKIE, createStaffSession, sessionCookieOptions } from '@/server/auth/session';
import { toErrorResponse, unauthenticated } from '@/server/http/errors';
import { assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit, clearRateLimit } from '@/server/http/rate-limit';

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    checkRateLimit('staffLogin', clientKey(request), RATE_LIMITS.staffLogin);

    const input = await readJson(request, loginSchema);
    const staff = await db().staffUser.findUnique({
      where: { username: input.username.toLowerCase() },
      select: { id: true, passwordHash: true },
    });

    // Same response for unknown user and wrong password, and the password is
    // still verified against a dummy hash so timing does not reveal existence.
    const passwordHash = staff?.passwordHash ?? getConfig().ADMIN_PASSWORD_HASH;
    const ok = await verifyPassword(input.password, passwordHash);
    if (!staff || !ok) throw unauthenticated('Those details did not match. Please try again.');

    // Authenticated: forget the failure counter for this caller.
    clearRateLimit('staffLogin', clientKey(request));

    const { token, expiresAt } = await createStaffSession(staff.id);
    (await cookies()).set(STAFF_COOKIE, token, sessionCookieOptions(expiresAt, getConfig().APP_BASE_URL));

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
