'use client';

import { useState } from 'react';
import { Button, StatusLabel, type StatusTone } from '@/components/ui';
import { useT } from '@/i18n/client';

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
  const t = useT();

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
        setError(body?.error?.message ?? t('staff.settings.integrations.probeFailed'));
        return;
      }
      setResult(body);
    } catch {
      setError(t('common.errors.network'));
    } finally {
      setBusy(false);
    }
  }

  const describe = (name: 'resend' | 'sheets'): { label: string; tone: StatusTone; detail: string } => {
    const probed = result?.[name];
    if (!probed) {
      return readiness[name] === 'CONFIGURED'
        ? {
            label: t('staff.settings.integrations.credentialsPresent'),
            tone: 'review',
            detail: t('staff.settings.integrations.notVerified'),
          }
        : {
            label: t('staff.settings.integrations.notConfigured'),
            tone: 'review',
            detail: t('staff.settings.integrations.noCredentials'),
          };
    }
    if (probed.ok) {
      return {
        label: t('staff.settings.integrations.connected'),
        tone: 'good',
        detail:
          name === 'resend'
            ? t('staff.settings.integrations.resendDetail', {
                count: t.number(probed.listSize ?? 0),
                presence: probed.recipientPresent
                  ? t('staff.settings.integrations.mailboxPresent')
                  : t('staff.settings.integrations.mailboxMissing'),
              })
            : t('staff.settings.integrations.sheetsDetail', {
                // The spreadsheet's own title and tab names, as the provider
                // reports them — never translated.
                title: probed.title ?? '',
                tabs:
                  (probed.tabs ?? []).join(', ') || t('staff.settings.integrations.noTabs'),
              }) +
              (probed.hasMenuTab && probed.hasReportTab
                ? ''
                : t('staff.settings.integrations.sheetsMissingTab')),
      };
    }
    // A provider error code and message are diagnostics, reported verbatim.
    return {
      label: t('staff.settings.integrations.error'),
      tone: 'bad',
      detail: t('staff.settings.integrations.errorDetail', {
        code: probed.code,
        message: probed.message,
      }),
    };
  };

  return (
    <div>
      <ul className="flex flex-col gap-3">
        <li className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            {/* Provider names are brands, not words to translate. */}
            <bdi dir="ltr" className="text-base capitalize text-ink">
              gemini
            </bdi>
            <span className="block text-sm text-secondary">
              {t('staff.settings.integrations.gemini.detail')}
            </span>
          </div>
          <StatusLabel tone="review">
            {readiness.gemini === 'CONFIGURED'
              ? t('staff.settings.integrations.credentialsPresent')
              : t('staff.settings.integrations.notConfigured')}
          </StatusLabel>
        </li>

        {(['resend', 'sheets'] as const).map((name) => {
          const state = describe(name);
          return (
            <li key={name} className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <bdi dir="ltr" className="text-base capitalize text-ink">
                  {name}
                </bdi>
                <span className="block max-w-[60ch] text-sm text-secondary">{state.detail}</span>
              </div>
              <StatusLabel tone={state.tone}>{state.label}</StatusLabel>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={probe} disabled={busy}>
          {busy
            ? t('staff.settings.integrations.checking')
            : t('staff.settings.integrations.check')}
        </Button>
        <p className="text-sm text-secondary">{t('staff.settings.integrations.readOnly')}</p>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-base text-danger">
          {error}
        </p>
      ) : null}

      <p className="mt-4 max-w-[70ch] text-sm text-secondary">
        {t('staff.settings.integrations.footnote')}
      </p>
    </div>
  );
}
