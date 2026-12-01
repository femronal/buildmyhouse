import { Prisma } from '@prisma/client';

export const BUSINESS_SIGNUP_SOURCES = ['listing_claim', 'business_account'] as const;

const FIRM_WORDS = [
  'ltd',
  'limited',
  'law firm',
  'legal',
  'associates',
  '& co',
  'and co',
  'consult',
  'services',
  'industrial',
  'interiors',
  'geotech',
  'nig',
];

export type BusinessSignal = {
  reason: string;
  kind: 'professional' | 'artisan' | 'vendor' | 'name';
  listingId: string | null;
  listingName: string | null;
  field: string | null;
  publicUrl: string | null;
  claimStatus: string | null;
  weak: boolean;
};

type DirectoryRow = {
  kind: 'professional' | 'artisan' | 'vendor';
  id: string;
  name: string;
  slug: string | null;
  claimStatus: string;
  emails: Array<{ field: string; value: string }>;
};

function cleanEmail(value: unknown) {
  const email = String(value || '').trim().toLowerCase();
  return email || '';
}

function pushEmail(row: DirectoryRow, field: string, value: unknown) {
  const email = cleanEmail(value);
  if (email) row.emails.push({ field, value: email });
}

function claimLabel(status: string) {
  if (status === 'claimed' || status === 'claimed_by_owner') return 'claimed by owner';
  return status.replace(/_/g, ' ');
}

function publicUrl(kind: DirectoryRow['kind'], slug: string | null) {
  if (!slug) return null;
  const section = kind === 'professional' ? 'professionals' : kind === 'artisan' ? 'artisans' : 'vendors';
  return `https://buildmyhouse.app/${section}/${slug}`;
}

