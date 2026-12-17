'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/en';

type Summary = {
  runId: string;
  trigger: string;
  mode: string;
  modelId: string | null;
  candidateCount: number;
  actionCount: number;
  skippedCount: number;
  outcome: string;
  error: string | null;
  providerLabel: string;
};

/**
 * Run check.
 *
 * Reports the counts the run actually persisted — including a run that
 * proposed nothing, which is a normal and common outcome.
 */
export function RunControls() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  async function run() {
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const response = await fetch('/api/staff/agent/run', { method: 'POST' });
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;

      if (!response.ok) {
        const failure = body?.error as { message?: string } | undefined;
        setError(failure?.message ?? t('staff.automation.runFailed'));
        return;
      }

      setSummary(body as unknown as Summary);
      router.refresh();
    } catch {
      setError(t('common.errors.network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Button variant="primary" onClick={run} disabled={busy}>
        {busy ? t('staff.automation.runChecking') : t('staff.automation.runCheck')}
      </Button>

      {summary ? (
        <div aria-live="polite" className="mt-3 text-base">
          <p className="text-ink">
            {t('staff.automation.runResult', {
              candidates: t.number(summary.candidateCount),
              actions: t.number(summary.actionCount),
              skipped: t.number(summary.skippedCount),
            })}
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            {t('staff.automation.runMeta', {
              // The provider label names a model or the fixture verbatim, so an
              // operator can always tell which one actually answered.
              provider: summary.providerLabel,
              mode: label(t, 'staff.automation.runMode', summary.mode),
              outcome: label(t, 'staff.automation.outcome', summary.outcome),
            })}
            {summary.error ? t('staff.automation.runMetaError', { error: summary.error }) : ''}
          </p>
          {summary.actionCount === 0 ? (
            <p className="mt-1 text-sm text-secondary">{t('staff.automation.proposedNothing')}</p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Enum to label, falling back to the raw value if no key exists for it. */
function label(t: ReturnType<typeof useT>, prefix: string, value: string): string {
  const key = `${prefix}.${value}` as MessageKey;
  const translated = t(key);
  return translated === key ? value : translated;
}
