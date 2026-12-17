'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/en';

/** Statuses with an explanation. Anything else is reported as its raw status. */
const EXPLAINED = ['ACCEPTED', 'SIMULATED', 'BLOCKED', 'FAILED', 'UNKNOWN', 'REJECTED'];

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
  const t = useT();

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
        setError(body?.error?.message ?? t('staff.automation.approvalFailed'));
        return;
      }

      const status = body?.status ?? 'DONE';
      const copy = EXPLAINED.includes(status)
        ? t(`staff.automation.outcomeCopy.${status}` as MessageKey)
        : status;
      // Reason codes stay exactly as the server sent them: they are the audit
      // record, and translating them would break the match with the log.
      setResult(
        body?.reasons?.length
          ? t('staff.automation.outcomeReasons', { copy, reasons: body.reasons.join(', ') })
          : copy,
      );
      router.refresh();
    } catch {
      setError(t('common.errors.network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => send('approve')}>
          {busy ? t('staff.automation.working') : t('staff.automation.approve')}
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => send('reject')}>
          {t('staff.automation.reject')}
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
