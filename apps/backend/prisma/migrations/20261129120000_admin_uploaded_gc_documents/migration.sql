CREATE TYPE "ProofUploaderKind" AS ENUM ('contractor', 'admin');

ALTER TABLE "contractor_certifications"
  ADD COLUMN "uploaderKind" "ProofUploaderKind" NOT NULL DEFAULT 'contractor',
  ADD COLUMN "uploadedByAdminId" TEXT,
  ADD COLUMN "uploadSource" TEXT,
  ADD COLUMN "uploadSourceNote" TEXT,
  ADD COLUMN "receivedOn" TIMESTAMP(3);

CREATE TABLE "contractor_certification_history" (
    "id" TEXT NOT NULL,
    "certificationId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "documentType" TEXT,
    "name" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "expiryYear" TEXT,
    "reviewStatus" "ProofReviewStatus" NOT NULL,
    "reviewedByAdminId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "uploaderKind" "ProofUploaderKind" NOT NULL,
    "uploadedByAdminId" TEXT,
    "uploadSource" TEXT,
    "uploadSourceNote" TEXT,
    "receivedOn" TIMESTAMP(3),
    "originalCreatedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedReason" TEXT NOT NULL,
    "endedByKind" "ProofUploaderKind" NOT NULL,
    "endedByUserId" TEXT,

    CONSTRAINT "contractor_certification_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contractor_cert_history_slot_idx" ON "contractor_certification_history"("contractorId", "documentType", "endedAt");

ALTER TABLE "contractor_certification_history" ADD CONSTRAINT "contractor_certification_history_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "contractors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
