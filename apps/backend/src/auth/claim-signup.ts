import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';

export type ClaimKind = 'professional' | 'artisan' | 'vendor';

export type ResolvedClaimSignup = {
  kind: ClaimKind;
  listingId: string;
  listingName: string;
  role: 'general_contractor' | 'vendor';
};

const INVALID_CLAIM = 'This claim link is invalid, expired, or already used. Ask BuildMyHouse for a new link.';

function hashToken(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

function assertInviteOpen(invite: { usedAt?: Date | null; revokedAt?: Date | null; expiresAt?: Date | null } | null) {
  if (!invite || invite.usedAt || invite.revokedAt || !invite.expiresAt || invite.expiresAt.getTime() <= Date.now()) {
    throw new BadRequestException(INVALID_CLAIM);
  }
}

export async function resolveClaimSignup(prisma: any, kind: ClaimKind, rawToken: string): Promise<ResolvedClaimSignup> {
  const tokenHash = hashToken(String(rawToken || ''));
  if (kind === 'professional') {
    const invite = await prisma.professionalClaimInvite.findUnique({
      where: { tokenHash },
      include: { listing: { select: { id: true, displayName: true } } },
    });
    assertInviteOpen(invite);
    return {
      kind,
      listingId: invite.listing.id,
      listingName: invite.listing.displayName,
      role: 'general_contractor',
    };
  }
  if (kind === 'artisan') {
    const invite = await prisma.artisanClaimInvite.findUnique({
      where: { tokenHash },
      include: { listing: { select: { id: true, displayName: true } } },
    });
    assertInviteOpen(invite);
    return {
      kind,
      listingId: invite.listing.id,
      listingName: invite.listing.displayName,
      role: 'general_contractor',
    };
  }
  const invite = await prisma.vendorClaimInvite.findUnique({
    where: { tokenHash },
    include: { vendorProfile: { select: { id: true, tradingName: true } } },
  });
  assertInviteOpen(invite);
  return {
    kind: 'vendor',
    listingId: invite.vendorProfile.id,
    listingName: invite.vendorProfile.tradingName,
    role: 'vendor',
  };
}
