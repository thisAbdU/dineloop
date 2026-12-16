/**
 * Writes a real QR code per seeded table, for staff to print and put on tables.
 *
 * The encoded URL is built from APP_BASE_URL, so pointing that at the dev
 * machine's LAN address produces codes a phone on the same network can open.
 *
 *   npm run qr
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { loadLocalEnv } from '../src/server/load-env.ts';
import { createPrismaClient } from '../src/server/db/client.ts';
import { getConfig } from '../src/server/config.ts';

loadLocalEnv();

const OUT_DIR = 'tmp/qr';

async function main() {
  const config = getConfig();
  const prisma = createPrismaClient(config.DATABASE_URL);

  const tables = await prisma.restaurantTable.findMany({
    orderBy: { label: 'asc' },
    select: { label: true, slug: true, restaurant: { select: { name: true } } },
  });

  if (tables.length === 0) {
    console.error('No tables found. Run `npm run db:migrate && npm run db:seed` first.');
    process.exit(1);
  }

  mkdirSync(OUT_DIR, { recursive: true });

  const rows: Array<{ table: string; url: string; file: string }> = [];
  for (const table of tables) {
    const url = new URL(`/r/${table.slug}`, config.APP_BASE_URL).toString();
    const file = join(OUT_DIR, `${table.slug}.svg`);
    writeFileSync(file, await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
    rows.push({ table: table.label, url, file });
  }

  console.log(`QR codes for ${tables[0]!.restaurant.name} written to ${OUT_DIR}/`);
  console.table(rows);

  if (new URL(config.APP_BASE_URL).hostname === 'localhost') {
    console.log(
      '\nAPP_BASE_URL points at localhost, so these codes only open on this machine.\n' +
        'Set APP_BASE_URL to this machine\'s LAN address (for example http://192.168.1.20:3000)\n' +
        'and re-run to produce codes a phone can scan.',
    );
  }

  await prisma.$disconnect();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'QR generation failed.');
  process.exit(1);
});
