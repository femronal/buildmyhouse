import { ChatPresenceService } from './chat-presence.service';
import { ChatRemindersService } from './chat-reminders.service';
import { replyText, actionText, combinedText } from './chat-reminders.copy';

function memory() {
  const users: any[] = [];
  const conversations: any[] = [];
  const reminders: any[] = [];
  const sends: any[] = [];
  const links: any[] = [];
  const presence: any[] = [];
  const tabs: any[] = [];
  const counters: any[] = [];
  const jobs: any[] = [];
  const agreements: any[] = [];
  const invitations: any[] = [];
  const members: any[] = [];
  const absences: any[] = [];
  const meta = [{ id: 'live', startedAt: new Date('2026-01-01T00:00:00.000Z') }];

  const match = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [key, value] of Object.entries(where)) {
      if (key === 'OR') {
        if (!(value as any[]).some((clause) => match(row, clause))) return false;
        continue;
      }
      if (key === 'AND') {
        if (!(value as any[]).every((clause) => match(row, clause))) return false;
        continue;
      }
      if (value && typeof value === 'object' && !(value instanceof Date) && !Array.isArray(value)) {
        const clause = value as any;
        if ('in' in clause && !clause.in.includes(row[key])) return false;
        if ('lte' in clause && !(row[key] <= clause.lte)) return false;
        if ('lt' in clause && !(row[key] < clause.lt)) return false;
        if ('gte' in clause && !(row[key] >= clause.gte)) return false;
        if ('gt' in clause && !(row[key] > clause.gt)) return false;
        if ('not' in clause && row[key] === clause.not) return false;
        if ('path' in clause) continue;
        continue;
      }
      if (row[key] !== value) return false;
    }
    return true;
  };

  const table = (rows: any[], prefix: string) => ({
    findUnique: jest.fn(async ({ where }: any) => {
      if (where.id) return rows.find((row) => row.id === where.id) || null;
      if (where.tokenHash) return rows.find((row) => row.tokenHash === where.tokenHash) || null;
      if (where.uniqueKey) return rows.find((row) => row.uniqueKey === where.uniqueKey) || null;
      if (where.conversationId) return rows.find((row) => row.conversationId === where.conversationId) || null;
      if (where.kind_dayKey) return rows.find((row) => row.kind === where.kind_dayKey.kind && row.dayKey === where.kind_dayKey.dayKey) || null;
      return null;
    }),
    findFirst: jest.fn(async ({ where, orderBy }: any) => {
      const found = rows.filter((row) => match(row, where));
      if (orderBy?.createdAt === 'desc') found.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
      return found[0] || null;
    }),
    findMany: jest.fn(async ({ where }: any = {}) => rows.filter((row) => match(row, where))),
    create: jest.fn(async ({ data }: any) => {
      const row = { id: data.id || `${prefix}-${rows.length + 1}`, createdAt: new Date(), updatedAt: new Date(), leaseUntil: null, sentCount: 0, nextNumber: 1, status: 'active', ...data };
      if (data.uniqueKey && rows.some((item) => item.uniqueKey === data.uniqueKey)) {
        const error: any = new Error('unique');
        error.code = 'P2002';
        throw error;
      }
      rows.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const row = rows.find((item) => item.id === where.id || item.uniqueKey === where.uniqueKey);
      if (!row) throw new Error('missing');
      Object.assign(row, data);
      return row;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const row of rows) {
        if (!match(row, where)) continue;
        Object.assign(row, data);
        count += 1;
      }
      return { count };
    }),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const existing = where.kind_dayKey
        ? rows.find((row) => row.kind === where.kind_dayKey.kind && row.dayKey === where.kind_dayKey.dayKey)
        : rows.find((row) => row.id === where.id);
      if (!existing) {
        const row = { id: `${prefix}-${rows.length + 1}`, ...create };
        rows.push(row);
        return row;
      }
      if (update.count?.increment) existing.count += update.count.increment;
      else Object.assign(existing, update);
      return existing;
    }),
    count: jest.fn(async ({ where }: any = {}) => rows.filter((row) => match(row, where)).length),
  });

  return {
    users,
    conversations,
    reminders,
    sends,
    links,
    presence,
    jobs,
    agreements,
    invitations,
    members,
    $queryRaw: jest.fn(async () => {
      throw new Error('no raw');
    }),
    user: {
      findUnique: jest.fn(async ({ where }: any) => users.find((row) => row.id === where.id) || null),
    },
    conversation: {
      findUnique: jest.fn(async ({ where }: any) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) return null;
        return {
          ...row,
          participants: row.participants || [],
          jobChat: row.jobChat || null,
          adminThread: row.adminThread || null,
          generalAdminThread: row.generalAdminThread || null,
          groupMembers: members.filter((item) => item.conversationId === row.id),
          projectContractor: row.projectContractor || null,
        };
      }),
    },
    jobChat: {
      findUnique: jest.fn(async ({ where }: any) => jobs.find((row) => row.id === where.id || row.conversationId === where.conversationId) || null),
      findFirst: jest.fn(async ({ where }: any) => jobs.find((row) => match(row, where)) || null),
    },
    jobAgreement: {
      findUnique: jest.fn(async ({ where }: any) => agreements.find((row) => row.id === where.id) || null),
    },
    jobInvitation: {
      findUnique: jest.fn(async ({ where }: any) => invitations.find((row) => row.id === where.id) || null),
      findFirst: jest.fn(async ({ where }: any) => invitations.find((row) => match(row, where)) || null),
      findMany: jest.fn(async ({ where }: any) => invitations.filter((row) => match(row, where))),
    },
    projectContractor: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
    },
    project: { findUnique: jest.fn(async () => null) },
    stage: { findUnique: jest.fn(async () => null) },
    message: { findFirst: jest.fn(async () => null) },
    conversationGroupMember: {
      findMany: jest.fn(async ({ where }: any) => members.filter((row) => match(row, where))),
    },
    conversationGroupAbsence: {
      findMany: jest.fn(async ({ where }: any) => absences.filter((row) => match(row, where))),
    },
    chatReminder: table(reminders, 'rem'),
    chatReminderSend: table(sends, 'send'),
    reminderLink: table(links, 'link'),
    chatPresence: {
      ...table(presence, 'pres'),
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where.userId_conversationId;
        if (key) return presence.find((row) => row.userId === key.userId && row.conversationId === key.conversationId) || null;
        return presence.find((row) => row.id === where.id) || null;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = where.userId_conversationId;
        let row = presence.find((item) => item.userId === key.userId && item.conversationId === key.conversationId);
        if (!row) {
          row = { id: `pres-${presence.length + 1}`, ...create };
          presence.push(row);
        } else Object.assign(row, update);
        return row;
      }),
    },
    chatPresenceTab: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = where.userId_conversationId_tabId;
        let row = tabs.find((item) => item.userId === key.userId && item.conversationId === key.conversationId && item.tabId === key.tabId);
        if (!row) {
          row = { id: `tab-${tabs.length + 1}`, ...create };
          tabs.push(row);
        } else Object.assign(row, update);
        return row;
      }),
      findMany: jest.fn(async ({ where }: any) => tabs.filter((row) => {
        if (where.userId && row.userId !== where.userId) return false;
        if (where.conversationId && row.conversationId !== where.conversationId) return false;
        if (where.socketId && row.socketId !== where.socketId) return false;
        if (where.visible === true && !row.visible) return false;
        return true;
      })),
      update: jest.fn(async ({ where, data }: any) => {
        const row = tabs.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    chatReminderMeta: {
      findUnique: jest.fn(async () => meta[0]),
      create: jest.fn(async ({ data }: any) => {
        meta[0] = data;
        return data;
      }),
    },
    channelUsageCounter: table(counters, 'ctr'),
    startRequest: { findFirst: jest.fn(async () => null) },
  };
}

