import { ChatPresenceService, PRESENCE_TTL_MS } from './chat-presence.service';

function memory() {
  const tabs: any[] = [];
  const presence: any[] = [];
  const reminders: any[] = [];
  const sends: any[] = [];
  const conversations: any[] = [{
    id: 'conv-1',
    kind: 'job',
    participants: [{ id: 'home-1' }, { id: 'pro-1' }],
    jobChat: { participants: [{ userId: 'home-1', leftAt: null }, { userId: 'pro-1', leftAt: null }] },
    adminThread: null,
    generalAdminThread: null,
    groupMembers: [],
  }];
  return {
    tabs,
    presence,
    reminders,
    sends,
    conversation: {
      findUnique: jest.fn(async ({ where }: any) => conversations.find((row) => row.id === where.id) || null),
    },
    projectContractor: { findFirst: jest.fn(async () => null) },
    jobInvitation: { findMany: jest.fn(async () => []) },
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
        if (where.socketId && row.socketId !== where.socketId) return false;
        if (where.visible === true && !row.visible) return false;
        if (where.userId && row.userId !== where.userId) return false;
        if (where.conversationId && row.conversationId !== where.conversationId) return false;
        return true;
      })),
      update: jest.fn(async ({ where, data }: any) => {
        const row = tabs.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    chatPresence: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where.userId_conversationId;
        return presence.find((row) => row.userId === key.userId && row.conversationId === key.conversationId) || null;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = where.userId_conversationId;
        let row = presence.find((item) => item.userId === key.userId && item.conversationId === key.conversationId);
        if (!row) {
          row = { id: `p-${presence.length + 1}`, ...create };
          presence.push(row);
        } else Object.assign(row, update);
        return row;
      }),
    },
    chatReminder: {
      findMany: jest.fn(async ({ where }: any) => reminders.filter((row) => {
        if (where.conversationId && row.conversationId !== where.conversationId) return false;
        if (where.status && row.status !== where.status) return false;
        if (where.OR) {
          return where.OR.some((clause: any) => (clause.userId && row.userId === clause.userId) || (clause.invitationId?.in && clause.invitationId.in.includes(row.invitationId)));
        }
        return true;
      })),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of reminders) {
          if (where.id?.in && !where.id.in.includes(row.id)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
    },
    chatReminderSend: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of sends) {
          if (where.reminderId?.in && !where.reminderId.in.includes(row.reminderId)) continue;
          if (where.fallbackDueAt?.not === null && row.fallbackDueAt == null) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
    },
  };
}

describe('chat presence', () => {
  it('counts a visible heartbeat and ignores a hidden tab', async () => {
    const prisma = memory();
    const service = new ChatPresenceService(prisma as any);
    const now = new Date('2026-12-30T10:00:00.000Z');
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true, now });
    expect(await service.isPresent('home-1', 'conv-1', now)).toBe(true);
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: false, now });
    expect(await service.isPresent('home-1', 'conv-1', now)).toBe(false);
  });

  it('keeps the person present while another tab is still open', async () => {
    const prisma = memory();
    const service = new ChatPresenceService(prisma as any);
    const now = new Date('2026-12-30T10:00:00.000Z');
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true, socketId: 's1', now });
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'b', visible: true, socketId: 's2', now });
    await service.leaveSocket('s1', now);
    expect(await service.isPresent('home-1', 'conv-1', now)).toBe(true);
  });

  it('uses the earlier of expiry and an explicit leave', async () => {
    const prisma = memory();
    const service = new ChatPresenceService(prisma as any);
    const start = new Date('2026-12-30T10:00:00.000Z');
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true, now: start });
    const later = new Date(start.getTime() + PRESENCE_TTL_MS + 1000);
    expect(await service.isPresent('home-1', 'conv-1', later)).toBe(false);
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: false, now: later });
    const seen = await service.lastSeenAt('home-1', 'conv-1');
    expect(seen && seen.getTime()).toBeLessThanOrEqual(later.getTime());
  });

  it('does not change presence for an admin viewer', async () => {
    const prisma = memory();
    const service = new ChatPresenceService(prisma as any);
    const result = await service.heartbeat({ userId: 'admin-1', role: 'admin', conversationId: 'conv-1', tabId: 'a', visible: true });
    expect(result).toEqual({ ok: true, ignored: true });
    expect(prisma.tabs).toHaveLength(0);
  });

  it('cancels reminders and pending fallbacks when the chat is opened', async () => {
    const prisma = memory();
    prisma.reminders.push({ id: 'r1', userId: 'home-1', conversationId: 'conv-1', status: 'active' });
    prisma.sends.push({ id: 's1', reminderId: 'r1', fallbackDueAt: new Date() });
    const service = new ChatPresenceService(prisma as any);
    await service.heartbeat({ userId: 'home-1', conversationId: 'conv-1', tabId: 'a', visible: true });
    expect(prisma.reminders[0].status).toBe('opened');
    expect(prisma.sends[0].fallbackDueAt).toBeNull();
  });
});
