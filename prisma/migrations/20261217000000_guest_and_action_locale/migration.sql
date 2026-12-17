-- Guest.locale and AgentAction.locale.
--
-- Hand-written as two ADD COLUMNs rather than the table rebuild Prisma emits
-- by default. SQLite supports adding a NOT NULL column that has a constant
-- default, so there is no need to drop and recreate two tables holding guest
-- profiles and the dispatch audit trail — especially over a remote libSQL
-- connection, where the rebuild is both slow and destructive if interrupted.
--
-- Existing rows take 'en', which is what they were actually written in.

-- AlterTable
ALTER TABLE "Guest" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'en';

-- AlterTable
ALTER TABLE "AgentAction" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'en';
