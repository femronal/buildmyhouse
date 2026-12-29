ALTER TABLE "job_agreements" ADD COLUMN "lineItems" JSONB;

ALTER TABLE "job_invitations" ADD COLUMN "emailLinkOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "job_invitations" ADD COLUMN "claimedUserId" TEXT;
ALTER TABLE "job_invitations" ADD COLUMN "claimedAt" TIMESTAMP(3);

CREATE TABLE "next_step_cards" (
    "id" TEXT NOT NULL,
    "chatType" TEXT NOT NULL,
    "jobChatId" TEXT,
    "conversationId" TEXT,
    "stageId" TEXT,
    "userId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "cardKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "shownCount" INTEGER NOT NULL DEFAULT 0,
    "lastShownAt" TIMESTAMP(3),
    "state" TEXT NOT NULL DEFAULT 'shown',
    "tutorialOpened" BOOLEAN NOT NULL DEFAULT false,
    "pushSent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "next_step_cards_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "next_step_cards_userId_lastShownAt_idx" ON "next_step_cards"("userId", "lastShownAt");
CREATE INDEX "next_step_cards_jobChatId_userId_cardKey_idx" ON "next_step_cards"("jobChatId", "userId", "cardKey");
CREATE INDEX "next_step_cards_conversationId_userId_cardKey_idx" ON "next_step_cards"("conversationId", "userId", "cardKey");

ALTER TABLE "next_step_cards" ADD CONSTRAINT "next_step_cards_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "job_invite_devices" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT,
    "jobChatId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "job_invite_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "job_invite_devices_sessionId_key" ON "job_invite_devices"("sessionId");
CREATE INDEX "job_invite_devices_jobChatId_userId_idx" ON "job_invite_devices"("jobChatId", "userId");
CREATE INDEX "job_invite_devices_secretHash_idx" ON "job_invite_devices"("secretHash");

ALTER TABLE "job_invite_devices" ADD CONSTRAINT "job_invite_devices_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "job_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_invite_devices" ADD CONSTRAINT "job_invite_devices_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "job_sign_in_tokens" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT,
    "jobChatId" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_sign_in_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "job_sign_in_tokens_tokenHash_key" ON "job_sign_in_tokens"("tokenHash");
CREATE INDEX "job_sign_in_tokens_jobChatId_email_idx" ON "job_sign_in_tokens"("jobChatId", "email");

ALTER TABLE "job_sign_in_tokens" ADD CONSTRAINT "job_sign_in_tokens_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "job_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_sign_in_tokens" ADD CONSTRAINT "job_sign_in_tokens_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "project_sign_in_tokens" (
    "id" TEXT NOT NULL,
    "projectContractorId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_sign_in_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_sign_in_tokens_tokenHash_key" ON "project_sign_in_tokens"("tokenHash");
CREATE INDEX "project_sign_in_tokens_projectContractorId_email_idx" ON "project_sign_in_tokens"("projectContractorId", "email");
ALTER TABLE "project_sign_in_tokens" ADD CONSTRAINT "project_sign_in_tokens_projectContractorId_fkey" FOREIGN KEY ("projectContractorId") REFERENCES "project_contractors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

UPDATE "job_invitations"
SET "emailLinkOnly" = true
WHERE "role" = 'homeowner'
  AND "consumedAt" IS NULL
  AND "email" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "users"
    WHERE LOWER("users"."email") = LOWER("job_invitations"."email")
      AND "users"."role" = 'homeowner'
  )
  AND EXISTS (
    SELECT 1 FROM "start_requests"
    WHERE "start_requests"."jobChatId" = "job_invitations"."jobChatId"
  );
