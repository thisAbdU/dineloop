'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';

type Policy = {
  autoMode: boolean;
  rewardExpirationDays: number;
  reminderWindowDays: number;
  cooldownDays: number;
  maxPromosPerGuest30Days: number;
  maxPromosPerRun: number;
  maxPromosPerDay: number;
  offerTerms: string;
};

const NUMBER_FIELDS = [
  { name: 'rewardExpirationDays', label: 'Reward valid for (days)', min: 1, max: 90 },
  { name: 'reminderWindowDays', label: 'Remind within (days of expiry)', min: 1, max: 30 },
  { name: 'cooldownDays', label: 'Cooldown between contacts (days)', min: 1, max: 90 },
  { name: 'maxPromosPerGuest30Days', label: 'Max contacts per guest / 30 days', min: 1, max: 10 },
  { name: 'maxPromosPerRun', label: 'Max follow-ups per run', min: 1, max: 50 },
  { name: 'maxPromosPerDay', label: 'Max follow-ups per day', min: 1, max: 200 },
] as const;

/**
 * Policy editing. The browser's min/max are a courtesy; the same ranges are
 * enforced by Zod on the server, and the response says exactly which fields
 * changed so this form never claims a save that did not happen.
 */
export function PolicyForm({ policy }: { policy: Policy }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    setBusy(true);
    setError(null);
    setMessage(null);
    setFieldErrors({});

    const payload = {
      autoMode: form.get('autoMode') === 'on',
      offerTerms: String(form.get('offerTerms') ?? ''),
      ...Object.fromEntries(
        NUMBER_FIELDS.map((field) => [field.name, Number(form.get(field.name) ?? Number.NaN)]),
      ),
    };

    try {
      const response = await fetch('/api/staff/policy', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => null)) as
        | {
            changes?: Array<{ field: string; from: string; to: string }>;
            error?: { message?: string; details?: { fields?: Record<string, string> } };
          }
        | null;

      if (!response.ok) {
        setFieldErrors(body?.error?.details?.fields ?? {});
        setError(body?.error?.message ?? 'Could not save the policy.');
        return;
      }

      const changes = body?.changes ?? [];
      setMessage(
        changes.length === 0
          ? 'Nothing changed.'
          : `Saved: ${changes.map((change) => `${change.field} ${change.from} → ${change.to}`).join(', ')}`,
      );
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <label className="flex items-start gap-3 text-base">
        <input
          type="checkbox"
          name="autoMode"
          defaultChecked={policy.autoMode}
          className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
        />
        <span>
          Send approved reward reminders without asking
          <span className="block text-sm text-secondary">
            Off by default. Recovery cases always stay review-only, whatever this is set to.
          </span>
        </span>
      </label>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {NUMBER_FIELDS.map((field) => (
          <div key={field.name} className="flex flex-col gap-1.5">
            <label htmlFor={field.name} className="text-sm font-medium text-ink">
              {field.label}
            </label>
            <input
              id={field.name}
              name={field.name}
              type="number"
              min={field.min}
              max={field.max}
              required
              defaultValue={policy[field.name]}
              aria-invalid={fieldErrors[field.name] ? true : undefined}
              className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base tabular-nums text-ink"
            />
            {fieldErrors[field.name] ? (
              <p role="alert" className="text-sm text-danger">
                {fieldErrors[field.name]}
              </p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-1.5">
        <label htmlFor="offerTerms" className="text-sm font-medium text-ink">
          Approved offer wording
        </label>
        <p id="offerTerms-hint" className="text-sm text-secondary">
          This exact text is what a guest sees and what any follow-up may promise. Nothing else may offer
          a discount.
        </p>
        <textarea
          id="offerTerms"
          name="offerTerms"
          rows={2}
          required
          minLength={10}
          maxLength={300}
          defaultValue={policy.offerTerms}
          aria-describedby="offerTerms-hint"
          className="rounded-[var(--radius-control)] border border-border bg-surface px-3 py-2 text-base text-ink"
        />
        {fieldErrors.offerTerms ? (
          <p role="alert" className="text-sm text-danger">
            {fieldErrors.offerTerms}
          </p>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save policy'}
        </Button>
        <p aria-live="polite" className="text-base text-secondary">
          {message}
        </p>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
