'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const INTERVAL_MS = 10_000;

/**
 * Re-renders the server component while an order is still open, so staff
 * completing it at the till shows up at the table without a manual reload.
 *
 * ponytail: plain interval polling. Correct for one table on a local network;
 * move to SSE or a websocket only if a venue ever runs enough tables for the
 * request count to matter.
 */
export function RefreshWhileOpen() {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, INTERVAL_MS);
    return () => clearInterval(timer);
  }, [router]);

  return null;
}
