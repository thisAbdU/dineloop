'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Sheet } from '@/components/sheet';
import { Field } from '@/components/ui';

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
        setError(body?.error?.message ?? 'Could not add your reward. Please ask a member of staff.');
        setStatus('idle');
        return;
      }

      // The wallet reads the reward from the server rather than from this
      // response, so there is one source of truth for what the guest holds.
      setOpen(false);
      router.push(`/r/${tableSlug}/rewards`);
      router.refresh();
    } catch {
      setError('Could not reach the restaurant. Check your connection, or ask a member of staff.');
      setStatus('idle');
    }
  }

  return (
    <>
      <aside className="mx-5 rounded-[var(--radius-guest)] border border-accent/25 bg-accent-pale px-5 py-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          A welcome offer
        </p>
        <h2 className="mt-2 font-serif text-lg leading-snug text-ink">
          A little something for your next visit
        </h2>
        <p className="mt-2 text-base text-secondary">{terms}</p>
        <p className="mt-1 text-sm text-secondary">Valid for {expirationDays} days. No account needed.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-guest-pill)] bg-accent px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep"
          >
            Add my reward
          </button>
          <a
            href="#menu-start"
            className="inline-flex min-h-[44px] items-center text-base text-secondary underline underline-offset-4 hover:text-ink"
          >
            View menu without joining
          </a>
        </div>
      </aside>
      <span id="menu-start" />

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add your welcome reward"
        description={terms}
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            label="First name"
            name="name"
            autoComplete="given-name"
            required
            maxLength={60}
            error={fieldErrors.name}
          />
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            hint="Used to hold your reward and send it to you if you ask us to."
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
              Email me occasional offers from this restaurant.
              <span className="block text-sm text-secondary">
                Optional. You can stop this at any time from your reward page.
              </span>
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
            {status === 'submitting' ? 'Adding…' : 'Add my reward'}
          </button>

          <p className="text-sm text-secondary">
            We store your first name and email to hold this reward. We never ask for your phone number or
            date of birth, and we do not take payment here.
          </p>
        </form>
      </Sheet>
    </>
  );
}