function setup(overrides: Record<string, any> = {}) {
  const prisma = memory();
  prisma.users.push(
    { id: 'home-1', role: 'homeowner', fullName: 'Ada Lovelace', email: 'ada@example.com', verifiedPhone: '+2348012345678', preferredChannel: null, remindersPaused: false, country: 'Nigeria' },
    { id: 'pro-1', role: 'contractor', fullName: '08099887766', email: 'pro@example.com', verifiedPhone: '+2348098765432', preferredChannel: null, remindersPaused: false, country: 'Nigeria' },
    { id: 'admin-1', role: 'admin', fullName: 'Admin', email: 'admin@example.com', remindersPaused: false },
    { id: 'away-1', role: 'homeowner', fullName: 'Bola', email: 'bola@example.com', verifiedPhone: null, phone: '+14155552671', preferredChannel: null, remindersPaused: false, country: 'United States' },
  );
  prisma.conversations.push({
    id: 'conv-1',
    kind: 'job',
    participants: [{ id: 'home-1' }, { id: 'pro-1' }],
    jobChat: {
      id: 'job-1',
      conversationId: 'conv-1',
      closedAt: null,
      serviceCategory: 'Painting',
      homeownerUserId: 'home-1',
      participants: [
        { userId: 'home-1', leftAt: null },
        { userId: 'pro-1', leftAt: null },
      ],
    },
  });
  prisma.jobs.push({ id: 'job-1', conversationId: 'conv-1', serviceCategory: 'Painting', fundingConfirmedAt: null, status: 'funding_pending' });
  const presence = new ChatPresenceService(prisma as any);
  const channels = {
    reminderWhatsAppReady: jest.fn(() => overrides.whatsappReady !== false),
    phoneChannelsAvailable: jest.fn(() => ({ whatsapp: true, sms: overrides.smsReady !== false })),
    sendWhatsAppReminder: jest.fn(async () => overrides.whatsappFail ? { ok: false, error: 'fail', limitHit: Boolean(overrides.limitHit) } : { ok: true, messageId: 'wa-1' }),
    sendSms: jest.fn(async () => ({ ok: true, messageId: 'sms-1' })),
    sendReminderEmail: jest.fn(async () => true),
    sendWhatsAppCode: jest.fn(async () => ({ ok: false, error: 'use_reminder_method' })),
  };
  const codes = { options: jest.fn(), send: jest.fn(), status: jest.fn(), verify: jest.fn() };
  const jwt = { generateToken: jest.fn(async () => 'jwt-token') };
  const service = new ChatRemindersService(prisma as any, presence, channels as any, codes as any, jwt as any);
  return { prisma, presence, channels, service };
}

