ALTER TABLE "job_chats" ADD COLUMN "providerBrief" TEXT;
ALTER TABLE "contractors" ADD COLUMN "availability" TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE "contractors" ADD COLUMN "availabilityConfirmedAt" TIMESTAMP(3);
