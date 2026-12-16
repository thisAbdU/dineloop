import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { listOrderQueue } from '@/server/domain/orders';
import { formatMinor } from '@/server/domain/money';
import { EmptyState, Panel, StatusLabel, type StatusTone } from '@/components/ui';
import { OrderActions } from './order-actions';

export const dynamic = 'force-dynamic';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  PLACED: { label: 'Open', tone: 'review' },
  COMPLETED: { label: 'Completed', tone: 'good' },
  CANCELLED: { label: 'Cancelled', tone: 'bad' },
};

export default async function OrdersPage() {
  const restaurant = await getDemoRestaurant();
  const orders = await listOrderQueue(restaurant.id);

  const open = orders.filter((order) => order.status === 'PLACED');
  const closed = orders.filter((order) => order.status !== 'PLACED');

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">Orders</h1>
        <p className="mt-1 text-base text-secondary">
          {open.length === 0
            ? 'No open orders.'
            : `${open.length} open ${open.length === 1 ? 'order' : 'orders'} waiting to be completed.`}
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title="Open">
          {open.length === 0 ? (
            <EmptyState title="Nothing open" description="Orders sent from a table appear here." />
          ) : (
            <ul className="flex flex-col gap-4">
              {open.map((order) => (
                <li key={order.id}>
                  <OrderCard order={order} currency={restaurant.currency} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recently closed">
          {closed.length === 0 ? (
            <EmptyState title="Nothing closed yet" />
          ) : (
            <ul className="flex flex-col gap-4">
              {closed.slice(0, 15).map((order) => (
                <li key={order.id}>
                  <OrderCard order={order} currency={restaurant.currency} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function OrderCard({
  order,
  currency,
}: {
  order: Awaited<ReturnType<typeof listOrderQueue>>[number];
  currency: string;
}) {
  const status = STATUS[order.status] ?? { label: order.status, tone: 'neutral' as StatusTone };

  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            {order.tableLabel} ·{' '}
            {order.guest ? (
              <Link
                href={`/app/guests/${order.guest.id}`}
                className="underline underline-offset-4"
              >
                {order.guest.name}
              </Link>
            ) : (
              <span className="text-secondary">Anonymous guest</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            Sent {WHEN.format(order.createdAt)}
            {order.completedAt ? ` · completed ${WHEN.format(order.completedAt)}` : ''}
          </p>
        </div>
        <div className="text-right">
          <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
          <p className="text-md font-medium tabular-nums text-ink">
            {formatMinor(order.totalMinor, currency)}
          </p>
        </div>
      </header>

      <ul className="divide-y divide-border px-4">
        {order.lines.map((line) => (
          <li key={line.id} className="flex items-baseline justify-between gap-4 py-2">
            <span className="text-base">
              <span className="tabular-nums text-secondary">{line.quantity}×</span> {line.title}
            </span>
            <span className="text-base tabular-nums text-secondary">
              {formatMinor(line.priceMinor * line.quantity, currency)}
            </span>
          </li>
        ))}
      </ul>

      <div className="border-t border-border px-4 py-3">
        <OrderActions
          orderId={order.id}
          status={order.status}
          hasGuest={order.guest !== null}
          redeemedRewardLast4={order.redeemedRewardLast4}
        />
      </div>
    </article>
  );
}
