CREATE TYPE "SignupSource" AS ENUM ('organic', 'listing_claim', 'project_invite', 'admin_created', 'business_account');

ALTER TABLE "users"
  ADD COLUMN "signupSource" "SignupSource" NOT NULL DEFAULT 'organic',
  ADD COLUMN "signupListingKind" TEXT,
  ADD COLUMN "signupListingId" TEXT,
  ADD COLUMN "signupListingName" TEXT,
  ADD COLUMN "signupApp" TEXT,
  ADD COLUMN "businessReviewAction" TEXT,
  ADD COLUMN "businessReviewNote" TEXT,
  ADD COLUMN "businessReviewedAt" TIMESTAMP(3),
  ADD COLUMN "businessReviewedByAdminId" TEXT;

CREATE INDEX "users_signupSource_idx" ON "users"("signupSource");

UPDATE "users" u SET "signupSource" = 'listing_claim', "signupListingKind" = 'professional',
  "signupListingId" = pl."id", "signupListingName" = pl."displayName"
FROM "professional_listings" pl
WHERE (pl."claimedByUserId" = u."id" OR pl."linkedUserId" = u."id") AND u."role" <> 'admin';

UPDATE "users" u SET "signupSource" = 'listing_claim', "signupListingKind" = 'artisan',
  "signupListingId" = al."id", "signupListingName" = al."displayName"
FROM "artisan_listings" al
WHERE al."linkedUserId" = u."id" AND u."signupSource" = 'organic' AND u."role" <> 'admin';

UPDATE "users" u SET "signupSource" = 'listing_claim', "signupListingKind" = 'vendor',
  "signupListingId" = vp."id", "signupListingName" = vp."tradingName"
FROM "vendor_profiles" vp
WHERE vp."userId" = u."id" AND vp."claimStatus" = 'claimed' AND u."signupSource" = 'organic' AND u."role" <> 'admin';

UPDATE "users" SET "signupSource" = 'project_invite'
WHERE "signupSource" = 'organic' AND ("managedParticipant" = true OR "accessClaimedAt" IS NOT NULL);
