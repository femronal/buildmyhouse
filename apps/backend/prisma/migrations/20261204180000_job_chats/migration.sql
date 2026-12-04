-- Job chats extend the existing conversation. Direct chats stay unchanged.
ALTER TABLE "conversations" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'direct';
CREATE INDEX "conversations_kind_idx" ON "conversations"("kind");

ALTER TABLE "messages" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'all';
ALTER TABLE "messages" ADD COLUMN "payload" JSONB;
CREATE INDEX "messages_conversationId_createdAt_idx" ON "messages"("conversationId", "createdAt");

CREATE TABLE "job_chats" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "serviceCategory" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "urgency" TEXT NOT NULL DEFAULT 'soon',
  "adminNote" TEXT,
  "status" TEXT NOT NULL DEFAULT 'awaiting_participant',
  "homeownerUserId" TEXT,
  "activeProviderUserId" TEXT,
  "inspectionChoice" TEXT NOT NULL DEFAULT 'undecided',
  "inspectionFee" DOUBLE PRECISION,
  "fundingDeclaredAt" TIMESTAMP(3),
  "fundingConfirmedAt" TIMESTAMP(3),
  "fundingAmount" DOUBLE PRECISION,
  "projectId" TEXT,
  "closedAt" TIMESTAMP(3),
  "createdByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_chats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "job_chats_conversationId_key" ON "job_chats"("conversationId");
CREATE UNIQUE INDEX "job_chats_reference_key" ON "job_chats"("reference");
CREATE UNIQUE INDEX "job_chats_projectId_key" ON "job_chats"("projectId");
CREATE INDEX "job_chats_status_updatedAt_idx" ON "job_chats"("status", "updatedAt");
CREATE INDEX "job_chats_homeownerUserId_idx" ON "job_chats"("homeownerUserId");
CREATE INDEX "job_chats_activeProviderUserId_idx" ON "job_chats"("activeProviderUserId");

CREATE TABLE "job_participants" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  "leftReason" TEXT,
  "visibleFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_participants_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_participants_jobChatId_leftAt_idx" ON "job_participants"("jobChatId", "leftAt");
CREATE INDEX "job_participants_userId_leftAt_idx" ON "job_participants"("userId", "leftAt");

CREATE TABLE "job_invitations" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "email" TEXT,
  "name" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  "declinedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "job_invitations_tokenHash_key" ON "job_invitations"("tokenHash");
CREATE INDEX "job_invitations_jobChatId_role_idx" ON "job_invitations"("jobChatId", "role");

CREATE TABLE "job_access_codes" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "invitationId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_access_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_access_codes_invitationId_email_idx" ON "job_access_codes"("invitationId", "email");

CREATE TABLE "job_agreements" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "title" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "exclusions" TEXT,
  "materialsBy" TEXT,
  "contractorAmount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "stages" JSONB NOT NULL,
  "inspectionChoice" TEXT NOT NULL,
  "missing" JSONB,
  "conflicts" JSONB,
  "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_agreements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "job_agreements_jobChatId_version_key" ON "job_agreements"("jobChatId", "version");

CREATE TABLE "job_agreement_approvals" (
  "id" TEXT NOT NULL,
  "agreementId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_agreement_approvals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "job_agreement_approvals_agreementId_userId_key" ON "job_agreement_approvals"("agreementId", "userId");

CREATE TABLE "contact_share_flags" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "messageId" TEXT,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "dismissedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_share_flags_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "contact_share_flags_jobChatId_dismissedAt_idx" ON "contact_share_flags"("jobChatId", "dismissedAt");

CREATE TABLE "job_chat_events" (
  "id" TEXT NOT NULL,
  "jobChatId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "actorId" TEXT,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_chat_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_chat_events_jobChatId_createdAt_idx" ON "job_chat_events"("jobChatId", "createdAt");
CREATE INDEX "job_chat_events_type_createdAt_idx" ON "job_chat_events"("type", "createdAt");

ALTER TABLE "job_chats" ADD CONSTRAINT "job_chats_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_participants" ADD CONSTRAINT "job_participants_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_participants" ADD CONSTRAINT "job_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_invitations" ADD CONSTRAINT "job_invitations_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_access_codes" ADD CONSTRAINT "job_access_codes_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_agreements" ADD CONSTRAINT "job_agreements_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_agreement_approvals" ADD CONSTRAINT "job_agreement_approvals_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "job_agreements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contact_share_flags" ADD CONSTRAINT "contact_share_flags_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_chat_events" ADD CONSTRAINT "job_chat_events_jobChatId_fkey" FOREIGN KEY ("jobChatId") REFERENCES "job_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
