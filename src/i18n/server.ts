import { cookies } from 'next/headers';
import { LOCALE_COOKIE, toLocale, type Locale } from './locale';
import { getTranslator, type Translator } from './translate';

/**
 * Locale on the server.
 *
 * Resolved from the cookie on every request, so the server and the client
 * always agree and there is no flash of the wrong language or direction. An
 * explicit choice wins over anything the browser reports: Accept-Language is
 * never consulted once a selection exists.
 */

export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  return toLocale(jar.get(LOCALE_COOKIE)?.value);
}

/** The server-component counterpart of useT(). */
export async function getT(): Promise<Translator> {
  return getTranslator(await getLocale());
}
