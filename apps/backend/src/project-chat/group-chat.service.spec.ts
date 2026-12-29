import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectChatService } from './project-chat.service';
import { ChatService } from '../chat/chat.service';
import { filterGroupMessagesForMember, groupContactsOpen, groupUnreadCount, markGroupRead } from '../chat/group-chat';

function chatsWith(prisma: any) {
  return new ProjectChatService(
    prisma,
    { generateToken: async () => 'token' } as any,
    { send: async () => true } as any,
    { draftJobAgreementFromChat: async () => null, transcribeJobAudio: async () => null, suggestJobQuote: async () => null } as any,
    { emitNewMessage: () => undefined, sendNotification: async () => undefined } as any,
    { createForProjectContractor: async () => ({ id: 'job1', providerLink: null, status: 'awaiting_participant' }), attachJoinedProvider: async () => null } as any,
  );
}

const project = {
  id: 'p1',
  name: 'Daddy Obinna Redesign',
  homeownerId: 'home',
  generalContractorId: 'gc1',
  budget: 1000,
  paymentModel: 'pay_by_stage',
  stages: [
    { id: 's1', order: 1, projectContractorId: 'c1', depositDue: 100, estimatedCost: 100 },
    { id: 's2', order: 2, projectContractorId: 'c2', depositDue: 100, estimatedCost: 100 },
  ],
  payments: [],
};

