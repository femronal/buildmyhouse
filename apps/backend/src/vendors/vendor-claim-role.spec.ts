import { VendorsService } from './vendors.service';

function serviceFor(role: string) {
  const prisma: any = {
    vendorClaimInvite: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    vendorProfile: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    vendorActivity: { create: jest.fn().mockResolvedValue({}) },
    user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    contractor: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', verified: false }) },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  };
  prisma.vendorClaimInvite.findUnique.mockResolvedValue({
    id: 'inv', vendorProfileId: 'v1', email: 'shop@example.com', usedAt: null, expiresAt: new Date(Date.now() + 86400000),
  });
  prisma.user.findUnique.mockResolvedValue({ id: 'u1', role, fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: new Date('2020-01-01') });
  prisma.vendorProfile.findFirst.mockResolvedValue({
    id: 'v1', tradingName: 'Opera', userId: null, claimStatus: 'unclaimed', claimedAt: null, procurementRelationship: 'never_contacted', verificationStatus: 'unverified',
  });
  prisma.vendorProfile.findUnique.mockImplementation(async ({ where }) => {
    if (where.userId) return { id: 'v1', tradingName: 'Opera', documents: [], verificationStatus: 'unverified' };
    return {
      id: 'v1', tradingName: 'Opera', userId: null, claimStatus: 'unclaimed', claimedAt: null, procurementRelationship: 'never_contacted', verificationStatus: 'unverified',
    };
  });
  const service = new VendorsService(prisma, { send: jest.fn() } as any);
  return { service, prisma };
}

describe('vendor claim role', () => {
  it('turns a homeowner into a vendor', async () => {
    const { service, prisma } = serviceFor('homeowner');
    await service.acceptClaim('raw', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: 'vendor' }),
    }));
  });

  it('keeps a general contractor and still returns the shop', async () => {
    const { service, prisma } = serviceFor('general_contractor');
    const shop = await service.acceptClaim('raw', 'u1');
    const data = prisma.user.update.mock.calls[0]?.[0].data || {};
    expect(data.role).toBeUndefined();
    expect(shop.tradingName).toBe('Opera');
    expect(prisma.contractor.findUnique).not.toHaveBeenCalled();
  });

  it('keeps an admin as an admin', async () => {
    const { service, prisma } = serviceFor('admin');
    await service.acceptClaim('raw', 'u1');
    const data = prisma.user.update.mock.calls[0]?.[0].data || {};
    expect(data.role).toBeUndefined();
  });

  it('does not change the shop verification status', async () => {
    const { service, prisma } = serviceFor('homeowner');
    await service.acceptClaim('raw', 'u1');
    expect(prisma.vendorProfile.update.mock.calls[0][0].data.verificationStatus).toBeUndefined();
  });
});
