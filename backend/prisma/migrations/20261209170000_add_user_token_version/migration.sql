-- JWT auth: bumping tokenVersion invalidates every token issued to the user.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;
