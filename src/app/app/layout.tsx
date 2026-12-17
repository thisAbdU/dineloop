import { redirect } from 'next/navigation';
import { getConfig } from '@/server/config';
import { getStaffSession, getDemoRestaurant } from '@/server/auth/guards';
import { getLocale, getT } from '@/i18n/server';
import { LanguageSwitch } from '@/i18n/language-switch';
import { Avatar } from '@/components/avatar';
import { SignOutButton } from './sign-out-button';
import { WorkspaceNav } from './workspace-nav';

export const dynamic = 'force-dynamic';

/**
 * Staff shell. Every entry here has a real page behind it — a link to a route
 * that does not exist yet would be a dead action.
 */
const NAV = [
  { href: '/app', labelKey: 'staff.nav.overview' },
  { href: '/app/guests', labelKey: 'staff.nav.guests' },
  { href: '/app/orders', labelKey: 'staff.nav.orders' },
  { href: '/app/feedback', labelKey: 'staff.nav.feedback' },
  { href: '/app/automation', labelKey: 'staff.nav.automation' },
  { href: '/app/menu', labelKey: 'staff.nav.menu' },
  { href: '/app/settings', labelKey: 'staff.nav.settings' },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getStaffSession();
  if (!session) redirect('/login');

  const config = getConfig();
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);

  const items = NAV.map((item) => ({ href: item.href, label: t(item.labelKey) }));

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <WorkspaceNav
        items={items}
        restaurantName={restaurant.name}
        label={t('staff.nav.label')}
        openLabel={t('staff.nav.open')}
        closeLabel={t('staff.nav.close')}
      >
        <div className="border-t border-border px-5 py-3 text-sm text-secondary">
          {/* The operator block the design system asks for at the bottom of
              the shell: who is signed in, and what mode they are in. */}
          <div className="flex items-center gap-3">
            <Avatar name={session.displayName} />
            <p dir="auto" className="min-w-0 break-words font-medium text-ink">
              {session.displayName}
            </p>
          </div>
          <p className="mt-2">
            {t('staff.nav.mode', {
              mode: config.DEMO_MODE === 'live' ? t('staff.nav.mode.live') : t('staff.nav.mode.demo'),
            })}
            {config.liveSendingAllowed ? t('staff.nav.sending.live') : t('staff.nav.sending.none')}
          </p>
          <SignOutButton />
          <div className="mt-3">
            <LanguageSwitch current={locale} label={t('common.language')} />
          </div>
        </div>
      </WorkspaceNav>

      <main className="min-w-0 flex-1 px-6 py-6 md:px-8">
        <div className="mx-auto max-w-[1400px]">{children}</div>
      </main>
    </div>
  );
}
