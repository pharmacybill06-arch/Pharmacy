-- AlterTable
ALTER TABLE "User" ADD COLUMN     "netRateExcludesGst" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "BillItemPrice" (
    "id" TEXT NOT NULL,
    "billItemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "batchNumberNormalized" TEXT,
    "mrp" DOUBLE PRECISION,
    "rate" DOUBLE PRECISION,
    "discountPercent" DOUBLE PRECISION,
    "schemePercent" DOUBLE PRECISION,
    "gstPercent" DOUBLE PRECISION,
    "lineAmount" DOUBLE PRECISION,
    "amountBasis" TEXT NOT NULL DEFAULT 'final',
    "netRate" DOUBLE PRECISION,
    "readValues" JSONB,
    "readStatus" TEXT,
    "readReasons" TEXT[],
    "status" TEXT NOT NULL,
    "failReasons" TEXT[],
    "result" TEXT NOT NULL,
    "previousMrp" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillItemPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillItemPrice_billItemId_key" ON "BillItemPrice"("billItemId");

-- CreateIndex
CREATE INDEX "BillItemPrice_userId_createdAt_idx" ON "BillItemPrice"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "BillItemPrice_userId_batchNumberNormalized_idx" ON "BillItemPrice"("userId", "batchNumberNormalized");

-- AddForeignKey
ALTER TABLE "BillItemPrice" ADD CONSTRAINT "BillItemPrice_billItemId_fkey" FOREIGN KEY ("billItemId") REFERENCES "BillItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

