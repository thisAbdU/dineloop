import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    // Each suite owns its own SQLite file; running files in parallel is safe,
    // but tests within a file share a database and must stay sequential.
    fileParallelism: true,
    globalSetup: ['tests/unit/global-setup.ts'],
    setupFiles: ['tests/unit/setup-env.ts'],
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
