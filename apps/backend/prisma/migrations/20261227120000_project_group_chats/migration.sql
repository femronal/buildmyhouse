ALTER TABLE "conversations" ADD COLUMN "title" TEXT;
ALTER TABLE "conversations" ADD COLUMN "createdByAdminId" TEXT;

CREATE TABLE "conversation_group_members" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "lastReadAt" TIMESTAMP(3),

    CONSTRAINT "conversation_group_members_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "conversation_group_members_conversationId_userId_key" ON "conversation_group_members"("conversationId", "userId");
CREATE INDEX "conversation_group_members_userId_idx" ON "conversation_group_members"("userId");
CREATE INDEX "conversations_createdByAdminId_idx" ON "conversations"("createdByAdminId");

ALTER TABLE "conversations" ADD CONSTRAINT "conversations_createdByAdminId_fkey" FOREIGN KEY ("createdByAdminId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conversation_group_members" ADD CONSTRAINT "conversation_group_members_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "conversation_group_members" ADD CONSTRAINT "conversation_group_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
