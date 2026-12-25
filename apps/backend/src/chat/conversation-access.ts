type ConversationRow = {
  kind: string;
  participants: Array<{ id: string }>;
  jobChat?: { participants: Array<{ userId: string; leftAt: Date | null }> } | null;
  adminThread?: { userId: string } | null;
};

type ConversationLookup = {
  conversation: {
    findUnique: (args: {
      where: { id: string };
      include: {
        participants: { select: { id: true } };
        jobChat: { include: { participants: true } };
        adminThread: { select: { userId: true } };
      };
    }) => Promise<ConversationRow | null>;
  };
};

export async function canUseConversation(
  prisma: ConversationLookup,
  conversationId: string,
  userId: string,
  role?: string,
): Promise<boolean> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: { select: { id: true } },
      jobChat: { include: { participants: true } },
      adminThread: { select: { userId: true } },
    },
  });
  if (!conversation) return false;
  if (conversation.kind === 'job') {
    if (role === 'admin') return true;
    return Boolean(conversation.jobChat?.participants.find((row) => row.userId === userId && !row.leftAt));
  }
  if (conversation.kind === 'admin') {
    if (role === 'admin') return true;
    if (conversation.adminThread?.userId === userId) return true;
    return conversation.participants.some((participant) => participant.id === userId);
  }
  return conversation.participants.some((participant) => participant.id === userId);
}
