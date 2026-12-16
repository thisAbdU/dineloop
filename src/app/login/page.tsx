import { redirect } from 'next/navigation';
import { getStaffSession } from '@/server/auth/guards';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await getStaffSession()) redirect('/app');

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <p className="text-md font-medium tracking-tight text-ink">dineloop</p>
      <h1 className="mt-6 text-xl">Sign in to the workspace</h1>
      <p className="mt-1 text-base text-secondary">Bella Casa — staff and owner access.</p>
      <LoginForm />
    </main>
  );
}
