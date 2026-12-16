'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';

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
        setError(message ?? 'That did not work. Please try again.');
        return false;
      }

      setResult(onOk(data ?? {}));
      router.refresh();
      return true;
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function onRedeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '');
    await post('/api/staff/rewards/redeem', { orderId, code }, () => 'Reward redeemed against this order.');
  }

  return (
    <div>
      {status === 'PLACED' ? (
        <div className="flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <p className="w-full text-base text-ink">Complete this order and record the visit?</p>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  post('/api/staff/orders', { orderId, action: 'complete' }, (data) =>
                    data.visitRecorded
                      ? 'Completed. Visit recorded for this guest.'
                      : 'Completed. No visit recorded — this was an anonymous order.',
                  ).then((ok) => ok && setConfirming(false))
                }
              >
                {busy ? 'Completing…' : 'Yes, complete'}
              </Button>
              <Button disabled={busy} onClick={() => setConfirming(false)}>
                Back
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" disabled={busy} onClick={() => setConfirming(true)}>
                Complete order
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => post('/api/staff/orders', { orderId, action: 'cancel' }, () => 'Order cancelled.')}
              >
                Cancel order
              </Button>
            </>
          )}
        </div>
      ) : null}

      {status === 'COMPLETED' ? (
        redeemedRewardLast4 ? (
          <p className="text-base text-secondary">
            Reward ending {redeemedRewardLast4} was redeemed against this order.
          </p>
        ) : hasGuest ? (
          <form onSubmit={onRedeem} className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`code-${orderId}`} className="text-sm font-medium text-ink">
                Redeem a reward
              </label>
              <input
                id={`code-${orderId}`}
                name="code"
                required
                maxLength={32}
                placeholder="Code from the guest"
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 font-mono text-base uppercase text-ink"
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Redeem'}
            </Button>
          </form>
        ) : (
          <p className="text-base text-secondary">
            Anonymous order — a reward can only be redeemed for a known guest.
          </p>
        )
      ) : null}

      {status === 'CANCELLED' ? <p className="text-base text-secondary">This order was cancelled.</p> : null}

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
