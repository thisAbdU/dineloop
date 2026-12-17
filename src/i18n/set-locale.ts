'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { LOCALE_COOKIE, isLocale } from './locale';

/**
 * Persist the interface language.
 *
 * A server action rather than a route handler, so the cookie is set and the
 * tree revalidated in one round trip — the page re-renders in the new language
 * and direction without a client-side navigation that would drop cart state.
 *
 * Nothing here trusts the value: an unrecognised string is ignored rather than
 * written, so a crafted form post cannot put arbitrary text in the cookie that
 * later selects a dictionary.
 */
export async function setLocale(formData: FormData): Promise<void> {
  const value = formData.get('locale');
  if (!isLocale(value)) return;

  const jar = await cookies();
  jar.set(LOCALE_COOKIE, value, {
    path: '/',
    sameSite: 'lax',
    httpOnly: false,
    maxAge: 60 * 60 * 24 * 365,
  });

  revalidatePath('/', 'layout');
}
