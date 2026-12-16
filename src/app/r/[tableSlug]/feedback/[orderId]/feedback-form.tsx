'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { cx } from '@/components/ui';

const RATINGS = [
  { value: 1, label: 'Poor' },
  { value: 2, label: 'Below par' },
  { value: 3, label: 'Fine' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Excellent' },
] as const;

const MAX_COMMENT = 1000;

/**
 * Five labelled ratings and an optional comment. No incentive is offered for
 * leaving feedback and no rating routes the guest to a public review site.
 */
export function FeedbackForm({ orderId, tableSlug }: { orderId: string; tableSlug: string }) {
  const [rating, setRating] = useState<number | null>(null);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rating === null) {
      setError('Please choose a rating.');
      return;
    }

    setStatus('sending');
    setError(null);
    const comment = String(new FormData(event.currentTarget).get('comment') ?? '').trim();

    try {
      const response = await fetch('/api/guest/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId, rating, ...(comment ? { comment } : {}) }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? 'Could not send your feedback. Please tell a member of staff.');
        setStatus('idle');
        return;
      }

      setStatus('sent');
    } catch {
      setError('Could not reach the restaurant. Please tell a member of staff.');
      setStatus('idle');
    }
  }

  if (status === 'sent') {
    return (
      <div className="mt-4">
        <p className="text-md font-medium">Thank you — that has gone to the manager.</p>
        <p className="mt-2 text-base text-secondary">
          {rating !== null && rating <= 2
            ? 'We are sorry it fell short. A manager will look at this personally.'
            : 'We appreciate you taking the time.'}
        </p>
        <p className="mt-5">
          <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
            Back to the menu
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-5">
      <fieldset>
        <legend className="text-base font-medium">Your rating</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RATINGS.map((option) => (
            <label
              key={option.value}
              className={cx(
                'inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--radius-guest-pill)] border px-4 text-base transition-colors duration-150',
                rating === option.value
                  ? 'border-accent bg-accent-pale font-medium text-ink'
                  : 'border-border bg-surface text-secondary hover:bg-accent-pale',
              )}
            >
              <input
                type="radio"
                name="rating"
                value={option.value}
                checked={rating === option.value}
                onChange={() => {
                  setRating(option.value);
                  setError(null);
                }}
                className="sr-only"
              />
              <span className="tabular-nums">{option.value}</span>
              <span className="ml-2">{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-col gap-1.5">
        <label htmlFor="comment" className="text-base font-medium">
          Anything you would like to add?
        </label>
        <p id="comment-hint" className="text-sm text-secondary">
          Optional. This goes to the manager, not to a public review site.
        </p>
        <textarea
          id="comment"
          name="comment"
          rows={4}
          maxLength={MAX_COMMENT}
          aria-describedby="comment-hint"
          className="rounded-[var(--radius-guest)] border border-border bg-surface px-3 py-2 text-base text-ink"
        />
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-base text-danger">
          {error}
        </p>
      ) : null}

      <button type="submit" className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50" disabled={status === 'sending'}>
        {status === 'sending' ? 'Sending…' : 'Send feedback'}
      </button>
    </form>
  );
}
