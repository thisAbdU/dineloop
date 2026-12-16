-- Adds the guest-visible reward code.
--
-- Phase 01 stored only codeHash, so a wallet could not render the code after
-- issuance. The SRS allows storing the opaque code itself; codeHash remains the
-- unique lookup key for staff redemption.
--
-- Existing rows get an empty code. Nothing reads an empty code as valid: the
-- wallet tells the guest to ask staff, and `npm run db:seed` backfills the
-- synthetic demo rewards with their derived codes.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Reward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "guestId" TEXT NOT NULL,
    "offerKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "codeLast4" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "redeemedAt" DATETIME,
    "redeemedOrderId" TEXT,
    CONSTRAINT "Reward_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Reward_redeemedOrderId_fkey" FOREIGN KEY ("redeemedOrderId") REFERENCES "Order" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Reward" ("code", "codeHash", "codeLast4", "expiresAt", "guestId", "id", "issuedAt", "offerKey", "redeemedAt", "redeemedOrderId", "status", "terms", "type") SELECT '', "codeHash", "codeLast4", "expiresAt", "guestId", "id", "issuedAt", "offerKey", "redeemedAt", "redeemedOrderId", "status", "terms", "type" FROM "Reward";
DROP TABLE "Reward";
ALTER TABLE "new_Reward" RENAME TO "Reward";
CREATE UNIQUE INDEX "Reward_codeHash_key" ON "Reward"("codeHash");
CREATE UNIQUE INDEX "Reward_redeemedOrderId_key" ON "Reward"("redeemedOrderId");
CREATE INDEX "Reward_status_expiresAt_idx" ON "Reward"("status", "expiresAt");
CREATE UNIQUE INDEX "Reward_guestId_offerKey_key" ON "Reward"("guestId", "offerKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
