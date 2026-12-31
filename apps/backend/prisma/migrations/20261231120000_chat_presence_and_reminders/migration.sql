ALTER TABLE "users" ADD COLUMN "remindersPaused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "remindersPausedByAdminId" TEXT;
ALTER TABLE "users" ADD COLUMN "remindersPausedAt" TIMESTAMP(3);

CREATE TABLE "chat_presence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "activeUntil" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "chat_presence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chat_presence_userId_conversationId_key" ON "chat_presence"("userId", "conversationId");
CREATE INDEX "chat_presence_conversationId_activeUntil_idx" ON "chat_presence"("conversationId", "activeUntil");

CREATE TABLE "chat_presence_tabs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "tabId" TEXT NOT NULL,
    "socketId" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    CONSTRAINT "chat_presence_tabs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chat_presence_tabs_userId_conversationId_tabId_key" ON "chat_presence_tabs"("userId", "conversationId", "tabId");
CREATE INDEX "chat_presence_tabs_socketId_idx" ON "chat_presence_tabs"("socketId");

CREATE TABLE "chat_reminders" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "invitationId" TEXT,
    "conversationId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "due1At" TIMESTAMP(3) NOT NULL,
    "due2At" TIMESTAMP(3) NOT NULL,
    "due3At" TIMESTAMP(3) NOT NULL,
    "nextDueAt" TIMESTAMP(3) NOT NULL,
    "leaseUntil" TIMESTAMP(3),
    "pendingItems" JSONB NOT NULL,
    "lastSenderName" TEXT,
    "category" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "chat_reminders_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "chat_reminders_status_nextDueAt_idx" ON "chat_reminders"("status", "nextDueAt");
CREATE INDEX "chat_reminders_userId_conversationId_status_idx" ON "chat_reminders"("userId", "conversationId", "status");
CREATE INDEX "chat_reminders_invitationId_conversationId_status_idx" ON "chat_reminders"("invitationId", "conversationId", "status");
CREATE UNIQUE INDEX "chat_reminders_active_user_conv" ON "chat_reminders"("userId", "conversationId") WHERE status = 'active' AND "userId" IS NOT NULL;
CREATE UNIQUE INDEX "chat_reminders_active_invite_conv" ON "chat_reminders"("invitationId", "conversationId") WHERE status = 'active' AND "invitationId" IS NOT NULL;

CREATE TABLE "chat_reminder_sends" (
    "id" TEXT NOT NULL,
    "reminderId" TEXT,
    "reminderIds" JSONB NOT NULL,
    "userId" TEXT,
    "channel" TEXT NOT NULL,
    "templateKind" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "uniqueKey" TEXT NOT NULL,
    "fallbackDueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "chat_reminder_sends_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chat_reminder_sends_uniqueKey_key" ON "chat_reminder_sends"("uniqueKey");
CREATE INDEX "chat_reminder_sends_providerMessageId_idx" ON "chat_reminder_sends"("providerMessageId");
CREATE INDEX "chat_reminder_sends_userId_createdAt_idx" ON "chat_reminder_sends"("userId", "createdAt");
CREATE INDEX "chat_reminder_sends_fallbackDueAt_idx" ON "chat_reminder_sends"("fallbackDueAt");

ALTER TABLE "chat_reminder_sends" ADD CONSTRAINT "chat_reminder_sends_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES "chat_reminders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "reminder_links" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT,
    "invitationId" TEXT,
    "conversationIds" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "deviceSecretHash" TEXT,
    "codeVerifiedAt" TIMESTAMP(3),
    "codeExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reminder_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reminder_links_tokenHash_key" ON "reminder_links"("tokenHash");
CREATE INDEX "reminder_links_userId_idx" ON "reminder_links"("userId");

CREATE TABLE "ChatReminderMeta" (
    "id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatReminderMeta_pkey" PRIMARY KEY ("id")
);
