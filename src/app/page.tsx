import { redirect } from 'next/navigation';

/** No marketing landing page: the root is the workspace. */
export default function RootPage() {
  redirect('/app');
}