describe('chat reminders', () => {
  const start = new Date('2026-12-30T10:00:00.000Z');

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(start);
    process.env.CHAT_REMINDERS_DISABLED = '';
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not remind someone who is in the chat or left less than 5 minutes ago', async () => {
    const { service, presence, prisma, channels } = setup();
    await presence.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true, now: start });
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    expect(prisma.reminders).toHaveLength(0);

    await presence.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: false, now: start });
    const soon = new Date(start.getTime() + 2 * 60 * 1000);
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm2', type: 'text', visibility: 'all', occurredAt: soon });
    expect(prisma.reminders).toHaveLength(1);
    await service.tick(new Date(start.getTime() + 4 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).not.toHaveBeenCalled();
  });

  it('sends at 5, 30 and 60 minutes and never a fourth', async () => {
    const { service, prisma, channels } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    expect(prisma.reminders[0].nextNumber).toBe(1);
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).toHaveBeenCalledTimes(1);
    await service.tick(new Date(start.getTime() + 30 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).toHaveBeenCalledTimes(2);
    await service.tick(new Date(start.getTime() + 60 * 60 * 1000));
    expect(channels.sendSms).toHaveBeenCalledTimes(1);
    await service.tick(new Date(start.getTime() + 90 * 60 * 1000));
    expect(channels.sendWhatsAppReminder.mock.calls.length + channels.sendSms.mock.calls.length).toBe(3);
  });

  it('joins a stretch when a new message arrives and does not restart the timer', async () => {
    const { service, prisma } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    const later = new Date(start.getTime() + 10 * 60 * 1000);
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm2', type: 'text', visibility: 'all', occurredAt: later });
    expect(prisma.reminders).toHaveLength(1);
    expect(prisma.reminders[0].startedAt).toEqual(start);
    expect(prisma.reminders[0].pendingItems).toHaveLength(2);
  });

  it('cancels remaining reminders when the chat is opened', async () => {
    const { service, presence, prisma } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await presence.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true, now: new Date(start.getTime() + 60 * 1000) });
    expect(prisma.reminders[0].status).toBe('opened');
  });

  it('cancels a quote reminder when the quote is no longer waiting', async () => {
    const { service, prisma } = setup();
    prisma.agreements.push({ id: 'agr-1', status: 'proposed' });
    await service.noteAction({ conversationId: 'conv-1', recipient: { userId: 'home-1' }, item: { type: 'quote', id: 'agr-1' }, occurredAt: start, category: 'Painting' });
    prisma.agreements[0].status = 'accepted';
    await service.cancelItem('conv-1', 'quote', 'agr-1');
    expect(prisma.reminders[0].status).toBe('cancelled');
  });

  it('holds WhatsApp and SMS in quiet hours and still sends email', async () => {
    const night = new Date('2026-12-30T21:30:00.000Z'); // 22:30 Lagos
    jest.setSystemTime(night);
    const phone = setup();
    await phone.service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: new Date(night.getTime() - 10 * 60 * 1000) });
    await phone.service.tick(night);
    expect(phone.channels.sendWhatsAppReminder).not.toHaveBeenCalled();
    expect(phone.channels.sendSms).not.toHaveBeenCalled();

    const email = setup();
    email.prisma.users[0].preferredChannel = 'email';
    await email.service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: new Date(night.getTime() - 10 * 60 * 1000) });
    await email.service.tick(night);
    expect(email.channels.sendReminderEmail).toHaveBeenCalled();
  });

  it('sends one combined morning reminder', async () => {
    const night = new Date('2026-12-30T21:10:00.000Z');
    const morning = new Date('2026-12-31T06:00:00.000Z'); // 07:00 Lagos
    const { service, prisma, channels } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: night });
    prisma.conversations.push({
      id: 'conv-2',
      kind: 'job',
      jobChat: {
        id: 'job-2',
        conversationId: 'conv-2',
        closedAt: null,
        serviceCategory: 'Tiling',
        participants: [{ userId: 'home-1', leftAt: null }, { userId: 'pro-1', leftAt: null }],
      },
    });
    prisma.jobs.push({ id: 'job-2', conversationId: 'conv-2', serviceCategory: 'Tiling' });
    await service.noteMessage({ conversationId: 'conv-2', senderId: 'pro-1', messageId: 'm2', type: 'text', visibility: 'all', occurredAt: night });
    await service.tick(morning);
    expect(channels.sendWhatsAppReminder.mock.calls.length + channels.sendSms.mock.calls.length + channels.sendReminderEmail.mock.calls.length).toBe(1);
    expect(service.sentTexts.some((text) => text.includes('updates waiting in 2 chats'))).toBe(true);
  });

  it('sends one combined reminder when several chats are due together', async () => {
    const { service, prisma, channels } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    prisma.conversations.push({
      id: 'conv-2',
      kind: 'job',
      jobChat: {
        id: 'job-2',
        conversationId: 'conv-2',
        closedAt: null,
        serviceCategory: 'Tiling',
        participants: [{ userId: 'home-1', leftAt: null }, { userId: 'pro-1', leftAt: null }],
      },
    });
    await service.noteMessage({ conversationId: 'conv-2', senderId: 'pro-1', messageId: 'm2', type: 'text', visibility: 'all', occurredAt: start });
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).toHaveBeenCalledTimes(1);
    expect(service.sentTexts[0]).toContain('2 chats');
  });

  it('falls back from WhatsApp to SMS, then email, and never uses the code sender', async () => {
    const fail = setup({ whatsappFail: true });
    await fail.service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await fail.service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(fail.channels.sendSms).toHaveBeenCalled();
    expect(fail.channels.sendWhatsAppCode).not.toHaveBeenCalled();

    const email = setup({ whatsappFail: true, smsReady: false });
    await email.service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await email.service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(email.channels.sendReminderEmail).toHaveBeenCalled();
  });

  it('uses email only for a person abroad with no Nigerian number', async () => {
    const { service, prisma, channels } = setup();
    prisma.conversations[0].jobChat.participants = [{ userId: 'away-1', leftAt: null }, { userId: 'pro-1', leftAt: null }];
    prisma.conversations[0].participants = [{ id: 'away-1' }, { id: 'pro-1' }];
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).not.toHaveBeenCalled();
    expect(channels.sendReminderEmail).toHaveBeenCalled();
  });

  it('sends email alongside a phone reminder for someone abroad with a Nigerian number', async () => {
    const { service, prisma, channels } = setup();
    prisma.users[0].country = 'United States';
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    expect(channels.sendWhatsAppReminder).toHaveBeenCalled();
    expect(channels.sendReminderEmail).toHaveBeenCalled();
  });

  it('caps reminder SMS at 3 per Lagos day', async () => {
    const { service, prisma, channels } = setup();
    prisma.users[0].preferredChannel = 'sms';
    for (let i = 1; i <= 4; i += 1) {
      const conversationId = `conv-sms-${i}`;
      prisma.conversations.push({
        id: conversationId,
        kind: 'job',
        jobChat: {
          id: `job-sms-${i}`,
          conversationId,
          closedAt: null,
          serviceCategory: 'Painting',
          participants: [{ userId: 'home-1', leftAt: null }, { userId: 'pro-1', leftAt: null }],
        },
      });
      await service.noteMessage({ conversationId, senderId: 'pro-1', messageId: `sms-${i}`, type: 'text', visibility: 'all', occurredAt: start });
      await service.tick(new Date(start.getTime() + 5 * 60 * 1000 + i));
    }
    expect(channels.sendSms.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('never puts message text, a phone number or bank details in a reminder', async () => {
    const { service } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    const text = service.sentTexts.join(' ');
    expect(text).toContain('Someone replied to you on BuildMyHouse');
    expect(text).not.toMatch(/08099887766|pro@example.com|account number|bank/i);
    expect(text).not.toContain('Please come tomorrow');
  });

  it('gives each group member their own reminder and skips admins, senders and people who left', async () => {
    const { service, prisma } = setup();
    prisma.conversations.push({
      id: 'group-1',
      kind: 'group',
      closedAt: null,
      participants: [],
    });
    prisma.members.push(
      { conversationId: 'group-1', userId: 'home-1', removedAt: null, joinedAt: new Date('2026-01-01') },
      { conversationId: 'group-1', userId: 'pro-1', removedAt: null, joinedAt: new Date('2026-01-01') },
      { conversationId: 'group-1', userId: 'admin-1', removedAt: null, joinedAt: new Date('2026-01-01') },
      { conversationId: 'group-1', userId: 'away-1', removedAt: new Date(), joinedAt: new Date('2026-01-01') },
    );
    await service.noteMessage({ conversationId: 'group-1', senderId: 'pro-1', messageId: 'g1', type: 'text', visibility: 'all', occurredAt: start });
    expect(prisma.reminders.map((row) => row.userId)).toEqual(['home-1']);
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'admin-1', messageId: 'a1', type: 'text', visibility: 'admins', occurredAt: start });
    expect(prisma.reminders.filter((row) => row.pendingItems?.some?.((item: any) => item.id === 'a1') || false)).toHaveLength(0);
  });

  it('sends each reminder once when two ticks claim the same due row', async () => {
    const { service, prisma, channels } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    const due = new Date(start.getTime() + 5 * 60 * 1000);
    await Promise.all([service.tick(due), service.tick(due)]);
    expect(channels.sendWhatsAppReminder.mock.calls.length).toBeLessThanOrEqual(1);
    expect(prisma.sends.length).toBeLessThanOrEqual(1);
  });

  it('does not grant access from a reminder link preview', async () => {
    const { service, prisma } = setup();
    await service.noteMessage({ conversationId: 'conv-1', senderId: 'pro-1', messageId: 'm1', type: 'text', visibility: 'all', occurredAt: start });
    await service.tick(new Date(start.getTime() + 5 * 60 * 1000));
    const token = String(service.sentTexts[0].split('/r/')[1] || '');
    const preview = await service.preview(token);
    expect(preview).toEqual({ title: 'Open your chat', needsCode: true, combined: false });
    expect(preview).not.toHaveProperty('token');
    const opened = await service.openForSession(token);
    expect(opened).toEqual({ needsCode: true });
    expect(prisma.links[0].tokenHash).not.toBe(token);
  });

  it('builds reminder copy from fixed templates', () => {
    expect(replyText('Ada', 'https://buildmyhouse.app/r/abc')).toBe('Ada replied to you on BuildMyHouse. Open your chat: https://buildmyhouse.app/r/abc');
    expect(actionText('quote', 'Painting', 'https://buildmyhouse.app/r/abc')).toContain('Painting');
    expect(combinedText(3, 'https://buildmyhouse.app/r/abc')).toContain('3 chats');
  });
});
