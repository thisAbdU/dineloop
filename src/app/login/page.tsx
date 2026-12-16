import { redirect } from 'next/navigation';
import { getStaffSession } from '@/server/auth/guards';
import { getConfig } from '@/server/config';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

/**
 * Two panels: the venue on the left, the form on the right.
 *
 * The left panel reads only from configuration — never the database. This is
 * the page an operator lands on when something is already wrong, so it must
 * still render when the database does not answer.
 */
const CAPABILITIES = [
  'A table QR that seats a guest and opens their menu.',
  'Follow-ups drafted on policy, held for your approval.',
  'Visits, rewards and feedback on one guest timeline.',
];

export default async function LoginPage() {
  if (await getStaffSession()) redirect('/app');

  const { DEMO_MODE, liveSendingAllowed } = getConfig();
  const mode =
    DEMO_MODE === 'live' && liveSendingAllowed ? 'Live sending enabled' : 'Demo mode — nothing is sent';

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col justify-between bg-accent px-6 py-10 text-white sm:px-10 lg:px-14 lg:py-14">
        <div>
          <p className="text-md font-medium tracking-tight">dineloop</p>

          <p className="mt-10 text-xs font-medium uppercase tracking-[0.18em] text-accent-pale lg:mt-16">
            Staff workspace
          </p>
          <p className="mt-3 font-serif text-2xl leading-tight tracking-tight lg:text-3xl">Bella Casa</p>
          <div aria-hidden className="mt-5 h-[3px] w-12 bg-white/40" />

          {/* Hidden on a phone: the sign-in form has to stay above the fold. */}
          <ul className="mt-8 hidden max-w-[34ch] flex-col gap-4 sm:flex lg:mt-10">
            {CAPABILITIES.map((line) => (
              <li key={line} className="border-t border-white/20 pt-4 text-base text-accent-pale">
                {line}
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-8 inline-flex w-fit items-center rounded-[var(--radius-control)] border border-white/25 px-3 py-1.5 text-sm text-accent-pale lg:mt-0">
          {mode}
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-10 sm:px-10 lg:py-14">
        <div className="w-full max-w-md rounded-[var(--radius-panel)] border border-border bg-surface px-6 py-8 sm:px-8">
          <h1 className="text-xl tracking-tight">Sign in to the workspace</h1>
          <p className="mt-1 text-base text-secondary">Staff and owner access.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
