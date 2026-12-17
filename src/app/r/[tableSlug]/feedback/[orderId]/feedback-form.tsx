'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { cx } from '@/components/ui';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/en';

const RATINGS = [1, 2, 3, 4, 5] as const;

const MAX_COMMENT = 1000;

/**
 * Five labelled ratings and an optional comment. No incentive is offered for
 * leaving feedback and no rating routes the guest to a public review site.
 */
export function FeedbackForm({ orderId, tableSlug }: { orderId: string; tableSlug: string }) {
  const [rating, setRating] = useState<number | null>(null);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rating === null) {
      setError(t('guest.feedback.chooseRating'));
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
        setError(body?.error?.message ?? t('guest.feedback.error'));
        setStatus('idle');
        return;
      }

      setStatus('sent');
    } catch {
      setError(t('guest.feedback.unreachable'));
      setStatus('idle');
    }
  }

  if (status === 'sent') {
    return (
      <div className="mt-4">
        <p className="text-md font-medium">{t('guest.feedback.thanks')}</p>
        <p className="mt-2 text-base text-secondary">
          {rating !== null && rating <= 2
            ? t('guest.feedback.thanksLow')
            : t('guest.feedback.thanksHigh')}
        </p>
        <p className="mt-5">
          <Link href={`/r/${tableSlug}`} className="text-base text-accent underline underline-offset-4">
            {t('guest.cart.backToMenu')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-5">
      <fieldset>
        <legend className="text-base font-medium">{t('guest.feedback.ratingLegend')}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RATINGS.map((value) => (
            <label
              key={value}
              className={cx(
                'inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--radius-guest-pill)] border px-4 text-base transition-colors duration-150',
                rating === value
                  ? 'border-accent bg-accent-pale font-medium text-ink'
                  : 'border-border bg-surface text-secondary hover:bg-accent-pale',
              )}
            >
              <input
                type="radio"
                name="rating"
                value={value}
                checked={rating === value}
                onChange={() => {
                  setRating(value);
                  setError(null);
                }}
                className="sr-only"
              />
              <span className="tabular-nums">{t.number(value)}</span>
              <span className="ms-2">{t(`guest.feedback.rating.${value}` as MessageKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-col gap-1.5">
        <label htmlFor="comment" className="text-base font-medium">
          {t('guest.feedback.commentLabel')}
        </label>
        <p id="comment-hint" className="text-sm text-secondary">
          {t('guest.feedback.commentHint')}
        </p>
        <textarea
          id="comment"
          name="comment"
          rows={4}
          maxLength={MAX_COMMENT}
          aria-describedby="comment-hint"
          // Free text: a guest may answer in either script whatever the page
          // language is, so the field follows what they actually type.
          dir="auto"
          className="rounded-[var(--radius-guest)] border border-border bg-surface px-3 py-2 text-base text-ink"
        />
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-base text-danger">
          {error}
        </p>
      ) : null}

      <button type="submit" className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50" disabled={status === 'sending'}>
        {status === 'sending' ? t('guest.feedback.sending') : t('guest.feedback.submit')}
      </button>
    </form>
  );
}
