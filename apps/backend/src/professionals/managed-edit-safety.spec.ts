import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProfessionalsService } from './professionals.service';

function serviceFor(listing: any) {
  const prisma: any = {
    professionalListing: {
      findFirst: jest.fn().mockResolvedValue(listing),
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue(listing),
    },
    professionalListingService: { deleteMany: jest.fn(), createMany: jest.fn() },
    professionalCredential: {
      findFirst: jest.fn(),
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
    professionalDocument: { create: jest.fn().mockResolvedValue({ id: 'd1', documentType: 'licence', reviewStatus: 'pending' }) },
  };
  const service = new ProfessionalsService(prisma);
  return { service, prisma };
}

const listing = {
  id: 'p1',
  slug: 'lumera',
  displayName: 'Lumera',
  verificationStatus: 'unverified',
  listingStatus: 'listed',
  usedByBmh: false,
  credentials: [{ id: 'cred-1', verificationStatus: 'checked', registrationNumber: 'RC1', regulatorKey: 'arcon', normalizedRegKey: 'old' }],
  services: [],
};

describe('managed professional edit safety', () => {
  it('lets the owner load and save without raising verification fields', async () => {
    const { service, prisma } = serviceFor(listing);
    await expect(service.getManagedProfile('u1')).resolves.toEqual(expect.objectContaining({ displayName: 'Lumera' }));
    await service.updateManaged('u1', { bio: 'New bio' } as any);
    const data = prisma.professionalListing.update.mock.calls[0][0].data;
    expect(data.verificationStatus).toBeUndefined();
    expect(data.listingStatus).toBeUndefined();
    expect(data.usedByBmh).toBeUndefined();
    expect(data.bio).toBe('New bio');
  });

  it('turns a checked credential back to needs recheck when the number changes', async () => {
    const { service, prisma } = serviceFor(listing);
    prisma.professionalCredential.findFirst.mockResolvedValue(listing.credentials[0]);
    await service.updateManagedCredential('u1', 'cred-1', { registrationNumber: 'RC2' } as any);
    expect(prisma.professionalCredential.update.mock.calls[0][0].data.verificationStatus).toBe('needs_recheck');
  });

  it('stores an owner document without making it public or checked', async () => {
    const { service, prisma } = serviceFor(listing);
    await service.addManagedDocument('u1', { documentType: 'licence', fileRef: 'files/a.pdf' } as any);
    expect(prisma.professionalDocument.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
      isPublic: false,
      reviewStatus: 'pending',
    }));
  });

  it('still refuses self verification', () => {
    const { service } = serviceFor(listing);
    expect(() => service.assertPublicCannotSelfVerify()).toThrow(ForbiddenException);
  });

  it('refuses an archived listing', async () => {
    const { service } = serviceFor(null);
    await expect(service.getManagedProfile('u1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
