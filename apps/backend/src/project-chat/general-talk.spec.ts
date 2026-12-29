import { ForbiddenException } from '@nestjs/common';
import { ProjectChatService } from './project-chat.service';

function serviceWith(prisma: any) {
  return new ProjectChatService(
    prisma,
    { generateToken: async () => 'token' } as any,
    { send: async () => true } as any,
    { draftJobAgreementFromChat: async () => null, transcribeJobAudio: async () => null, suggestJobQuote: async () => null } as any,
    { emitNewMessage: () => undefined } as any,
    {} as any,
  );
}

describe('general Talk to BuildMyHouse', () => {
  it('lets a homeowner with no project send a message', async () => {
    const prisma: any = {
      user: {
        findUnique: async ({ where }: any) => (where.id === 'home' ? { id: 'home', fullName: 'Femi', role: 'homeowner' } : null),
        findMany: async () => [],
      },
      generalAdminThread: {
        findUnique: async () => null,
        create: async () => ({ id: 'g1', userId: 'home', conversationId: 'c-general' }),
        update: async () => ({}),
      },
      conversation: {
        create: async () => ({ id: 'c-general' }),
        update: async () => ({}),
      },
      message: {
        findMany: async () => [],
        create: async (args: any) => ({ id: 'm1', ...args.data, createdAt: new Date() }),
      },
    };
    const chats = serviceWith(prisma);
    const sent = await chats.sendGeneralTalk('home', 'homeowner', 'Can you help with a leaking tap?');
    expect(sent.content).toBe('Can you help with a leaking tap?');
  });

  it('lets admin list and reply to a general thread', async () => {
    const prisma: any = {
      projectAdminThread: { findMany: async () => [] },
      generalAdminThread: {
        findMany: async () => ([{
          id: 'g1',
          userId: 'home',
          conversationId: 'c-general',
          updatedAt: new Date('2026-12-28T10:00:00.000Z'),
          user: { id: 'home', fullName: 'Femi', role: 'homeowner', email: 'femi@example.com' },
          conversation: { messages: [{ content: 'Need help' }] },
        }]),
        findUnique: async () => ({ id: 'g1', userId: 'home', conversationId: 'c-general' }),
        update: async () => ({}),
      },
      user: { findUnique: async () => ({ id: 'home', fullName: 'Femi', role: 'homeowner' }) },
      message: {
        findMany: async () => [],
        create: async (args: any) => ({ id: 'm2', ...args.data }),
      },
      conversation: { update: async () => ({}) },
    };
    const chats = serviceWith(prisma);
    const listed = await chats.listAdminThreads();
    expect(listed[0]).toMatchObject({ general: true, projectName: 'General', lastMessage: 'Need help' });
    const reply = await chats.sendGeneralTalk('admin-1', 'admin', 'We can help.', 'home');
    expect(reply.content).toBe('We can help.');
  });

  it('stops a contractor from opening a homeowner general thread', async () => {
    const prisma: any = {
      user: { findUnique: async () => ({ id: 'home', fullName: 'Femi', role: 'homeowner' }) },
    };
    const chats = serviceWith(prisma);
    await expect(chats.openGeneralTalk('gc1', 'general_contractor')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
