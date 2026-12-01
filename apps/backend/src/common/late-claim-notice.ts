export const LATE_CLAIM_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type ListingClaimKind = 'professional' | 'artisan' | 'vendor';

export function claimAlertTitle(kind: ListingClaimKind, listingName: string) {
  if (kind === 'professional') return `Listed professional claiming ${listingName}`;
  if (kind === 'artisan') return `Listed artisan claiming ${listingName}`;
  return `Listed shop claiming ${listingName}`;
}

export function lagosSignupDate(date: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function listingClaimData(kind: ListingClaimKind, listingId: string, listingName: string) {
  return {
    signupSource: 'listing_claim' as const,
    signupListingKind: kind,
    signupListingId: listingId,
    signupListingName: listingName,
  };
}

export async function notifyOrganicClaim(
  ws: { sendNotificationToRole: (role: string, notification: Record<string, unknown>) => Promise<unknown> } | undefined,
  user: {
    signupSource?: string | null;
    createdAt?: Date | string | null;
    fullName?: string | null;
    email?: string | null;
  },
  kind: ListingClaimKind,
  listingId: string,
  listingName: string,
) {
  if (!ws || user.signupSource !== 'organic' || !user.createdAt) return;
  const created = new Date(user.createdAt);
  if (Number.isNaN(created.getTime()) || Date.now() - created.getTime() >= LATE_CLAIM_WINDOW_MS) return;
  const fullName = user.fullName || 'Unknown';
  await ws.sendNotificationToRole('admin', {
    type: 'listing_claim_signup',
    title: claimAlertTitle(kind, listingName),
    message: `${fullName} (${user.email}) first signed up on ${lagosSignupDate(created)} and has now claimed ${listingName}. Moved out of homeowner counts. Claiming is not verification.`,
    data: {
      signupSource: 'listing_claim',
      listingKind: kind,
      listingId,
      listingName,
    },
  });
}
