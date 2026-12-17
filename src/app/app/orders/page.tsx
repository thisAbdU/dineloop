import Link from 'next/link';
import { getDemoRestaurant } from '@/server/auth/guards';
import { listOrderQueue } from '@/server/domain/orders';
import { formatMinor } from '@/server/domain/money';
import { EmptyState, Panel, StatusLabel, type StatusTone } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatWhen } from '@/i18n/format';
import type { MessageKey } from '@/i18n/en';
import type { Translator } from '@/i18n/translate';
import type { Locale } from '@/i18n/locale';
import { OrderActions } from './order-actions';

export const dynamic = 'force-dynamic';

const STATUS_TONE: Record<string, StatusTone> = {
  PLACED: 'review',
  COMPLETED: 'good',
  CANCELLED: 'bad',
};

export default async function OrdersPage() {
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);
  const orders = await listOrderQueue(restaurant.id);

  const open = orders.filter((order) => order.status === 'PLACED');
  const closed = orders.filter((order) => order.status !== 'PLACED');

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">{t('staff.orders.title')}</h1>
        <p className="mt-1 text-base text-secondary">
          {open.length === 0
            ? t('staff.orders.noneOpen')
            : t.plural('staff.orders.openCount', open.length)}
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title={t('staff.orders.panel.open')}>
          {open.length === 0 ? (
            <EmptyState
              title={t('staff.orders.empty.open.title')}
              description={t('staff.orders.empty.open.description')}
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {open.map((order) => (
                <li key={order.id}>
                  <OrderCard order={order} currency={restaurant.currency} locale={locale} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('staff.orders.panel.closed')}>
          {closed.length === 0 ? (
            <EmptyState title={t('staff.orders.empty.closed.title')} />
          ) : (
            <ul className="flex flex-col gap-4">
              {closed.slice(0, 15).map((order) => (
                <li key={order.id}>
                  <OrderCard order={order} currency={restaurant.currency} locale={locale} t={t} />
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
  locale,
  t,
}: {
  order: Awaited<ReturnType<typeof listOrderQueue>>[number];
  currency: string;
  locale: Locale;
  t: Translator;
}) {
  const known = order.status in STATUS_TONE;
  const tone = STATUS_TONE[order.status] ?? ('neutral' as StatusTone);

  return (
    <article className="rounded-[var(--radius-panel)] border border-border">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <p className="text-base font-medium text-ink">
            <span dir="auto">{order.tableLabel}</span> ·{' '}
            {order.guest ? (
              <Link
                href={`/app/guests/${order.guest.id}`}
                dir="auto"
                className="underline underline-offset-4"
              >
                {order.guest.name}
              </Link>
            ) : (
              <span className="text-secondary">{t('common.anonymousGuest')}</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            {t('staff.orders.sentAt', { time: formatWhen(order.createdAt, locale) })}
            {order.completedAt
              ? t('staff.orders.completedAt', { time: formatWhen(order.completedAt, locale) })
              : ''}
          </p>
        </div>
        <div className="text-end">
          <StatusLabel tone={tone}>
            {known ? t(`staff.orders.status.${order.status}` as MessageKey) : order.status}
          </StatusLabel>
          <p className="text-md font-medium tabular-nums text-ink">
            {formatMinor(order.totalMinor, currency, locale)}
          </p>
        </div>
      </header>

      <ul className="divide-y divide-border px-4">
        {order.lines.map((line) => (
          <li key={line.id} className="flex items-baseline justify-between gap-4 py-2">
            <span className="text-base">
              <span className="tabular-nums text-secondary">{line.quantity}×</span>{' '}
              <span dir="auto">{line.title}</span>
            </span>
            <span className="text-base tabular-nums text-secondary">
              {formatMinor(line.priceMinor * line.quantity, currency, locale)}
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
