'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui';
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

  return (
    <Button type="submit" variant="quiet" className="mt-2 -ml-3 min-h-[36px] px-3" disabled={pending}>
      {pending ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
