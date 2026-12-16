'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field } from '@/components/ui';

export function LoginForm() {
  const router = useRouter();
  const [status, setStatus] = useState<'idle' | 'submitting'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('submitting');
    setError(null);

    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/staff/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: String(form.get('username') ?? ''),
          password: String(form.get('password') ?? ''),
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? 'Could not sign in. Please try again.');
        setStatus('idle');
        return;
      }

      router.replace('/app');
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
      setStatus('idle');
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4">
      <Field label="Username" name="username" autoComplete="username" required defaultValue="manager" />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" disabled={status === 'submitting'} className="mt-2">
        {status === 'submitting' ? 'Signing in…' : 'Sign in'}
      </Button>

      <p className="text-sm text-secondary">
        Local demo access only. The password is set from ADMIN_PASSWORD_HASH in your environment.
      </p>
    </form>
  );
}
