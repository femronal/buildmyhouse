ALTER TABLE "start_requests" ADD COLUMN "email" TEXT;
ALTER TABLE "start_requests" ADD COLUMN "jobChatId" TEXT;
ALTER TABLE "start_requests" ADD COLUMN "clientRequestId" TEXT;
ALTER TABLE "start_requests" ADD COLUMN "staffNotifiedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "start_requests_jobChatId_key" ON "start_requests"("jobChatId");
CREATE UNIQUE INDEX "start_requests_clientRequestId_key" ON "start_requests"("clientRequestId");
