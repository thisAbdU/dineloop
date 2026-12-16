'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';

export function UnsubscribeForm({ token, venue }: { token: string; venue: string }) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setStatus('saving');
    setError(null);
    try {
      const response = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? 'Could not update your preferences. Please ask a member of staff.');
        setStatus('idle');
        return;
      }

      setStatus('done');
    } catch {
      setError('Could not reach the restaurant. Please try again.');
      setStatus('idle');
    }
  }

  if (status === 'done') {
    return (
      <p className="mt-5 text-base">
        You have been unsubscribed. {venue} will not send you promotional email.
      </p>
    );
  }

  return (
    <div className="mt-5">
      <Button variant="primary" disabled={status === 'saving'} onClick={confirm}>
        {status === 'saving' ? 'Updating…' : 'Unsubscribe me'}
      </Button>
      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
