import { NextResponse } from 'next/server';
import { z } from 'zod';
import { placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { guestContext } from '@/server/http/guest-context';
import { toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit } from '@/server/http/rate-limit';

const bodySchema = placeOrderSchema.extend({ tableSlug: z.string().trim().min(1).max(64) });

/**
 * Submits an order request. The body carries item ids and quantities only —
 * every price and the total are read from the database inside placeOrder.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    checkRateLimit('orderSubmit', clientKey(request), RATE_LIMITS.orderSubmit);

    const { tableSlug, ...input } = await readJson(request, bodySchema);
    const { table, session } = await guestContext(tableSlug);

    const order = await placeOrder({
      restaurantId: table.restaurantId,
      tableId: table.id,
      sessionId: session.id,
      guestId: session.guestId,
      input,
    });

    return NextResponse.json(order);
  } catch (error) {
    return toErrorResponse(error);
  }
}
