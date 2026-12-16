import { getDemoRestaurant } from '@/server/auth/guards';
import { loadStaffMenu } from '@/server/domain/menu';
import { EmptyState } from '@/components/ui';
import { MenuRows } from './menu-rows';

export const dynamic = 'force-dynamic';

export default async function MenuPage() {
  const restaurant = await getDemoRestaurant();
  const items = await loadStaffMenu(restaurant.id);

  const categories = [...new Set(items.map((item) => item.categoryName))];

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">Menu</h1>
        <p className="mt-1 text-base text-secondary">
          {items.length} items · {items.filter((item) => item.available).length} available today
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-border bg-surface">
          <EmptyState title="No menu items" description="Run the seed, or import a menu in phase 05." />
        </div>
      ) : (
        <MenuRows items={items} categories={categories} currency={restaurant.currency} />
      )}

      <p className="mt-5 max-w-[65ch] text-sm text-secondary">
        Items are never deleted here. Past orders snapshot their own title and price, so changing a price
        affects future orders only and never rewrites what a guest was charged.
      </p>
    </>
  );
}
