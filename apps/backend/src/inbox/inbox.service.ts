import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { canSeeMessage, Viewer } from '../job-chat/job-chat.policy';
import { MONITORING_LINE } from '../job-chat/job-chat.policy';
import { filterGroupMessagesForMember } from '../chat/group-chat';
import { previewLine, stripContacts } from './inbox.preview';

type InboxItem = {
  id: string;
  type: 'job' | 'project' | 'group' | 'talk' | 'general_talk';
  title: string;
  subtitle: string;
  status: string | null;
  preview: string;
  latestAt: string | null;
  unread: number;
  href: string;
  pinned?: boolean;
};

@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, role: string) {
    if (role !== 'homeowner') throw new ForbiddenException('Only a homeowner can open this inbox.');
    const items: InboxItem[] = [];

    const memberships = await this.prisma.jobParticipant.findMany({
      where: { userId, leftAt: null },
      include: { jobChat: true },
    });
    for (const row of memberships) {
      const job = row.jobChat;
      if (!job) continue;
      if (job.status === 'project_active' || job.fundingConfirmedAt) continue;
      const messages = await this.prisma.message.findMany({
        where: { conversationId: job.conversationId, visibility: 'all' },
        orderBy: { createdAt: 'asc' },
      });
      const viewer: Viewer = { role: 'homeowner', userId, visibleFrom: row.visibleFrom, leftAt: row.leftAt };
      const visible = messages.filter((message) => {
        const payload = message.payload && typeof message.payload === 'object' ? message.payload as { kind?: string; audience?: string } : null;
        if (payload?.audience && payload.audience !== 'homeowner') return false;
        if (payload?.kind === 'brief') return false;
        if (message.type === 'system' && message.content === MONITORING_LINE) return false;
        return canSeeMessage(viewer, message, job.homeownerUserId);
      });
      const last = visible[visible.length - 1];
      items.push({
        id: job.id,
        type: 'job',
        title: stripContacts(job.title) || 'Job chat',
        subtitle: stripContacts([job.city, job.state].filter(Boolean).join(', ')) || 'Job chat',
        status: job.status,
        preview: last
          ? previewLine({
              type: last.type,
              content: last.content,
              senderId: last.senderId,
              viewerId: userId,
              homeownerUserId: job.homeownerUserId,
              jobChat: true,
            })
          : '',
        latestAt: last ? last.createdAt.toISOString() : job.updatedAt.toISOString(),
        unread: visible.filter((message) => message.senderId !== userId && !message.read).length,
        href: `/job-chats/${job.id}`,
      });
    }

    const projects = await this.prisma.project.findMany({
      where: { homeownerId: userId },
      select: { id: true, name: true },
    });
    const projectIds = projects.map((project) => project.id);
    const projectName = new Map(projects.map((project) => [project.id, project.name]));
    const seenConversations = new Set<string>();

    if (projectIds.length) {
      const contractors = await this.prisma.projectContractor.findMany({
        where: { projectId: { in: projectIds } },
      });
      for (const row of contractors) {
        const job = await this.prisma.jobChat.findUnique({ where: { projectContractorId: row.id } });
        if (job && job.status !== 'project_active' && !job.fundingConfirmedAt) continue;
        if (!row.conversationId) continue;
        seenConversations.add(row.conversationId);
        const item = await this.conversationItem({
          conversationId: row.conversationId,
          userId,
          type: 'project',
          title: stripContacts(row.name) || 'Contractor',
          subtitle: stripContacts(projectName.get(row.projectId) || 'Project'),
          href: `/chat?projectId=${encodeURIComponent(row.projectId)}&contractorId=${encodeURIComponent(row.id)}`,
        });
        if (item) items.push(item);
      }

      const older = await this.prisma.conversation.findMany({
        where: {
          kind: 'direct',
          projectId: { in: projectIds },
          participants: { some: { id: userId } },
          messages: { some: { visibility: 'all' } },
        },
        include: { projectContractor: true },
      });
      for (const conversation of older) {
        if (seenConversations.has(conversation.id)) continue;
        const contractor = conversation.projectContractor;
        if (contractor) {
          const job = await this.prisma.jobChat.findUnique({ where: { projectContractorId: contractor.id } });
          if (job && job.status !== 'project_active' && !job.fundingConfirmedAt) continue;
        }
        seenConversations.add(conversation.id);
        const item = await this.conversationItem({
          conversationId: conversation.id,
          userId,
          type: 'project',
          title: stripContacts(contractor?.name || conversation.title || 'Project chat'),
          subtitle: stripContacts(projectName.get(conversation.projectId || '') || 'Project'),
          href: contractor
            ? `/chat?projectId=${encodeURIComponent(conversation.projectId || '')}&contractorId=${encodeURIComponent(contractor.id)}`
            : `/chat?projectId=${encodeURIComponent(conversation.projectId || '')}`,
        });
        if (item) items.push(item);
      }
    }

    const groupRows = await this.prisma.conversationGroupMember.findMany({
      where: { userId, removedAt: null },
      include: { conversation: true },
    });
    for (const row of groupRows) {
      if (row.conversation.kind !== 'group') continue;
      const messages = await this.prisma.message.findMany({
        where: { conversationId: row.conversationId, visibility: 'all' },
        orderBy: { createdAt: 'asc' },
      });
      const visible = await filterGroupMessagesForMember(this.prisma, row.conversationId, userId, 'homeowner', messages);
      const last = visible[visible.length - 1];
      const lastRead = row.lastReadAt ? row.lastReadAt.getTime() : 0;
      items.push({
        id: row.conversationId,
        type: 'group',
        title: stripContacts(row.conversation.title || 'Group chat'),
        subtitle: stripContacts(projectName.get(row.conversation.projectId || '') || 'Group'),
        status: row.conversation.closedAt ? 'closed' : null,
        preview: last
          ? previewLine({ type: last.type || 'text', content: last.content || '', senderId: (last as { senderId?: string }).senderId || '', viewerId: userId })
          : '',
        latestAt: last ? new Date(last.createdAt).toISOString() : row.conversation.updatedAt.toISOString(),
        unread: visible.filter((message) => {
          const senderId = (message as { senderId?: string }).senderId;
          if (!senderId || senderId === userId) return false;
          return new Date(message.createdAt).getTime() > lastRead;
        }).length,
        href: `/chat?projectId=${encodeURIComponent(row.conversation.projectId || '')}&groupId=${encodeURIComponent(row.conversationId)}`,
      });
    }

    const talkThreads = await this.prisma.projectAdminThread.findMany({
      where: { userId },
      include: { project: { select: { id: true, name: true } } },
    });
    for (const thread of talkThreads) {
      const item = await this.conversationItem({
        conversationId: thread.conversationId,
        userId,
        type: 'talk',
        title: 'Talk to BuildMyHouse',
        subtitle: stripContacts(thread.project.name),
        href: `/talk-to-buildmyhouse?projectId=${encodeURIComponent(thread.projectId)}`,
      });
      if (item) items.push(item);
    }

    const general = await this.prisma.generalAdminThread.findUnique({ where: { userId } });
    if (general) {
      const item = await this.conversationItem({
        conversationId: general.conversationId,
        userId,
        type: 'general_talk',
        title: 'Talk to BuildMyHouse',
        subtitle: 'Help and questions',
        href: '/talk-to-buildmyhouse',
      });
      items.push({
        ...(item || {
          id: general.id,
          type: 'general_talk' as const,
          title: 'Talk to BuildMyHouse',
          subtitle: 'Help and questions',
          status: null,
          preview: '',
          latestAt: general.updatedAt.toISOString(),
          unread: 0,
          href: '/talk-to-buildmyhouse',
        }),
        pinned: true,
      });
    } else {
      items.push({
        id: `general-${userId}`,
        type: 'general_talk',
        title: 'Talk to BuildMyHouse',
        subtitle: 'Help and questions',
        status: null,
        preview: '',
        latestAt: null,
        unread: 0,
        href: '/talk-to-buildmyhouse',
        pinned: true,
      });
    }

    items.sort((a, b) => {
      const left = a.latestAt ? new Date(a.latestAt).getTime() : 0;
      const right = b.latestAt ? new Date(b.latestAt).getTime() : 0;
      return right - left;
    });

    return {
      items,
      unread: items.reduce((sum, item) => sum + item.unread, 0),
    };
  }

  private async conversationItem(input: {
    conversationId: string;
    userId: string;
    type: InboxItem['type'];
    title: string;
    subtitle: string;
    href: string;
  }): Promise<InboxItem | null> {
    const messages = await this.prisma.message.findMany({
      where: { conversationId: input.conversationId, visibility: 'all' },
      orderBy: { createdAt: 'asc' },
    });
    const last = messages[messages.length - 1];
    return {
      id: input.conversationId,
      type: input.type,
      title: stripContacts(input.title) || 'Chat',
      subtitle: stripContacts(input.subtitle),
      status: null,
      preview: last
        ? previewLine({ type: last.type, content: last.content, senderId: last.senderId, viewerId: input.userId })
        : '',
      latestAt: last ? last.createdAt.toISOString() : null,
      unread: messages.filter((message) => message.senderId !== input.userId && !message.read).length,
      href: input.href,
    };
  }
}
