import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

export const E2E_DATABASE_URL = 'file:./tmp/e2e-demo.db';

/**
 * Staff credential for the throwaway e2e database only.
 *
 * The developer's real password lives in .env.local and is never known here.
 * Seeding this copy with a credential the suite owns means a browser test can
 * actually sign in without the real one being readable from a test file.
 */
export const E2E_STAFF_PASSWORD = 'e2e-demo-password';
const E2E_STAFF_PASSWORD_HASH =
  'scrypt$16384$8$1$28fef32bcde518474ef828defa0d10ba$' +
  'd1cc1a5235308252b8048d009952fe8527e2c6cc831feaef44345d3a449b47a3' +
  '7e4990c522a2d667063bfe5ef8cb561fcaa2b8f91cbf7e69ae5bd5fdcf46e2be';

const READY_FLAG = 'DINELOOP_E2E_DB_READY';

/**
 * Builds a fresh demo database for the browser suite.
 *
 * Browser tests enrol guests and place orders, so running them against the
 * developer's demo database would steadily fill the workspace a reviewer looks
 * at with "Testa" and "Stranger". This gives them their own copy, rebuilt each
 * run, and leaves `prisma/dineloop-demo.db` untouched.
 *
 * Called from playwright.config.ts rather than registered as `globalSetup`,
 * because Playwright starts the web server first and that server needs a
 * migrated database to answer its health check. The env flag keeps the rebuild
 * to once per run — worker processes inherit it and skip straight through.
 */
export function buildE2eDatabase(): void {
  if (process.env[READY_FLAG] === '1') return;

  mkdirSync('tmp', { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`tmp/e2e-demo.db${suffix}`, { force: true });
  }

  const env = {
    ...process.env,
    DATABASE_URL: E2E_DATABASE_URL,
    ADMIN_PASSWORD_HASH: E2E_STAFF_PASSWORD_HASH,
  };
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'pipe', env });
  execFileSync('npx', ['tsx', 'prisma/seed.ts'], { stdio: 'pipe', env });

  process.env[READY_FLAG] = '1';
}

/** The hash the dev server must run with so the seeded credential verifies. */
export const E2E_STAFF_PASSWORD_HASH_ENV = E2E_STAFF_PASSWORD_HASH;
