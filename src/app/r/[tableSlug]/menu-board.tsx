'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Sheet } from '@/components/sheet';
import { cx } from '@/components/ui';
import { formatMinor } from '@/server/domain/money';
import type { PublicMenuCategory, PublicMenuItem } from '@/server/domain/menu';
import { useT } from '@/i18n/client';
import { AssistantSheet } from './assistant-sheet';

type Cart = Record<string, number>;

const MAX_PER_ITEM = 10;

/** Guest-side button. Larger, rounder and warmer than the staff primitive. */
function GuestButton({
  variant = 'secondary',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] px-5',
        'text-base font-medium transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-accent text-white hover:bg-accent-deep',
        variant === 'secondary' && 'border border-border bg-surface text-ink hover:bg-accent-pale',
        variant === 'quiet' && 'text-secondary hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}

export function MenuBoard({
  tableSlug,
  currency,
  categories,
}: {
  tableSlug: string;
  currency: string;
  categories: PublicMenuCategory[];
}) {
  const [cart, setCart] = useState<Cart>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sentOrderId, setSentOrderId] = useState<string | null>(null);
  const t = useT();

  // One key per submission attempt. Retrying after a failed send reuses it, so
  // a request that actually reached the server cannot become a second order.
  const idempotencyKey = useRef<string>(crypto.randomUUID());

  const itemsById = useMemo(() => {
    const map = new Map<string, PublicMenuItem>();
    for (const category of categories) for (const item of category.items) map.set(item.id, item);
    return map;
  }, [categories]);

  const lines = Object.entries(cart)
    .filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => ({ item: itemsById.get(id)!, quantity }))
    .filter((line) => line.item !== undefined);

  const count = lines.reduce((total, line) => total + line.quantity, 0);
  // Shown for orientation only. The server recomputes the real total from the
  // database and that figure is what the order is created with.
  const estimatedMinor = lines.reduce((total, line) => total + line.item.priceMinor * line.quantity, 0);

  function change(itemId: string, delta: number) {
    setCart((current) => {
      const next = Math.min(MAX_PER_ITEM, Math.max(0, (current[itemId] ?? 0) + delta));
      const updated = { ...current, [itemId]: next };
      if (next === 0) delete updated[itemId];
      return updated;
    });
    setStatus('idle');
    setError(null);
  }

  async function send() {
    setStatus('sending');
    setError(null);
    try {
      const response = await fetch('/api/guest/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tableSlug,
          idempotencyKey: idempotencyKey.current,
          lines: lines.map((line) => ({ menuItemId: line.item.id, quantity: line.quantity })),
        }),
      });

      const body = (await response.json().catch(() => null)) as
        | { id?: string; error?: { message?: string } }
        | null;

      if (!response.ok || !body?.id) {
        setError(body?.error?.message ?? t('guest.cart.error'));
        setStatus('idle');
        return;
      }

      setSentOrderId(body.id);
      setStatus('sent');
      setCart({});
      idempotencyKey.current = crypto.randomUUID();
    } catch {
      setError(t('common.errors.venueNetwork'));
      setStatus('idle');
    }
  }

  return (
    <>
      <nav
        aria-label={t('guest.menu.sections')}
        className="sticky top-0 z-10 border-b border-border/70 bg-paper/90 backdrop-blur-[6px]"
      >
        <ul className="flex gap-2 overflow-x-auto px-5 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {categories.map((category) => (
            <li key={category.id}>
              <a
                href={`#category-${category.id}`}
                dir="auto"
                className="inline-flex min-h-[40px] items-center whitespace-nowrap rounded-[var(--radius-guest-pill)] border border-border bg-surface px-4 text-base text-ink transition-colors duration-150 hover:border-accent hover:bg-accent-pale"
              >
                {category.name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="px-5 pt-5">
        <button
          type="button"
          onClick={() => setAssistantOpen(true)}
          className="inline-flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-guest)] border border-border bg-surface px-5 text-base text-ink transition-colors duration-150 hover:border-accent hover:bg-accent-pale"
        >
          <span className="font-medium">{t('guest.menu.askAssistant')}</span>
          {/* A direction-dependent arrow: it means "onwards", so it follows the
              reading direction rather than pointing out of the page in Arabic. */}
          <span aria-hidden className="text-secondary rtl:-scale-x-100">
            →
          </span>
        </button>
      </div>

      <main className={count > 0 ? 'pb-32' : 'pb-14'}>
        {categories.map((category) => (
          <section key={category.id} id={`category-${category.id}`} className="scroll-mt-20 px-5 pt-9">
            <h2 dir="auto" className="font-serif text-xl tracking-[-0.01em] text-ink">
              {category.name}
            </h2>

            <ul className="mt-4 flex flex-col gap-3">
              {category.items.map((item) => (
                <li
                  key={item.id}
                  className={cx(
                    'rounded-[var(--radius-guest)] border bg-surface px-4 py-4 transition-colors duration-150',
                    item.available ? 'border-border' : 'border-border/60 bg-surface/60',
                  )}
                >
                  {/* Price and the add control share the right column, so a card
                      is as tall as its text and no taller. */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      {/* Kitchen-authored text. It is whatever language the
                          menu was written in — often not the one the guest
                          picked — so each block reads in its own direction
                          rather than inheriting the page's. */}
                      <p
                        dir="auto"
                        className={cx(
                          'text-md font-medium',
                          item.available ? 'text-ink' : 'text-secondary line-through decoration-1',
                        )}
                      >
                        {item.name}
                      </p>
                      <p dir="auto" className="mt-1 text-base leading-[1.5] text-secondary">
                        {item.description}
                      </p>
                      {item.allergenStatus === 'VERIFIED' && item.allergenNotes ? (
                        <p dir="auto" className="mt-1.5 text-sm text-secondary">
                          {item.allergenNotes}
                        </p>
                      ) : null}
                      {!item.available ? (
                        <p className="mt-1.5 text-sm font-medium text-warning">
                          {t('guest.menu.unavailable')}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2.5">
                      <span
                        className={cx(
                          'text-md font-semibold tabular-nums',
                          item.available ? 'text-accent' : 'text-secondary',
                        )}
                      >
                        {formatMinor(item.priceMinor, currency, t.locale)}
                      </span>
                      {item.available ? (
                        cart[item.id] ? (
                          <Stepper
                            label={item.name}
                            quantity={cart[item.id]!}
                            onChange={(delta) => change(item.id, delta)}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => change(item.id, 1)}
                            aria-label={t('guest.menu.addItem', { item: item.name })}
                            className="inline-flex size-11 items-center justify-center rounded-full bg-accent text-xl leading-none text-white transition-colors duration-150 hover:bg-accent-deep"
                          >
                            <span aria-hidden>+</span>
                          </button>
                        )
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>

      {count > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-4">
          <div className="mx-auto flex max-w-[560px] items-center justify-between gap-4 rounded-full border border-border bg-surface py-2.5 ps-6 pe-2.5 shadow-[var(--shadow-guest)]">
            <p className="text-base">
              <span className="font-medium text-ink">{t.plural('guest.cart.count', count)}</span>
              <span className="block text-sm text-secondary">
                {t('guest.cart.approximate', {
                  amount: formatMinor(estimatedMinor, currency, t.locale),
                })}
              </span>
            </p>
            <GuestButton variant="primary" onClick={() => setReviewOpen(true)}>
              {t('guest.cart.review')}
            </GuestButton>
          </div>
        </div>
      ) : null}

      <Sheet
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title={t('guest.cart.title')}
        description={t('guest.cart.description')}
      >
        {status === 'sent' ? (
          <div>
            <p className="font-serif text-lg text-ink">{t('guest.cart.sent.title')}</p>
            <p className="mt-2 text-base text-secondary">{t('guest.cart.sent.detail')}</p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Link
                href={`/r/${tableSlug}/orders`}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium text-ink hover:bg-accent-pale"
              >
                {t('guest.cart.track')}
              </Link>
              <GuestButton
                onClick={() => {
                  setStatus('idle');
                  setReviewOpen(false);
                }}
              >
                {t('guest.cart.backToMenu')}
              </GuestButton>
            </div>
            {sentOrderId ? (
              <p className="sr-only">{t('guest.cart.sent.recorded', { id: sentOrderId })}</p>
            ) : null}
          </div>
        ) : lines.length === 0 ? (
          <p className="text-base text-secondary">{t('guest.cart.empty')}</p>
        ) : (
          <div>
            <ul className="flex flex-col gap-2">
              {lines.map((line) => (
                <li
                  key={line.item.id}
                  className="flex items-center justify-between gap-4 rounded-[var(--radius-guest)] border border-border px-4 py-3"
                >
                  <div className="min-w-0">
                    <p dir="auto" className="text-base font-medium text-ink">
                      {line.item.name}
                    </p>
                    <p className="text-sm font-medium text-accent">
                      {t('guest.cart.eachPrice', {
                        amount: formatMinor(line.item.priceMinor, currency, t.locale),
                      })}
                    </p>
                  </div>
                  <Stepper
                    label={line.item.name}
                    quantity={line.quantity}
                    onChange={(delta) => change(line.item.id, delta)}
                  />
                </li>
              ))}
            </ul>

            <div className="mt-5 flex items-baseline justify-between border-t border-border pt-4">
              <span className="text-base text-secondary">{t('guest.cart.estimatedSubtotal')}</span>
              <span className="font-serif text-lg tabular-nums text-accent">
                {formatMinor(estimatedMinor, currency, t.locale)}
              </span>
            </div>
            <p className="mt-1 text-sm text-secondary">{t('guest.cart.finalAmountNote')}</p>

            {error ? (
              <p role="alert" className="mt-4 text-base text-danger">
                {error}
              </p>
            ) : null}

            <GuestButton
              variant="primary"
              className="mt-5 w-full"
              disabled={status === 'sending'}
              onClick={send}
            >
              {status === 'sending' ? t('guest.cart.sending') : t('guest.cart.send')}
            </GuestButton>
          </div>
        )}
      </Sheet>

      <AssistantSheet
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        tableSlug={tableSlug}
        currency={currency}
        onAdd={(itemId) => change(itemId, 1)}
      />
    </>
  );
}

function Stepper({
  label,
  quantity,
  onChange,
}: {
  label: string;
  quantity: number;
  onChange: (delta: number) => void;
}) {
  const t = useT();

  return (
    <div className="flex items-center rounded-[var(--radius-guest-pill)] border border-border bg-surface">
      <button
        type="button"
        onClick={() => onChange(-1)}
        aria-label={t('guest.menu.removeOne', { item: label })}
        className="min-h-[44px] min-w-[44px] rounded-s-[var(--radius-guest-pill)] text-lg text-ink transition-colors duration-150 hover:bg-accent-pale"
      >
        −
      </button>
      <span aria-live="polite" className="min-w-[2.5ch] text-center text-base font-medium tabular-nums">
        {quantity}
      </span>
      <button
        type="button"
        onClick={() => onChange(1)}
        disabled={quantity >= MAX_PER_ITEM}
        aria-label={t('guest.menu.addOne', { item: label })}
        className="min-h-[44px] min-w-[44px] rounded-e-[var(--radius-guest-pill)] text-lg text-ink transition-colors duration-150 hover:bg-accent-pale disabled:opacity-40"
      >
        +
      </button>
    </div>
  );
}
