'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';

/**
 * Printable QR codes for each table.
 *
 * The image is fetched from a staff-only endpoint that renders it server-side
 * from APP_BASE_URL, so what is printed always matches the configured address.
 */
export function TableCodes({
  tables,
  baseUrl,
}: {
  tables: Array<{ id: string; label: string; slug: string }>;
  baseUrl: string;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const t = useT();
  const localOnly = (() => {
    try {
      return new URL(baseUrl).hostname === 'localhost';
    } catch {
      return false;
    }
  })();

  return (
    <div>
      {localOnly ? (
        <p className="mb-4 max-w-[70ch] text-sm text-warning">
          {t('staff.settings.tables.localOnly', { url: baseUrl })}
        </p>
      ) : null}

      <ul className="flex flex-col divide-y divide-border">
        {tables.map((table) => (
          <li key={table.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p dir="auto" className="text-base font-medium text-ink">
                  {table.label}
                </p>
                {/* A URL is never reordered by page direction. */}
                <bdi dir="ltr" className="block truncate text-sm text-secondary">{`${baseUrl}/r/${table.slug}`}</bdi>
              </div>
              <Button onClick={() => setShown(shown === table.id ? null : table.id)}>
                {shown === table.id
                  ? t('staff.settings.tables.hide')
                  : t('staff.settings.tables.show')}
              </Button>
            </div>

            {shown === table.id ? (
              <div className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/staff/tables/${table.slug}/qr`}
                  // A QR code is not a directional symbol: never mirrored.
                  alt={t('staff.settings.tables.qrAlt', { table: table.label })}
                  width={180}
                  height={180}
                  className="rounded-[var(--radius-control)] border border-border bg-white p-2"
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
