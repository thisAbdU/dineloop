import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

/**
 * Shared primitives. Small on purpose: the design system asks for typography,
 * whitespace and honest tables, not a component library.
 */

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
};

const BUTTON_VARIANTS = {
  primary: 'bg-accent text-white border-accent hover:bg-[#284b38]',
  secondary: 'bg-surface text-ink border-border hover:bg-accent-pale',
  quiet: 'bg-transparent text-secondary border-transparent hover:text-ink hover:bg-accent-pale',
  danger: 'bg-surface text-danger border-border hover:bg-[#f7eceb]',
} as const;

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex min-h-[40px] items-center justify-center rounded-[var(--radius-control)] border px-4',
        'text-base font-medium transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-55',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function Field({ label, hint, error, id, className, ...props }: FieldProps) {
  const inputId = id ?? props.name ?? label.toLowerCase().replace(/\s+/g, '-');
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="text-sm text-secondary">
          {hint}
        </p>
      ) : null}
      <input
        id={inputId}
        aria-describedby={cx(hintId, errorId) || undefined}
        aria-invalid={error ? true : undefined}
        className={cx(
          'min-h-[44px] rounded-[var(--radius-control)] border bg-surface px-3 text-base text-ink',
          error ? 'border-danger' : 'border-border',
          className,
        )}
        {...props}
      />
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[var(--radius-panel)] border border-border bg-surface">
      {title ? (
        <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
          <h2 className="text-md font-semibold text-ink">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export type StatusTone = 'neutral' | 'good' | 'review' | 'bad';

const STATUS_TONES: Record<StatusTone, string> = {
  neutral: 'text-secondary',
  good: 'text-success',
  review: 'text-warning',
  bad: 'text-danger',
};

/** A restrained text label, not a badge on every field. */
export function StatusLabel({ tone = 'neutral', children }: { tone?: StatusTone; children: ReactNode }) {
  return <span className={cx('text-sm font-medium', STATUS_TONES[tone])}>{children}</span>;
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="py-8 text-center">
      <p className="text-base font-medium text-ink">{title}</p>
      {description ? <p className="mt-1 text-sm text-secondary">{description}</p> : null}
    </div>
  );
}
