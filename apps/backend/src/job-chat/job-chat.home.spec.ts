import { JobChatService } from './job-chat.service';
import { CONTACT_BLOCKED_LINE } from './job-chat.policy';
import { CHAT_CODE_ENFORCED } from '../verification-code/chat-code';

describe('signed-in home job chat', () => {
  const prisma: any = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    notification: { createMany: jest.fn() },
    conversation: { create: jest.fn(), update: jest.fn() },
    jobChat: { findUnique: jest.fn(), update: jest.fn() },
    jobParticipant: { findFirst: jest.fn(), create: jest.fn(), findMany: jest.fn() },
    jobChatEvent: { create: jest.fn(), findFirst: jest.fn() },
    message: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
    contactShareFlag: { create: jest.fn() },
    contractor: { findUnique: jest.fn() },
  };
  const jwt = { generateToken: jest.fn() };
  const email = { send: jest.fn().mockResolvedValue(undefined) };
  const ws = { emitNewMessage: jest.fn(), sendNotificationToRole: jest.fn().mockResolvedValue({ count: 1 }), sendNotification: jest.fn() };
  const service = new JobChatService(prisma, jwt as never, email as never, ws as never, {} as never);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JOB_CHAT_ENABLED = 'true';
    prisma.user.findUnique.mockResolvedValue({ id: 'home-1', fullName: 'Femi Example', email: 'femi@example.com', phone: null, role: 'homeowner' });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.jobChat.findUnique.mockResolvedValue(null);
    prisma.conversation.create.mockResolvedValue({
      jobChat: { id: 'job-home', reference: 'JCHOME', conversationId: 'conv-home', title: 'Plumbing. The kitchen tap has been leaking since last week', city: '', state: '' },
    });
    prisma.jobParticipant.findFirst.mockResolvedValue(null);
    prisma.jobParticipant.create.mockResolvedValue({ id: 'part-home' });
    prisma.message.create.mockResolvedValue({ id: 'msg-home' });
    prisma.jobChatEvent.create.mockResolvedValue({});
    prisma.jobChat.update.mockResolvedValue({});
    prisma.conversation.update.mockResolvedValue({});
    prisma.message.count.mockResolvedValue(0);
    prisma.message.findFirst.mockResolvedValue(null);
    prisma.message.findMany.mockResolvedValue([]);
    prisma.jobChatEvent.findFirst.mockResolvedValue({ id: 'notice' });
  });

  it('starts a chat for a signed-in homeowner with no phone and no verification', async () => {
    const result = await service.createFromHome('home-1', 'homeowner', {
      text: 'Plumbing. The kitchen tap has been leaking since last week',
      category: 'Plumbing',
      clientRequestId: 'req-1',
    });
    expect(result).toEqual({ id: 'job-home', reference: 'JCHOME' });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'home-1' } });
    expect(prisma.conversation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        jobChat: expect.objectContaining({
          create: expect.objectContaining({ asksArea: true, city: '', state: '', homeownerUserId: 'home-1', serviceCategory: 'Plumbing' }),
        }),
      }),
    }));
    expect(prisma.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'card', payload: expect.objectContaining({ kind: 'intake_matching', body: expect.stringContaining('Which area and state is the property in?') }) }),
    }));
  });

  it('saves a photo and the typed text together', async () => {
    await service.createFromHome('home-1', 'homeowner', {
      text: 'The kitchen tap is leaking',
      photoUrl: 'https://cdn.example/tap.jpg',
    });
    expect(prisma.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'The kitchen tap is leaking', type: 'text' }),
    }));
    expect(prisma.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'https://cdn.example/tap.jpg', type: 'image' }),
    }));
  });

  it('returns the same chat when the same request is sent twice', async () => {
    prisma.jobChat.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.startRequestId === 'req-dup') return { id: 'job-home', reference: 'JCHOME', homeownerUserId: 'home-1' };
      return null;
    });
    const result = await service.createFromHome('home-1', 'homeowner', { text: 'Roof leak', clientRequestId: 'req-dup' });
    expect(result.id).toBe('job-home');
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('does not let another user open a chat from someone else\'s request id', async () => {
    prisma.jobChat.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.startRequestId === 'req-other') return { id: 'job-home', reference: 'JCHOME', homeownerUserId: 'home-1' };
      return null;
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'home-2', fullName: 'Ada', email: 'ada@example.com', role: 'homeowner' });
    await expect(service.createFromHome('home-2', 'homeowner', { text: 'Roof leak', clientRequestId: 'req-other' }))
      .rejects.toThrow('This job chat is not yours.');
  });

  it('blocks a first message that contains a phone number and does not create a chat', async () => {
    await expect(service.createFromHome('home-1', 'homeowner', { text: 'Call me on 08031234567' }))
      .rejects.toThrow(CONTACT_BLOCKED_LINE);
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('saves area from the first message and skips the area question when both parts are there', async () => {
    await service.createFromHome('home-1', 'homeowner', { text: 'The kitchen tap is leaking in Lekki, Lagos' });
    expect(prisma.conversation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        jobChat: expect.objectContaining({
          create: expect.objectContaining({ city: 'Lekki', state: 'Lagos', asksArea: false }),
        }),
      }),
    }));
    expect(prisma.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'card', payload: expect.objectContaining({ kind: 'intake_matching', body: "We'll message you in this chat." }) }),
    }));
  });

  it('blocks a first message that splits a phone number across lines', async () => {
    await expect(service.createFromHome('home-1', 'homeowner', { text: '0803\n1234567' }))
      .rejects.toThrow(CONTACT_BLOCKED_LINE);
    expect(prisma.conversation.create).not.toHaveBeenCalled();
  });

  it('saves the area when the homeowner answers in the chat', async () => {
    prisma.jobChat.findUnique.mockResolvedValue({
      id: 'job-home',
      conversationId: 'conv-home',
      title: 'Kitchen tap leaking',
      city: '',
      state: '',
      asksArea: true,
      closedAt: null,
      homeownerUserId: 'home-1',
      activeProviderUserId: null,
      fundingConfirmedAt: null,
      participants: [{ userId: 'home-1', role: 'homeowner', leftAt: null, visibleFrom: new Date(0) }],
    });
    prisma.message.create.mockResolvedValue({ id: 'msg-area', content: 'Lekki, Lagos', type: 'text', createdAt: new Date() });
    await service.send('home-1', 'job-home', 'Lekki, Lagos', 'text');
    expect(prisma.jobChat.update).toHaveBeenCalledWith({
      where: { id: 'job-home' },
      data: expect.objectContaining({ city: 'Lekki', state: 'Lagos' }),
    });
  });

  it('leaves signed-in Home starts unchanged while chat codes are not enforced', () => {
    expect(CHAT_CODE_ENFORCED).toBe(false);
  });
});
