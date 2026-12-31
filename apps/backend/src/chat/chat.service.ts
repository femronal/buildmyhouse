import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { WebSocketService } from '../websocket/websocket.service';
import { ChatRemindersService } from '../chat-reminders/chat-reminders.service';
import { canUseConversation } from './conversation-access';
import {
  CONTACT_BLOCKED_LINE,
  blocksSplitNumbers,
  contactAction,
  detectContact,
} from '../job-chat/job-chat.policy';
import { scopeFirstStageFunded, stagesForScope } from '../project-chat/scope-funding';
import { hydrateConversationCards } from './card-messages';
import {
  GROUP_CONTACT_LINE,
  filterGroupMessagesForMember,
  groupContactsOpen,
  groupIsClosed,
  groupUnreadCount,
  isActiveGroupMember,
  markGroupRead,
  stripGroupSender,
} from './group-chat';

@Injectable()
export class ChatService {
  private prisma = new PrismaClient();

  constructor(
    private readonly wsService: WebSocketService,
    @Optional() private readonly reminders?: ChatRemindersService,
  ) {}

  /**
   * Send a message and emit real-time update
   */
  async sendMessage(
    conversationId: string,
    senderId: string,
    content: string,
    type: 'text' | 'image' | 'file' | 'location' | 'card' = 'text',
    role?: string,
    payload?: Record<string, unknown>,
  ) {
    await this.assertDirectParticipant(conversationId, senderId, role);
    const conversationKind = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { kind: true, projectId: true },
    });
    if (conversationKind?.kind === 'group') {
      if (await groupIsClosed(this.prisma, conversationId)) {
        throw new ForbiddenException('This group is closed.');
      }
      if (role === 'admin' && !(await isActiveGroupMember(this.prisma, conversationId, senderId))) {
        throw new ForbiddenException('Admin can read this group. Members send the messages.');
      }
      if (type === 'card' || !['text', 'image', 'file', 'location'].includes(type)) {
        throw new ForbiddenException('Groups accept text, photos, videos, files and locations.');
      }
    }
    if (type === 'card') {
      throw new ForbiddenException('Cards are posted when an item is added.');
    }
    if (type === 'text') {
      const blocked = await this.blockProjectContact(conversationId, senderId, content);
      if (blocked) return blocked;
    }
    // Create message in database
    const message = await this.prisma.message.create({
      data: {
        conversationId,
        senderId,
        content,
        type,
        payload: payload ? (payload as any) : undefined,
      },
      include: {
        sender: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    // Update conversation updatedAt
    const conversationRecord = await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    if (conversationRecord.projectId) {
      const planRequest = await this.prisma.projectRequest.findFirst({
        where: {
          projectId: conversationRecord.projectId,
          contractorId: senderId,
          status: 'pending',
          stageId: null,
          contactedAt: null,
          project: { designId: { not: null } },
        },
        select: { id: true },
      });
      if (planRequest) {
        await this.prisma.projectRequest.update({
          where: { id: planRequest.id },
          data: { contactedAt: new Date() },
        });
        await this.prisma.project.update({
          where: { id: conversationRecord.projectId },
          data: { generalContractorId: senderId },
        });
      }
    }

    const hideEmail = conversationKind?.kind === 'group'
      ? !(await groupContactsOpen(this.prisma, { id: conversationId, projectId: conversationKind.projectId }))
      : false;
    const outgoing = stripGroupSender(message, hideEmail);

    // Emit real-time message to all clients in the conversation
    this.wsService.emitNewMessage(conversationId, {
      id: outgoing.id,
      senderId: outgoing.senderId,
      sender: outgoing.sender,
      content: outgoing.content,
      type: outgoing.type,
      payload: outgoing.payload,
      read: outgoing.read,
      createdAt: outgoing.createdAt,
    });

    // Send notification to other participants
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: true, groupMembers: { where: { removedAt: null } } },
    });

    if (conversation) {
      const otherIds = conversation.kind === 'group'
        ? (conversation.groupMembers || []).map((member) => member.userId).filter((id) => id !== senderId)
        : conversation.participants.filter((p) => p.id !== senderId).map((p) => p.id);
      otherIds.forEach((participantId) => {
        this.wsService.sendNotification(participantId, {
          type: conversation.kind === 'group' ? 'group_message' : 'new_message',
          title: conversation.kind === 'group' ? (conversation.title || 'Group message') : 'New Message',
          message: `${message.sender.fullName}: ${content.substring(0, 50)}...`,
          data: {
            conversationId,
            messageId: message.id,
            projectId: conversation.projectId,
            groupId: conversation.kind === 'group' ? conversation.id : undefined,
          },
          skipEmail: true,
        });
      });
    }

    void this.reminders?.noteMessage({
      conversationId,
      senderId,
      messageId: message.id,
      type: message.type,
      visibility: message.visibility,
    });
    return outgoing;
  }

  /**
   * Mark message as read
   */
  async markMessageAsRead(messageId: string, userId: string) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
    });

    if (!message || message.senderId === userId) {
      return message;
    }

    return this.prisma.message.update({
      where: { id: messageId },
      data: { read: true },
    });
  }

  /**
   * Mark all messages in a conversation as read for a user
   */
  async markConversationAsRead(conversationId: string, userId: string, role?: string) {
    await this.assertDirectParticipant(conversationId, userId, role);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });

    if (!conversation) {
      throw new Error('Conversation not found');
    }
    if (conversation.kind === 'group') {
      if (role === 'admin' && !(await isActiveGroupMember(this.prisma, conversationId, userId))) {
        return { success: true, message: 'Messages marked as read' };
      }
      return markGroupRead(this.prisma, conversationId, userId);
    }

    const isParticipant = conversation.participants.some(p => p.id === userId);
    if (!isParticipant) {
      throw new Error('You do not have permission to mark messages as read in this conversation');
    }

    // Mark all unread messages that are NOT sent by the current user as read
    await this.prisma.message.updateMany({
      where: {
        conversationId,
        senderId: { not: userId }, // Only mark messages from others as read
        read: false,
      },
      data: { read: true },
    });

    return { success: true, message: 'Messages marked as read' };
  }

  /**
   * Get conversation messages
   */
  async getConversationMessages(conversationId: string, userId: string, role?: string) {
    await this.assertDirectParticipant(conversationId, userId, role);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { kind: true, projectId: true },
    });
    const messages = await this.prisma.message.findMany({
      where: { conversationId, ...(conversation?.kind === 'group' ? { visibility: 'all' } : {}) },
      include: {
        sender: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const hydrated = await hydrateConversationCards(this.prisma, messages, { userId, role });
    if (conversation?.kind !== 'group') return hydrated;
    const visible = await filterGroupMessagesForMember(this.prisma, conversationId, userId, role, hydrated);
    const hideEmail = role !== 'admin' && !(await groupContactsOpen(this.prisma, { id: conversationId, projectId: conversation.projectId }));
    return visible.map((message) => stripGroupSender(message, hideEmail));
  }

  /**
   * Get or create conversation between users
   */
  async getOrCreateConversation(userIds: string[], projectId?: string) {
    if (userIds.length > 2) {
      throw new ForbiddenException('Only BuildMyHouse can create a group chat.');
    }
    // Try to find existing conversation
    const existing = await this.prisma.conversation.findFirst({
      where: {
        kind: 'direct',
        projectId: projectId || null,
        AND: userIds.map((id) => ({ participants: { some: { id } } })),
      },
      include: {
        participants: true,
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (existing) {
      return existing;
    }

    // Create new conversation
    return this.prisma.conversation.create({
      data: {
        projectId,
        participants: {
          connect: userIds.map((id) => ({ id })),
        },
      },
      include: {
        participants: true,
        messages: true,
      },
    });
  }

  /**
   * Delete a conversation (and all its messages)
   */
  async deleteConversation(conversationId: string, userId: string) {
    // Verify user is a participant
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }
    if ((conversation as { kind?: string }).kind === 'job') {
      throw new ForbiddenException('A job chat is closed by an admin. It is not deleted.');
    }
    if ((conversation as { kind?: string }).kind === 'group') {
      throw new ForbiddenException('A group chat stays on the project. It is not deleted.');
    }

    const isParticipant = conversation.participants.some(p => p.id === userId);
    if (!isParticipant) {
      throw new ForbiddenException('You do not have permission to delete this conversation');
    }

    // Delete all messages first (due to foreign key constraints)
    await this.prisma.message.deleteMany({
      where: { conversationId },
    });

    // Delete the conversation
    await this.prisma.conversation.delete({
      where: { id: conversationId },
    });

    return { success: true, message: 'Conversation deleted successfully' };
  }

  /**
   * Get all conversations for a user with unread message counts
   */
  async getUserConversations(userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: {
        kind: 'direct',
        participants: {
          some: {
            id: userId,
          },
        },
      },
      include: {
        participants: {
          select: {
            id: true,
            fullName: true,
            email: true,
            pictureUrl: true,
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1, // Get only the last message for preview
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Guard: ignore any "self-chat" conversations (1 participant) if they exist.
    const normalized = conversations.filter((c: any) => (c?.participants?.length || 0) >= 2);

    // For each conversation, count unread messages
    const conversationsWithUnread = await Promise.all(
      normalized.map(async (conversation) => {
        const unreadCount = await this.prisma.message.count({
          where: {
            conversationId: conversation.id,
            senderId: { not: userId }, // Messages not sent by the current user
            read: false,
          },
        });

        return {
          ...conversation,
          unreadCount,
        };
      }),
    );

    return conversationsWithUnread;
  }

  private async assertDirectParticipant(conversationId: string, userId: string, role?: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: { select: { id: true } } },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    if (conversation.kind === 'job') {
      throw new ForbiddenException('Open this job chat from its own link.');
    }
    const userRole = role || (await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } }))?.role;
    const allowed = await canUseConversation(this.prisma, conversationId, userId, userRole);
    if (!allowed) {
      throw new ForbiddenException('You do not have access to this conversation.');
    }
  }

  private async blockProjectContact(conversationId: string, senderId: string, content: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: { select: { id: true } } },
    });
    if (conversation?.kind === 'group') {
      if (await groupContactsOpen(this.prisma, conversation)) return null;
      const recentRows = await this.prisma.message.findMany({
        where: {
          conversationId,
          senderId,
          type: 'text',
          createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        },
        orderBy: { createdAt: 'asc' },
        select: { content: true },
      });
      const recent = recentRows.map((item) => item.content).join('\n');
      const split = blocksSplitNumbers(content, recentRows.map((item) => item.content));
      const contact = detectContact(content, recent);
      const action = split ? 'block' : contact ? contactAction(content, recent) : 'allow';
      const kind = split ? 'phone' : contact;
      if (action === 'block' && kind) {
        return { ok: false, code: 'contact_blocked', kind, message: GROUP_CONTACT_LINE };
      }
      return null;
    }
    if (!conversation?.projectId || conversation.kind !== 'direct') return null;
    const project = await this.prisma.project.findUnique({
      where: { id: conversation.projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
      },
    });
    if (!project) return null;
    let row = await this.prisma.projectContractor.findUnique({ where: { conversationId } });
    const ownerGcChat = Boolean(
      project.generalContractorId &&
      conversation.participants.some((person) => person.id === project.homeownerId) &&
      conversation.participants.some((person) => person.id === project.generalContractorId),
    );
    if (!row && ownerGcChat) {
      row = await this.prisma.projectContractor.findFirst({ where: { projectId: conversation.projectId, isPrimary: true } });
    }
    const isPrimary = row ? row.isPrimary : ownerGcChat;
    const stages = row
      ? stagesForScope(project.stages, row.id, row.isPrimary)
      : isPrimary
        ? project.stages.filter((stage) => !stage.projectContractorId)
        : [];
    const funded = scopeFirstStageFunded({
      isPrimary,
      paymentModel: isPrimary ? project.paymentModel : 'pay_by_stage',
      stages: stages.length ? stages : (isPrimary ? project.stages : []),
      payments: project.payments,
      totalPayable: isPrimary ? project.budget : stages.reduce((sum, stage) => sum + (Number(stage.depositDue ?? stage.estimatedCost) || 0), 0),
    });
    if (funded) return null;
    const recentRows = await this.prisma.message.findMany({
      where: {
        conversationId,
        senderId,
        type: 'text',
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
      orderBy: { createdAt: 'asc' },
      select: { content: true },
    });
    const recent = recentRows.map((item) => item.content).join('\n');
    const split = blocksSplitNumbers(content, recentRows.map((item) => item.content));
    const contact = detectContact(content, recent);
    const action = split ? 'block' : contact ? contactAction(content, recent) : 'allow';
    const kind = split ? 'phone' : contact;
    if (action === 'block' && kind) {
      return { ok: false, code: 'contact_blocked', kind, message: CONTACT_BLOCKED_LINE };
    }
    return null;
  }

  /**
   * Get unread message count for a specific conversation
   */
  async getConversationUnreadCount(conversationId: string, userId: string, role?: string) {
    await this.assertDirectParticipant(conversationId, userId, role);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { kind: true },
    });
    if (conversation?.kind === 'group') {
      return groupUnreadCount(this.prisma, conversationId, userId);
    }
    return this.prisma.message.count({
      where: {
        conversationId,
        senderId: { not: userId },
        read: false,
      },
    });
  }
}
