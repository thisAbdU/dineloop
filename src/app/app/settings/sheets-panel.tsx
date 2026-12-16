'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui';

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

  async function post(url: string, body: unknown) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const parsed = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const failure = parsed?.error as { message?: string } | undefined;
      throw new Error(failure?.message ?? 'That request failed.');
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
          `${result.created ?? 0} added · ${result.updated ?? 0} updated · ${result.unchanged ?? 0} unchanged · ${result.untouched ?? 0} left untouched`,
        );
        setPreview(null);
        router.refresh();
      }
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'The import failed.');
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
          `Wrote ${result.rowCount ?? 0} row(s), ${result.updatedCells ?? 0} cells to ${result.updatedRange ?? 'the report tab'}`,
        );
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'The export failed.');
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h3 className="text-base font-semibold text-ink">Import the menu</h3>
        <p className="mt-1 max-w-[70ch] text-sm text-secondary">
          Reads the <code>Menu</code> tab. Nothing is written until you confirm, one invalid row blocks the
          whole import, and an item missing from the sheet is left exactly as it is — never deleted.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => runImport('preview')} disabled={importBusy || !configured}>
            {importBusy ? 'Reading…' : 'Preview import'}
          </Button>
          {preview?.valid ? (
            <Button variant="primary" onClick={() => runImport('apply')} disabled={importBusy}>
              Apply {preview.rowCount} row(s)
            </Button>
          ) : null}
        </div>

        {!configured ? (
          <p className="mt-2 text-sm text-warning">
            Not configured. Set GOOGLE_APPLICATION_CREDENTIALS and GOOGLE_SHEET_ID to enable this.
          </p>
        ) : null}

        {preview ? (
          <div className="mt-4">
            {preview.issues.length > 0 ? (
              <>
                <p className="text-base font-medium text-danger">
                  {preview.issues.length} problem(s). Nothing will be imported until they are fixed.
                </p>
                <ul className="mt-2 max-h-56 overflow-y-auto text-sm text-secondary">
                  {preview.issues.map((issue, index) => (
                    <li key={`${issue.row}-${issue.column}-${index}`} className="py-0.5">
                      Row {issue.row}, {issue.column}: {issue.message}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="text-base text-ink">
                  {preview.rowCount} row(s) valid · {preview.untouched} existing item(s) untouched
                </p>
                <ul className="mt-2 max-h-56 overflow-y-auto divide-y divide-border text-sm">
                  {preview.changes.map((change) => (
                    <li key={change.externalKey} className="py-1.5">
                      <span className="text-ink">{change.name}</span>{' '}
                      <span className="text-secondary">
                        — {change.kind.toLowerCase()}
                        {change.details.length > 0 ? `: ${change.details.join(', ')}` : ''}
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
        <h3 className="text-base font-semibold text-ink">Export the retention report</h3>
        <p className="mt-1 max-w-[70ch] text-sm text-secondary">
          One row per business date at the venue timezone, written to the <code>RetentionReport</code> tab.
          Aggregate counts only — no names, addresses, comments or reward codes leave this machine.
          Accepted and simulated follow-ups are counted in separate columns.
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="report-days" className="text-sm font-medium text-ink">
              Days
            </label>
            <input
              id="report-days"
              type="number"
              min={1}
              max={90}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              className="min-h-[44px] w-24 rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base tabular-nums text-ink"
            />
          </div>
          <Button onClick={() => runExport('preview')} disabled={exportBusy}>
            {exportBusy ? 'Building…' : 'Preview rows'}
          </Button>
          {values && values.length > 1 ? (
            <Button variant="primary" onClick={() => runExport('export')} disabled={exportBusy || !configured}>
              Export to the sheet
            </Button>
          ) : null}
        </div>

        {values && values.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-[var(--radius-panel)] border border-border">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-secondary">
                  {(values[0] ?? []).map((heading) => (
                    <th key={heading} scope="col" className="px-3 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {values.slice(1).map((row, index) => (
                  <tr key={index} className="border-b border-border last:border-b-0">
                    {row.map((cell, column) => (
                      <td key={column} className="px-3 py-1.5 tabular-nums">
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
