import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/server/auth/guards';
import { resolveServiceCase } from '@/server/domain/feedback';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = z.object({
  caseId: z.string().trim().min(1).max(64),
  note: z.string().trim().min(3).max(400),
});

/** A manager records how a complaint was handled. Resolution is manual, always. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const staff = await requireStaff();

    const { caseId, note } = await readJson(request, bodySchema);
    await resolveServiceCase({ caseId, note, resolvedBy: staff.displayName });

    return NextResponse.json({ status: 'RESOLVED' });
  } catch (error) {
    return toErrorResponse(error);
  }
}
