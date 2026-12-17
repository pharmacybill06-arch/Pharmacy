-- Archive, never delete: users are archived with a flag; bills / bill items / sale
-- invoices are copied to ArchivedRecord before they leave the live tables.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isArchived" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "ArchivedRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "reason" TEXT,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ArchivedRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ArchivedRecord_userId_entityType_idx" ON "ArchivedRecord"("userId", "entityType");
CREATE INDEX IF NOT EXISTS "ArchivedRecord_entityId_idx" ON "ArchivedRecord"("entityId");
