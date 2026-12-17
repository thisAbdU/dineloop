import { EmptyState } from '@/components/ui';
import { getT } from '@/i18n/server';

/** FR01: an invalid table link gets a clear error, not a blank page. */
export default async function TableNotFound() {
  const t = await getT();

  return (
    <main className="mx-auto max-w-[560px] px-5 py-16">
      <EmptyState
        title={t('guest.menu.notFound.title')}
        description={t('guest.menu.notFound.description')}
      />
    </main>
  );
}
