import { INTL_LOCALE, type Locale } from './locale';

/**
 * Shared display formatters.
 *
 * One place that knows which Intl options each kind of timestamp uses, so the
 * workspace and the table show a date the same way in both languages. The
 * option sets are exactly those the pages used before — only the locale tag
 * changes — so no displayed instant moves.
 *
 * These format for reading. Nothing here is ever parsed back: business values
 * stay integer minor units and UTC instants.
 */

const DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const TIME_OPTIONS: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

/** Day and month with a time: the workspace's "when did this happen" stamp. */
export function formatWhen(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

/** The same, with the year — used where rows can be months apart. */
export function formatWhenWithYear(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { ...DATE_OPTIONS, ...TIME_OPTIONS }).format(value);
}

export function formatDate(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], DATE_OPTIONS).format(value);
}

/** Full month name. Used in email, where the date must not be ambiguous. */
export function formatDateLong(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(value);
}

export function formatTime(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], TIME_OPTIONS).format(value);
}
