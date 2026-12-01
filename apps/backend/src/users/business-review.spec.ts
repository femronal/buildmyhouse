import { BadRequestException } from '@nestjs/common';
import { AdminAccessModule } from '../admin-access/admin-access.module';
import { PERMISSIONS_KEY } from '../hr/permissions/require-permissions.decorator';
import { UsersController } from './users.controller';
import { UsersModule } from './users.module';
import { UsersService } from './users.service';

function serviceFor(user: any) {
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockImplementation(async ({ data }) => ({ ...user, ...data, verified: user.verified })),
    },
    contractor: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'c1', verified: false }),
    },
    professionalListing: { findMany: jest.fn().mockResolvedValue([]) },
    artisanListing: { findMany: jest.fn().mockResolvedValue([]) },
    vendorProfile: { findMany: jest.fn().mockResolvedValue([]) },
    vendorRepresentative: { findMany: jest.fn().mockResolvedValue([]) },
    professionalClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    artisanClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    vendorClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new UsersService({} as any);
  (service as any).prisma = prisma;
  return { service, prisma };
}

const baseUser = {
  id: 'u1',
  fullName: 'Ada',
  email: 'ada@example.com',
  role: 'homeowner',
  verified: false,
  signupSource: 'organic',
  _count: { homeownerProjects: 0 },
};

describe('business review', () => {
  it('records each action and the reviewer', async () => {
    const cases = [
      ['move_to_contractor_app', 'moved_to_contractor', 'general_contractor'],
      ['move_to_vendor', 'moved_to_vendor', 'vendor'],
      ['mark_business_keep_role', 'marked_business', 'homeowner'],
      ['confirm_homeowner', 'confirmed_homeowner', 'homeowner'],
    ] as const;
    for (const [action, stored, role] of cases) {
      const { service, prisma } = serviceFor({ ...baseUser });
      await service.applyBusinessReview('u1', 'admin-1', { action });
      const data = prisma.user.update.mock.calls[0][0].data;
      expect(data.businessReviewAction).toBe(stored);
      expect(data.businessReviewedByAdminId).toBe('admin-1');
      if (action === 'move_to_contractor_app' || action === 'move_to_vendor') {
        expect(data.role).toBe(role);
      } else {
        expect(data.role).toBeUndefined();
      }
    }
  });

  it('creates an unverified contractor row and refuses a move when a homeowner project exists', async () => {
    const { service, prisma } = serviceFor({ ...baseUser });
    await service.applyBusinessReview('u1', 'admin-1', { action: 'move_to_contractor_app' });
    expect(prisma.contractor.create.mock.calls[0][0].data.verified).toBe(false);
    const blocked = serviceFor({ ...baseUser, _count: { homeownerProjects: 1 } });
    await expect(blocked.service.applyBusinessReview('u1', 'admin-1', { action: 'move_to_contractor_app' })).rejects.toBeInstanceOf(BadRequestException);
    expect(blocked.prisma.user.update).not.toHaveBeenCalled();
  });

  it('sets the vendor role', async () => {
    const { service, prisma } = serviceFor({ ...baseUser });
    const updated = await service.applyBusinessReview('u1', 'admin-1', { action: 'move_to_vendor' });
    expect(prisma.user.update.mock.calls[0][0].data.role).toBe('vendor');
    expect(updated.verified).toBe(false);
  });

  it('requires homeowners.view and homeowners.edit', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, UsersController.prototype.businessReview)).toEqual(['homeowners.view']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, UsersController.prototype.homeownerFollowUpList)).toEqual(['homeowners.view']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, UsersController.prototype.applyBusinessReview)).toEqual(['homeowners.edit']);
    expect(Reflect.getMetadata('imports', UsersModule)).toEqual(expect.arrayContaining([AdminAccessModule]));
  });
});
