'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';

const OUTCOME_COPY: Record<string, string> = {
  ACCEPTED: 'Accepted by the provider. Accepted is not the same as delivered — check the test inbox.',
  SIMULATED: 'Recorded as simulated. Nothing left this machine.',
  BLOCKED: 'Blocked at dispatch: policy no longer permits this send.',
  FAILED: 'The provider refused the send.',
  UNKNOWN: 'The provider did not confirm. Reconcile before retrying — this will not retry itself.',
  REJECTED: 'Rejected. Nothing was sent.',
};

/**
 * Approve or reject one proposed follow-up.
 *
 * Approving re-runs every policy check at dispatch, so a guest who revoked
 * consent after the proposal is still blocked. The result shown is the status
 * the server returned, never an optimistic one.
 */
export function ApprovalControls({ actionId }: { actionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(decision: 'approve' | 'reject') {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch('/api/staff/agent/actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actionId, decision }),
      });
      const body = (await response.json().catch(() => null)) as
        | { status?: string; reasons?: string[]; message?: string; error?: { message?: string } }
        | null;

      if (!response.ok) {
        setError(body?.error?.message ?? 'That could not be completed.');
        return;
      }

      const status = body?.status ?? 'DONE';
      const reasons = body?.reasons?.length ? ` (${body.reasons.join(', ')})` : '';
      setResult(`${OUTCOME_COPY[status] ?? status}${reasons}`);
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => send('approve')}>
          {busy ? 'Working…' : 'Approve'}
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => send('reject')}>
          Reject
        </Button>
      </div>

      <p aria-live="polite" className="mt-2 text-base text-secondary empty:mt-0">
        {result}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-base text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
