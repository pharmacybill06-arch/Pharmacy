-- Bina GST bill: amount-only distributor bill, no items/stock, not in GST summary.
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "isNonGst" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "nonGstReason" TEXT;
-- Archive, never delete.
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "isArchived" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Bill_userId_isNonGst_idx" ON "Bill"("userId", "isNonGst");