export async function loadBusinessDirectory(prisma: any): Promise<DirectoryRow[]> {
  const [professionals, artisans, vendors, reps, professionalInvites, artisanInvites, vendorInvites] = await Promise.all([
    prisma.professionalListing.findMany({
      select: {
        id: true,
        displayName: true,
        slug: true,
        email: true,
        normalizedEmail: true,
        claimEmail: true,
        ownershipStatus: true,
        claimedByUserId: true,
      },
    }),
    prisma.artisanListing.findMany({
      select: {
        id: true,
        displayName: true,
        slug: true,
        email: true,
        normalizedEmail: true,
        claimStatus: true,
      },
    }),
    prisma.vendorProfile.findMany({
      select: {
        id: true,
        tradingName: true,
        slug: true,
        normalizedEmail: true,
        publicEmail: true,
        quotationEmail: true,
        claimEmail: true,
        claimStatus: true,
      },
    }),
    prisma.vendorRepresentative.findMany({
      select: { email: true, vendorProfileId: true, vendorProfile: { select: { id: true, tradingName: true, slug: true, claimStatus: true } } },
    }),
    prisma.professionalClaimInvite.findMany({
      select: { email: true, professionalListingId: true, listing: { select: { id: true, displayName: true, slug: true, ownershipStatus: true, claimedByUserId: true } } },
    }),
    prisma.artisanClaimInvite.findMany({
      select: { email: true, artisanListingId: true, listing: { select: { id: true, displayName: true, slug: true, claimStatus: true } } },
    }),
    prisma.vendorClaimInvite.findMany({
      select: { email: true, vendorProfileId: true, vendorProfile: { select: { id: true, tradingName: true, slug: true, claimStatus: true } } },
    }),
  ]);

  const rows: DirectoryRow[] = [];
  for (const row of professionals) {
    const item: DirectoryRow = {
      kind: 'professional',
      id: row.id,
      name: row.displayName,
      slug: row.slug,
      claimStatus: row.claimedByUserId || row.ownershipStatus === 'claimed' ? 'claimed' : String(row.ownershipStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'email', row.email);
    pushEmail(item, 'normalizedEmail', row.normalizedEmail);
    pushEmail(item, 'claimEmail', row.claimEmail);
    rows.push(item);
  }
  for (const row of artisans) {
    const item: DirectoryRow = {
      kind: 'artisan',
      id: row.id,
      name: row.displayName,
      slug: row.slug,
      claimStatus: String(row.claimStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'email', row.email);
    pushEmail(item, 'normalizedEmail', row.normalizedEmail);
    rows.push(item);
  }
  for (const row of vendors) {
    const item: DirectoryRow = {
      kind: 'vendor',
      id: row.id,
      name: row.tradingName,
      slug: row.slug,
      claimStatus: String(row.claimStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'normalizedEmail', row.normalizedEmail);
    pushEmail(item, 'publicEmail', row.publicEmail);
    pushEmail(item, 'quotationEmail', row.quotationEmail);
    pushEmail(item, 'claimEmail', row.claimEmail);
    rows.push(item);
  }
  for (const row of reps) {
    const profile = row.vendorProfile;
    if (!profile) continue;
    const item: DirectoryRow = {
      kind: 'vendor',
      id: profile.id,
      name: profile.tradingName,
      slug: profile.slug,
      claimStatus: String(profile.claimStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'representativeEmail', row.email);
    rows.push(item);
  }
  for (const row of professionalInvites) {
    const listing = row.listing;
    if (!listing) continue;
    const item: DirectoryRow = {
      kind: 'professional',
      id: listing.id,
      name: listing.displayName,
      slug: listing.slug,
      claimStatus: listing.claimedByUserId || listing.ownershipStatus === 'claimed' ? 'claimed' : String(listing.ownershipStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'claimInviteEmail', row.email);
    rows.push(item);
  }
  for (const row of artisanInvites) {
    const listing = row.listing;
    if (!listing) continue;
    const item: DirectoryRow = {
      kind: 'artisan',
      id: listing.id,
      name: listing.displayName,
      slug: listing.slug,
      claimStatus: String(listing.claimStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'claimInviteEmail', row.email);
    rows.push(item);
  }
  for (const row of vendorInvites) {
    const profile = row.vendorProfile;
    if (!profile) continue;
    const item: DirectoryRow = {
      kind: 'vendor',
      id: profile.id,
      name: profile.tradingName,
      slug: profile.slug,
      claimStatus: String(profile.claimStatus || 'unclaimed'),
      emails: [],
    };
    pushEmail(item, 'claimInviteEmail', row.email);
    rows.push(item);
  }
  return rows;
}

export async function loadBusinessEmails(prisma: any): Promise<Set<string>> {
  const rows = await loadBusinessDirectory(prisma);
  const emails = new Set<string>();
  for (const row of rows) {
    for (const email of row.emails) emails.add(email.value);
  }
  return emails;
}

export async function realHomeownerWhere(prisma: any): Promise<Prisma.UserWhereInput> {
  const emails = [...(await loadBusinessEmails(prisma))];
  return {
    role: 'homeowner',
    signupSource: { notIn: [...BUSINESS_SIGNUP_SOURCES] },
    OR: [
      { businessReviewAction: 'confirmed_homeowner' },
      emails.length ? { NOT: { email: { in: emails, mode: 'insensitive' } } } : {},
    ],
  };
}

function firmReason(value: string) {
  const text = value.toLowerCase();
  return FIRM_WORDS.some((word) => text.includes(word));
}

export async function businessSignalsFor(
  prisma: any,
  users: Array<{ id: string; fullName?: string | null; email?: string | null }>,
): Promise<Map<string, BusinessSignal[]>> {
  const directory = await loadBusinessDirectory(prisma);
  const byEmail = new Map<string, DirectoryRow[]>();
  for (const row of directory) {
    for (const email of row.emails) {
      const list = byEmail.get(email.value) || [];
      list.push({ ...row, emails: [email] });
      byEmail.set(email.value, list);
    }
  }
  const result = new Map<string, BusinessSignal[]>();
  for (const user of users) {
    const signals: BusinessSignal[] = [];
    const seen = new Set<string>();
    const email = cleanEmail(user.email);
    for (const row of byEmail.get(email) || []) {
      const field = row.emails[0]?.field || 'email';
      const key = `${row.kind}:${row.id}:${field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const status = claimLabel(row.claimStatus);
      signals.push({
        reason: `Email matches the listing ${row.name} (${row.kind}), ${status}`,
        kind: row.kind,
        listingId: row.id,
        listingName: row.name,
        field,
        publicUrl: publicUrl(row.kind, row.slug),
        claimStatus: status,
        weak: false,
      });
    }
    const name = String(user.fullName || '');
    if (firmReason(name) || firmReason(email)) {
      signals.push({
        reason: firmReason(name) ? 'Name looks like a firm' : 'Email looks like a firm',
        kind: 'name',
        listingId: null,
        listingName: null,
        field: firmReason(name) ? 'fullName' : 'email',
        publicUrl: null,
        claimStatus: null,
        weak: true,
      });
    }
    result.set(user.id, signals);
  }
  return result;
}
