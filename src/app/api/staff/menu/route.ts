import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { menuItemUpdateSchema, updateMenuItem } from '@/server/domain/menu';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = menuItemUpdateSchema.extend({
  menuItemId: z.string().trim().min(1).max(64),
});

/** Price and availability only. There is no delete: see updateMenuItem. */
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const { menuItemId, ...input } = await readJson(request, bodySchema);
    const restaurant = await getDemoRestaurant();

    const item = await updateMenuItem({ restaurantId: restaurant.id, menuItemId, input });
    return NextResponse.json({
      id: item.id,
      priceMinor: item.priceMinor,
      available: item.available,
      rewardEligible: item.rewardEligible,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
