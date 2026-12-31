import { JobChatService } from './job-chat.service';
import { currentProviderInvite, participantFor } from './job-chat.invite';
import { CHAT_CODE_ENFORCED } from '../verification-code/chat-code';

describe('job chat invite order', () => {
  const prisma: any = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    jobChat: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    jobInvitation: { updateMany: jest.fn(), create: jest.fn() },
    jobInviteDevice: { updateMany: jest.fn() },
    jobSignInToken: { updateMany: jest.fn() },
    jobChatEvent: { create: jest.fn() },
    jobParticipant: { updateMany: jest.fn() },
    message: { updateMany: jest.fn(), findMany: jest.fn() },
    contractor: { findUnique: jest.fn() },
  };
  const jwt = { generateToken: jest.fn().mockResolvedValue('session-token') };
  const email = { send: jest.fn().mockResolvedValue(true) };
  const ws = { emitNewMessage: jest.fn(), sendNotificationToRole: jest.fn() };
  const service = new JobChatService(prisma, jwt as never, email as never, ws as never, {} as never);

  const declined = {
    id: 'inv-old',
    role: 'provider',
    name: 'Shomolu Sawmill',
    email: 'olamilekan@example.com',
    phone: '08011111111',
    declinedAt: new Date('2026-12-28T10:00:00Z'),
    revokedAt: null,
    claimedUserId: 'gc-old',
    createdAt: new Date('2026-12-28T09:00:00Z'),
  };
  const claimed = {
    id: 'inv-taiwo',
    role: 'provider',
    name: 'Taiwo',
    email: 'taiwo@example.com',
    phone: '08022222222',
    declinedAt: null,
    revokedAt: null,
    claimedAt: new Date('2026-12-29T08:00:00Z'),
    claimedUserId: 'gc-taiwo',
    createdAt: new Date('2026-12-29T07:00:00Z'),
  };
  const revoked = {
    id: 'inv-revoked',
    role: 'provider',
    name: 'Someone else',
    email: 'else@example.com',
    declinedAt: null,
    revokedAt: new Date('2026-12-29T06:00:00Z'),
    claimedUserId: null,
    createdAt: new Date('2026-12-29T06:30:00Z'),
  };
  const homeownerInvite = {
    id: 'inv-home',
    role: 'homeowner',
    name: 'Godson',
    email: 'godson@example.com',
    phone: null,
    declinedAt: null,
    revokedAt: null,
    claimedUserId: 'home-1',
    createdAt: new Date('2026-12-28T08:00:00Z'),
  };

  function job(invitations: any[], extra: Record<string, unknown> = {}) {
    return {
      id: 'job-1',
      reference: 'JCYDMCTH',
      title: 'Sawmill repair',
      conversationId: 'conv-1',
      status: 'finding_replacement',
      city: 'Lagos',
      state: 'Lagos',
      homeownerUserId: 'home-1',
      activeProviderUserId: null,
      createdByAdminId: 'admin-1',
      createdAt: new Date('2026-12-28T08:00:00Z'),
      updatedAt: new Date('2026-12-29T08:00:00Z'),
      invitations,
      participants: [],
      agreements: [],
      flags: [],
      events: [],
      conversation: { messages: [] },
      ...extra,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JOB_CHAT_ENABLED = 'true';
    prisma.jobInvitation.updateMany.mockResolvedValue({ count: 1 });
    prisma.jobInvitation.create.mockResolvedValue({ id: 'inv-new' });
    prisma.jobInviteDevice.updateMany.mockResolvedValue({ count: 1 });
    prisma.jobSignInToken.updateMany.mockResolvedValue({ count: 0 });
    prisma.jobChatEvent.create.mockResolvedValue({});
    prisma.jobChat.findMany.mockResolvedValue([]);
    prisma.message.updateMany.mockResolvedValue({ count: 0 });
    prisma.message.findMany.mockResolvedValue([]);
    prisma.contractor.findUnique.mockResolvedValue(null);
    prisma.user.findMany.mockResolvedValue([]);
  });

  it('picks the newest current provider invite even when an old row is last', () => {
    const updatedOld = {
      ...declined,
      declinedAt: null,
      revokedAt: new Date('2026-12-29T09:00:00Z'),
    };
    const rows = [claimed, revoked, updatedOld];
    expect([...rows].reverse().find((row) => row.role === 'provider' && !row.declinedAt)?.name).toBe('Shomolu Sawmill');
    expect(currentProviderInvite({ invitations: rows })?.id).toBe('inv-taiwo');
    expect(currentProviderInvite({ invitations: [updatedOld, claimed] })?.email).toBe('taiwo@example.com');
    expect(currentProviderInvite({ invitations: [claimed, updatedOld] })?.email).toBe('taiwo@example.com');
  });

  it('prefers the active participant row for a returning artisan', () => {
    const member = participantFor({
      participants: [
        { userId: 'gc-taiwo', role: 'provider', leftAt: new Date('2026-12-28T12:00:00Z'), joinedAt: new Date('2026-12-28T09:00:00Z') },
        { userId: 'gc-taiwo', role: 'provider', leftAt: null, joinedAt: new Date('2026-12-29T08:00:00Z') },
      ],
    }, 'gc-taiwo');
    expect(member?.leftAt).toBeNull();
  });

  it('resends to the claimed artisan and never emails the declined one', async () => {
    prisma.jobChat.findUnique.mockResolvedValue(job([declined, claimed, revoked, homeownerInvite]));
    prisma.user.findUnique.mockResolvedValue({ id: 'gc-taiwo', fullName: 'Taiwo', email: 'taiwo@example.com', phone: '08022222222' });

    await service.resend('job-1', 'provider', 'admin-1');

    expect(prisma.jobInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['inv-taiwo'] } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.jobInviteDevice.updateMany).toHaveBeenCalledWith({
      where: { jobChatId: 'job-1', userId: 'gc-taiwo', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.jobInvitation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: 'provider', email: 'taiwo@example.com', name: 'Taiwo' }),
    }));
    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'taiwo@example.com' }));
    expect(email.send).not.toHaveBeenCalledWith(expect.objectContaining({ to: 'olamilekan@example.com' }));
  });

  it('refuses a provider resend when there is no current artisan', async () => {
    prisma.jobChat.findUnique.mockResolvedValue(job([declined, revoked, homeownerInvite]));
    await expect(service.resend('job-1', 'provider', 'admin-1')).rejects.toThrow('Pick the artisan first with Replace.');
    expect(email.send).not.toHaveBeenCalled();
  });

  it('shows the claimed artisan by name before Accept', async () => {
    prisma.jobChat.findMany.mockResolvedValue([job([declined, claimed, homeownerInvite])]);
    prisma.user.findMany.mockResolvedValue([{ id: 'gc-taiwo', fullName: 'Taiwo Ogunleye' }]);

    const rows = await service.list();
    expect(rows[0].providerName).toBe('Taiwo Ogunleye');
    expect(rows[0].providerJoined).toBe(false);
    expect(rows[0].providerAcceptLabel).toBe("Taiwo Ogunleye opened the chat but hasn't accepted yet.");
    expect(rows[0].status).toBe('finding_replacement');
  });

  it('lets a returning artisan open the chat', async () => {
    prisma.jobChat.findUnique.mockResolvedValue(job([claimed, homeownerInvite], {
      participants: [
        { id: 'part-old', userId: 'gc-taiwo', role: 'provider', leftAt: new Date('2026-12-28T12:00:00Z'), joinedAt: new Date('2026-12-28T09:00:00Z'), visibleFrom: new Date(0) },
        { id: 'part-new', userId: 'gc-taiwo', role: 'provider', leftAt: null, joinedAt: new Date('2026-12-29T08:00:00Z'), visibleFrom: new Date() },
      ],
    }));
    prisma.user.findMany.mockResolvedValue([{ id: 'gc-taiwo', fullName: 'Taiwo', phone: null }]);

    const opened = await service.open('gc-taiwo', 'job-1');
    expect(opened).not.toEqual(expect.objectContaining({ ended: true }));
    expect((opened as { ended?: boolean }).ended).toBeUndefined();
  });

  it('does not lock the claimed artisan out when the homeowner link is resent', async () => {
    prisma.jobChat.findUnique.mockResolvedValue(job([declined, claimed, homeownerInvite]));
    prisma.user.findUnique.mockResolvedValue({ id: 'home-1', fullName: 'Godson', email: 'godson@example.com', phone: null });

    await service.resend('job-1', 'homeowner', 'admin-1');

    expect(prisma.jobInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['inv-home'] } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.jobInviteDevice.updateMany).toHaveBeenCalledWith({
      where: { jobChatId: 'job-1', userId: 'home-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.jobInviteDevice.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'gc-taiwo' }),
    }));
    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'godson@example.com' }));
    expect(email.send).not.toHaveBeenCalledWith(expect.objectContaining({ to: 'taiwo@example.com' }));
  });

  it('keeps invite-order behaviour while chat codes are not enforced', () => {
    expect(CHAT_CODE_ENFORCED).toBe(false);
  });
});
