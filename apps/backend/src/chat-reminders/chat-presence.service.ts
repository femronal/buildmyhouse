import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { canUseConversation } from '../chat/conversation-access';

export const PRESENCE_TTL_MS = 60 * 1000;
export const AWAY_GRACE_MS = 5 * 60 * 1000;

@Injectable()
export class ChatPresenceService {
  constructor(private readonly prisma: PrismaService) {}

  async heartbeat(input: {
    userId: string;
    role?: string;
    conversationId: string;
    tabId: string;
    visible: boolean;
    socketId?: string | null;
    now?: Date;
  }) {
    const now = input.now || new Date();
    if (!input.conversationId || !input.tabId) throw new ForbiddenException('Open the chat first.');
    if (input.role === 'admin') return { ok: true, ignored: true };
    const allowed = await this.canSee(input.conversationId, input.userId, input.role);
    if (!allowed) throw new ForbiddenException('This chat is not yours.');

    await this.prisma.chatPresenceTab.upsert({
      where: { userId_conversationId_tabId: { userId: input.userId, conversationId: input.conversationId, tabId: input.tabId } },
      create: {
        userId: input.userId,
        conversationId: input.conversationId,
        tabId: input.tabId,
        socketId: input.socketId || null,
        visible: input.visible,
        lastHeartbeatAt: now,
        leftAt: input.visible ? null : now,
      },
      update: {
        socketId: input.socketId || undefined,
        visible: input.visible,
        lastHeartbeatAt: now,
        leftAt: input.visible ? null : now,
      },
    });
    await this.refresh(input.userId, input.conversationId, now);
    if (input.visible) await this.cancelOnOpen(input.userId, input.conversationId);
    return { ok: true };
  }

  async leaveSocket(socketId: string, now = new Date()) {
    const tabs = await this.prisma.chatPresenceTab.findMany({ where: { socketId, visible: true } });
    for (const tab of tabs) {
      await this.prisma.chatPresenceTab.update({
        where: { id: tab.id },
        data: { visible: false, leftAt: now, lastHeartbeatAt: now },
      });
      await this.refresh(tab.userId, tab.conversationId, now);
    }
  }

  async isPresent(userId: string, conversationId: string, now = new Date()): Promise<boolean> {
    const row = await this.prisma.chatPresence.findUnique({
      where: { userId_conversationId: { userId, conversationId } },
    });
    return Boolean(row && row.activeUntil > now);
  }

  async lastSeenAt(userId: string, conversationId: string): Promise<Date | null> {
    const row = await this.prisma.chatPresence.findUnique({
      where: { userId_conversationId: { userId, conversationId } },
    });
    return row?.lastSeenAt || null;
  }

  async recentlyAway(userId: string, conversationId: string, now = new Date()): Promise<boolean> {
    if (await this.isPresent(userId, conversationId, now)) return true;
    const seen = await this.lastSeenAt(userId, conversationId);
    return Boolean(seen && now.getTime() - seen.getTime() < AWAY_GRACE_MS);
  }

  private async refresh(userId: string, conversationId: string, now: Date) {
    const tabs = await this.prisma.chatPresenceTab.findMany({ where: { userId, conversationId } });
    const live = tabs.filter((tab) => tab.visible && now.getTime() - tab.lastHeartbeatAt.getTime() <= PRESENCE_TTL_MS);
    const existing = await this.prisma.chatPresence.findUnique({
      where: { userId_conversationId: { userId, conversationId } },
    });
    if (live.length) {
      const latest = live.reduce((best, tab) => (tab.lastHeartbeatAt > best ? tab.lastHeartbeatAt : best), live[0].lastHeartbeatAt);
      await this.prisma.chatPresence.upsert({
        where: { userId_conversationId: { userId, conversationId } },
        create: { userId, conversationId, lastSeenAt: latest, activeUntil: new Date(latest.getTime() + PRESENCE_TTL_MS) },
        update: { lastSeenAt: latest, activeUntil: new Date(latest.getTime() + PRESENCE_TTL_MS) },
      });
      return;
    }
    const explicitLeaves = tabs.map((tab) => tab.leftAt).filter(Boolean) as Date[];
    const expiries = tabs.map((tab) => new Date(tab.lastHeartbeatAt.getTime() + PRESENCE_TTL_MS));
    const candidates = [...explicitLeaves, ...expiries, existing?.activeUntil].filter(Boolean) as Date[];
    const lastSeen = candidates.sort((a, b) => a.getTime() - b.getTime())[0];
    await this.prisma.chatPresence.upsert({
      where: { userId_conversationId: { userId, conversationId } },
      create: { userId, conversationId, lastSeenAt: lastSeen || now, activeUntil: now },
      update: { lastSeenAt: lastSeen || existing?.lastSeenAt || now, activeUntil: now },
    });
  }

  private async cancelOnOpen(userId: string, conversationId: string) {
    const inviteIds = this.prisma.jobInvitation?.findMany
      ? (await this.prisma.jobInvitation.findMany({
        where: { claimedUserId: userId, jobChat: { conversationId } },
        select: { id: true },
      })).map((row) => row.id)
      : [];
    const open = await this.prisma.chatReminder.findMany({
      where: {
        conversationId,
        status: 'active',
        OR: [{ userId }, ...(inviteIds.length ? [{ invitationId: { in: inviteIds } }] : [])],
      },
      select: { id: true },
    });
    if (!open.length) return;
    const ids = open.map((row) => row.id);
    await this.prisma.chatReminder.updateMany({
      where: { id: { in: ids } },
      data: { status: 'opened' },
    });
    await this.prisma.chatReminderSend.updateMany({
      where: { reminderId: { in: ids }, fallbackDueAt: { not: null } },
      data: { fallbackDueAt: null },
    });
  }

  private async canSee(conversationId: string, userId: string, role?: string) {
    if (await canUseConversation(this.prisma, conversationId, userId, role)) return true;
    const contractor = await this.prisma.projectContractor.findFirst({
      where: { conversationId, contractorUserId: userId },
    });
    return Boolean(contractor);
  }
}
