'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field } from '@/components/ui';
import { useT } from '@/i18n/client';

export function LoginForm() {
  const router = useRouter();
  const [status, setStatus] = useState<'idle' | 'submitting'>('idle');
  const [error, setError] = useState<string | null>(null);
  const t = useT();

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
        setError(body?.error?.message ?? t('auth.signIn.failed'));
        setStatus('idle');
        return;
      }

      router.replace('/app');
      router.refresh();
    } catch {
      setError(t('common.errors.network'));
      setStatus('idle');
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4">
      {/* Both are credentials, not prose: left-to-right in either interface. */}
      <Field
        label={t('auth.signIn.username')}
        name="username"
        autoComplete="username"
        required
        dir="ltr"
        defaultValue="manager"
      />
      <Field
        label={t('auth.signIn.password')}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        dir="ltr"
      />

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" disabled={status === 'submitting'} className="mt-2">
        {status === 'submitting' ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
      </Button>

      <p className="text-sm text-secondary">{t('auth.signIn.localOnly')}</p>
    </form>
  );
}
