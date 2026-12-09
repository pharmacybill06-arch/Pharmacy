-- Purchase Return v2: no amount at return time. Money lives on a CreditNote, which can
-- cover one or more PENDING returns of one distributor with a single total.
-- Existing CREDITED returns are moved onto one credit note each (data kept).

-- 1. CreditNote
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "distributorId" TEXT NOT NULL,
    "creditNoteNumber" TEXT,
    "creditDate" TIMESTAMP(3) NOT NULL,
    "creditedAmount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreditNote_userId_creditDate_idx" ON "CreditNote"("userId", "creditDate");
CREATE INDEX "CreditNote_distributorId_idx" ON "CreditNote"("distributorId");
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_distributorId_fkey" FOREIGN KEY ("distributorId") REFERENCES "Distributor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Links
ALTER TABLE "PurchaseReturn" ADD COLUMN "creditNoteId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "creditNoteId" TEXT;

-- 3. Backfill: one credit note per already-CREDITED return
INSERT INTO "CreditNote" ("id", "userId", "distributorId", "creditNoteNumber", "creditDate", "creditedAmount",
                          "isDeleted", "deletedAt", "createdAt", "updatedAt")
SELECT 'cn_' || pr."id", pr."userId", pr."distributorId",
       NULLIF(pay."referenceNumber", pr."returnNumber"),
       COALESCE(pr."creditedAt", pay."paymentDate", pr."updatedAt"),
       COALESCE(pr."creditedAmount", pay."amount", 0),
       pr."isDeleted", pr."deletedAt", pr."updatedAt", CURRENT_TIMESTAMP
FROM "PurchaseReturn" pr
LEFT JOIN "Payment" pay ON pay."purchaseReturnId" = pr."id"
WHERE pr."status" = 'CREDITED';

UPDATE "PurchaseReturn" SET "creditNoteId" = 'cn_' || "id" WHERE "status" = 'CREDITED';
UPDATE "Payment" SET "creditNoteId" = 'cn_' || "purchaseReturnId" WHERE "purchaseReturnId" IS NOT NULL;

CREATE INDEX "PurchaseReturn_creditNoteId_idx" ON "PurchaseReturn"("creditNoteId");
CREATE UNIQUE INDEX "Payment_creditNoteId_key" ON "Payment"("creditNoteId");
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Drop the old amount fields and the old one-return link
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_purchaseReturnId_fkey";
DROP INDEX "Payment_purchaseReturnId_key";
ALTER TABLE "Payment" DROP COLUMN "purchaseReturnId";

ALTER TABLE "PurchaseReturn" DROP COLUMN "expectedAmount",
                             DROP COLUMN "creditedAmount",
                             DROP COLUMN "creditedAt";

ALTER TABLE "PurchaseReturnItem" DROP COLUMN "rate",
                                 DROP COLUMN "expectedValue";
