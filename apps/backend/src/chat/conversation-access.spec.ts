import { canUseConversation } from './conversation-access';

function prismaWith(conversation: any) {
  return {
    conversation: {
      findUnique: async () => conversation,
    },
  } as any;
}

describe('conversation access', () => {
  it('refuses a non-participant for a direct contractor chat', async () => {
    const prisma = prismaWith({
      kind: 'direct',
      participants: [{ id: 'home' }, { id: 'gc1' }],
      jobChat: null,
      adminThread: null,
      generalAdminThread: null,
    });
    expect(await canUseConversation(prisma, 'c1', 'gc2', 'general_contractor')).toBe(false);
    expect(await canUseConversation(prisma, 'c1', 'home', 'homeowner')).toBe(true);
    expect(await canUseConversation(prisma, 'c1', 'gc1', 'general_contractor')).toBe(true);
  });

  it('lets only that person and admin into an admin thread', async () => {
    const prisma = prismaWith({
      kind: 'admin',
      participants: [{ id: 'home' }],
      jobChat: null,
      adminThread: { userId: 'home' },
      generalAdminThread: null,
    });
    expect(await canUseConversation(prisma, 'a1', 'home', 'homeowner')).toBe(true);
    expect(await canUseConversation(prisma, 'a1', 'admin1', 'admin')).toBe(true);
    expect(await canUseConversation(prisma, 'a1', 'gc1', 'general_contractor')).toBe(false);
  });

  it('lets only that homeowner and admin into a general Talk thread', async () => {
    const prisma = prismaWith({
      kind: 'admin',
      participants: [{ id: 'home' }],
      jobChat: null,
      adminThread: null,
      generalAdminThread: { userId: 'home' },
    });
    expect(await canUseConversation(prisma, 'g-talk', 'home', 'homeowner')).toBe(true);
    expect(await canUseConversation(prisma, 'g-talk', 'admin1', 'admin')).toBe(true);
    expect(await canUseConversation(prisma, 'g-talk', 'home2', 'homeowner')).toBe(false);
  });

  it('lets only current group members and admin into a group', async () => {
    const prisma = prismaWith({
      kind: 'group',
      participants: [{ id: 'home' }, { id: 'gc1' }, { id: 'gc2' }],
      jobChat: null,
      adminThread: null,
      generalAdminThread: null,
      groupMembers: [
        { userId: 'home', removedAt: null },
        { userId: 'gc1', removedAt: null },
        { userId: 'gc2', removedAt: new Date() },
      ],
    });
    expect(await canUseConversation(prisma, 'g1', 'home', 'homeowner')).toBe(true);
    expect(await canUseConversation(prisma, 'g1', 'gc1', 'general_contractor')).toBe(true);
    expect(await canUseConversation(prisma, 'g1', 'gc2', 'general_contractor')).toBe(false);
    expect(await canUseConversation(prisma, 'g1', 'gc3', 'general_contractor')).toBe(false);
    expect(await canUseConversation(prisma, 'g1', 'admin1', 'admin')).toBe(true);
  });
});
