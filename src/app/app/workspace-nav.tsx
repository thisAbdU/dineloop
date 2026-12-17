'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { cx } from '@/components/ui';

/**
 * Workspace navigation. A permanent sidebar on desktop; on a phone it collapses
 * behind a disclosure button rather than being hidden or clipped.
 *
 * On desktop the sidebar is sticky and exactly one viewport tall, so it stays
 * put while a long guests table or activity list scrolls past. `self-start` is
 * the part that makes it work: a flex child stretches to the row's full height
 * by default, which leaves `sticky` with nothing to travel inside.
 *
 * The sections pane scrolls on its own — without `min-h-0` a flex child
 * refuses to shrink below its content, and the operator block at the bottom
 * would be pushed out of reach on a short window.
 */
export function WorkspaceNav({
  items,
  restaurantName,
  label,
  openLabel,
  closeLabel,
  children,
}: {
  items: ReadonlyArray<{ href: string; label: string }>;
  restaurantName: string;
  /** Accessible name for the landmark, already translated by the server. */
  label: string;
  openLabel: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) => (href === '/app' ? pathname === '/app' : pathname.startsWith(href));

  return (
    <nav
      aria-label={label}
      className={cx(
        'flex w-full shrink-0 flex-col border-b border-border bg-surface',
        'md:w-[224px] md:border-e md:border-b-0',
        'md:sticky md:top-0 md:h-dvh md:self-start',
      )}
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <p className="text-md font-medium tracking-tight text-ink">dineloop</p>
          <p dir="auto" className="text-sm text-secondary">
            {restaurantName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls="workspace-sections"
          className="min-h-[44px] rounded-[var(--radius-control)] border border-border px-3 text-base text-ink md:hidden"
        >
          {open ? closeLabel : openLabel}
        </button>
      </div>

      <div
        id="workspace-sections"
        className={cx(
          'flex-1 flex-col md:flex md:min-h-0 md:overflow-y-auto',
          open ? 'flex' : 'hidden',
        )}
      >
        <ul className="flex flex-1 flex-col gap-0.5 p-3">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className={cx(
                  'flex min-h-[40px] items-center rounded-[var(--radius-control)] px-3 text-base',
                  isActive(item.href)
                    ? 'bg-accent-pale font-medium text-ink'
                    : 'text-ink hover:bg-accent-pale',
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </nav>
  );
}
