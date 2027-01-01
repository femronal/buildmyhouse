import { JobChatService } from './job-chat.service';
import { CONTACT_BLOCKED_LINE, detectContact } from './job-chat.policy';
import { CHAT_CODE_ENFORCED } from '../verification-code/chat-code';

describe('job chat intake', () => {
  const prisma: any = {
    user: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    notification: { createMany: jest.fn() },
    conversation: { create: jest.fn(), update: jest.fn() },
    jobChat: { findUnique: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    jobInvitation: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    jobAccessCode: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    jobParticipant: { count: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
    jobInviteDevice: { findFirst: jest.fn(), create: jest.fn() },
    jobSignInToken: { create: jest.fn(), count: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    jobChatEvent: { create: jest.fn() },
    message: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    contractor: { create: jest.fn() },
    contactShareFlag: { create: jest.fn() },
  };
  const jwt = { generateToken: jest.fn().mockResolvedValue('session-token') };
  const email = { send: jest.fn().mockResolvedValue(true) };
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
    prisma.jobInvitation.findUnique.mockResolvedValue({ id: 'inv-home' });
    prisma.jobSignInToken.create.mockResolvedValue({});
    prisma.jobSignInToken.count.mockResolvedValue(0);
    prisma.jobInviteDevice.findFirst.mockResolvedValue(null);
    prisma.jobInviteDevice.create.mockResolvedValue({ sessionId: 'sess-1' });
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
    expect(result.token).toBeNull();
    expect(result.needsVerification).toBe(true);
    expect(result.inviteToken).toEqual(expect.any(String));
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
    expect(result.inviteToken).toBeNull();
    expect(result.checkEmail).toBe(true);
  });

  it('lets an invited artisan join from the first open of the link', async () => {
    const token = 'a'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      name: 'Tunde',
      revokedAt: null,
      declinedAt: null,
      consumedAt: null,
      claimedAt: null,
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', serviceCategory: 'Plumbing', city: 'Abuja', state: 'FCT', homeownerUserId: 'home-1', activeProviderUserId: null, projectContractorId: null },
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'artisan-1', email: 'tunde@example.com', role: 'general_contractor' });
    prisma.contractor.create.mockResolvedValue({ id: 'con-1' });
    prisma.jobInvitation.updateMany.mockResolvedValue({ count: 1 });
    prisma.jobParticipant.count.mockResolvedValue(0);
    prisma.jobParticipant.create.mockResolvedValue({});
    prisma.jobInviteDevice.findFirst.mockResolvedValue(null);
    prisma.jobInviteDevice.create.mockResolvedValue({ sessionId: 'sess-1' });
    prisma.jobChatEvent.create.mockResolvedValue({});
    jwt.generateToken.mockResolvedValue('artisan-token');

    await expect(service.claimInvitation(token, 'b'.repeat(64))).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CODE_REQUIRED' }),
    });
    expect(prisma.user.create).not.toHaveBeenCalled();

    const result = await service.claimInvitation(token, 'b'.repeat(64), undefined, true);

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
    expect(result).toMatchObject({ token: 'artisan-token', jobChatId: 'job-1', role: 'provider', needsAccept: true });
    expect(result).not.toHaveProperty('deviceSecret');
  });

  it('opens an invite that has no email with a managed participant', async () => {
    const token = 'c'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-2',
      jobChatId: 'job-1',
      role: 'homeowner',
      email: null,
      name: 'Ada',
      revokedAt: null,
      declinedAt: null,
      consumedAt: null,
      claimedAt: null,
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', serviceCategory: 'Painting', city: 'Lagos', state: 'Lagos', homeownerUserId: null, activeProviderUserId: null, projectContractorId: null },
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'home-2', email: 'managed.inv-2@participants.buildmyhouse.invalid', role: 'homeowner' });
    prisma.jobInvitation.updateMany.mockResolvedValue({ count: 1 });
    jwt.generateToken.mockResolvedValue('home-token');

    await expect(service.claimInvitation(token, 'd'.repeat(64))).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CODE_REQUIRED' }),
    });
    const result = await service.claimInvitation(token, 'd'.repeat(64), undefined, true);
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ email: 'managed.inv-2@participants.buildmyhouse.invalid' }),
    }));
    expect(result).toMatchObject({ token: 'home-token', jobChatId: 'job-1', role: 'homeowner' });
  });

  it('refuses a second browser after the link is claimed', async () => {
    const token = 'e'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      revokedAt: null,
      declinedAt: null,
      consumedAt: new Date(),
      claimedAt: new Date(),
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() - 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', homeownerUserId: 'home-1', activeProviderUserId: null },
    });
    prisma.jobInviteDevice.findFirst.mockResolvedValue(null);
    await expect(service.claimInvitation(token, 'f'.repeat(64))).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CODE_REQUIRED' }),
    });
  });

  it('lets another browser in after a correct code', async () => {
    const token = 'e'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'homeowner',
      email: 'james@example.com',
      revokedAt: null,
      declinedAt: null,
      consumedAt: new Date(),
      claimedAt: new Date(),
      claimedUserId: 'user-1',
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', homeownerUserId: 'user-1', activeProviderUserId: null },
    });
    prisma.jobInviteDevice.findFirst.mockResolvedValue(null);
    prisma.jobInviteDevice.create.mockResolvedValue({ sessionId: 'sess-2', userId: 'user-1' });
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'james@example.com', role: 'homeowner' });
    prisma.jobChat.findUnique.mockResolvedValue({
      id: 'job-1',
      homeownerUserId: 'user-1',
      participants: [{ userId: 'user-1', role: 'homeowner', leftAt: null }],
      invitations: [],
      agreements: [],
      flags: [],
      events: [],
    });
    jwt.generateToken.mockResolvedValue('second-browser');
    const result = await service.claimInvitation(token, 'g'.repeat(64), undefined, true);
    expect(result).toMatchObject({ token: 'second-browser', jobChatId: 'job-1' });
  });

  it('lets the same browser reopen after the login expires', async () => {
    const token = 'e'.repeat(64);
    const secret = 'f'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'homeowner',
      email: 'james@example.com',
      revokedAt: null,
      declinedAt: null,
      consumedAt: new Date(),
      claimedAt: new Date(),
      expiresAt: new Date(Date.now() - 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1' },
    });
    prisma.jobInviteDevice.findFirst.mockResolvedValue({ userId: 'user-1', sessionId: 'sess-1', codeVerifiedAt: new Date(), codeExpiresAt: new Date(Date.now() + 86400000) });
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'james@example.com', role: 'homeowner' });
    prisma.jobChat.findUnique.mockResolvedValue({
      id: 'job-1',
      participants: [{ userId: 'user-1', role: 'homeowner', leftAt: null }],
      invitations: [],
      agreements: [],
      flags: [],
      events: [],
    });
    jwt.generateToken.mockResolvedValue('fresh-token');
    const result = await service.reopenInvitation(token, secret);
    expect(result).toMatchObject({ token: 'fresh-token', jobChatId: 'job-1' });
  });

  it('does not claim a link from a preview lookup', async () => {
    const token = 'a'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      revokedAt: null,
      declinedAt: null,
      consumedAt: null,
      claimedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', title: 'Leak', serviceCategory: 'Plumbing', city: 'Abuja', state: 'FCT', urgency: 'soon', activeProviderUserId: null },
    });
    prisma.user.findUnique.mockResolvedValue(null);
    await service.preview(token);
    expect(prisma.jobInvitation.updateMany).not.toHaveBeenCalled();
    expect(prisma.jobParticipant.create).not.toHaveBeenCalled();
  });

  it('resends a start sign-in email without cancelling the invite or returning a token', async () => {
    prisma.jobChat.findUnique.mockResolvedValue({
      id: 'job-1',
      reference: 'JC1',
      homeownerUserId: null,
      participants: [],
      invitations: [{ id: 'inv-home', role: 'homeowner', email: 'james@example.com', emailLinkOnly: true, tokenHash: 'hash-1', revokedAt: null }],
      agreements: [],
      flags: [],
      events: [],
    });
    prisma.jobSignInToken.count.mockResolvedValue(0);
    prisma.jobInvitation.findUnique.mockResolvedValue({ id: 'inv-home' });

    const result = await service.resumeStartChat('job-1');

    expect(result.inviteToken).toBeNull();
    expect(result.token).toBeNull();
    expect(result.checkEmail).toBe(true);
    expect(prisma.jobInvitation.updateMany).not.toHaveBeenCalled();
    expect(email.send).toHaveBeenCalled();
  });

  it('refuses the old email code endpoints', async () => {
    await expect(service.verifyCode('token', 'tunde@example.com', '123456')).rejects.toThrow(/opens from the link/);
    await expect(service.requestCode('token', 'tunde@example.com')).rejects.toThrow(/opens from the link/);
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

  it('refuses a direct claim until the code is correct', async () => {
    expect(CHAT_CODE_ENFORCED).toBe(true);
    const token = 'd'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-keep',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      name: 'Tunde',
      revokedAt: null,
      declinedAt: null,
      consumedAt: null,
      claimedAt: null,
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', serviceCategory: 'Plumbing', city: 'Abuja', state: 'FCT', homeownerUserId: 'home-1', activeProviderUserId: null, projectContractorId: null },
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'artisan-keep', email: 'tunde@example.com', role: 'general_contractor' });
    prisma.contractor.create.mockResolvedValue({ id: 'con-keep' });
    prisma.jobInvitation.updateMany.mockResolvedValue({ count: 1 });
    prisma.jobParticipant.count.mockResolvedValue(0);
    prisma.jobParticipant.create.mockResolvedValue({});
    prisma.jobInviteDevice.findFirst.mockResolvedValue(null);
    prisma.jobInviteDevice.create.mockResolvedValue({ sessionId: 'sess-keep' });
    jwt.generateToken.mockResolvedValue('keep-token');

    await expect(service.claimInvitation(token, 'e'.repeat(64))).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CODE_REQUIRED' }),
    });
    const result = await service.claimInvitation(token, 'e'.repeat(64), undefined, true);
    expect(result).toMatchObject({ token: 'keep-token', jobChatId: 'job-1' });
  });

  it('lets an artisan decline an unclaimed job link without a code', async () => {
    const token = 'f'.repeat(64);
    prisma.jobInvitation.findUnique.mockResolvedValue({
      id: 'inv-decline',
      jobChatId: 'job-1',
      role: 'provider',
      email: 'tunde@example.com',
      name: 'Tunde',
      revokedAt: null,
      declinedAt: null,
      consumedAt: null,
      claimedAt: null,
      claimedUserId: null,
      emailLinkOnly: false,
      expiresAt: new Date(Date.now() + 86400000),
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      jobChat: { id: 'job-1', conversationId: 'conv-1', title: 'Tap repair', activeProviderUserId: null, createdByAdminId: null },
    });
    prisma.jobChat.findUnique.mockResolvedValue({
      id: 'job-1',
      conversationId: 'conv-1',
      title: 'Tap repair',
      fundingDeclaredAt: null,
      projectId: null,
      activeProviderUserId: null,
      createdByAdminId: null,
      participants: [],
      invitations: [],
      agreements: [],
      flags: [],
      events: [],
    });
    prisma.jobParticipant.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.jobChatEvent.findFirst = jest.fn().mockResolvedValue(null);
    prisma.jobParticipant.findMany = jest.fn().mockResolvedValue([]);

    await expect(service.declineToken(token, 'busy', 'e'.repeat(64))).resolves.toEqual({ ok: true });
    expect(prisma.jobInvitation.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ declinedAt: expect.any(Date) }),
    }));
  });
});
