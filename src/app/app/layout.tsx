import { redirect } from 'next/navigation';
import { getConfig } from '@/server/config';
import { getStaffSession, getDemoRestaurant } from '@/server/auth/guards';
import { SignOutButton } from './sign-out-button';
import { WorkspaceNav } from './workspace-nav';

export const dynamic = 'force-dynamic';

/**
 * Staff shell. Every entry here has a real page behind it — a link to a route
 * that does not exist yet would be a dead action.
 */
const NAV = [
  { href: '/app', label: 'Overview' },
  { href: '/app/guests', label: 'Guests' },
  { href: '/app/orders', label: 'Orders' },
  { href: '/app/feedback', label: 'Feedback' },
  { href: '/app/automation', label: 'Follow-ups' },
  { href: '/app/menu', label: 'Menu' },
  { href: '/app/settings', label: 'Settings' },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getStaffSession();
  if (!session) redirect('/login');

  const config = getConfig();
  const restaurant = await getDemoRestaurant();

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <WorkspaceNav items={NAV} restaurantName={restaurant.name}>
        <div className="border-t border-border px-5 py-3 text-sm text-secondary">
          <p>
            Mode: <span className="font-medium text-ink">{config.DEMO_MODE}</span>
            {config.liveSendingAllowed ? ' · live sending enabled' : ' · no external sends'}
          </p>
          <p className="mt-1">{session.displayName}</p>
          <SignOutButton />
        </div>
      </WorkspaceNav>

      <main className="min-w-0 flex-1 px-6 py-6 md:px-8">
        <div className="mx-auto max-w-[1400px]">{children}</div>
      </main>
    </div>
  );
}
