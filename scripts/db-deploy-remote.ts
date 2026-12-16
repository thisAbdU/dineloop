/**
 * Applies `prisma/migrations` to a remote libSQL (Turso) database.
 *
 *   DATABASE_URL="libsql://…" DATABASE_AUTH_TOKEN="…" npm run db:deploy:remote
 *
 * `prisma migrate deploy` cannot do this: its engine rejects a libsql: URL
 * with P1013. The migration files are plain SQLite DDL, so they are applied
 * here through the same driver the app uses.
 *
 * Applied migrations are recorded in `_dineloop_migrations`, so re-running is
 * a no-op and a later migration applies on its own. That table is this
 * script's own ledger — Prisma's `_prisma_migrations` is written by the Prisma
 * CLI and stays authoritative for local file databases.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { loadLocalEnv } from '../src/server/load-env.ts';

loadLocalEnv();

const url = process.env.DATABASE_URL ?? '';
const authToken = process.env.DATABASE_AUTH_TOKEN;

if (!url.startsWith('libsql:') && !url.startsWith('https:')) {
  console.error(
    `DATABASE_URL is "${url}", which is not a remote libSQL database.\n` +
      'For a local file database use `npm run db:deploy` (prisma migrate deploy).',
  );
  process.exit(1);
}
if (!authToken) {
  console.error('DATABASE_AUTH_TOKEN is not set. A remote libSQL database is always authenticated.');
  process.exit(1);
}

const MIGRATIONS_DIR = 'prisma/migrations';
const client = createClient({ url, authToken });

await client.execute(
  'CREATE TABLE IF NOT EXISTS _dineloop_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
);

const applied = new Set(
  (await client.execute('SELECT name FROM _dineloop_migrations')).rows.map((row) => String(row.name)),
);

const pending = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .filter((name) => !applied.has(name));

if (pending.length === 0) {
  console.log(`Up to date — ${applied.size} migration(s) already applied.`);
  process.exit(0);
}

for (const name of pending) {
  const sql = readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
  // executeMultiple runs the file as a script, so no statement splitting here
  // can mangle a semicolon inside a string literal.
  await client.executeMultiple(sql);
  await client.execute({
    sql: 'INSERT INTO _dineloop_migrations (name, applied_at) VALUES (?, ?)',
    args: [name, new Date().toISOString()],
  });
  console.log(`applied ${name}`);
}

console.log(`\n${pending.length} migration(s) applied. Seed with: npm run db:seed`);
