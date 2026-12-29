ALTER TABLE "job_chats" ADD COLUMN "startRequestId" TEXT;
ALTER TABLE "job_chats" ADD COLUMN "asksArea" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "job_chats_startRequestId_key" ON "job_chats"("startRequestId");

CREATE TABLE "general_admin_threads" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "general_admin_threads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "general_admin_threads_userId_key" ON "general_admin_threads"("userId");
CREATE UNIQUE INDEX "general_admin_threads_conversationId_key" ON "general_admin_threads"("conversationId");

ALTER TABLE "general_admin_threads" ADD CONSTRAINT "general_admin_threads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "general_admin_threads" ADD CONSTRAINT "general_admin_threads_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
