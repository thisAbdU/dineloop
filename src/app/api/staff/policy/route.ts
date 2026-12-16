import { NextResponse } from 'next/server';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { policyUpdateSchema, updatePolicy } from '@/server/domain/policy';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

/**
 * Policy edits. Ranges are enforced by the schema in the domain layer, and the
 * response reports exactly which fields moved so the UI never says "Saved" for
 * a no-op.
 */
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const staff = await requireStaff();

    const input = await readJson(request, policyUpdateSchema);
    const restaurant = await getDemoRestaurant();

    const changes = await updatePolicy({
      restaurantId: restaurant.id,
      input,
      changedBy: staff.displayName,
    });

    return NextResponse.json({ changes });
  } catch (error) {
    return toErrorResponse(error);
  }
}
