-- Pharmacy Branding: each shop's own name details, logo and colour. Additive only.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "shopAddress" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "shopPhone" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "drugLicence" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "logoInitials" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "logoStyle" TEXT NOT NULL DEFAULT 'circle';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "logoPath" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "themeColor" TEXT NOT NULL DEFAULT 'teal';

CREATE TABLE IF NOT EXISTS "BrandingHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrandingHistory_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BrandingHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BrandingHistory_userId_validFrom_idx" ON "BrandingHistory"("userId", "validFrom");
