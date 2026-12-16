'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';

/**
 * A manager records how a complaint was handled. There is no automated reply
 * and no draft sent on anyone's behalf — a person owns the response.
 */
export function ResolveCase({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        setError(body?.error?.message ?? 'Could not resolve that case. Please try again.');
        return;
      }

      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <label htmlFor={`note-${caseId}`} className="text-sm font-medium text-ink">
        How was this handled?
      </label>
      <textarea
        id={`note-${caseId}`}
        name="note"
        required
        minLength={3}
        maxLength={400}
        rows={2}
        className="rounded-[var(--radius-control)] border border-border bg-surface px-3 py-2 text-base text-ink"
      />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Mark resolved'}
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
