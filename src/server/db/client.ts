import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '@/generated/prisma/client';
import { getConfig } from '@/server/config';

export type { PrismaClient } from '@/generated/prisma/client';

/** Transaction handle: the subset of the client available inside $transaction. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

declare global {
  // Reused across dev hot reloads so each reload does not open a new SQLite handle.
  var __dineloopPrisma: PrismaClient | undefined;
}

export function createPrismaClient(databaseUrl = getConfig().DATABASE_URL): PrismaClient {
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databaseUrl }) });
}

function resolveClient(): PrismaClient {
  if (process.env.NODE_ENV === 'production') return createPrismaClient();
  globalThis.__dineloopPrisma ??= createPrismaClient();
  return globalThis.__dineloopPrisma;
}

let instance: PrismaClient | undefined;

/**
 * Lazy singleton. Deliberately not created at import time so that modules can
 * be imported in tests without a configured DATABASE_URL.
 */
export function db(): PrismaClient {
  instance ??= resolveClient();
  return instance;
}
