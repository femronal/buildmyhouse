-- One project can have more than one job chat when extra contractors join.
DROP INDEX IF EXISTS "job_chats_projectId_key";
CREATE INDEX "job_chats_projectId_idx" ON "job_chats"("projectId");

ALTER TABLE "job_chats" ADD COLUMN "projectContractorId" TEXT;
CREATE UNIQUE INDEX "job_chats_projectContractorId_key" ON "job_chats"("projectContractorId");
