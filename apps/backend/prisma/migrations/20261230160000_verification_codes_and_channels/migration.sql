ALTER TABLE "users" ADD COLUMN "verifiedPhone" TEXT;
ALTER TABLE "users" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "backupNigerianPhone" TEXT;
ALTER TABLE "users" ADD COLUMN "backupNigerianPhoneVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "preferredChannel" TEXT;
ALTER TABLE "users" ADD COLUMN "preferredChannelSetManually" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "job_invite_devices" ADD COLUMN "codeVerifiedAt" TIMESTAMP(3);
ALTER TABLE "job_invite_devices" ADD COLUMN "codeExpiresAt" TIMESTAMP(3);

ALTER TABLE "project_access_links" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

ALTER TABLE "project_contractors" ADD COLUMN "phone" TEXT;

CREATE TABLE "verification_challenges" (
    "id" TEXT NOT NULL,
    "linkKind" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "userId" TEXT,
    "deviceSecretHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'sign_in',
    "channel" TEXT NOT NULL,
    "phoneE164" TEXT,
    "email" TEXT,
    "pendingPhone" TEXT,
    "codeHash" TEXT NOT NULL,
    "codeCipher" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "smsFallbackDueAt" TIMESTAMP(3),
    "smsFallbackSentAt" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_challenges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "verification_challenges_linkKind_linkId_createdAt_idx" ON "verification_challenges"("linkKind", "linkId", "createdAt");
CREATE INDEX "verification_challenges_phoneE164_createdAt_idx" ON "verification_challenges"("phoneE164", "createdAt");
CREATE INDEX "verification_challenges_email_createdAt_idx" ON "verification_challenges"("email", "createdAt");
CREATE INDEX "verification_challenges_ip_createdAt_idx" ON "verification_challenges"("ip", "createdAt");
CREATE INDEX "verification_challenges_smsFallbackDueAt_idx" ON "verification_challenges"("smsFallbackDueAt");

CREATE TABLE "verification_sends" (
    "id" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_sends_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "verification_sends_providerMessageId_idx" ON "verification_sends"("providerMessageId");
CREATE INDEX "verification_sends_challengeId_idx" ON "verification_sends"("challengeId");

ALTER TABLE "verification_sends" ADD CONSTRAINT "verification_sends_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "verification_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "verification_attempts" (
    "id" TEXT NOT NULL,
    "linkKind" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_attempts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "verification_attempts_linkKind_linkId_createdAt_idx" ON "verification_attempts"("linkKind", "linkId", "createdAt");

CREATE TABLE "whatsapp_recipients" (
    "phoneE164" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_recipients_pkey" PRIMARY KEY ("phoneE164")
);

CREATE INDEX "whatsapp_recipients_lastSentAt_idx" ON "whatsapp_recipients"("lastSentAt");

CREATE TABLE "channel_usage_counters" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "spendNgn" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "channel_usage_counters_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "channel_usage_counters_kind_dayKey_key" ON "channel_usage_counters"("kind", "dayKey");

CREATE TABLE "project_access_devices" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "codeVerifiedAt" TIMESTAMP(3),
    "codeExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "project_access_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_access_devices_sessionId_key" ON "project_access_devices"("sessionId");
CREATE INDEX "project_access_devices_linkId_secretHash_idx" ON "project_access_devices"("linkId", "secretHash");

ALTER TABLE "project_access_devices" ADD CONSTRAINT "project_access_devices_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "project_access_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
