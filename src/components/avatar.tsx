import { cx } from './ui';

/**
 * Initials avatar for a real person.
 *
 * Deliberately not a photograph: the product stores no staff images, and a
 * generated or stock face would be fabricated content. Initials are derived
 * from the name the account actually has.
 *
 * This is an identity mark for the signed-in operator. The design system's ban
 * on avatars is scoped to the automation inbox, where an avatar would
 * anthropomorphise the agent — nothing here represents a model.
 */
export function Avatar({
  name,
  label,
  className,
}: {
  name: string;
  /** Accessible name. Omit for a decorative mark beside the name in text. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      // Either it names itself to a screen reader, or it is hidden from one —
      // never read out as a bare letter next to the name it abbreviates.
      {...(label ? { role: 'img' as const, 'aria-label': label, title: label } : { 'aria-hidden': true })}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full',
        'bg-accent font-medium leading-none text-white',
        'size-9 text-sm',
        className,
      )}
    >
      {initialsFor(name)}
    </span>
  );
}

/**
 * Up to two leading letters.
 *
 * Iterates code points rather than UTF-16 units so a name outside the Basic
 * Multilingual Plane is not cut in half, and leaves the case alone for scripts
 * that have none — `toUpperCase` is a no-op on Arabic, which is what we want.
 */
export function initialsFor(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('');

  // A name made only of whitespace or punctuation still has to render as
  // something; a neutral dot beats an empty circle.
  return letters.toUpperCase() || '·';
}
