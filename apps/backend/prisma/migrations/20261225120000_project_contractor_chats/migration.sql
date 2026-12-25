ALTER TABLE "stages" ADD COLUMN "projectContractorId" TEXT;

CREATE TABLE "project_contractors" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "contractorUserId" TEXT,
    "role" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'invited',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "inviteTokenHash" TEXT,
    "inviteExpiresAt" TIMESTAMP(3),
    "inviteConsumedAt" TIMESTAMP(3),
    "scopeTitle" TEXT,
    "scopeBody" TEXT,
    "scopeExclusions" TEXT,
    "scopeMaterialsBy" TEXT,
    "scopeStages" JSONB,
    "scopeStatus" TEXT,
    "scopeVersion" INTEGER NOT NULL DEFAULT 0,
    "contractorAmount" DOUBLE PRECISION,
    "homeownerApprovedAt" TIMESTAMP(3),
    "contractorApprovedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_contractors_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "project_contractor_codes" (
    "id" TEXT NOT NULL,
    "projectContractorId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_contractor_codes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "project_admin_threads" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_admin_threads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_contractors_conversationId_key" ON "project_contractors"("conversationId");
CREATE UNIQUE INDEX "project_contractors_inviteTokenHash_key" ON "project_contractors"("inviteTokenHash");
CREATE INDEX "project_contractors_projectId_idx" ON "project_contractors"("projectId");
CREATE INDEX "project_contractors_contractorUserId_idx" ON "project_contractors"("contractorUserId");
CREATE INDEX "project_contractor_codes_projectContractorId_email_idx" ON "project_contractor_codes"("projectContractorId", "email");
CREATE UNIQUE INDEX "project_admin_threads_conversationId_key" ON "project_admin_threads"("conversationId");
CREATE UNIQUE INDEX "project_admin_threads_projectId_userId_key" ON "project_admin_threads"("projectId", "userId");
CREATE INDEX "stages_projectContractorId_idx" ON "stages"("projectContractorId");

ALTER TABLE "project_contractors" ADD CONSTRAINT "project_contractors_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_contractors" ADD CONSTRAINT "project_contractors_contractorUserId_fkey" FOREIGN KEY ("contractorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_contractors" ADD CONSTRAINT "project_contractors_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_contractor_codes" ADD CONSTRAINT "project_contractor_codes_projectContractorId_fkey" FOREIGN KEY ("projectContractorId") REFERENCES "project_contractors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_admin_threads" ADD CONSTRAINT "project_admin_threads_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_admin_threads" ADD CONSTRAINT "project_admin_threads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_admin_threads" ADD CONSTRAINT "project_admin_threads_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stages" ADD CONSTRAINT "stages_projectContractorId_fkey" FOREIGN KEY ("projectContractorId") REFERENCES "project_contractors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
