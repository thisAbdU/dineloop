import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { PrismaClient } from '@/generated/prisma/client';
import { getConfig } from '@/server/config';

export type { PrismaClient } from '@/generated/prisma/client';

/** Transaction handle: the subset of the client available inside $transaction. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

declare global {
  // Reused across dev hot reloads so each reload does not open a new SQLite handle.
  var __dineloopPrisma: PrismaClient | undefined;
}

/**
 * Picks the driver from the URL scheme.
 *
 * `file:` opens the database directly through better-sqlite3 — the local
 * default, and what the seed, the worker and both test suites use. `libsql:`
 * or `https:` talks to a remote libSQL server (Turso) over HTTP, which is what
 * a deployment on a host with no persistent filesystem needs.
 *
 * The dialect is the same SQLite in both cases, so the schema and the
 * migrations in `prisma/migrations` are unchanged by the choice.
 */
export function createPrismaClient(
  databaseUrl = getConfig().DATABASE_URL,
  authToken = getConfig().DATABASE_AUTH_TOKEN,
): PrismaClient {
  if (databaseUrl.startsWith('libsql:') || databaseUrl.startsWith('https:')) {
    return new PrismaClient({
      adapter: new PrismaLibSql({ url: databaseUrl, authToken }),
      // Prisma's 5s interactive-transaction default assumes a local database,
      // where a statement costs microseconds. Every statement here is an HTTP
      // round trip to the libSQL region, so a transaction of a dozen writes
      // can exceed 5s on latency alone and fail with TRANSACTION_CLOSED. The
      // work is the same; only the distance changed.
      transactionOptions: { timeout: 30_000, maxWait: 10_000 },
    });
  }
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
