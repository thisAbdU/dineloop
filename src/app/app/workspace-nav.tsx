'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { cx } from '@/components/ui';

/**
 * Workspace navigation. A permanent sidebar on desktop; on a phone it collapses
 * behind a disclosure button rather than being hidden or clipped.
 */
export function WorkspaceNav({
  items,
  restaurantName,
  children,
}: {
  items: ReadonlyArray<{ href: string; label: string }>;
  restaurantName: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) => (href === '/app' ? pathname === '/app' : pathname.startsWith(href));

  return (
    <nav
      aria-label="Workspace"
      className="flex w-full shrink-0 flex-col border-b border-border bg-surface md:w-[224px] md:border-r md:border-b-0"
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <p className="text-md font-medium tracking-tight text-ink">dineloop</p>
          <p className="text-sm text-secondary">{restaurantName}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls="workspace-sections"
          className="min-h-[44px] rounded-[var(--radius-control)] border border-border px-3 text-base text-ink md:hidden"
        >
          {open ? 'Close' : 'Menu'}
        </button>
      </div>

      <div
        id="workspace-sections"
        className={cx('flex-1 flex-col md:flex', open ? 'flex' : 'hidden')}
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
