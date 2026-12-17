'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '@/i18n/client';

/**
 * Bottom sheet over the native <dialog> element.
 *
 * Using the platform modal rather than a hand-rolled one means focus trapping,
 * Escape to close, inert background content and the backdrop are the browser's
 * job, not ours. Styling lives here; behaviour does not.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-label={title}
      className={[
        'm-0 mt-auto w-full max-w-[560px] rounded-t-[22px] border-0 bg-surface p-0 text-ink',
        'max-h-[88dvh] shadow-[var(--shadow-guest)] backdrop:bg-[rgba(34,41,35,0.45)]',
        'sm:m-auto sm:rounded-[var(--radius-guest)] sm:border sm:border-border',
      ].join(' ')}
    >
      <div className="flex max-h-[88dvh] flex-col">
        {/* Grab handle: the affordance that says "this sheet pulls down". */}
        <span
          aria-hidden
          className="mx-auto mt-3 block h-1 w-10 rounded-full bg-border sm:hidden"
        />
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <h2 className="font-serif text-lg leading-snug">{title}</h2>
            {description ? <p className="mt-1 text-sm text-secondary">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-me-2 -mt-1 min-h-[44px] min-w-[44px] rounded-[var(--radius-guest-pill)] px-3 text-base text-secondary transition-colors duration-150 hover:bg-accent-pale hover:text-ink"
          >
            {t('common.actions.close')}
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </dialog>
  );
}
