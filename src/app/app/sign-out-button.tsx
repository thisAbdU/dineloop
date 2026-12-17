'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui';
import { useT } from '@/i18n/client';
import { signOut } from './sign-out-action';

export function SignOutButton() {
  return (
    <form action={signOut}>
      <Submit />
    </form>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  const t = useT();

  return (
    <Button type="submit" variant="quiet" className="mt-2 -ms-3 min-h-[36px] px-3" disabled={pending}>
      {pending ? t('auth.signingOut') : t('auth.signOut')}
    </Button>
  );
}
