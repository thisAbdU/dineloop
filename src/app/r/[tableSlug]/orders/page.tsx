import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getGuestSession } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { findTableBySlug } from '@/server/domain/menu';
import { formatMinor } from '@/server/domain/money';
import { EmptyState, StatusLabel, type StatusTone } from '@/components/ui';
import { RefreshWhileOpen } from './refresh-while-open';

export const dynamic = 'force-dynamic';

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

const ORDER_STATE: Record<string, { label: string; tone: StatusTone; detail: string }> = {
  PLACED: {
    label: 'Sent to staff',
    tone: 'review',
    detail: 'A member of staff will confirm this at your table.',
  },
  COMPLETED: { label: 'Completed', tone: 'good', detail: 'Served and closed by staff.' },
  CANCELLED: { label: 'Cancelled', tone: 'bad', detail: 'Staff cancelled this order.' },
};

/**
 * Order status for the current session, enrolled or not.
 *
 * Orders are listed by session rather than by guest so an anonymous diner can
 * still follow their order and leave feedback afterwards.
 */
export default async function OrdersPage({ params }: { params: Promise<{ tableSlug: string }> }) {
  const { tableSlug } = await params;

  const table = await findTableBySlug(tableSlug);
  if (!table) notFound();

  const session = await getGuestSession();
  const orders = session === null ? [] : await db().order.findMany({
    where: { sessionId: session.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      status: true,
      totalMinor: true,
      createdAt: true,
      feedback: { select: { id: true } },
      lines: { select: { id: true, titleSnapshot: true, priceMinorSnapshot: true, quantity: true } },
    },
  });

  const anyOpen = orders.some((order) => order.status === 'PLACED');

  return (
    <main className="mx-auto max-w-[560px] px-5 py-8">
      <p className="text-base text-secondary">
        <Link href={`/r/${tableSlug}`} className="underline underline-offset-4">
          {table.restaurantName}
        </Link>
      </p>
      <h1 className="mt-2 font-serif text-xl">Your orders</h1>
      <p className="mt-1 text-base text-secondary">{table.label}</p>

      {orders.length === 0 ? (
        <EmptyState
          title="No orders from this device yet"
          description="Add something from the menu to send an order request to staff."
        />
      ) : (
        <ul className="mt-6 flex flex-col gap-4">
          {orders.map((order) => {
            const state = ORDER_STATE[order.status] ?? {
              label: order.status,
              tone: 'neutral' as StatusTone,
              detail: '',
            };
            return (
              <li key={order.id} className="overflow-hidden rounded-[var(--radius-guest)] border border-border bg-surface">
                <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3">
                  <div>
                    <StatusLabel tone={state.tone}>{state.label}</StatusLabel>
                    <p className="mt-0.5 text-sm text-secondary">Sent at {TIME.format(order.createdAt)}</p>
                  </div>
                  <span className="text-md font-medium tabular-nums">
                    {formatMinor(order.totalMinor, table.currency)}
                  </span>
                </div>

                <ul className="divide-y divide-border px-5">
                  {order.lines.map((line) => (
                    <li key={line.id} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className="text-base">
                        <span className="tabular-nums text-secondary">{line.quantity}×</span>{' '}
                        {line.titleSnapshot}
                      </span>
                      <span className="text-base tabular-nums text-secondary">
                        {formatMinor(line.priceMinorSnapshot * line.quantity, table.currency)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="border-t border-border px-5 py-3">
                  <p className="text-sm text-secondary">{state.detail}</p>
                  {order.status === 'COMPLETED' ? (
                    order.feedback ? (
                      <p className="mt-2 text-base text-secondary">Thank you for your feedback.</p>
                    ) : (
                      <Link
                        href={`/r/${tableSlug}/feedback/${order.id}`}
                        className="mt-2 inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium transition-colors duration-150 hover:bg-accent-pale"
                      >
                        How was it?
                      </Link>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-8">
        <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
          Back to the menu
        </Link>
      </p>

      {anyOpen ? <RefreshWhileOpen /> : null}
    </main>
  );
}
