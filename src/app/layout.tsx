import type { Metadata, Viewport } from 'next';
import './globals.css';
import { DIRECTION } from '@/i18n/locale';
import { getLocale } from '@/i18n/server';
import { getTranslator } from '@/i18n/translate';
import { LocaleProvider } from '@/i18n/client';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

/** Title and description follow the interface language, like every other string. */
export async function generateMetadata(): Promise<Metadata> {
  const t = getTranslator(await getLocale());
  return {
    title: t('common.appName'),
    description: t('common.appDescription'),
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Resolved on the server so `dir` is correct in the first byte of HTML. A
  // client-side flip would paint the page left-to-right and then jump.
  const locale = await getLocale();

  return (
    <html lang={locale} dir={DIRECTION[locale]}>
      <body>
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}
