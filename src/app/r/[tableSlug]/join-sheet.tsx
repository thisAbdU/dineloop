'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Sheet } from '@/components/sheet';
import { Field } from '@/components/ui';
import { useT } from '@/i18n/client';

/**
 * The welcome offer. An inline strip, never a dialog that opens on arrival —
 * the menu is readable without joining and nothing here blocks it.
 */
export function JoinOffer({
  tableSlug,
  terms,
  expirationDays,
}: {
  tableSlug: string;
  terms: string;
  expirationDays: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'submitting'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const t = useT();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('submitting');
    setError(null);
    setFieldErrors({});

    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/guest/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tableSlug,
          name: String(form.get('name') ?? ''),
          email: String(form.get('email') ?? ''),
          marketingOptIn: form.get('marketingOptIn') === 'on',
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: { message?: string; details?: { fields?: Record<string, string> } } }
          | null;
        setFieldErrors(body?.error?.details?.fields ?? {});
        setError(body?.error?.message ?? t('guest.join.error'));
        setStatus('idle');
        return;
      }

      // The wallet reads the reward from the server rather than from this
      // response, so there is one source of truth for what the guest holds.
      setOpen(false);
      router.push(`/r/${tableSlug}/rewards`);
      router.refresh();
    } catch {
      setError(t('common.errors.venueNetwork'));
      setStatus('idle');
    }
  }

  return (
    <>
      <aside className="mx-5 rounded-[var(--radius-guest)] border border-accent/25 bg-accent-pale px-5 py-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          {t('guest.join.eyebrow')}
        </p>
        <h2 className="mt-2 font-serif text-lg leading-snug text-ink">{t('guest.join.heading')}</h2>
        {/* Merchant-authored wording: rendered in its own language and
            direction, never translated and never replaced. */}
        <p dir="auto" className="mt-2 text-base text-secondary">
          {terms}
        </p>
        <p className="mt-1 text-sm text-secondary">
          {t.plural('guest.join.validFor', expirationDays)}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep"
          >
            {t('guest.join.add')}
          </button>
          <a
            href="#menu-start"
            className="inline-flex min-h-[44px] items-center text-base text-secondary underline underline-offset-4 hover:text-ink"
          >
            {t('guest.join.browseWithout')}
          </a>
        </div>
      </aside>
      <span id="menu-start" />

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('guest.join.sheetTitle')}
        description={terms}
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            label={t('guest.join.firstName')}
            name="name"
            autoComplete="given-name"
            required
            maxLength={60}
            error={fieldErrors.name}
          />
          <Field
            label={t('guest.join.email')}
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            // An address is a Latin identifier: typed and shown left to right
            // even when the page runs right to left.
            dir="ltr"
            hint={t('guest.join.emailHint')}
            error={fieldErrors.email}
          />

          <label className="flex items-start gap-3 text-base">
            {/* Unchecked by default and separate from enrolment: the reward does
                not depend on agreeing to marketing email. */}
            <input
              type="checkbox"
              name="marketingOptIn"
              className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
            />
            <span>
              {t('guest.join.consent')}
              <span className="block text-sm text-secondary">{t('guest.join.consentHint')}</span>
            </span>
          </label>

          {error ? (
            <p role="alert" className="text-base text-danger">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={status === 'submitting'}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            {status === 'submitting' ? t('guest.join.adding') : t('guest.join.add')}
          </button>

          <p className="text-sm text-secondary">{t('guest.join.privacy')}</p>
        </form>
      </Sheet>
    </>
  );
}
