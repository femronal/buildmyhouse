import { InboxService } from './inbox.service';

function writes(prisma: any) {
  return ['create', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany'].flatMap((method) =>
    Object.values(prisma).flatMap((model: any) => (typeof model?.[method] === 'function' ? [model[method]] : [])),
  );
}

describe('homeowner inbox', () => {
  const now = new Date('2026-12-28T15:24:00.000Z');
  const earlier = new Date('2026-12-28T14:48:00.000Z');

  function prismaMock() {
    const prisma: any = {
      jobParticipant: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'home',
            leftAt: null,
            visibleFrom: new Date(0),
            jobChat: {
              id: 'job-1',
              conversationId: 'c-job',
              title: 'Kitchen tap leaking',
              city: '',
              state: '',
              status: 'awaiting_participant',
              fundingConfirmedAt: null,
              homeownerUserId: 'home',
              updatedAt: now,
            },
          },
          {
            userId: 'home',
            leftAt: null,
            visibleFrom: new Date(0),
            jobChat: {
              id: 'job-funded',
              conversationId: 'c-funded',
              title: 'Funded job',
              city: 'Lagos',
              state: 'Lagos',
              status: 'project_active',
              fundingConfirmedAt: now,
              homeownerUserId: 'home',
              updatedAt: now,
            },
          },
          {
            userId: 'home',
            leftAt: null,
            visibleFrom: new Date(0),
            jobChat: {
              id: 'job-closed',
              conversationId: 'c-closed',
              title: 'Closed tap',
              city: 'Yaba',
              state: 'Lagos',
              status: 'closed',
              fundingConfirmedAt: null,
              homeownerUserId: 'home',
              updatedAt: earlier,
            },
          },
        ]),
      },
      project: {
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', name: 'Window Repair' }]),
      },
      projectContractor: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'pc-open', projectId: 'p1', name: 'Tunde A.', conversationId: 'c-project' },
          { id: 'pc-job', projectId: 'p1', name: 'Unfunded plumber', conversationId: 'c-unfunded' },
        ]),
      },
      jobChat: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.projectContractorId === 'pc-job') return { id: 'job-mid', status: 'negotiating' };
          return null;
        }),
      },
      conversation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      conversationGroupMember: {
        findMany: jest.fn().mockResolvedValue([
          {
            conversationId: 'c-group',
            lastReadAt: earlier,
            conversation: { kind: 'group', title: 'GC and Electrician', projectId: 'p1', closedAt: null, updatedAt: now },
          },
        ]),
      },
      conversationGroupAbsence: { findMany: jest.fn().mockResolvedValue([]) },
      projectAdminThread: {
        findMany: jest.fn().mockResolvedValue([
          { conversationId: 'c-talk', projectId: 'p1', userId: 'home', project: { id: 'p1', name: 'Window Repair' } },
        ]),
      },
      generalAdminThread: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      message: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          const visible = (rows: any[]) => rows.filter((row) => !where.visibility || row.visibility === where.visibility);
          if (where.conversationId === 'c-job') {
            return visible([
              { id: 'm1', senderId: 'home', type: 'text', content: 'Call 08031234567 about the tap', visibility: 'all', read: true, createdAt: earlier, payload: null },
              { id: 'm2', senderId: 'home', type: 'card', content: 'matching', visibility: 'all', read: true, createdAt: now, payload: { kind: 'intake_matching' } },
              { id: 'm3', senderId: 'admin', type: 'text', content: 'secret', visibility: 'admins', read: false, createdAt: now, payload: null },
            ]);
          }
          if (where.conversationId === 'c-closed') {
            return [{ id: 'mc', senderId: 'home', type: 'image', content: 'https://cdn/x.jpg', visibility: 'all', read: true, createdAt: earlier, payload: null }];
          }
          if (where.conversationId === 'c-project') {
            return [{ id: 'mp', senderId: 'gc', type: 'text', content: 'Thank you, see you on Monday.', visibility: 'all', read: false, createdAt: earlier, payload: null }];
          }
          if (where.conversationId === 'c-group') {
            return [{ id: 'mg', senderId: 'gc', type: 'text', content: 'Check the power point first.', visibility: 'all', read: false, createdAt: now, payload: null }];
          }
          if (where.conversationId === 'c-talk') {
            return visible([
              { id: 'mt', senderId: 'admin', type: 'text', content: 'We can help.', visibility: 'all', read: false, createdAt: earlier, payload: null },
              { id: 'mn', senderId: 'admin', type: 'text', content: 'admin only', visibility: 'admins', read: false, createdAt: now, payload: null },
            ]);
          }
          return [];
        }),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    prisma.jobParticipant.create = jest.fn();
    prisma.generalAdminThread.create = jest.fn();
    prisma.projectAdminThread.create = jest.fn();
    return prisma;
  }

  it('merges chat types, sorts by latest visible message, and never writes', async () => {
    const prisma = prismaMock();
    const inbox = new InboxService(prisma);
    const result = await inbox.list('home', 'homeowner');
    const types = result.items.map((item) => item.type);
    expect(types).toEqual(expect.arrayContaining(['job', 'project', 'group', 'talk', 'general_talk']));
    expect(result.items.find((item) => item.id === 'job-funded')).toBeUndefined();
    expect(result.items.find((item) => item.id === 'c-unfunded')).toBeUndefined();
    expect(result.items.find((item) => item.id === 'job-closed')?.status).toBe('closed');
    expect(result.items[0].latestAt && result.items[1].latestAt ? result.items[0].latestAt >= result.items[1].latestAt : true).toBe(true);
    const job = result.items.find((item) => item.id === 'job-1');
    expect(job?.preview).toBe('BuildMyHouse: Update');
    expect(job?.preview).not.toContain('08031234567');
    expect(result.items.find((item) => item.id === 'job-closed')?.preview).toContain('Photo');
    expect(result.items.find((item) => item.type === 'talk')?.preview).toBe('We can help.');
    expect(result.items.find((item) => item.type === 'talk')?.unread).toBe(1);
    expect(result.items.find((item) => item.type === 'general_talk')?.pinned).toBe(true);
    expect(result.unread).toBeGreaterThan(0);
    for (const method of writes(prisma)) expect(method).not.toHaveBeenCalled();
  });

  it('hides group messages sent while the member was out', async () => {
    const prisma = prismaMock();
    prisma.conversationGroupAbsence.findMany.mockResolvedValue([
      { removedAt: new Date('2026-12-28T15:00:00.000Z'), readmittedAt: null, hideMessagesWhileOut: true },
    ]);
    prisma.message.findMany.mockImplementation(async ({ where }: any) => {
      if (where.conversationId === 'c-group') {
        return [{ id: 'mg', senderId: 'gc', type: 'text', content: 'Hidden while out', visibility: 'all', read: false, createdAt: now, payload: null }];
      }
      return [];
    });
    prisma.jobParticipant.findMany.mockResolvedValue([]);
    prisma.project.findMany.mockResolvedValue([]);
    prisma.projectContractor.findMany.mockResolvedValue([]);
    prisma.projectAdminThread.findMany.mockResolvedValue([]);
    const inbox = new InboxService(prisma);
    const result = await inbox.list('home', 'homeowner');
    const group = result.items.find((item) => item.type === 'group');
    expect(group?.preview).not.toContain('Hidden while out');
    expect(group?.unread).toBe(0);
  });
});
