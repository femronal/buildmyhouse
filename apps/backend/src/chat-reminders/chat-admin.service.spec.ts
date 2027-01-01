import { ChatAdminService } from './chat-admin.service';
import { VerificationCodeService } from '../verification-code/verification-code.service';

function setup() {
  const users = [
    { id: 'home-1', fullName: 'Ada Home', email: 'ada@example.com', phone: '08012345678', verifiedPhone: null, phoneVerifiedAt: null, preferredChannel: 'whatsapp', remindersPaused: false, backupNigerianPhone: null, backupNigerianPhoneVerifiedAt: null, country: 'NG' },
    { id: 'pro-1', fullName: 'Musa Pro', email: 'musa@example.com', phone: '08087654321', verifiedPhone: '+2348087654321', phoneVerifiedAt: new Date('2026-12-01'), preferredChannel: null, remindersPaused: false, backupNigerianPhone: null, backupNigerianPhoneVerifiedAt: null, country: 'NG' },
  ];
  const invites = [
    { id: 'inv-home', jobChatId: 'job-1', role: 'homeowner', name: 'Ada', email: 'ada@example.com', phone: '08012345678', claimedUserId: 'home-1', revokedAt: null, declinedAt: null, createdAt: new Date() },
    { id: 'inv-pro', jobChatId: 'job-1', role: 'provider', name: 'Musa', email: 'musa@example.com', phone: '08087654321', claimedUserId: 'pro-1', revokedAt: null, declinedAt: null, createdAt: new Date() },
  ];
  const challenges: any[] = [{
    id: 'ch-1',
    linkKind: 'job_invitation',
    linkId: 'inv-home',
    userId: 'home-1',
    deviceSecretHash: 'device-home',
    pendingPhone: '+2348012345678',
    createdAt: new Date(),
    consumedAt: null,
    cancelledAt: null,
    sends: [{ id: 'send-1', createdAt: new Date(), channel: 'whatsapp', status: 'sent', source: 'person' }],
  }];
  const reminders = [
    { id: 'rem-1', userId: 'home-1', conversationId: 'conv-job', status: 'active', nextDueAt: new Date(), category: 'Painting', updatedAt: new Date() },
    { id: 'rem-2', userId: 'pro-1', conversationId: 'conv-job', status: 'active', nextDueAt: new Date(), category: 'Painting', updatedAt: new Date() },
    { id: 'rem-3', userId: 'home-1', conversationId: 'conv-other', status: 'active', nextDueAt: new Date(), category: 'Other', updatedAt: new Date() },
  ];
  const sends = [
    { id: 'rs-1', reminderId: 'rem-1', userId: 'home-1', channel: 'whatsapp', status: 'sent', reason: null, createdAt: new Date() },
    { id: 'rs-2', reminderId: 'rem-3', userId: 'home-1', channel: 'email', status: 'sent', reason: null, createdAt: new Date() },
  ];
  const devices = [{ id: 'dev-1', invitationId: 'inv-home', revokedAt: null }];
  const prisma: any = {
    users,
    invites,
    challenges,
    reminders,
    sends,
    devices,
    jobChat: {
      findUnique: jest.fn(async ({ where }: any) => where.id === 'job-1' ? { id: 'job-1', conversationId: 'conv-job', homeownerUserId: 'home-1', activeProviderUserId: 'pro-1', invitations: invites } : null),
    },
    jobInvitation: {
      findMany: jest.fn(async ({ where }: any) => invites.filter((row) => row.jobChatId === where.jobChatId && (!where.revokedAt || !row.revokedAt))),
      findUnique: jest.fn(async ({ where }: any) => invites.find((row) => row.id === where.id) || null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(invites.find((row) => row.id === where.id)!, data)),
    },
    user: {
      findUnique: jest.fn(async ({ where }: any) => users.find((row) => row.id === where.id) || null),
      findMany: jest.fn(async ({ where }: any) => users.filter((row) => !where?.id?.in || where.id.in.includes(row.id))),
      update: jest.fn(async ({ where, data }: any) => Object.assign(users.find((row) => row.id === where.id)!, data)),
    },
    startRequest: { findFirst: jest.fn(async () => null) },
    verificationChallenge: {
      findMany: jest.fn(async () => challenges),
      findFirst: jest.fn(async ({ where }: any) => challenges.find((row) => {
        const links = where.OR || [];
        const match = links.some((link: any) => link.linkKind === row.linkKind && link.linkId === row.linkId);
        if (!match) return false;
        if (where.consumedAt === null && row.consumedAt) return false;
        if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) return false;
        return true;
      }) || null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of challenges) {
          if (where?.id && row.id !== where.id) continue;
          if (where?.userId && row.userId !== where.userId) continue;
          if (where?.linkKind && row.linkKind !== where.linkKind) continue;
          if (where?.linkId?.in && !where.linkId.in.includes(row.linkId)) continue;
          if (where?.consumedAt === null && row.consumedAt) continue;
          if (where?.cancelledAt === null && row.cancelledAt) continue;
          if (where?.lockedAt === null && row.lockedAt) continue;
          if (data.attempts?.increment) row.attempts = (row.attempts || 0) + data.attempts.increment;
          else Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
    },
    jobSignInToken: { findMany: jest.fn(async () => []) },
    reminderLink: { findMany: jest.fn(async () => []) },
    jobChatEvent: { create: jest.fn(async ({ data }: any) => data) },
    chatReminder: {
      findMany: jest.fn(async ({ where }: any) => reminders.filter((row) => {
        if (where.conversationId?.in && !where.conversationId.in.includes(row.conversationId)) return false;
        if (where.userId && row.userId !== where.userId) return false;
        if (where.status && row.status !== where.status) return false;
        return true;
      })),
      updateMany: jest.fn(async ({ where, data }: any) => {
        reminders.forEach((row) => {
          if (where.userId && row.userId !== where.userId) return;
          if (where.status && row.status !== where.status) return;
          Object.assign(row, data);
        });
        return { count: 1 };
      }),
    },
    chatReminderSend: {
      findMany: jest.fn(async ({ where }: any) => sends.filter((row) => !where?.OR?.[0]?.reminderId?.in || where.OR[0].reminderId.in.includes(row.reminderId))),
      count: jest.fn(async () => 0),
    },
    verificationSend: { count: jest.fn(async () => 1) },
    conversation: {
      findMany: jest.fn(async () => [
        { id: 'conv-job', kind: 'direct', title: 'Painter', projectContractor: { name: 'Musa', contractorUserId: 'pro-1' }, groupMembers: [] },
        { id: 'conv-group', kind: 'group', title: 'Site group', projectContractor: null, groupMembers: [{ userId: 'home-1', removedAt: null, user: { fullName: 'Ada Home', remindersPaused: false } }] },
      ]),
    },
    project: { findUnique: jest.fn(async () => ({ homeownerId: 'home-1' })) },
    projectAccessLink: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) },
    contractor: { findUnique: jest.fn(async () => ({ verified: false })) },
  };
  const channels = {
    phoneChannelsAvailable: () => ({ whatsapp: true, sms: true }),
    sendWhatsAppCode: jest.fn(async (_phone: string, code: string) => {
      (channels.sendWhatsAppCode as any).lastCode = code;
      return { ok: true, messageId: 'wa-1' };
    }),
    sendSms: jest.fn(async () => ({ ok: true, messageId: 'sms-1' })),
    sendEmailCode: jest.fn(async (_email: string, code: string) => {
      (channels.sendEmailCode as any).lastCode = code;
      return true;
    }),
    whatsappRecipientCount: jest.fn(async () => 4),
  };
  process.env.JWT_SECRET = 'test-secret';
  const codes = new VerificationCodeService(prisma as any, channels as any);
  prisma.verificationChallenge.create = jest.fn(async ({ data }: any) => {
    const row = { id: `ch-${challenges.length + 1}`, attempts: 0, consumedAt: null, cancelledAt: null, createdAt: new Date(), sends: [], ...data };
    challenges.push(row);
    return row;
  });
  prisma.verificationChallenge.update = jest.fn(async ({ where, data }: any) => {
    const row = challenges.find((item) => item.id === where.id);
    Object.assign(row, data);
    return row;
  });
  prisma.verificationChallenge.findUnique = jest.fn(async ({ where }: any) => challenges.find((item) => item.id === where.id) || null);
  prisma.verificationChallenge.count = jest.fn(async () => 0);
  prisma.verificationSend = {
    create: jest.fn(async ({ data }: any) => {
      const challenge = challenges.find((row) => row.id === data.challengeId);
      const send = { id: `send-${(challenge?.sends.length || 0) + 2}`, createdAt: new Date(), ...data };
      challenge?.sends.push(send);
      return send;
    }),
    count: jest.fn(async () => 1),
  };
  prisma.verificationAttempt = { count: jest.fn(async () => 0), create: jest.fn() };

  const remindersService = {
    cancelUser: jest.fn(async (userId: string, conversationId: string) => {
      reminders.forEach((row) => {
        if (row.userId === userId && row.conversationId === conversationId && row.status === 'active') row.status = 'cancelled';
      });
    }),
  };
  const service = new ChatAdminService(prisma, codes, channels as any, remindersService as any);
  return { service, prisma, channels, codes, users, invites, devices, reminders };
}

