import { scopeFirstStageFunded, stagesForScope } from '../project-chat/scope-funding';

export const GROUP_CONTACT_LINE =
  'Phone numbers, emails and social handles stay blocked here until every contractor in this group has their own scope funded.';

export async function activeGroupMemberIds(prisma: any, conversationId: string) {
  if (!prisma.conversationGroupMember?.findMany) return [];
  const rows = await prisma.conversationGroupMember.findMany({
    where: { conversationId, removedAt: null },
    select: { userId: true },
  });
  return rows.map((row: { userId: string }) => row.userId);
}

export async function isActiveGroupMember(prisma: any, conversationId: string, userId: string) {
  const ids = await activeGroupMemberIds(prisma, conversationId);
  return ids.includes(userId);
}

export async function groupContactsOpen(prisma: any, conversation: { id: string; projectId?: string | null }) {
  if (!conversation.projectId) return false;
  const memberIds = await activeGroupMemberIds(prisma, conversation.id);
  const project = await prisma.project.findUnique({
    where: { id: conversation.projectId },
    include: {
      stages: { orderBy: { order: 'asc' } },
      payments: { where: { status: { in: ['completed', 'refunded'] } } },
    },
  });
  if (!project) return false;
  const contractors = await prisma.projectContractor.findMany({
    where: { projectId: conversation.projectId, contractorUserId: { in: memberIds } },
  });
  const contractorMembers = memberIds.filter((id: string) => id !== project.homeownerId);
  if (contractorMembers.length < 2) return false;
  for (const userId of contractorMembers) {
    const row = contractors.find((item: { contractorUserId?: string | null }) => item.contractorUserId === userId);
    if (!row) return false;
    const stages = stagesForScope(project.stages || [], row.id, row.isPrimary);
    const totalPayable = stages.reduce((sum: number, stage: { depositDue?: number | null; estimatedCost?: number | null }) => sum + (Number(stage.depositDue ?? stage.estimatedCost) || 0), 0);
    const funded = scopeFirstStageFunded({
      isPrimary: row.isPrimary,
      paymentModel: row.isPrimary ? project.paymentModel : 'pay_by_stage',
      stages,
      payments: project.payments,
      totalPayable: row.isPrimary ? (project.budget || totalPayable) : totalPayable,
    });
    if (!funded) return false;
  }
  return true;
}

export function stripGroupSender<T extends { sender?: { id: string; fullName: string; email?: string } | null }>(message: T, hideEmail: boolean) {
  if (!hideEmail || !message.sender) return message;
  const { email: _email, ...sender } = message.sender;
  return { ...message, sender };
}

export async function groupUnreadCount(prisma: any, conversationId: string, userId: string) {
  const member = await prisma.conversationGroupMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  });
  if (!member || member.removedAt) return 0;
  return prisma.message.count({
    where: {
      conversationId,
      senderId: { not: userId },
      visibility: 'all',
      ...(member.lastReadAt ? { createdAt: { gt: member.lastReadAt } } : {}),
    },
  });
}

export async function groupIsClosed(prisma: any, conversationId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { closedAt: true },
  });
  return Boolean(conversation?.closedAt);
}

export async function filterGroupMessagesForMember<T extends { id: string; createdAt: Date | string; type?: string; content?: string }>(
  prisma: any,
  conversationId: string,
  userId: string,
  role: string | undefined,
  messages: T[],
) {
  if (role === 'admin' || !prisma.conversationGroupAbsence?.findMany) return messages;
  const absences = await prisma.conversationGroupAbsence.findMany({
    where: { conversationId, userId, hideMessagesWhileOut: true },
    orderBy: { removedAt: 'asc' },
  });
  if (!absences.length) return messages;
  const hidden: Array<{ start: number; end: number }> = absences.map((row: { removedAt: Date | string; readmittedAt?: Date | string | null }) => ({
    start: new Date(row.removedAt).getTime(),
    end: row.readmittedAt ? new Date(row.readmittedAt).getTime() : Date.now(),
  }));
  const kept: T[] = [];
  const notes = new Set<number>();
  for (const message of messages) {
    const at = new Date(message.createdAt).getTime();
    const window = hidden.find((item) => at > item.start && at < item.end);
    if (!window) {
      kept.push(message);
      continue;
    }
    if (!notes.has(window.start)) {
      notes.add(window.start);
      kept.push({
        id: `hidden-${window.start}`,
        senderId: '',
        content: 'Messages sent while you were out of this group are not shown.',
        type: 'system',
        createdAt: new Date(window.start + 1).toISOString(),
      } as unknown as T);
    }
  }
  return kept;
}

export async function markGroupRead(prisma: any, conversationId: string, userId: string) {
  await prisma.conversationGroupMember.updateMany({
    where: { conversationId, userId, removedAt: null },
    data: { lastReadAt: new Date() },
  });
  return { success: true, message: 'Messages marked as read' };
}
