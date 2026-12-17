'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';

/**
 * Completion, cancellation and redemption.
 *
 * Every button reports what the server actually returned — "Visit recorded" is
 * shown only when a Visit row was created, and a refused redemption shows the
 * server's reason rather than a generic failure.
 */
export function OrderActions({
  orderId,
  status,
  hasGuest,
  redeemedRewardLast4,
}: {
  orderId: string;
  status: string;
  hasGuest: boolean;
  redeemedRewardLast4: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const t = useT();

  async function post(url: string, body: unknown, onOk: (data: Record<string, unknown>) => string) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;

      if (!response.ok) {
        const message = (data?.error as { message?: string } | undefined)?.message;
        setError(message ?? t('common.errors.generic'));
        return false;
      }

      setResult(onOk(data ?? {}));
      router.refresh();
      return true;
    } catch {
      setError(t('common.errors.network'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function onRedeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '');
    await post('/api/staff/rewards/redeem', { orderId, code }, () => t('staff.orders.redeemed'));
  }

  return (
    <div>
      {status === 'PLACED' ? (
        <div className="flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <p className="w-full text-base text-ink">{t('staff.orders.confirmComplete')}</p>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  post('/api/staff/orders', { orderId, action: 'complete' }, (data) =>
                    data.visitRecorded
                      ? t('staff.orders.completed.visit')
                      : t('staff.orders.completed.anonymous'),
                  ).then((ok) => ok && setConfirming(false))
                }
              >
                {busy ? t('staff.orders.completing') : t('staff.orders.completeNow')}
              </Button>
              <Button disabled={busy} onClick={() => setConfirming(false)}>
                {t('common.actions.back')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" disabled={busy} onClick={() => setConfirming(true)}>
                {t('staff.orders.complete')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  post('/api/staff/orders', { orderId, action: 'cancel' }, () =>
                    t('staff.orders.cancelled'),
                  )
                }
              >
                {t('staff.orders.cancel')}
              </Button>
            </>
          )}
        </div>
      ) : null}

      {status === 'COMPLETED' ? (
        redeemedRewardLast4 ? (
          <p className="text-base text-secondary">
            {t('staff.orders.redeemedAlready', { last4: redeemedRewardLast4 })}
          </p>
        ) : hasGuest ? (
          <form onSubmit={onRedeem} className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`code-${orderId}`} className="text-sm font-medium text-ink">
                {t('staff.orders.redeemLabel')}
              </label>
              <input
                id={`code-${orderId}`}
                name="code"
                required
                maxLength={32}
                placeholder={t('staff.orders.redeemPlaceholder')}
                // An exact code: typed and shown left to right in either
                // interface, and never digit-normalised.
                dir="ltr"
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 font-mono text-base uppercase text-ink"
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? t('staff.orders.checking') : t('staff.orders.redeem')}
            </Button>
          </form>
        ) : (
          <p className="text-base text-secondary">{t('staff.orders.anonymousNoRedeem')}</p>
        )
      ) : null}

      {status === 'CANCELLED' ? (
        <p className="text-base text-secondary">{t('staff.orders.wasCancelled')}</p>
      ) : null}

      <p aria-live="polite" className="mt-2 text-base text-success empty:mt-0">
        {result}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