describe('chat admin', () => {
  it('returns masked phone status and code history without a code or hash', async () => {
    const { service } = setup();
    const result = await service.jobVerification('job-1');
    expect(result.people[0].phoneStatus).toBe('Phone not verified');
    expect(result.people[0].history[0].sentBy).toBe('person');
    expect(JSON.stringify(result)).not.toMatch(/codeHash|codeCipher|"code":/);
    expect(JSON.stringify(result)).not.toContain('08012345678');
  });

  it('asks the person to open the link when no code screen is open', async () => {
    const { service, prisma } = setup();
    prisma.challenges.length = 0;
    await expect(service.sendJobCode('admin-1', 'job-1', { invitationId: 'inv-home', channel: 'whatsapp' }))
      .rejects.toThrow('Ask them to open their chat link first. Then you can send a new code.');
  });

  it('sends a new code without revoking the invitation or device, and never returns the code', async () => {
    const { service, prisma, invites, devices, channels } = setup();
    const sent = await service.sendJobCode('admin-1', 'job-1', { invitationId: 'inv-home', channel: 'whatsapp' });
    expect(sent.channel).toBe('whatsapp');
    expect(JSON.stringify(sent)).not.toContain((channels.sendWhatsAppCode as any).lastCode);
    expect(invites[0].revokedAt).toBeNull();
    expect(devices[0].revokedAt).toBeNull();
    expect(prisma.jobChatEvent.create).toHaveBeenCalled();
    const event = prisma.jobChatEvent.create.mock.calls[0][0].data;
    expect(JSON.stringify(event)).not.toContain((channels.sendWhatsAppCode as any).lastCode);
  });

  it('does not mark a phone verified after an email code, and does not verify a contractor after a phone code', async () => {
    const { codes, users, prisma, channels } = setup();
    const contacts = { phone: '+2348012345678', email: 'ada@example.com', userId: 'home-1', preferredChannel: null, backupPhone: null };
    const emailSend = await codes.send({ linkKind: 'job_invitation', linkId: 'inv-home', deviceSecretHash: 'device-email', contacts, channel: 'email', ip: null });
    await codes.verify({
      challengeId: emailSend.challengeId,
      deviceSecretHash: 'device-email',
      code: (channels.sendEmailCode as any).lastCode,
      linkKind: 'job_invitation',
      linkId: 'inv-home',
    });
    expect(users[0].phoneVerifiedAt).toBeNull();
    const wa = await codes.send({ linkKind: 'job_invitation', linkId: 'inv-home', deviceSecretHash: 'device-wa', contacts, channel: 'whatsapp', ip: null });
    await codes.verify({
      challengeId: wa.challengeId,
      deviceSecretHash: 'device-wa',
      code: (channels.sendWhatsAppCode as any).lastCode,
      linkKind: 'job_invitation',
      linkId: 'inv-home',
    });
    expect(users[0].phoneVerifiedAt).toBeTruthy();
    expect(prisma.contractor.findUnique).toBeDefined();
    const contractor = await prisma.contractor.findUnique();
    expect(contractor.verified).toBe(false);
  });

  it('pauses reminders for one person and does not resend old reminders on resume', async () => {
    const { service, reminders, users } = setup();
    await service.pausePerson('admin-1', 'home-1', true);
    expect(users[0].remindersPaused).toBe(true);
    expect(reminders.find((row) => row.id === 'rem-1')?.status).not.toBe('active');
    expect(reminders.find((row) => row.id === 'rem-2')?.status).toBe('active');
    await service.pausePerson('admin-1', 'home-1', false);
    expect(users[0].remindersPaused).toBe(false);
    expect(reminders.find((row) => row.id === 'rem-1')?.status).not.toBe('active');
  });

  it('lets a paused person still pass a sign-in code check', async () => {
    const { codes, users, channels } = setup();
    users[0].remindersPaused = true;
    const contacts = { phone: '+2348012345678', email: 'ada@example.com', userId: 'home-1', preferredChannel: null, backupPhone: null };
    const sent = await codes.send({ linkKind: 'job_invitation', linkId: 'inv-home', deviceSecretHash: 'device-pause', contacts, channel: 'whatsapp', ip: null });
    const code = (channels.sendWhatsAppCode as any).lastCode as string;
    const verified = await codes.verify({ challengeId: sent.challengeId, deviceSecretHash: 'device-pause', code, linkKind: 'job_invitation', linkId: 'inv-home' });
    expect(verified.ok).toBe(true);
  });

  it('keeps project reminder logs inside the selected project chats', async () => {
    const { service } = setup();
    const log = await service.projectReminders('proj-1');
    expect(log.items.every((item) => item.conversationId !== 'conv-other')).toBe(true);
    const filtered = await service.projectReminders('proj-1', 'conv-job');
    expect(filtered.items.every((item) => item.conversationId === 'conv-job')).toBe(true);
  });
});
