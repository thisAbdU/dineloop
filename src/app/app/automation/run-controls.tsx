'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';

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

  async function run() {
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const response = await fetch('/api/staff/agent/run', { method: 'POST' });
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;

      if (!response.ok) {
        const failure = body?.error as { message?: string } | undefined;
        setError(failure?.message ?? 'The check could not run.');
        return;
      }

      setSummary(body as unknown as Summary);
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Button variant="primary" onClick={run} disabled={busy}>
        {busy ? 'Checking…' : 'Run check'}
      </Button>

      {summary ? (
        <div aria-live="polite" className="mt-3 text-base">
          <p className="text-ink">
            {summary.candidateCount} guests evaluated · {summary.actionCount} proposed ·{' '}
            {summary.skippedCount} skipped
          </p>
          <p className="mt-0.5 text-sm text-secondary">
            {summary.providerLabel} · mode {summary.mode.toLowerCase()} · outcome{' '}
            {summary.outcome.toLowerCase()}
            {summary.error ? ` — ${summary.error}` : ''}
          </p>
          {summary.actionCount === 0 ? (
            <p className="mt-1 text-sm text-secondary">
              Proposing nothing is a normal result: every guest was either outside policy or the
              decision was to skip. The reasons are recorded against the run.
            </p>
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
