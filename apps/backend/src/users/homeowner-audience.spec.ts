import { businessSignalsFor, loadBusinessEmails, realHomeownerWhere } from './homeowner-audience';

function directoryPrisma(professionalEmail?: string) {
  return {
    professionalListing: { findMany: jest.fn().mockResolvedValue(professionalEmail ? [{
      id: 'p1', displayName: 'Lumera Interiors', slug: 'lumera', email: professionalEmail, normalizedEmail: null, claimEmail: null, ownershipStatus: 'claimed', claimedByUserId: 'owner',
    }] : []) },
    artisanListing: { findMany: jest.fn().mockResolvedValue([]) },
    vendorProfile: { findMany: jest.fn().mockResolvedValue([]) },
    vendorRepresentative: { findMany: jest.fn().mockResolvedValue([]) },
    professionalClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    artisanClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    vendorClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('homeowner audience', () => {
  it('leaves out a homeowner whose email matches a professional listing', async () => {
    const prisma = directoryPrisma('ada@example.com');
    const where = await realHomeownerWhere(prisma);
    expect(JSON.stringify(where)).toContain('ada@example.com');
    expect(where.signupSource).toEqual({ notIn: expect.arrayContaining(['listing_claim', 'business_account']) });
  });

  it('leaves out a claim invite email', async () => {
    const prisma = directoryPrisma();
    prisma.professionalClaimInvite.findMany.mockResolvedValue([{
      email: 'invite@example.com',
      listing: { id: 'p1', displayName: 'Lumera', slug: 'lumera', ownershipStatus: 'unclaimed', claimedByUserId: null },
    }]);
    const emails = await loadBusinessEmails(prisma);
    expect(emails.has('invite@example.com')).toBe(true);
    const where = await realHomeownerWhere(prisma);
    expect(JSON.stringify(where)).toContain('invite@example.com');
  });

  it('leaves out listing_claim and business_account sources', async () => {
    const where = await realHomeownerWhere(directoryPrisma());
    expect(where.signupSource).toEqual({ notIn: ['listing_claim', 'business_account'] });
  });

  it('includes a confirmed homeowner even when the email matches a listing', async () => {
    const where = await realHomeownerWhere(directoryPrisma('ada@example.com'));
    expect(where.OR).toEqual(expect.arrayContaining([{ businessReviewAction: 'confirmed_homeowner' }]));
  });

  it('includes a plain homeowner when there is no business email', async () => {
    const where = await realHomeownerWhere(directoryPrisma());
    expect(where.role).toBe('homeowner');
    expect(where.OR?.[1]).toEqual({});
  });

  it('records a weak firm-name reason without using it as an exclusion', async () => {
    const prisma = directoryPrisma();
    const signals = await businessSignalsFor(prisma, [{ id: 'u1', fullName: 'Charleston Industrial Service', email: 'person@example.com' }]);
    expect(signals.get('u1')?.[0].weak).toBe(true);
    const where = await realHomeownerWhere(prisma);
    expect(JSON.stringify(where)).not.toContain('person@example.com');
  });
});
