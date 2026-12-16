'use client';

import { useState } from 'react';
import { Button, StatusLabel, type StatusTone } from '@/components/ui';

type Probe =
  | { ok: true; listSize?: number; recipientPresent?: boolean; title?: string; tabs?: string[]; hasMenuTab?: boolean; hasReportTab?: boolean }
  | { ok: false; code: string; message: string };

type ProbeResult = { resend: Probe; sheets: Probe };

/**
 * Integration health.
 *
 * "Credentials present" is what the environment tells us. "Connected" is only
 * ever shown after a probe actually succeeded against the provider — presence
 * of a key is never enough.
 */
export function IntegrationsPanel({
  readiness,
}: {
  readiness: Record<'gemini' | 'resend' | 'sheets', 'CONFIGURED' | 'NOT_CONFIGURED'>;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function probe() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch('/api/staff/integrations/probe', { method: 'POST' });
      const body = (await response.json().catch(() => null)) as
        | (ProbeResult & { error?: { message?: string } })
        | null;

      if (!response.ok || !body?.resend) {
        setError(body?.error?.message ?? 'The probe could not run.');
        return;
      }
      setResult(body);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const describe = (name: 'resend' | 'sheets'): { label: string; tone: StatusTone; detail: string } => {
    const probed = result?.[name];
    if (!probed) {
      return readiness[name] === 'CONFIGURED'
        ? {
            label: 'Credentials present',
            tone: 'review',
            detail: 'Not verified. Run the check to find out whether they work.',
          }
        : { label: 'Not configured', tone: 'review', detail: 'No credentials in the environment.' };
    }
    if (probed.ok) {
      return {
        label: 'Connected',
        tone: 'good',
        detail:
          name === 'resend'
            ? `Segment holds ${probed.listSize} contact(s); test mailbox ${probed.recipientPresent ? 'present' : 'MISSING'}.`
            : `"${probed.title}" · tabs: ${(probed.tabs ?? []).join(', ') || 'none'}${
                probed.hasMenuTab && probed.hasReportTab ? '' : ' — a required tab is missing'
              }`,
      };
    }
    return { label: 'Error', tone: 'bad', detail: `${probed.code}: ${probed.message}` };
  };

  return (
    <div>
      <ul className="flex flex-col gap-3">
        <li className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="text-base capitalize text-ink">gemini</span>
            <span className="block text-sm text-secondary">
              Drafts follow-ups. Verified by running a check on the Follow-ups page, not here.
            </span>
          </div>
          <StatusLabel tone={readiness.gemini === 'CONFIGURED' ? 'review' : 'review'}>
            {readiness.gemini === 'CONFIGURED' ? 'Credentials present' : 'Not configured'}
          </StatusLabel>
        </li>

        {(['resend', 'sheets'] as const).map((name) => {
          const state = describe(name);
          return (
            <li key={name} className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="text-base capitalize text-ink">{name}</span>
                <span className="block max-w-[60ch] text-sm text-secondary">{state.detail}</span>
              </div>
              <StatusLabel tone={state.tone}>{state.label}</StatusLabel>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={probe} disabled={busy}>
          {busy ? 'Checking…' : 'Check connections'}
        </Button>
        <p className="text-sm text-secondary">Read-only. Sends nothing and writes nothing.</p>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}

      <p className="mt-4 max-w-[70ch] text-sm text-secondary">
        Until a check succeeds, these report only whether credentials exist in the environment. A key
        being present is not a working connection.
      </p>
    </div>
  );
}
