'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/en';

type Issue = { row: number; column: string; message: string };
type Change = { externalKey: string; name: string; kind: string; details: string[] };
type Preview = { valid: boolean; issues: Issue[]; rowCount: number; changes: Change[]; untouched: number };
/** Header row first, then one row per day — exactly what the export writes. */
type ReportValues = string[][];

/**
 * Menu import and report export.
 *
 * Both are preview-then-confirm. Nothing is written to the database or to the
 * spreadsheet until an operator has seen exactly what would change.
 */
export function SheetsPanel({ configured }: { configured: boolean }) {
  const router = useRouter();

  const [importBusy, setImportBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [exportBusy, setExportBusy] = useState(false);
  const [days, setDays] = useState(7);
  const [values, setValues] = useState<ReportValues | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const t = useT();

  async function post(url: string, body: unknown) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const parsed = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const failure = parsed?.error as { message?: string } | undefined;
      throw new Error(failure?.message ?? t('staff.settings.requestFailed'));
    }
    return parsed ?? {};
  }

  async function runImport(mode: 'preview' | 'apply') {
    setImportBusy(true);
    setImportError(null);
    setApplied(null);
    try {
      const body = await post('/api/staff/integrations/menu-import', { mode });
      if (mode === 'preview') {
        setPreview(body as unknown as Preview);
      } else {
        const result = body as { created?: number; updated?: number; unchanged?: number; untouched?: number };
        setApplied(
          t('staff.settings.import.applied', {
            created: t.number(result.created ?? 0),
            updated: t.number(result.updated ?? 0),
            unchanged: t.number(result.unchanged ?? 0),
            untouched: t.number(result.untouched ?? 0),
          }),
        );
        setPreview(null);
        router.refresh();
      }
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : t('staff.settings.import.failed'),
      );
    } finally {
      setImportBusy(false);
    }
  }

  async function runExport(mode: 'preview' | 'export') {
    setExportBusy(true);
    setExportError(null);
    setExported(null);
    try {
      const body = await post('/api/staff/integrations/report-export', { mode, days });
      if (mode === 'preview') {
        setValues((body.values as ReportValues) ?? []);
      } else {
        const result = body as { updatedCells?: number; updatedRange?: string; rowCount?: number };
        setExported(
          t('staff.settings.export.done', {
            rows: t.number(result.rowCount ?? 0),
            cells: t.number(result.updatedCells ?? 0),
            // An A1 range is a spreadsheet address, reported as the API gave it.
            range: result.updatedRange ?? t('staff.settings.export.defaultRange'),
          }),
        );
      }
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : t('staff.settings.export.failed'),
      );
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h3 className="text-base font-semibold text-ink">{t('staff.settings.import.title')}</h3>
        <p className="mt-1 max-w-[70ch] text-sm text-secondary">
          {t('staff.settings.import.description')}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => runImport('preview')} disabled={importBusy || !configured}>
            {importBusy ? t('staff.settings.import.reading') : t('staff.settings.import.preview')}
          </Button>
          {preview?.valid ? (
            <Button variant="primary" onClick={() => runImport('apply')} disabled={importBusy}>
              {t('staff.settings.import.apply', { count: t.number(preview.rowCount) })}
            </Button>
          ) : null}
        </div>

        {!configured ? (
          <p className="mt-2 text-sm text-warning">{t('staff.settings.import.notConfigured')}</p>
        ) : null}

        {preview ? (
          <div className="mt-4">
            {preview.issues.length > 0 ? (
              <>
                <p className="text-base font-medium text-danger">
                  {t('staff.settings.import.problems', { count: t.number(preview.issues.length) })}
                </p>
                <ul className="mt-2 max-h-56 overflow-y-auto text-sm text-secondary">
                  {preview.issues.map((issue, index) => (
                    <li key={`${issue.row}-${issue.column}-${index}`} className="py-0.5">
                      {/* Column headers and validation details come from the
                          spreadsheet and the importer: reported as written. */}
                      {t('staff.settings.import.issue', {
                        row: t.number(issue.row),
                        column: issue.column,
                        message: issue.message,
                      })}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="text-base text-ink">
                  {t('staff.settings.import.valid', {
                    count: t.number(preview.rowCount),
                    untouched: t.number(preview.untouched),
                  })}
                </p>
                <ul className="mt-2 max-h-56 overflow-y-auto divide-y divide-border text-sm">
                  {preview.changes.map((change) => (
                    <li key={change.externalKey} className="py-1.5">
                      <span dir="auto" className="text-ink">
                        {change.name}
                      </span>{' '}
                      <span className="text-secondary">
                        {change.details.length > 0
                          ? t('staff.settings.import.changeDetails', {
                              kind: changeKind(t, change.kind),
                              details: change.details.join(', '),
                            })
                          : t('staff.settings.import.change', { kind: changeKind(t, change.kind) })}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : null}

        {applied ? (
          <p aria-live="polite" className="mt-3 text-base text-success">
            {applied}
          </p>
        ) : null}
        {importError ? (
          <p role="alert" className="mt-3 text-base text-danger">
            {importError}
          </p>
        ) : null}
      </section>

      <section className="border-t border-border pt-5">
        <h3 className="text-base font-semibold text-ink">{t('staff.settings.export.title')}</h3>
        <p className="mt-1 max-w-[70ch] text-sm text-secondary">
          {t('staff.settings.export.description')}
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="report-days" className="text-sm font-medium text-ink">
              {t('staff.settings.export.days')}
            </label>
            <input
              id="report-days"
              type="number"
              min={1}
              max={90}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              dir="ltr"
              className="min-h-[44px] w-24 rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base tabular-nums text-ink"
            />
          </div>
          <Button onClick={() => runExport('preview')} disabled={exportBusy}>
            {exportBusy ? t('staff.settings.export.building') : t('staff.settings.export.preview')}
          </Button>
          {values && values.length > 1 ? (
            <Button variant="primary" onClick={() => runExport('export')} disabled={exportBusy || !configured}>
              {t('staff.settings.export.run')}
            </Button>
          ) : null}
        </div>

        {values && values.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-[var(--radius-panel)] border border-border">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-start text-secondary">
                  {/* The exported column headers, exactly as written to the
                      spreadsheet — translating them here would misreport what
                      the sheet actually receives. */}
                  {(values[0] ?? []).map((heading) => (
                    <th key={heading} scope="col" dir="ltr" className="px-3 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {values.slice(1).map((row, index) => (
                  <tr key={index} className="border-b border-border last:border-b-0">
                    {row.map((cell, column) => (
                      <td key={column} dir="ltr" className="px-3 py-1.5 tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {exported ? (
          <p aria-live="polite" className="mt-3 text-base text-success">
            {exported}
          </p>
        ) : null}
        {exportError ? (
          <p role="alert" className="mt-3 text-base text-danger">
            {exportError}
          </p>
        ) : null}
      </section>
    </div>
  );
}

/** CREATE/UPDATE/UNCHANGED to a word; anything new falls back to the raw kind. */
function changeKind(t: ReturnType<typeof useT>, kind: string): string {
  const key = `staff.settings.import.changeKind.${kind}` as MessageKey;
  const label = t(key);
  return label === key ? kind.toLowerCase() : label;
}
