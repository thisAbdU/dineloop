import { LOCALES, LOCALE_NAMES, type Locale } from './locale';
import { setLocale } from './set-locale';

/**
 * Language selector.
 *
 * Each language is its own submit button, so the control works without
 * JavaScript and announces itself as a set of choices rather than a combobox
 * that needs a second action to apply. Names are written in their own script —
 * never a flag, which names a country rather than a language.
 *
 * `aria-current` carries the selected state; the visual treatment follows it
 * rather than the other way round.
 */
export function LanguageSwitch({
  current,
  label,
  className,
}: {
  current: Locale;
  label: string;
  className?: string;
}) {
  return (
    <form action={setLocale} className={className}>
      <fieldset className="flex items-center gap-2">
        <legend className="sr-only">{label}</legend>
        {LOCALES.map((locale) => (
          <button
            key={locale}
            type="submit"
            name="locale"
            value={locale}
            lang={locale}
            aria-current={locale === current ? 'true' : undefined}
            className={[
              'min-h-[36px] rounded-[var(--radius-control)] border px-3 text-sm transition-colors duration-150',
              locale === current
                ? 'border-accent bg-accent-pale font-medium text-ink'
                : 'border-border bg-surface text-secondary hover:bg-accent-pale hover:text-ink',
            ].join(' ')}
          >
            {LOCALE_NAMES[locale]}
          </button>
        ))}
      </fieldset>
    </form>
  );
}
