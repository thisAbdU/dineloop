import { getLocale, getT } from '@/i18n/server';
import { LanguageSwitch } from '@/i18n/language-switch';

/**
 * Guest visual language: warm paper, editorial serif for the venue, generous
 * measure.
 *
 * The column is capped at a readable width rather than filling the viewport —
 * a menu read at 1440px should still look like a menu, not a spreadsheet with
 * the price a thousand pixels from the dish.
 *
 * The language switch sits above the venue name and is reachable from every
 * guest page, because a guest who lands on the wallet or the feedback form
 * should not have to go back to the menu to change language.
 */
export default async function GuestLayout({ children }: { children: React.ReactNode }) {
  const [locale, t] = await Promise.all([getLocale(), getT()]);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[680px]">
        <div className="flex justify-end px-5 pt-4">
          <LanguageSwitch current={locale} label={t('common.language')} />
        </div>
        {children}
      </div>
    </div>
  );
}
