'use client';

import { useState } from 'react';


/**
 * Consent withdrawal from the guest's own wallet. The change is a POST and the
 * new state is what the server returns, so the control never shows a preference
 * the database does not hold.
 */
export function ConsentToggle({ initial }: { initial: boolean }) {
  const [allowed, setAllowed] = useState(initial);
  const [status, setStatus] = useState<'idle' | 'saving'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function update(next: boolean) {
    setStatus('saving');
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/guest/consent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ allowed: next }),
      });
      const body = (await response.json().catch(() => null)) as
        | { allowed?: boolean; error?: { message?: string } }
        | null;

      if (!response.ok || typeof body?.allowed !== 'boolean') {
        setError(body?.error?.message ?? 'Could not save that. Please ask a member of staff.');
        setStatus('idle');
        return;
      }

      setAllowed(body.allowed);
      setMessage(
        body.allowed
          ? 'You will receive occasional offers from this restaurant.'
          : 'You will not receive promotional email from this restaurant.',
      );
      setStatus('idle');
    } catch {
      setError('Could not reach the restaurant. Please try again.');
      setStatus('idle');
    }
  }

  return (
    <div className="mt-2">
      <p className="text-base text-secondary">
        {allowed
          ? 'You are receiving occasional offers from this restaurant by email.'
          : 'You are not receiving promotional email from this restaurant.'}
      </p>

      <button
        type="button"
        className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium text-ink transition-colors duration-150 hover:bg-accent-pale disabled:cursor-not-allowed disabled:opacity-50"
        disabled={status === 'saving'}
        onClick={() => update(!allowed)}
      >
        {status === 'saving' ? 'Saving…' : allowed ? 'Stop promotional email' : 'Send me offers'}
      </button>

      <p aria-live="polite" className="mt-2 text-sm text-secondary">
        {message}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
