import { readUnsubscribeToken } from '@/server/domain/consent';
import { db } from '@/server/db/client';
import { getLocale, getT } from '@/i18n/server';
import { DIRECTION } from '@/i18n/locale';
import { LanguageSwitch } from '@/i18n/language-switch';
import { UnsubscribeForm } from './unsubscribe-form';

export const dynamic = 'force-dynamic';

/**
 * Landing page for an unsubscribe link.
 *
 * Opening the link changes nothing — a mail scanner or link preview must not be
 * able to revoke consent. The guest confirms, which POSTs.
 */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [locale, t] = await Promise.all([getLocale(), getT()]);

  const guestId = readUnsubscribeToken(decodeURIComponent(token));
  const guest = guestId
    ? await db().guest.findUnique({
        where: { id: guestId },
        select: { marketingOptIn: true, restaurant: { select: { name: true } } },
      })
    : null;

  return (
    <main dir={DIRECTION[locale]} className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-6 flex justify-end">
        <LanguageSwitch current={locale} label={t('common.language')} />
      </div>
      <h1 className="font-serif text-xl">{t('guest.unsubscribe.title')}</h1>

      {!guest ? (
        <p className="mt-4 text-base text-secondary">{t('guest.unsubscribe.invalid')}</p>
      ) : !guest.marketingOptIn ? (
        <p className="mt-4 text-base text-secondary">
          {t('guest.unsubscribe.already', { venue: guest.restaurant.name })}
        </p>
      ) : (
        <>
          <p className="mt-4 text-base text-secondary">
            {t('guest.unsubscribe.confirm', { venue: guest.restaurant.name })}
          </p>
          <UnsubscribeForm token={decodeURIComponent(token)} venue={guest.restaurant.name} />
        </>
      )}
    </main>
  );
}
