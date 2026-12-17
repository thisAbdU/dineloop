'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';

export function UnsubscribeForm({ token, venue }: { token: string; venue: string }) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const t = useT();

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
        setError(body?.error?.message ?? t('guest.unsubscribe.error'));
        setStatus('idle');
        return;
      }

      setStatus('done');
    } catch {
      setError(t('guest.rewards.consent.unreachable'));
      setStatus('idle');
    }
  }

  if (status === 'done') {
    return (
      <p className="mt-5 text-base">{t('guest.unsubscribe.done', { venue })}</p>
    );
  }

  return (
    <div className="mt-5">
      <Button variant="primary" disabled={status === 'saving'} onClick={confirm}>
        {status === 'saving' ? t('guest.unsubscribe.submitting') : t('guest.unsubscribe.submit')}
      </Button>
      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
