ALTER TABLE "verification_sends" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'person';
ALTER TABLE "verification_sends" ADD COLUMN "adminId" TEXT;
