import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

/**
 * Builds one migrated template database. Each suite copies it, so tests run
 * against real migrations rather than a hand-built schema, and never touch the
 * developer's demo database.
 */
export default function setup() {
  mkdirSync('tmp', { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`tmp/test-template.db${suffix}`, { force: true });
  }

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: 'file:./tmp/test-template.db' },
  });
}
