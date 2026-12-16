import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { cancelOrder, completeOrder } from '@/server/domain/orders';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';

const bodySchema = z.object({
  orderId: z.string().trim().min(1).max(64),
  action: z.enum(['complete', 'cancel']),
});

/**
 * Completing an order is the transition that creates a visit, so it is staff
 * only and the restaurant is resolved on the server — a client cannot complete
 * an order belonging to another venue by changing an id.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const { orderId, action } = await readJson(request, bodySchema);
    const restaurant = await getDemoRestaurant();

    if (action === 'cancel') {
      await cancelOrder({ orderId, restaurantId: restaurant.id });
      return NextResponse.json({ status: 'CANCELLED' });
    }

    const result = await completeOrder({ orderId, restaurantId: restaurant.id });
    return NextResponse.json({
      status: 'COMPLETED',
      visitRecorded: result.visitId !== null,
      spendMinor: result.spendMinor,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
