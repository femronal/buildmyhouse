import { AuthService } from './auth.service';

function serviceFor(user: any, extra: any = {}) {
  const email = { send: jest.fn().mockResolvedValue(true) };
  const config = { get: (key: string) => (key === 'CONTRACTOR_APP_URL' ? 'https://gc.example.test' : undefined) };
  const service = new AuthService({} as any, config as any, {} as any, { sendNotificationToRole: jest.fn() } as any, email as any);
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue(user) },
    passwordResetToken: {
      updateMany: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
    artisanListing: { count: jest.fn().mockResolvedValue(0) },
    professionalListing: { count: jest.fn().mockResolvedValue(0) },
    vendorProfile: { count: jest.fn().mockResolvedValue(extra.vendorCount || 0) },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    ...extra.prisma,
  };
  (service as any).prisma = prisma;
  return { service, prisma, email };
}

describe('shop access on the contractor app', () => {
  it('sends a vendor password reset to the contractor app', async () => {
    const { service, prisma, email } = serviceFor({ id: 'u1', email: 'shop@example.com', fullName: 'Shop', role: 'vendor' });
    await service.forgotPassword({ email: 'shop@example.com', appRole: 'general_contractor' } as any);
    expect(prisma.passwordResetToken.create).toHaveBeenCalled();
    expect(email.send.mock.calls[0][0].html).toContain('https://gc.example.test/reset-password');
  });

  it('does not reset a vendor password for the homeowner app', async () => {
    const { service, prisma } = serviceFor({ id: 'u1', email: 'shop@example.com', fullName: 'Shop', role: 'vendor' });
    await service.forgotPassword({ email: 'shop@example.com', appRole: 'homeowner' } as any);
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('reports a linked shop on the current user', async () => {
    const { service } = serviceFor({
      id: 'u1', email: 'ada@example.com', fullName: 'Ada', role: 'general_contractor', verified: false, profileSetupCompleted: true,
    }, { vendorCount: 1 });
    const me = await service.getCurrentUser('u1');
    expect(me.hasVendorProfile).toBe(true);
  });
});
