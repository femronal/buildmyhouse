import { ProfessionalsService } from './professionals.service';
import { ArtisansService } from '../artisans/artisans.service';
import { VendorsService } from '../vendors/vendors.service';

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function professionalService(user: any) {
  const ws = { sendNotificationToRole: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    professionalClaimInvite: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    professionalListing: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({}) },
    contractor: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', verified: false }), create: jest.fn() },
    $transaction: jest.fn(async (run: any) => run(prisma)),
  };
  prisma.professionalClaimInvite.findUnique.mockResolvedValue({
    id: 'inv', professionalListingId: 'p1', email: 'pro@example.com', usedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 86400000),
  });
  prisma.professionalListing.findUnique.mockResolvedValue({
    id: 'p1', displayName: 'Lumera Interiors', claimedByUserId: null, linkedUserId: null, claimedAt: null,
    city: 'Abuja', state: 'FCT', yearsExperience: 3, verificationStatus: 'unverified', primaryProfession: { label: 'Designer' },
  });
  prisma.professionalListing.findFirst.mockResolvedValue(null);
  const service = new ProfessionalsService(prisma, undefined, undefined, undefined, ws as any);
  jest.spyOn(service, 'getManagedProfile').mockResolvedValue({ id: 'p1' } as any);
  return { service, prisma, ws };
}

describe('professional claim source', () => {
  it('moves a recent organic homeowner out of homeowner counts and tells admins', async () => {
    const { service, prisma, ws } = professionalService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(2), verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ signupSource: 'listing_claim', signupListingName: 'Lumera Interiors' }),
    }));
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({ type: 'listing_claim_signup' }));
    expect(prisma.user.update.mock.calls.some((call) => call[0].data.verified === true)).toBe(false);
    expect(prisma.professionalListing.update.mock.calls[0][0].data.verificationStatus).toBeUndefined();
    expect(prisma.contractor.create).not.toHaveBeenCalled();
  });

  it('still retags an older account and does not notify', async () => {
    const { service, prisma, ws } = professionalService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(20), verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ signupSource: 'listing_claim' }),
    }));
    expect(ws.sendNotificationToRole).not.toHaveBeenCalled();
  });
});

function artisanService(user: any) {
  const ws = { sendNotificationToRole: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    artisanClaimInvite: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    artisanListing: { findUnique: jest.fn(), update: jest.fn() },
    user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({}) },
    contractor: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', verified: false }), create: jest.fn() },
    $transaction: jest.fn(async (run: any) => run(prisma)),
  };
  prisma.artisanClaimInvite.findUnique.mockResolvedValue({
    id: 'inv', artisanListingId: 'a1', usedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 86400000),
  });
  prisma.artisanListing.findUnique.mockResolvedValue({
    id: 'a1', displayName: 'TIMFEM', linkedUserId: null, claimedAt: null, verificationStatus: 'unverified', recruitmentStatus: 'claim_invited',
  });
  const service = new ArtisansService(prisma, undefined, undefined, ws as any);
  jest.spyOn(service as any, 'reload').mockResolvedValue({ id: 'a1' });
  jest.spyOn(service as any, 'toManaged').mockReturnValue({ id: 'a1' });
  jest.spyOn(service as any, 'ensureContractor').mockResolvedValue({ id: 'c1', verified: false });
  return { service, prisma, ws };
}

describe('artisan claim source', () => {
  it('tags a recent organic claim and notifies admins', async () => {
    const { service, prisma, ws } = artisanService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(1), profileSetupCompleted: false, verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ signupSource: 'listing_claim', signupListingKind: 'artisan' }),
    }));
    expect(prisma.artisanListing.update.mock.calls[0][0].data.verificationStatus).toBeUndefined();
    expect(ws.sendNotificationToRole).toHaveBeenCalled();
  });

  it('tags an approved request the same way', async () => {
    const { service, prisma, ws } = artisanService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(1), profileSetupCompleted: false, verified: false,
    });
    jest.spyOn(service as any, 'adminGet').mockResolvedValue({ id: 'a1' });
    await (service as any).acceptApprovedRequest('a1', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ signupSource: 'listing_claim', signupListingKind: 'artisan' }),
    }));
    expect(ws.sendNotificationToRole).toHaveBeenCalled();
  });

  it('does not notify when the account is older than 14 days', async () => {
    const { service, ws } = artisanService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(30), profileSetupCompleted: false, verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(ws.sendNotificationToRole).not.toHaveBeenCalled();
  });
});

function vendorService(user: any) {
  const ws = { sendNotificationToRole: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    vendorClaimInvite: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    vendorProfile: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    vendorActivity: { create: jest.fn().mockResolvedValue({}) },
    user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  };
  prisma.vendorClaimInvite.findUnique.mockResolvedValue({
    id: 'inv', vendorProfileId: 'v1', email: 'shop@example.com', usedAt: null, expiresAt: new Date(Date.now() + 86400000),
  });
  prisma.vendorProfile.findFirst.mockResolvedValue({
    id: 'v1', tradingName: 'Opera', userId: null, claimStatus: 'unclaimed', claimedAt: null, procurementRelationship: 'never_contacted', verificationStatus: 'unverified',
  });
  prisma.vendorProfile.findUnique.mockResolvedValue({ id: 'v1', documents: [], verificationStatus: 'unverified' });
  const service = new VendorsService(prisma, { send: jest.fn() } as any, undefined, undefined, undefined, ws as any);
  return { service, prisma, ws };
}

describe('vendor claim source', () => {
  it('tags a recent organic shop claim and notifies admins', async () => {
    const { service, prisma, ws } = vendorService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(3), verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: 'vendor', signupSource: 'listing_claim', signupListingKind: 'vendor' }),
    }));
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({ type: 'listing_claim_signup' }));
    const profileUpdate = prisma.vendorProfile.update.mock.calls[0][0].data;
    expect(profileUpdate.verificationStatus).toBeUndefined();
  });

  it('does not notify an older shop claim', async () => {
    const { service, ws } = vendorService({
      id: 'u1', role: 'homeowner', fullName: 'Ada', email: 'ada@example.com', signupSource: 'organic', createdAt: daysAgo(21), verified: false,
    });
    await service.acceptClaim('raw', 'u1');
    expect(ws.sendNotificationToRole).not.toHaveBeenCalled();
  });
});
