'use client';

import { useState, type FormEvent } from 'react';
import { Sheet } from '@/components/sheet';
import { Field } from '@/components/ui';
import { formatMinor } from '@/server/domain/money';

type Suggestion = { id: string; name: string; description: string; priceMinor: number };
type Answer = { answer: string; items: Suggestion[]; needsStaff: boolean; providerLabel: string };

/**
 * Menu assistant. A bottom sheet beside the menu, not a chat screen.
 *
 * Suggested items are never added automatically — the guest taps Add. The
 * answer is rendered as text, never as markup, and every price comes from the
 * server's own record of the item.
 */
export function AssistantSheet({
  open,
  onClose,
  tableSlug,
  currency,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  tableSlug: string;
  currency: string;
  onAdd: (itemId: string) => void;
}) {
  const [status, setStatus] = useState<'idle' | 'asking'>('idle');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = String(new FormData(event.currentTarget).get('question') ?? '');
    setStatus('asking');
    setError(null);
    setAnswer(null);
    setAdded([]);

    try {
      const response = await fetch('/api/guest/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tableSlug, question }),
      });
      const body = (await response.json().catch(() => null)) as
        | (Answer & { error?: { message?: string } })
        | null;

      if (!response.ok || !body?.answer) {
        setError(body?.error?.message ?? 'Could not answer that right now. Please ask a member of staff.');
        setStatus('idle');
        return;
      }

      setAnswer(body);
      setStatus('idle');
    } catch {
      setError('Could not reach the restaurant. Please ask a member of staff.');
      setStatus('idle');
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Menu assistant"
      description="Answers come from this restaurant's own menu records."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field
          label="What would you like to know?"
          name="question"
          required
          maxLength={300}
          placeholder="Something light to start?"
        />
        <button type="submit" className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50" disabled={status === 'asking'}>
          {status === 'asking' ? 'Checking the menu…' : 'Ask'}
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-4 text-base text-danger">
          {error}
        </p>
      ) : null}

      {status === 'asking' ? <p className="mt-4 text-base text-secondary">Checking the menu…</p> : null}

      {answer ? (
        <div className="mt-5 border-t border-border pt-4">
          <p className="text-base">{answer.answer}</p>

          {answer.needsStaff ? (
            <p className="mt-2 text-base font-medium text-warning">
              Please confirm this with a member of staff.
            </p>
          ) : null}

          {answer.items.length > 0 ? (
            <ul className="mt-4 divide-y divide-border border-y border-border">
              {answer.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-base font-medium">{item.name}</p>
                    <p className="text-sm text-secondary">{item.description}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span className="text-base font-semibold tabular-nums text-accent">
                      {formatMinor(item.priceMinor, currency)}
                    </span>
                    <button
                      type="button"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] border border-border bg-surface px-5 text-base font-medium text-ink transition-colors duration-150 hover:bg-accent-pale disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => {
                        onAdd(item.id);
                        setAdded((current) => [...current, item.id]);
                      }}
                      aria-label={`Add ${item.name}`}
                    >
                      {added.includes(item.id) ? 'Added' : 'Add'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <p className="mt-4 text-sm text-secondary">
            {answer.providerLabel}. Allergen and preparation questions are always answered by staff.
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}
