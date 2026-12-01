import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { resolveClaimSignup } from './claim-signup';

function tokenHash(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

function invite(kind: 'professional' | 'artisan' | 'vendor', overrides: Record<string, unknown> = {}) {
  const base = {
    id: 'inv-1',
    usedAt: null,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 86400000),
    ...overrides,
  };
  if (kind === 'vendor') {
    return { ...base, vendorProfile: { id: 'shop-1', tradingName: 'Opera Building Materials' } };
  }
  return { ...base, listing: { id: 'list-1', displayName: kind === 'artisan' ? 'TIMFEM CONSULT' : 'Lumera Interiors' } };
}

function serviceFor(prisma: any) {
  const ws = { sendNotificationToRole: jest.fn().mockResolvedValue(undefined) };
  const email = { send: jest.fn().mockResolvedValue(true) };
  const service = new AuthService({} as any, { get: () => undefined } as any, {} as any, ws as any, email as any);
  (service as any).prisma = prisma;
  jest.spyOn(service as any, 'generateToken').mockResolvedValue('token');
  return { service, ws, email };
}

function prismaFor(kind?: 'professional' | 'artisan' | 'vendor', inviteOverrides?: Record<string, unknown>) {
  const created: any[] = [];
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }) => {
        const user = { id: 'user-1', pictureUrl: null, verified: false, profileSetupCompleted: false, ...data };
        created.push(user);
        return user;
      }),
    },
    contractor: { create: jest.fn().mockResolvedValue({ id: 'c1', verified: false }) },
    professionalClaimInvite: { findUnique: jest.fn(), update: jest.fn() },
    artisanClaimInvite: { findUnique: jest.fn(), update: jest.fn() },
    vendorClaimInvite: { findUnique: jest.fn(), update: jest.fn() },
    professionalListing: { findMany: jest.fn().mockResolvedValue([]) },
    artisanListing: { findMany: jest.fn().mockResolvedValue([]) },
    vendorProfile: { findMany: jest.fn().mockResolvedValue([]) },
    vendorRepresentative: { findMany: jest.fn().mockResolvedValue([]) },
    professionalClaimInviteFind: { findMany: jest.fn().mockResolvedValue([]) },
  };
  prisma.professionalClaimInvite.findMany = jest.fn().mockResolvedValue([]);
  prisma.artisanClaimInvite.findMany = jest.fn().mockResolvedValue([]);
  prisma.vendorClaimInvite.findMany = jest.fn().mockResolvedValue([]);
  if (kind) {
    const row = invite(kind, inviteOverrides);
    const model = kind === 'professional' ? 'professionalClaimInvite' : kind === 'artisan' ? 'artisanClaimInvite' : 'vendorClaimInvite';
    prisma[model].findUnique.mockImplementation(async ({ where }) => (where.tokenHash === tokenHash('raw-token') ? row : null));
  }
  return { prisma, created };
}

describe('claim signup', () => {
  it('creates a contractor account from a professional claim token sent as a homeowner', async () => {
    const { prisma } = prismaFor('professional');
    const { service, ws, email } = serviceFor(prisma);
    await service.register({
      email: 'ada@example.com',
      password: 'password1',
      fullName: 'Ada',
      role: 'homeowner',
      claimToken: 'raw-token',
      claimKind: 'professional',
    } as any);
    expect(prisma.user.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
      role: 'general_contractor',
      signupSource: 'listing_claim',
      signupListingKind: 'professional',
      signupListingName: 'Lumera Interiors',
      verified: false,
    }));
    expect(prisma.contractor.create).toHaveBeenCalled();
    expect(prisma.contractor.create.mock.calls[0][0].data.verified).toBe(false);
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({
      title: 'Listed professional claiming Lumera Interiors',
    }));
    expect(email.send).toHaveBeenCalled();
  });

  it('uses the artisan claim title', async () => {
    const { prisma } = prismaFor('artisan');
    const { service, ws } = serviceFor(prisma);
    await service.register({
      email: 'ada@example.com', password: 'password1', fullName: 'Ada', role: 'homeowner', claimToken: 'raw-token', claimKind: 'artisan',
    } as any);
    expect(prisma.user.create.mock.calls[0][0].data.role).toBe('general_contractor');
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({
      title: 'Listed artisan claiming TIMFEM CONSULT',
    }));
  });

  it('creates a shop account with no contractor row and no welcome email', async () => {
    const { prisma } = prismaFor('vendor');
    const { service, ws, email } = serviceFor(prisma);
    await service.register({
      email: 'ada@example.com', password: 'password1', fullName: 'Ada', role: 'homeowner', claimToken: 'raw-token', claimKind: 'vendor',
    } as any);
    expect(prisma.user.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
      role: 'vendor',
      verified: false,
    }));
    expect(prisma.contractor.create).not.toHaveBeenCalled();
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({
      title: 'Listed shop claiming Opera Building Materials',
    }));
    expect(email.send).not.toHaveBeenCalled();
  });

  it.each(['used', 'revoked', 'expired'])('rejects a %s claim token and creates no user', async (state) => {
    const overrides = state === 'used'
      ? { usedAt: new Date() }
      : state === 'revoked'
        ? { revokedAt: new Date() }
        : { expiresAt: new Date(Date.now() - 1000) };
    const { prisma } = prismaFor('professional', overrides);
    const { service } = serviceFor(prisma);
    await expect(service.register({
      email: 'ada@example.com', password: 'password1', fullName: 'Ada', role: 'homeowner', claimToken: 'raw-token', claimKind: 'professional',
    } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('keeps an ordinary homeowner signup organic and sends the welcome', async () => {
    const { prisma } = prismaFor();
    const { service, ws, email } = serviceFor(prisma);
    await service.register({
      email: 'ada@example.com', password: 'password1', fullName: 'Ada', role: 'homeowner',
    } as any);
    expect(prisma.user.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
      role: 'homeowner',
      signupSource: 'organic',
    }));
    expect(ws.sendNotificationToRole).toHaveBeenCalledWith('admin', expect.objectContaining({
      message: 'Ada (ada@example.com) signed up as homeowner',
    }));
    expect(email.send).toHaveBeenCalled();
  });

  it('does not mark the invite used while resolving it', async () => {
    const { prisma } = prismaFor('professional');
    await resolveClaimSignup(prisma, 'professional', 'raw-token');
    expect(prisma.professionalClaimInvite.update).not.toHaveBeenCalled();
  });
});
