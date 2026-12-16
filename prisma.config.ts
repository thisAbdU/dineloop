import { defineConfig } from 'prisma/config';
import { loadLocalEnv } from './src/server/load-env.ts';

loadLocalEnv();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL ?? 'file:./prisma/dineloop-demo.db',
  },
});
