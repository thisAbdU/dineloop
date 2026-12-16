import { z } from 'zod';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import { notFound } from '@/server/http/errors';
import { MAX_ORDER_TOTAL_MINOR } from './money';

/**
 * Menu reads for the public table page. Prices and availability always come
 * from these records — never from anything the browser sends back.
 */

export interface PublicMenuItem {
  id: string;
  name: string;
  description: string;
  priceMinor: number;
  available: boolean;
  /** Allergen notes are rendered only when the kitchen has verified them. */
  allergenStatus: string;
  allergenNotes: string;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  items: PublicMenuItem[];
}

export interface PublicTable {
  id: string;
  label: string;
  slug: string;
  restaurantId: string;
  restaurantName: string;
  currency: string;
  timezone: string;
}

/** Resolves a table by its public slug. Returns null so the page can render a 404. */
export async function findTableBySlug(
  slug: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<PublicTable | null> {
  const table = await prisma.restaurantTable.findUnique({
    where: { slug },
    select: {
      id: true,
      label: true,
      slug: true,
      restaurantId: true,
      restaurant: { select: { name: true, currency: true, timezone: true } },
    },
  });
  if (!table) return null;

  return {
    id: table.id,
    label: table.label,
    slug: table.slug,
    restaurantId: table.restaurantId,
    restaurantName: table.restaurant.name,
    currency: table.restaurant.currency,
    timezone: table.restaurant.timezone,
  };
}

/**
 * The full menu, including items that are unavailable today. A real menu shows
 * what the kitchen has run out of; the add control is withheld and the server
 * rejects the item regardless of what the page rendered.
 */
export async function loadMenu(
  restaurantId: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<PublicMenuCategory[]> {
  const categories = await prisma.menuCategory.findMany({
    where: { restaurantId },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      name: true,
      items: {
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          description: true,
          priceMinor: true,
          available: true,
          allergenStatus: true,
          allergenNotes: true,
        },
      },
    },
  });

  return categories.filter((category) => category.items.length > 0);
}

/**
 * The grounding set for the menu assistant: available items only, with the
 * facts the kitchen actually recorded. Nothing else is ever put in front of a
 * model, and nothing outside this set may come back.
 */
export async function loadAssistantGrounding(
  restaurantId: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<PublicMenuItem[]> {
  return prisma.menuItem.findMany({
    where: { restaurantId, available: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      description: true,
      priceMinor: true,
      available: true,
      allergenStatus: true,
      allergenNotes: true,
    },
  });
}

/** Throws NOT_FOUND rather than returning null, for route handlers. */
export async function requireTableBySlug(slug: string, deps?: { prisma?: PrismaClient }): Promise<PublicTable> {
  const table = await findTableBySlug(slug, deps);
  if (!table) throw notFound('That table was not found.');
  return table;
}

export interface StaffMenuItem extends PublicMenuItem {
  categoryName: string;
  externalKey: string;
  rewardEligible: boolean;
  updatedAt: Date;
}

/** Staff menu read: every item, available or not, with its category. */
export async function loadStaffMenu(
  restaurantId: string,
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<StaffMenuItem[]> {
  const items = await prisma.menuItem.findMany({
    where: { restaurantId },
    orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      description: true,
      priceMinor: true,
      available: true,
      allergenStatus: true,
      allergenNotes: true,
      externalKey: true,
      rewardEligible: true,
      updatedAt: true,
      category: { select: { name: true } },
    },
  });

  return items.map(({ category, ...item }) => ({ ...item, categoryName: category.name }));
}

export const menuItemUpdateSchema = z.object({
  /** Minor units. Zero is allowed (a complimentary item); negative is not. */
  priceMinor: z.number().int().min(0).max(MAX_ORDER_TOTAL_MINOR),
  available: z.boolean(),
  rewardEligible: z.boolean(),
});

export type MenuItemUpdate = z.infer<typeof menuItemUpdateSchema>;

/**
 * Updates price and availability.
 *
 * Only these fields: order lines snapshot their own title and price at submit
 * time, so changing a price never rewrites history — and there is deliberately
 * no delete, because a removed item would orphan historical order lines.
 */
export async function updateMenuItem(
  params: { restaurantId: string; menuItemId: string; input: MenuItemUpdate },
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<StaffMenuItem> {
  const existing = await prisma.menuItem.findFirst({
    where: { id: params.menuItemId, restaurantId: params.restaurantId },
    select: { id: true },
  });
  if (!existing) throw notFound('That menu item was not found.');

  await prisma.menuItem.update({ where: { id: existing.id }, data: { ...params.input } });

  const updated = (await loadStaffMenu(params.restaurantId, { prisma })).find(
    (item) => item.id === existing.id,
  );
  if (!updated) throw notFound('That menu item was not found.');
  return updated;
}
