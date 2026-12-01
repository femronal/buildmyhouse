import { buildListingCards } from './my-listings';

describe('my listings cards', () => {
  it('shows a professional listing and artisan listings', () => {
    const { cards } = buildListingCards({
      professional: { id: 'p1', displayName: 'Lumera', listingStatus: 'listed', ownershipStatus: 'claimed', credentials: [] },
      artisans: [{ id: 'a1', displayName: 'TIMFEM', listingStatus: 'listed', trade: { label: 'Architect' } }],
      vendor: false,
    });
    expect(cards.map((card) => card.title)).toEqual(['Lumera', 'TIMFEM']);
    expect(cards[0].href).toBe('/contractor/professional-listing');
  });

  it('treats a missing professional listing as none', () => {
    const { cards, professionalMissing } = buildListingCards({
      professional: { error: 'This account does not manage a professional listing.' },
      artisans: [],
      vendor: false,
    });
    expect(professionalMissing).toBe(true);
    expect(cards).toEqual([]);
  });

  it('does not say Verified unless BuildMyHouse checked the credential', () => {
    const plain = buildListingCards({
      professional: { id: 'p1', displayName: 'Lumera', listingStatus: 'listed', credentials: [{ verificationStatus: 'pending' }] },
      artisans: [],
    });
    expect(JSON.stringify(plain.cards)).not.toContain('Verified');
    const checked = buildListingCards({
      professional: { id: 'p1', displayName: 'Lumera', credentials: [{ verificationStatus: 'checked' }] },
      artisans: [],
    });
    expect(checked.cards[0].detail).toContain('Credential checked');
  });
});
