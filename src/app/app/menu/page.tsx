import { getDemoRestaurant } from '@/server/auth/guards';
import { loadStaffMenu } from '@/server/domain/menu';
import { EmptyState } from '@/components/ui';
import { getT } from '@/i18n/server';
import { MenuRows } from './menu-rows';

export const dynamic = 'force-dynamic';

export default async function MenuPage() {
  const [restaurant, t] = await Promise.all([getDemoRestaurant(), getT()]);
  const items = await loadStaffMenu(restaurant.id);

  const categories = [...new Set(items.map((item) => item.categoryName))];

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">{t('staff.menu.title')}</h1>
        <p className="mt-1 text-base text-secondary">
          {t('staff.menu.summary', {
            count: t.number(items.length),
            available: t.number(items.filter((item) => item.available).length),
          })}
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-border bg-surface">
          <EmptyState
            title={t('staff.menu.empty.title')}
            description={t('staff.menu.empty.description')}
          />
        </div>
      ) : (
        <MenuRows items={items} categories={categories} currency={restaurant.currency} />
      )}

      <p className="mt-5 max-w-[65ch] text-sm text-secondary">{t('staff.menu.snapshotNote')}</p>
    </>
  );
}
