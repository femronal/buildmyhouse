ALTER TABLE "stages" ADD COLUMN "doneWhen" TEXT;

ALTER TABLE "project_contractors" ADD COLUMN "agreedScopeSnapshot" JSONB;

ALTER TABLE "conversations" ADD COLUMN "closedAt" TIMESTAMP(3);

CREATE TABLE "conversation_group_absences" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readmittedAt" TIMESTAMP(3),
    "hideMessagesWhileOut" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "conversation_group_absences_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "conversation_group_absences_conversationId_userId_idx" ON "conversation_group_absences"("conversationId", "userId");

ALTER TABLE "conversation_group_absences" ADD CONSTRAINT "conversation_group_absences_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "conversation_group_absences" ADD CONSTRAINT "conversation_group_absences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
