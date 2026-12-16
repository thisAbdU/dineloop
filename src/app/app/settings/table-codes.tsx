'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';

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
          APP_BASE_URL is {baseUrl}, so these codes only open on this machine. Set it to this machine&rsquo;s
          address on the venue network to produce codes a phone can scan.
        </p>
      ) : null}

      <ul className="flex flex-col divide-y divide-border">
        {tables.map((table) => (
          <li key={table.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-medium text-ink">{table.label}</p>
                <p className="truncate text-sm text-secondary">{`${baseUrl}/r/${table.slug}`}</p>
              </div>
              <Button onClick={() => setShown(shown === table.id ? null : table.id)}>
                {shown === table.id ? 'Hide code' : 'Show code'}
              </Button>
            </div>

            {shown === table.id ? (
              <div className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/staff/tables/${table.slug}/qr`}
                  alt={`QR code linking to the menu for ${table.label}`}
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
