import { JobChatService } from './job-chat.service';
import { CONTACT_BLOCKED_LINE, detectContact } from './job-chat.policy';

describe('job chat intake', () => {
  const prisma: any = {
    user: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    notification: { createMany: jest.fn() },
    conversation: { create: jest.fn(), update: jest.fn() },
    jobChat: { findUnique: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    jobInvitation: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    jobAccessCode: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    jobParticipant: { count: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
    jobChatEvent: { create: jest.fn() },
    message: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    contractor: { create: jest.fn() },
    contactShareFlag: { create: jest.fn() },
  };
  const jwt = { generateToken: jest.fn().mockResolvedValue('session-token') };
  const email = { send: jest.fn().mockResolvedValue(undefined) };
  const ws = { emitNewMessage: jest.fn(), sendNotificationToRole: jest.fn().mockResolvedValue({ count: 1 }) };
  const openai = {};
  const service = new JobChatService(prisma, jwt as never, email as never, ws as never, openai as never);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JOB_CHAT_ENABLED = 'true';
    prisma.conversation.create.mockResolvedValue({ jobChat: { id: 'job-1', reference: 'JC1', conversationId: 'conv-1' } });
    prisma.message.create.mockResolvedValue({ id: 'msg-1' });
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.jobChat.findUnique.mockResolvedValue(null);
    prisma.jobInvitation.update.mockResolvedValue({});
    prisma.jobChat.update.mockResolvedValue({});
    prisma.jobChatEvent.create.mockResolvedValue({});
    prisma.user.update.mockResolvedValue({});
    prisma.jobParticipant.findFirst.mockResolvedValue(null);
    prisma.jobParticipant.create.mockResolvedValue({ id: 'part-1' });
  });

  it('creates a homeowner account for a new email and opens the chat', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-1', email: 'james@example.com', role: 'homeowner' });

    const result = await service.createFromStart({
      title: 'Plumbing repair',
      serviceCategory: 'Plumbing',
      state: 'Abuja FCT',
      city: 'Abuja FCT',
      urgency: 'soon',
      homeownerName: 'James',
      homeownerEmail: 'james@example.com',
      homeownerPhone: '+2348012345678',
      firstMessage: 'Plumbing. Within a month. Abuja FCT.',
    });

    expect(prisma.user.create).toHaveBeenCalled();
    expect(result.token).toBe('session-token');
    expect(result.needsVerification).toBe(false);
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ content: 'Plumbing. Within a month. Abuja FCT.', type: 'text' }) }),
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'card', payload: expect.objectContaining({ kind: 'intake_matching' }) }) }),
    );
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'card', payload: expect.objectContaining({ kind: 'intake_photos', audience: 'homeowner' }) }) }),
    );
  });

  it('does not log in an existing homeowner just because the email was typed', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-9', email: 'james@example.com', role: 'homeowner' });

    const result = await service.createFromStart({
      title: 'Plumbing repair',
      serviceCategory: 'Plumbing',
      state: 'Abuja FCT',
      city: 'Abuja FCT',
      urgency: 'soon',
      homeownerName: 'James',
      homeownerEmail: 'james@example.com',
      homeownerPhone: '+2348012345678',
      firstMessage: 'Plumbing. Within a month. Abuja FCT.',
    });

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(result.token).toBeNull();
    expect(result.needsVerification).toBe(true);
    expect(result.inviteToken).toBeTruthy();
  });

  it('lets an invited artisan join from the email without an existing account', async () => {
    const token = 'a'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      name: 'Tunde',
      revokedAt: null,
      declinedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      jobChat: { id: 'job-1', serviceCategory: 'Plumbing', city: 'Abuja', state: 'FCT' },
    });
    prisma.jobAccessCode.findFirst.mockResolvedValue({
      id: 'code-1',
      attempts: 0,
      expiresAt: new Date(Date.now() + 600000),
      codeHash: require('crypto').createHash('sha256').update('123456').digest('hex'),
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'artisan-1', email: 'tunde@example.com', role: 'general_contractor' });
    prisma.contractor.create.mockResolvedValue({ id: 'con-1' });
    prisma.jobAccessCode.update.mockResolvedValue({});
    prisma.jobParticipant.count.mockResolvedValue(0);
    jwt.generateToken.mockResolvedValue('artisan-token');

    const result = await service.verifyCode(token, 'tunde@example.com', '123456');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'tunde@example.com',
          role: 'general_contractor',
          signupSource: 'admin_created',
          managedParticipant: true,
        }),
      }),
    );
    expect(prisma.contractor.create).toHaveBeenCalled();
    expect(result).toMatchObject({ token: 'artisan-token', jobChatId: 'job-1', role: 'provider' });
  });

  it('rejects a contractor email without changing that account', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'gc-1', email: 'tunde@example.com', role: 'general_contractor' });

    await expect(
      service.createFromStart({
        title: 'Plumbing repair',
        serviceCategory: 'Plumbing',
        state: 'Abuja FCT',
        city: 'Abuja FCT',
        urgency: 'soon',
        homeownerName: 'James',
        homeownerEmail: 'tunde@example.com',
        homeownerPhone: '+2348012345678',
        firstMessage: 'Plumbing. Within a month. Abuja FCT.',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CONTRACTOR_EMAIL' }),
    });
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('emails admins and stores an in-app notice when a homeowner is waiting', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'admin-1', email: 'ops@buildmyhouse.app' }]);
    prisma.notification.createMany.mockResolvedValue({ count: 1 });

    const notified = await service.notifyStartStaff(
      { id: 'job-1', title: 'Plumbing repair', city: 'Yaba', state: 'Lagos' },
      'James Ade',
    );

    expect(notified).toBe(true);
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ops@buildmyhouse.app',
        subject: expect.stringContaining('Plumbing repair'),
        html: expect.stringContaining('A homeowner is waiting for an artisan'),
      }),
    );
    expect(prisma.notification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ userId: 'admin-1', type: 'job_chat_waiting', data: { jobChatId: 'job-1' } })],
      }),
    );
  });

  it('opens a job chat when a contractor joins a project midway', async () => {
    prisma.conversation.create.mockResolvedValue({
      jobChat: { id: 'job-mid', reference: 'JC2', conversationId: 'conv-mid', status: 'awaiting_participant' },
    });
    const created = await service.createForProjectContractor('admin-1', {
      projectId: 'p1',
      projectContractorId: 'pc1',
      title: 'Washing Machine Repair · Plumber',
      serviceCategory: 'Plumber',
      city: 'Lagos',
      state: 'Lagos',
      homeownerUserId: 'home-1',
      homeownerName: 'Peng',
      homeownerEmail: 'peng@example.com',
      providerName: 'Ada',
      providerEmail: 'ada@example.com',
    });
    expect(created.id).toBe('job-mid');
    expect(created.providerLink).toContain('/j/');
    const payload = prisma.conversation.create.mock.calls[0][0];
    expect(payload.data.kind).toBe('job');
    expect(payload.data.jobChat.create.projectContractorId).toBe('pc1');
    expect(payload.data.jobChat.create.projectId).toBeUndefined();
    expect(payload.data.jobChat.create.inspectionChoice).toBeUndefined();
    expect(email.send).toHaveBeenCalled();
  });

  it('still blocks a phone number or email in the job chat', () => {
    expect(detectContact('call me on 08031234567')).toBe('phone');
    expect(detectContact('write james@example.com')).toBe('email');
    expect(CONTACT_BLOCKED_LINE).toContain('cannot be sent in a job chat yet');
  });
});
