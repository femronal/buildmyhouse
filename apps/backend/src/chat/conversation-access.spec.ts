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
    });
    expect(await canUseConversation(prisma, 'a1', 'home', 'homeowner')).toBe(true);
    expect(await canUseConversation(prisma, 'a1', 'admin1', 'admin')).toBe(true);
    expect(await canUseConversation(prisma, 'a1', 'gc1', 'general_contractor')).toBe(false);
  });
});
