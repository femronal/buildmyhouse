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

export async function markGroupRead(prisma: any, conversationId: string, userId: string) {
  await prisma.conversationGroupMember.updateMany({
    where: { conversationId, userId, removedAt: null },
    data: { lastReadAt: new Date() },
  });
  return { success: true, message: 'Messages marked as read' };
}
