import { AdminEmailAudience } from './dto/send-bulk-email.dto';
import { AdminService } from './admin.service';

describe('admin bulk email reply-to', () => {
  const prisma: any = {
    user: { findMany: jest.fn(), count: jest.fn().mockResolvedValue(1) },
    professionalListing: { findMany: jest.fn().mockResolvedValue([]) },
    artisanListing: { findMany: jest.fn().mockResolvedValue([]) },
    vendorProfile: { findMany: jest.fn().mockResolvedValue([]) },
    vendorRepresentative: { findMany: jest.fn().mockResolvedValue([]) },
    professionalClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    artisanClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
    vendorClaimInvite: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const notificationsService = { createForUser: jest.fn() };
  const emailService = { send: jest.fn() };

  function createService(campaignReplyTo?: string) {
    const config = {
      get: jest.fn((key: string) => (key === 'CAMPAIGN_REPLY_TO' ? campaignReplyTo : undefined)),
    };
    return new AdminService(
      prisma as any,
      {} as any,
      notificationsService as any,
      {} as any,
      emailService as any,
      config as any,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findMany.mockResolvedValue([{ email: 'homeowner@example.com' }]);
    emailService.send.mockResolvedValue(true);
    notificationsService.createForUser.mockResolvedValue(undefined);
  });

  it('sends bulk email with the default inspect reply-to', async () => {
    const service = createService(undefined);

    const result = await service.sendBulkEmail('admin-1', {
      audience: AdminEmailAudience.ALL_HOMEOWNERS,
      subject: 'Project update',
      text: 'Your build is on track.',
    });

    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'homeowner@example.com',
        subject: 'Project update',
        replyTo: 'inspect@buildmyhouse.app',
      }),
    );
    expect(result.replyTo).toBe('inspect@buildmyhouse.app');
    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        type: 'admin_bulk_email_sent',
        data: expect.objectContaining({
          audience: AdminEmailAudience.ALL_HOMEOWNERS,
          totalRecipients: 1,
          sent: 1,
          failed: 0,
          replyTo: 'inspect@buildmyhouse.app',
        }),
      }),
    );
  });

  it('uses CAMPAIGN_REPLY_TO when it is set', async () => {
    const service = createService('  replies@example.com  ');

    const result = await service.sendBulkEmail('admin-1', {
      audience: AdminEmailAudience.ALL_USERS,
      subject: 'Hello',
      html: '<p>Hello</p>',
    });

    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        replyTo: 'replies@example.com',
      }),
    );
    expect(result.replyTo).toBe('replies@example.com');
    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        data: expect.objectContaining({ replyTo: 'replies@example.com' }),
      }),
    );
  });

  it('leaves listing-claim and email-matched homeowners out of the homeowner audience', async () => {
    prisma.professionalListing.findMany.mockResolvedValue([{
      id: 'p1', displayName: 'Lumera', slug: 'lumera', email: 'listed@example.com', normalizedEmail: null, claimEmail: null, ownershipStatus: 'claimed', claimedByUserId: 'x',
    }]);
    prisma.user.findMany.mockResolvedValue([{ email: 'home@example.com' }]);
    prisma.user.count.mockResolvedValue(1);
    const service = createService(undefined);
    await service.sendBulkEmail('admin-1', {
      audience: AdminEmailAudience.ALL_HOMEOWNERS,
      subject: 'Hello',
      text: 'Hello',
    });
    const where = prisma.user.findMany.mock.calls.at(-1)[0].where;
    expect(where.signupSource.notIn).toEqual(expect.arrayContaining(['listing_claim', 'business_account']));
    expect(JSON.stringify(where)).toContain('listed@example.com');
    const counts = await service.getBulkEmailAudienceCounts();
    const recipients = await (service as any).resolveRecipients({ audience: AdminEmailAudience.ALL_HOMEOWNERS });
    expect(counts.allHomeowners).toBe(recipients.length);
  });
});
