export type ListingCard = {
  id: string;
  title: string;
  kindLabel: string;
  detail: string;
  href: string;
};

function credentialChecked(profile: any) {
  return (profile?.credentials || []).some((row: any) => row?.verificationStatus === 'checked');
}

export function buildListingCards(input: {
  professional?: any;
  artisans?: any;
  vendor?: boolean;
}): { cards: ListingCard[]; professionalMissing: boolean } {
  const cards: ListingCard[] = [];
  const message = String(input.professional?.error || input.professional?.message || '');
  const professionalMissing = /does not manage/i.test(message);
  const profile = input.professional && !input.professional.error && !professionalMissing && input.professional.displayName
    ? input.professional
    : null;
  if (profile) {
    const bits = [profile.listingStatus, profile.ownershipStatus].filter(Boolean);
    if (credentialChecked(profile)) bits.push('Credential checked');
    cards.push({
      id: String(profile.id || 'professional'),
      title: profile.displayName,
      kindLabel: 'Professional listing',
      detail: bits.join(', '),
      href: '/contractor/professional-listing',
    });
  }
  if (input.vendor) {
    cards.push({
      id: 'shop',
      title: 'Manage your shop',
      kindLabel: 'Shop',
      detail: '',
      href: '/vendor/manage',
    });
  }
  const artisans = Array.isArray(input.artisans) ? input.artisans : [];
  for (const row of artisans) {
    cards.push({
      id: String(row.id),
      title: row.displayName,
      kindLabel: 'Artisan listing',
      detail: [row.trade?.label, row.listingStatus].filter(Boolean).join(', '),
      href: `/contractor/listings/${row.id}`,
    });
  }
  return { cards, professionalMissing };
}
