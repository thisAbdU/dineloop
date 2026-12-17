'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';

/**
 * A manager records how a complaint was handled. There is no automated reply
 * and no draft sent on anyone's behalf — a person owns the response.
 */
export function ResolveCase({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();

    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/staff/cases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ caseId, note }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? t('staff.feedback.resolveError'));
        return;
      }

      router.refresh();
    } catch {
      setError(t('common.errors.network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <label htmlFor={`note-${caseId}`} className="text-sm font-medium text-ink">
        {t('staff.feedback.handledLabel')}
      </label>
      <textarea
        id={`note-${caseId}`}
        name="note"
        required
        minLength={3}
        maxLength={400}
        rows={2}
        dir="auto"
        className="rounded-[var(--radius-control)] border border-border bg-surface px-3 py-2 text-base text-ink"
      />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? t('common.actions.saving') : t('staff.feedback.markResolved')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-base text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
