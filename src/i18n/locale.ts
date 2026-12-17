/**
 * Locale resolution.
 *
 * Locale lives in a cookie, not in the path. A table QR points at /r/<slug>
 * and must keep doing so — adding a /[locale] segment would invalidate every
 * printed code, break the auth redirect and split the session cookie scope for
 * no benefit the cookie does not already give.
 */

export const LOCALES = ['en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'dineloop_locale';

/** Shown in the language selector. Never a flag: a flag is a country, not a language. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ar: 'العربية' };

export type Direction = 'ltr' | 'rtl';
export const DIRECTION: Record<Locale, Direction> = { en: 'ltr', ar: 'rtl' };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Anything unrecognised falls back, so a hand-edited cookie cannot pick a dictionary. */
export function toLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * The BCP 47 tag handed to Intl.
 *
 * Arabic is pinned to Latin digits. Decision recorded in docs/BUILD_STATUS.md:
 * prices, reward codes, order totals and tabular-nums columns sit beside Latin
 * identifiers throughout this product, and Western digits are the common
 * register for prices across Arabic-speaking markets. Change the one value
 * below to 'ar' for locale-native (Arabic-Indic) digits.
 */
export const INTL_LOCALE: Record<Locale, string> = { en: 'en-GB', ar: 'ar-u-nu-latn' };

/**
 * The tag used for currency only.
 *
 * Two separate reasons this is not INTL_LOCALE:
 *
 *  - English dates read day-first (en-GB) but English money must read en-US,
 *    or Intl renders the venue's USD as "US$12.00" — correct, but not what
 *    this product has always shown.
 *  - The `ar` pattern puts the currency *after* the amount and prefixes the
 *    whole thing with U+200F. Inside a right-to-left line the bidi algorithm
 *    then reorders "US$" to "$US", which is simply wrong, and no amount of
 *    CSS fixes it because it happens below the styling layer. The symbol-first
 *    pattern is a single stable run in either direction.
 *
 * So a price reads "$12.50" in both languages. That is a presentation choice,
 * recorded in docs/BUILD_STATUS.md and worth a native reviewer's opinion; the
 * stored minor units and the configured currency are identical either way, and
 * no amount is ever converted.
 */
export const MONEY_LOCALE: Record<Locale, string> = { en: 'en-US', ar: 'en-US' };
