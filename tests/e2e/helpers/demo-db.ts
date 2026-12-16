import Database from 'better-sqlite3';
import '../../../src/server/load-env';

/**
 * Reads the demo database directly. Table slugs are opaque hashes, so a browser
 * test has to look one up rather than hardcode it — hardcoding would silently
 * rot the moment the seed changes.
 */
function open() {
  const url = process.env.DATABASE_URL ?? 'file:./prisma/dineloop-demo.db';
  return new Database(url.replace(/^file:/, ''), { readonly: true });
}

export function firstTableSlug(): string {
  const db = open();
  try {
    const row = db.prepare('SELECT slug FROM RestaurantTable ORDER BY label ASC LIMIT 1').get() as
      | { slug: string }
      | undefined;
    if (!row) throw new Error('No tables in the demo database. Run `npm run db:seed`.');
    return row.slug;
  } finally {
    db.close();
  }
}

export function firstAvailableItem(): { id: string; priceMinor: number } {
  const db = open();
  try {
    const row = db
      .prepare('SELECT id, priceMinor FROM MenuItem WHERE available = 1 ORDER BY sortOrder, name LIMIT 1')
      .get() as { id: string; priceMinor: number } | undefined;
    if (!row) throw new Error('No available menu items. Run `npm run db:seed`.');
    return row;
  } finally {
    db.close();
  }
}