function basePrisma(overrides: any = {}) {
  const members: any[] = [];
  const conversations: any[] = [];
  const storedMessages: any[] = [];
  const absences: any[] = [];
  const prisma: any = {
    project: { findUnique: async () => project },
    user: {
      findUnique: async ({ where }: any) => ({ id: where.id, fullName: where.id === 'home' ? 'Femi O.' : where.id, role: where.id === 'home' ? 'homeowner' : 'general_contractor' }),
      findMany: async ({ where }: any) => (where.id.in || []).map((id: string) => ({ id, fullName: id === 'home' ? 'Femi O.' : id === 'gc1' ? 'Godswill O.' : 'Emeka A.' })),
    },
    projectContractor: {
      findMany: async ({ where }: any) => {
        const rows = [
          { id: 'c1', projectId: 'p1', contractorUserId: 'gc1', role: 'GC', name: 'Godswill O.', isPrimary: true },
          { id: 'c2', projectId: 'p1', contractorUserId: 'gc2', role: 'Electrician', name: 'Emeka A.', isPrimary: false },
          { id: 'c3', projectId: 'p1', contractorUserId: null, role: 'Plumber', name: 'Invited', isPrimary: false },
        ];
        return rows.filter((row) => {
          if (where.projectId && row.projectId !== where.projectId) return false;
          if (where.id?.in && !where.id.in.includes(row.id)) return false;
          if (where.contractorUserId?.in && !where.contractorUserId.in.includes(row.contractorUserId)) return false;
          return true;
        });
      },
    },
    conversation: {
      create: async ({ data }: any) => {
        const row = { id: 'g1', ...data, groupMembers: data.groupMembers.create.map((item: any, index: number) => ({ id: `m${index}`, conversationId: 'g1', userId: item.userId, removedAt: null, lastReadAt: null, user: { id: item.userId, fullName: item.userId, role: item.userId === 'home' ? 'homeowner' : 'general_contractor', pictureUrl: null } })) };
        conversations.push(row);
        members.push(...row.groupMembers);
        return row;
      },
      findUnique: async () => conversations[0] || null,
      findMany: async () => conversations,
      update: async ({ data }: any) => {
        if (conversations[0]) Object.assign(conversations[0], data);
        return conversations[0] || {};
      },
    },
    conversationGroupMember: {
      findMany: async ({ where }: any) => members.filter((row) => row.conversationId === where.conversationId && (where.removedAt === null ? !row.removedAt : true)),
      findUnique: async ({ where }: any) => members.find((row) => row.conversationId === where.conversationId_userId.conversationId && row.userId === where.conversationId_userId.userId) || null,
      updateMany: async ({ where, data }: any) => {
        members.forEach((row) => {
          if (row.conversationId === where.conversationId && row.userId === where.userId) Object.assign(row, data);
        });
        return { count: 1 };
      },
    },
    conversationGroupAbsence: {
      create: async ({ data }: any) => {
        const row = { id: `a${absences.length + 1}`, readmittedAt: null, ...data };
        absences.push(row);
        return row;
      },
      findMany: async ({ where }: any) => absences.filter((row) => row.conversationId === where.conversationId && (where.userId ? row.userId === where.userId : true) && (where.hideMessagesWhileOut ? row.hideMessagesWhileOut : true)),
      findFirst: async ({ where }: any) => absences.find((row) => row.conversationId === where.conversationId && row.userId === where.userId && (where.readmittedAt === null ? !row.readmittedAt : true)) || null,
      update: async ({ where, data }: any) => {
        const row = absences.find((item) => item.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      },
    },
    message: {
      create: async ({ data }: any) => {
        const row = { id: `msg${storedMessages.length + 1}`, ...data, createdAt: new Date(), sender: { id: data.senderId, fullName: 'BuildMyHouse', email: 'admin@example.com' } };
        storedMessages.push(row);
        return row;
      },
      findMany: async ({ where }: any) => storedMessages.filter((row) => !where?.conversationId || row.conversationId === where.conversationId),
      count: async () => 0,
    },
    ...overrides,
  };
  return prisma;
}

describe('admin group chats', () => {
  it('lets admin create a group with the homeowner and two joined contractors', async () => {
    const prisma = basePrisma();
    const chats = chatsWith(prisma);
    const opened = await chats.createGroup('admin1', 'admin', 'p1', { name: 'GC and Electrician', contractorIds: ['c1', 'c2'] });
    expect(opened.name).toBe('GC and Electrician');
    expect(opened.members.map((member: any) => member.id).sort()).toEqual(['gc1', 'gc2', 'home']);
    expect(opened.messages.some((message: any) => String(message.content).includes('BuildMyHouse created this group'))).toBe(true);
  });

  it('returns only that group conversation, never a private contractor chat', async () => {
    const prisma = basePrisma();
    prisma.message.findMany = async ({ where }: any) => {
      if (where.conversationId === 'private-gc2') return [{ id: 'secret', content: 'Private quote', conversationId: 'private-gc2' }];
      return [{ id: 'gmsg', content: 'Group only', conversationId: where.conversationId, sender: { id: 'home', fullName: 'Femi O.', email: 'femi@example.com' } }];
    };
    const chats = chatsWith(prisma);
    await chats.createGroup('admin1', 'admin', 'p1', { name: 'GC and Electrician', contractorIds: ['c1', 'c2'] });
    const opened = await chats.openGroup('gc1', 'general_contractor', 'p1', 'g1');
    expect(opened.messages.map((message: any) => message.content)).toEqual(['Group only']);
    expect(opened.messages[0].sender.email).toBeUndefined();
  });

  it('refuses a homeowner, one contractor, a stranger, and a contractor who has not joined', async () => {
    const chats = chatsWith(basePrisma());
    await expect(chats.createGroup('home', 'homeowner', 'p1', { name: 'Nope', contractorIds: ['c1', 'c2'] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(chats.createGroup('admin1', 'admin', 'p1', { name: 'Nope', contractorIds: ['c1'] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(chats.createGroup('admin1', 'admin', 'p1', { name: 'Nope', contractorIds: ['c1', 'missing'] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(chats.createGroup('admin1', 'admin', 'p1', { name: 'Nope', contractorIds: ['c1', 'c3'] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('stops a contractor outside the group from opening it', async () => {
    const prisma = basePrisma();
    const chats = chatsWith(prisma);
    await chats.createGroup('admin1', 'admin', 'p1', { name: 'GC and Electrician', contractorIds: ['c1', 'c2'] });
    await expect(chats.openGroup('gc3', 'general_contractor', 'p1', 'g1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps group contacts closed until every contractor scope is funded', async () => {
    const prisma = basePrisma();
    expect(await groupContactsOpen(prisma, { id: 'g1', projectId: 'p1' })).toBe(false);
    prisma.conversationGroupMember.findMany = async () => [{ userId: 'home' }, { userId: 'gc1' }, { userId: 'gc2' }];
    prisma.project.findUnique = async () => ({
      ...project,
      payments: [{ stageId: 's1', status: 'completed' }],
    });
    expect(await groupContactsOpen(prisma, { id: 'g1', projectId: 'p1' })).toBe(false);
    prisma.project.findUnique = async () => ({
      ...project,
      payments: [{ stageId: 's1', status: 'completed' }, { stageId: 's2', status: 'completed' }],
    });
    expect(await groupContactsOpen(prisma, { id: 'g1', projectId: 'p1' })).toBe(true);
  });

  it('lets admin remove a contractor and lets that contractor see the removed state', async () => {
    const prisma = basePrisma();
    const chats = chatsWith(prisma);
    await chats.createGroup('admin1', 'admin', 'p1', { name: 'Site coordination', contractorIds: ['c1', 'c2'] });
    await expect(chats.removeFromGroup('admin1', 'admin', 'p1', 'g1', 'home')).rejects.toBeInstanceOf(BadRequestException);
    const opened = await chats.removeFromGroup('admin1', 'admin', 'p1', 'g1', 'gc2');
    expect(opened.members.map((member: any) => member.id).sort()).toEqual(['gc1', 'home']);
    expect((opened as any).removedMembers.map((member: any) => member.id)).toEqual(['gc2']);
    const removed = await chats.openGroup('gc2', 'general_contractor', 'p1', 'g1');
    expect(removed.removed).toBe(true);
    expect(removed.messages).toEqual([]);
  });

  it('readmits a contractor and can hide the messages sent while they were out', async () => {
    const prisma = basePrisma();
    const chats = chatsWith(prisma);
    await chats.createGroup('admin1', 'admin', 'p1', { name: 'Site coordination', contractorIds: ['c1', 'c2'] });
    await chats.removeFromGroup('admin1', 'admin', 'p1', 'g1', 'gc2');
    const opened = await chats.readmitToGroup('admin1', 'admin', 'p1', 'g1', 'gc2', true);
    expect(opened.members.map((member: any) => member.id).sort()).toEqual(['gc1', 'gc2', 'home']);
    expect((opened as any).removedMembers).toEqual([]);
  });

  it('hides messages sent while a readmitted member was out', async () => {
    const prisma: any = {
      conversationGroupAbsence: {
        findMany: async () => [{
          removedAt: '2026-12-27T09:00:00.000Z',
          readmittedAt: '2026-12-28T09:00:00.000Z',
          hideMessagesWhileOut: true,
        }],
      },
    };
    const visible = await filterGroupMessagesForMember(prisma, 'g1', 'gc2', 'general_contractor', [
      { id: '1', createdAt: '2026-12-26T11:00:00.000Z', content: 'Before', type: 'text' },
      { id: '2', createdAt: '2026-12-27T14:00:00.000Z', content: 'While out', type: 'text' },
      { id: '3', createdAt: '2026-12-28T10:00:00.000Z', content: 'After', type: 'text' },
    ]);
    expect(visible.map((message) => message.content)).toEqual([
      'Before',
      'Messages sent while you were out of this group are not shown.',
      'After',
    ]);
  });

  it('closes a group so members can still read it', async () => {
    const prisma = basePrisma();
    const chats = chatsWith(prisma);
    await chats.createGroup('admin1', 'admin', 'p1', { name: 'Site coordination', contractorIds: ['c1', 'c2'] });
    const closed = await chats.closeGroup('admin1', 'admin', 'p1', 'g1');
    expect((closed as any).closed).toBe(true);
    expect((closed as any).readOnly).toBe(true);
  });

  it('keeps unread separate for each member', async () => {
    const reads: Record<string, Date | null> = { home: null, gc1: null };
    const prisma: any = {
      conversationGroupMember: {
        findUnique: async ({ where }: any) => ({ userId: where.conversationId_userId.userId, removedAt: null, lastReadAt: reads[where.conversationId_userId.userId] }),
        updateMany: async ({ where, data }: any) => {
          reads[where.userId] = data.lastReadAt;
          return { count: 1 };
        },
      },
      message: {
        count: async ({ where }: any) => (where.createdAt ? 0 : 2),
      },
    };
    expect(await groupUnreadCount(prisma, 'g1', 'home')).toBe(2);
    await markGroupRead(prisma, 'g1', 'home');
    expect(await groupUnreadCount(prisma, 'g1', 'home')).toBe(0);
    expect(await groupUnreadCount(prisma, 'g1', 'gc1')).toBe(2);
  });
});

describe('group chat service guards', () => {
  it('refuses more than two people, card messages, and deleting a group', async () => {
    const chat = new ChatService({ emitNewMessage: () => undefined, sendNotification: async () => undefined } as any);
    (chat as any).prisma = {
      conversation: {
        findUnique: async () => ({
          id: 'g1',
          kind: 'group',
          projectId: 'p1',
          participants: [{ id: 'home' }],
          groupMembers: [{ userId: 'home', removedAt: null }, { userId: 'gc1', removedAt: null }, { userId: 'gc2', removedAt: null }],
        }),
        findFirst: async () => null,
        create: async () => ({}),
      },
      conversationGroupMember: {
        findMany: async () => [{ userId: 'home' }, { userId: 'gc1' }, { userId: 'gc2' }],
      },
      user: { findUnique: async () => ({ role: 'homeowner' }) },
    };
    await expect(chat.getOrCreateConversation(['home', 'gc1', 'gc2'], 'p1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(chat.sendMessage('g1', 'home', 'Material added: Nail', 'card', 'homeowner')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(chat.deleteConversation('g1', 'home')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
