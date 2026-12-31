import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MessagingChannelsService } from '../messaging-channels/messaging-channels.service';
import { VerificationCodeService, CodeChannel, ContactSnapshot } from '../verification-code/verification-code.service';
import { DEVICE_CODE_TTL_MS, envInt, remindersDisabled } from '../verification-code/chat-code';
import { isNigerianMobile, realEmail, toE164 } from '../verification-code/phone';
import { contactsForJobInvite } from '../job-chat/job-chat.contacts';
import { canUseConversation } from '../chat/conversation-access';
import { activeGroupMemberIds, groupIsClosed } from '../chat/group-chat';
import { inQuietHours, startOfLagosDay } from '../next-step/next-step.cards';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { ChatPresenceService, AWAY_GRACE_MS } from './chat-presence.service';
import {
  ReminderItem,
  actionText,
  combinedText,
  escapeHtml,
  reminderContainsSecret,
  replyText,
  safeInsert,
} from './chat-reminders.copy';

const MINUTE = 60 * 1000;
const LEASE_MS = 2 * MINUTE;
const LINK_TTL_MS = 7 * 24 * 60 * MINUTE;
const FALLBACK_MS = 5 * MINUTE;
const MORNING_GAP_MS = 25 * MINUTE;
const SMS_CAP = 3;

type Recipient = { userId?: string | null; invitationId?: string | null };
type Stretch = {
  id: string;
  userId: string | null;
  invitationId: string | null;
  conversationId: string;
  startedAt: Date;
  status: string;
  nextNumber: number;
  sentCount: number;
  due1At: Date;
  due2At: Date;
  due3At: Date;
  nextDueAt: Date;
  pendingItems: ReminderItem[];
  lastSenderName: string | null;
  category: string | null;
};

@Injectable()
export class ChatRemindersService implements OnModuleInit {
  private readonly logger = new Logger(ChatRemindersService.name);
  private liveAt = new Date(0);
  readonly sentTexts: string[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly presence: ChatPresenceService,
    private readonly channels: MessagingChannelsService,
    private readonly codes: VerificationCodeService,
    private readonly jwt: JwtAuthService,
  ) {}

  async onModuleInit() {
    await this.ensureLive();
  }

  async noteMessage(input: {
    conversationId: string;
    senderId: string;
    messageId: string;
    type?: string;
    visibility?: string;
    occurredAt?: Date;
  }) {
    try {
      if (remindersDisabled()) return;
      if (input.visibility === 'admins') return;
      if (input.type === 'system' || input.type === 'card') return;
      const occurredAt = input.occurredAt || new Date();
      if (!(await this.afterLive(occurredAt))) return;
      const sender = await this.prisma.user.findUnique({ where: { id: input.senderId }, select: { id: true, fullName: true, role: true } });
      const senderName = sender?.role === 'admin' ? 'BuildMyHouse' : (sender?.fullName || 'Someone');
      const recipients = await this.recipientsFor(input.conversationId, input.senderId, occurredAt);
      const category = await this.categoryFor(input.conversationId);
      for (const recipient of recipients) {
        await this.queue(recipient, input.conversationId, { type: 'message', id: input.messageId }, occurredAt, senderName, category);
      }
    } catch (error) {
      this.logger.error(`reminder queue failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  async noteAction(input: {
    conversationId: string;
    recipient: Recipient;
    item: ReminderItem;
    senderName?: string;
    category?: string;
    occurredAt?: Date;
  }) {
    try {
      if (remindersDisabled()) return;
      const occurredAt = input.occurredAt || new Date();
      if (!(await this.afterLive(occurredAt))) return;
      await this.queue(input.recipient, input.conversationId, input.item, occurredAt, input.senderName || 'Someone', input.category || await this.categoryFor(input.conversationId));
    } catch (error) {
      this.logger.error(`reminder action failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  async queueJobInvite(invitationId: string) {
    try {
      if (remindersDisabled()) return;
      const invite = await this.prisma.jobInvitation.findUnique({ where: { id: invitationId }, include: { jobChat: true } });
      if (!invite || invite.revokedAt || invite.declinedAt || invite.consumedAt) return;
      if (!(await this.afterLive(new Date()))) return;
      await this.queue(
        { invitationId: invite.id, userId: invite.claimedUserId },
        invite.jobChat.conversationId,
        { type: 'invite', id: invite.id },
        new Date(),
        'BuildMyHouse',
        invite.jobChat.serviceCategory,
      );
    } catch (error) {
      this.logger.error(`invite reminder failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  async queueLatestInvite(jobChatId: string, role: string) {
    const invite = await this.prisma.jobInvitation.findFirst({
      where: { jobChatId, role, revokedAt: null, declinedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (invite) await this.queueJobInvite(invite.id);
  }

  async manual(jobChatId: string) {
    const job = await this.prisma.jobChat.findUnique({ where: { id: jobChatId }, include: { participants: true } });
    if (!job || job.closedAt) return;
    const last = await this.prisma.message.findFirst({
      where: { conversationId: job.conversationId, visibility: 'all', type: { not: 'system' } },
      orderBy: { createdAt: 'desc' },
    });
    if (last) {
      await this.noteMessage({
        conversationId: job.conversationId,
        senderId: last.senderId,
        messageId: last.id,
        type: last.type,
        visibility: last.visibility,
        occurredAt: new Date(),
      });
    }
  }

  async cancelUser(userId: string, conversationId: string) {
    await this.prisma.chatReminder.updateMany({
      where: { userId, conversationId, status: 'active' },
      data: { status: 'cancelled' },
    });
    await this.clearFallbacks({ userId, conversationId });
  }

  async cancelConversation(conversationId: string) {
    await this.prisma.chatReminder.updateMany({
      where: { conversationId, status: 'active' },
      data: { status: 'cancelled' },
    });
    const rows = await this.prisma.chatReminder.findMany({ where: { conversationId }, select: { id: true } });
    if (rows.length) {
      await this.prisma.chatReminderSend.updateMany({
        where: { reminderId: { in: rows.map((row) => row.id) }, fallbackDueAt: { not: null } },
        data: { fallbackDueAt: null },
      });
    }
  }

  async cancelItem(conversationId: string, type: ReminderItem['type'], id: string) {
    const rows = await this.prisma.chatReminder.findMany({ where: { conversationId, status: 'active' } });
    for (const row of rows) {
      const items = this.items(row.pendingItems).filter((item) => !(item.type === type && item.id === id));
      if (!items.length) {
        await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'cancelled', pendingItems: [] } });
      } else {
        await this.prisma.chatReminder.update({ where: { id: row.id }, data: { pendingItems: items as unknown as Prisma.InputJsonValue } });
      }
    }
  }

  async tick(now = new Date()) {
    if (remindersDisabled()) return { sent: 0 };
    await this.ensureLive();
    await this.expirePresence(now);
    await this.processFallbacks(now);
    const due = await this.claimDue(now);
    const byUser = new Map<string, Stretch[]>();
    for (const row of due) {
      const key = row.userId || `invite:${row.invitationId}`;
      const list = byUser.get(key) || [];
      list.push(row);
      byUser.set(key, list);
    }
    let sent = 0;
    for (const rows of byUser.values()) {
      sent += await this.sendGroup(rows, now);
    }
    return { sent };
  }

  async preview(token: string) {
    const link = await this.loadLink(token);
    if (!link) throw new NotFoundException('This link is not valid.');
    return {
      title: 'Open your chat',
      needsCode: true,
      combined: this.conversationIds(link).length > 1,
    };
  }

  async openForSession(token: string, userId?: string, deviceSecret?: string) {
    const link = await this.requireLink(token);
    if (userId && link.userId && userId === link.userId) {
      return this.destination(link, userId);
    }
    if (userId && link.userId && userId !== link.userId) {
      return { needsCode: true, wrongAccount: true, line: 'Enter the code we send you to open this chat.' };
    }
    if (deviceSecret && this.deviceOpen(link, deviceSecret)) {
      return this.destination(link, link.userId);
    }
    return { needsCode: true };
  }

  async reopen(token: string, deviceSecret: string) {
    const link = await this.requireLink(token);
    if (!this.deviceOpen(link, deviceSecret)) {
      throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    }
    if (!link.userId) throw new ForbiddenException('This chat is not yours.');
    return this.issueSession(link, link.userId);
  }

  async verificationOptions(token: string, deviceSecret: string) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const link = await this.requireLink(token);
    const contacts = await this.contactsForLink(link);
    return { ...this.codes.options(contacts, this.deviceOpen(link, deviceSecret)), name: null };
  }

  async sendVerification(token: string, deviceSecret: string, channel: CodeChannel, ip: string | null, newPhone?: string) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const link = await this.requireLink(token);
    const contacts = await this.contactsForLink(link);
    return this.codes.send({
      linkKind: 'reminder',
      linkId: link.id,
      deviceSecretHash: sha256(deviceSecret),
      contacts,
      channel,
      ip,
      newPhone,
    });
  }

  async verificationStatus(token: string, deviceSecret: string, challengeId: string) {
    await this.requireLink(token);
    return this.codes.status(challengeId, sha256(deviceSecret));
  }

  async verifyAndEnter(token: string, deviceSecret: string, challengeId: string, code: string) {
    const link = await this.requireLink(token);
    const verified = await this.codes.verify({
      challengeId,
      deviceSecretHash: sha256(deviceSecret),
      code,
      linkKind: 'reminder',
      linkId: link.id,
    });
    let userId = link.userId || verified.userId;
    if (!userId && link.invitationId) {
      const invite = await this.prisma.jobInvitation.findUnique({ where: { id: link.invitationId } });
      userId = invite?.claimedUserId || null;
    }
    if (!userId) throw new ForbiddenException('Enter the code we send you to open this chat.');
    await this.prisma.reminderLink.update({
      where: { id: link.id },
      data: {
        userId,
        deviceSecretHash: sha256(deviceSecret),
        codeVerifiedAt: new Date(),
        codeExpiresAt: new Date(Date.now() + DEVICE_CODE_TTL_MS),
      },
    });
    return this.issueSession({ ...link, userId }, userId);
  }

  private async queue(
    recipient: Recipient,
    conversationId: string,
    item: ReminderItem,
    occurredAt: Date,
    senderName: string,
    category: string,
  ) {
    if (recipient.userId) {
      const user = await this.prisma.user.findUnique({ where: { id: recipient.userId }, select: { role: true, remindersPaused: true } });
      if (!user || user.role === 'admin' || user.remindersPaused) return;
      if (await this.presence.isPresent(recipient.userId, conversationId, occurredAt)) return;
    }
    const existing = await this.findActive(recipient, conversationId);
    if (existing) {
      const items = this.items(existing.pendingItems);
      if (!items.some((row) => row.type === item.type && row.id === item.id)) items.push(item);
      await this.prisma.chatReminder.update({
        where: { id: existing.id },
        data: {
          pendingItems: items as unknown as Prisma.InputJsonValue,
          lastSenderName: safeInsert(senderName, 'Someone'),
          category: safeInsert(category, 'your project'),
        },
      });
      return;
    }
    const lastSeen = recipient.userId ? await this.presence.lastSeenAt(recipient.userId, conversationId) : null;
    const due1 = lastSeen
      ? new Date(Math.max(occurredAt.getTime() + 5 * MINUTE, lastSeen.getTime() + AWAY_GRACE_MS))
      : new Date(occurredAt.getTime() + 5 * MINUTE);
    try {
      await this.prisma.chatReminder.create({
        data: {
          userId: recipient.userId || null,
          invitationId: recipient.invitationId || null,
          conversationId,
          startedAt: occurredAt,
          status: 'active',
          nextNumber: 1,
          sentCount: 0,
          due1At: due1,
          due2At: new Date(occurredAt.getTime() + 30 * MINUTE),
          due3At: new Date(occurredAt.getTime() + 60 * MINUTE),
          nextDueAt: due1,
          pendingItems: [item] as unknown as Prisma.InputJsonValue,
          lastSenderName: safeInsert(senderName, 'Someone'),
          category: safeInsert(category, 'your project'),
        },
      });
    } catch {
      const again = await this.findActive(recipient, conversationId);
      if (again) {
        const items = this.items(again.pendingItems);
        if (!items.some((row) => row.type === item.type && row.id === item.id)) items.push(item);
        await this.prisma.chatReminder.update({
          where: { id: again.id },
          data: { pendingItems: items as unknown as Prisma.InputJsonValue },
        });
      }
    }
  }

  private async sendGroup(rows: Stretch[], now: Date) {
    const ready: Stretch[] = [];
    for (const row of rows) {
      const prepared = await this.prepare(row, now);
      if (prepared) ready.push(prepared);
    }
    if (!ready.length) return 0;
    const morning = this.isMorningWindow(now);
    const combined = ready.length > 1 || morning;
    const userId = ready[0].userId;
    const invitationId = ready[0].invitationId;
    const contacts = await this.contactsForRecipient({ userId, invitationId });
    const link = await this.createLink({ userId, invitationId }, ready.map((row) => row.conversationId));
    const text = combined
      ? combinedText(ready.length, link.url)
      : this.singleText(ready[0], link.url);
    if (reminderContainsSecret(text.replace(link.url, ''))) {
      this.logger.warn('reminder skipped unsafe content');
      return 0;
    }
    this.sentTexts.push(text);
    const numbers = ready.map((row) => row.nextNumber);
    const allThird = numbers.every((n) => n >= 3);
    const channelPlan = this.channelPlan(contacts, allThird, combined);
    const uniqueKey = combined
      ? `${userId || invitationId}:${now.toISOString().slice(0, 16)}:combined`
      : `${ready[0].id}:${ready[0].nextNumber}`;
    const existing = await this.prisma.chatReminderSend.findUnique({ where: { uniqueKey } }).catch(() => null);
    if (existing) return 0;
    const sendRow = await this.prisma.chatReminderSend.create({
      data: {
        reminderId: ready[0].id,
        reminderIds: ready.map((row) => row.id),
        userId: userId || null,
        channel: channelPlan.primary,
        templateKind: combined ? 'combined' : (ready[0].pendingItems.some((item) => item.type !== 'message') ? 'action' : 'reply'),
        status: 'sending',
        uniqueKey,
      },
    });
    try {
      const delivered = await this.deliver(sendRow.id, contacts, channelPlan, text, combined ? 'combined' : sendRow.templateKind, ready, now, link.url);
      if (!delivered) {
        await this.prisma.chatReminderSend.update({ where: { id: sendRow.id }, data: { status: 'skipped', reason: 'no_channel' } });
      }
    } catch (error) {
      await this.prisma.chatReminderSend.update({
        where: { id: sendRow.id },
        data: { status: 'unknown', reason: 'crash_after_claim' },
      });
      this.logger.error(`reminder send unknown: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    for (const row of ready) {
      await this.advance(row, now, morning);
    }
    return 1;
  }

  private async prepare(row: Stretch, now: Date): Promise<Stretch | null> {
    if (row.userId && await this.presence.isPresent(row.userId, row.conversationId, now)) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'opened' } });
      await this.clearFallbacks({ reminderId: row.id });
      return null;
    }
    if (row.userId && await this.presence.recentlyAway(row.userId, row.conversationId, now) && !(await this.presence.isPresent(row.userId, row.conversationId, now))) {
      const seen = await this.presence.lastSeenAt(row.userId, row.conversationId);
      if (seen && now.getTime() - seen.getTime() < AWAY_GRACE_MS) {
        await this.prisma.chatReminder.update({
          where: { id: row.id },
          data: { nextDueAt: new Date(seen.getTime() + AWAY_GRACE_MS), leaseUntil: null },
        });
        return null;
      }
    }
    if (!(await this.stillMember(row))) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'cancelled' } });
      return null;
    }
    const remaining = await this.remainingItems(row);
    if (!remaining.length) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'done' } });
      return null;
    }
    const user = row.userId ? await this.prisma.user.findUnique({ where: { id: row.userId }, select: { remindersPaused: true, role: true } }) : null;
    if (user?.remindersPaused || user?.role === 'admin') {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'paused' } });
      return null;
    }
    const contacts = await this.contactsForRecipient(row);
    const emailOnly = contacts.preferredChannel === 'email' || (!contacts.phone && Boolean(contacts.email));
    if (inQuietHours(now) && !emailOnly) {
      await this.prisma.chatReminder.update({
        where: { id: row.id },
        data: { nextDueAt: this.nextMorning(now), leaseUntil: null },
      });
      return null;
    }
    let number = row.nextNumber;
    while (number < 3) {
      const due = number === 1 ? row.due1At : row.due2At;
      const nextDue = number === 1 ? row.due2At : row.due3At;
      if (due <= now && nextDue <= now) number += 1;
      else break;
    }
    if (number > 3) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'done' } });
      return null;
    }
    return { ...row, nextNumber: number, pendingItems: remaining };
  }

  private async deliver(
    sendId: string,
    contacts: ContactSnapshot,
    plan: { primary: string; alsoEmail: boolean },
    text: string,
    kind: string,
    rows: Stretch[],
    now: Date,
    link: string,
  ) {
    const phone = contacts.phone && isNigerianMobile(contacts.phone) ? toE164(contacts.phone) : null;
    const email = realEmail(contacts.email);
    let channel = plan.primary;
    if (await this.phoneBudgetHit(now) && channel !== 'email') channel = 'email';
    if (channel === 'whatsapp' && phone && this.channels.reminderWhatsAppReady()) {
      const data = this.templateData(rows, text, kind, link);
      const result = await this.channels.sendWhatsAppReminder(phone, data, kind as 'reply' | 'action' | 'combined');
      if (result.ok) {
        await this.prisma.chatReminderSend.update({
          where: { id: sendId },
          data: { channel: 'whatsapp', status: 'sent', providerMessageId: result.messageId || null, fallbackDueAt: new Date(now.getTime() + FALLBACK_MS) },
        });
        if (plan.alsoEmail && email) await this.sendEmail(email, text);
        return true;
      }
      channel = 'sms';
    }
    if (channel === 'sms' && phone) {
      const capped = !(await this.reserveReminderSms(rows[0].userId, now));
      if (!capped && this.channels.phoneChannelsAvailable().sms) {
        const result = await this.channels.sendSms(phone, text.replace(/[₦“”]/g, ''));
        if (result.ok) {
          await this.prisma.chatReminderSend.update({
            where: { id: sendId },
            data: { channel: 'sms', status: 'sent', providerMessageId: result.messageId || null },
          });
          if (plan.alsoEmail && email) await this.sendEmail(email, text);
          return true;
        }
      }
      if (capped && phone && this.channels.reminderWhatsAppReady()) {
        const result = await this.channels.sendWhatsAppReminder(phone, this.templateData(rows, text, kind, link), kind as 'reply' | 'action' | 'combined');
        if (result.ok) {
          await this.prisma.chatReminderSend.update({
            where: { id: sendId },
            data: { channel: 'whatsapp', status: 'sent', providerMessageId: result.messageId || null, reason: 'sms_cap' },
          });
          if (plan.alsoEmail && email) await this.sendEmail(email, text);
          return true;
        }
      }
      channel = 'email';
    }
    if (email) {
      const ok = await this.sendEmail(email, text);
      await this.prisma.chatReminderSend.update({
        where: { id: sendId },
        data: { channel: 'email', status: ok ? 'sent' : 'failed', reason: ok ? null : 'email_failed' },
      });
      return ok;
    }
    return false;
  }

  private async processFallbacks(now: Date) {
    const due = await this.prisma.chatReminderSend.findMany({
      where: { fallbackDueAt: { lte: now }, channel: 'whatsapp', status: { in: ['sent', 'failed'] } },
    });
    for (const send of due) {
      const ids = Array.isArray(send.reminderIds) ? send.reminderIds as string[] : [];
      const stretches = ids.length
        ? await this.prisma.chatReminder.findMany({ where: { id: { in: ids } } })
        : [];
      const stillActive = stretches.filter((row) => row.status === 'active');
      if (!stillActive.length) {
        await this.prisma.chatReminderSend.update({ where: { id: send.id }, data: { fallbackDueAt: null } });
        continue;
      }
      if (stillActive.some((row) => row.userId && row.nextDueAt <= now && row.nextNumber > 1)) {
        await this.prisma.chatReminderSend.update({ where: { id: send.id }, data: { fallbackDueAt: null } });
        continue;
      }
      const userId = send.userId;
      if (userId && stillActive.some((row) => row.conversationId) ) {
        let present = false;
        for (const row of stillActive) {
          if (row.userId && await this.presence.isPresent(row.userId, row.conversationId, now)) present = true;
        }
        if (present) {
          await this.prisma.chatReminderSend.update({ where: { id: send.id }, data: { fallbackDueAt: null } });
          continue;
        }
      }
      const contacts = await this.contactsForRecipient({ userId, invitationId: stillActive[0].invitationId });
      const link = await this.createLink({ userId, invitationId: stillActive[0].invitationId }, stillActive.map((row) => row.conversationId));
      const text = stillActive.length > 1 ? combinedText(stillActive.length, link.url) : this.singleText(stillActive[0] as unknown as Stretch, link.url);
      this.sentTexts.push(text);
      const phone = contacts.phone && isNigerianMobile(contacts.phone) ? toE164(contacts.phone) : null;
      if (inQuietHours(now)) {
        await this.prisma.chatReminderSend.update({ where: { id: send.id }, data: { fallbackDueAt: this.nextMorning(now) } });
        continue;
      }
      let sent = false;
      if (phone && await this.reserveReminderSms(userId, now) && this.channels.phoneChannelsAvailable().sms) {
        const result = await this.channels.sendSms(phone, text);
        sent = result.ok;
      }
      if (!sent && realEmail(contacts.email)) {
        sent = await this.sendEmail(realEmail(contacts.email)!, text);
      }
      await this.prisma.chatReminderSend.update({
        where: { id: send.id },
        data: { fallbackDueAt: null, reason: sent ? 'fallback' : 'fallback_skipped' },
      });
    }
  }

  private async advance(row: Stretch, now: Date, morning: boolean) {
    const sentCount = row.sentCount + 1;
    if (morning && row.due3At <= now) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'done', sentCount, leaseUntil: null, nextNumber: 4 } });
      return;
    }
    const nextNumber = row.nextNumber + 1;
    if (nextNumber > 3 || sentCount >= 3) {
      await this.prisma.chatReminder.update({ where: { id: row.id }, data: { status: 'done', sentCount, leaseUntil: null, nextNumber } });
      return;
    }
    let nextDue = nextNumber === 2 ? row.due2At : row.due3At;
    if (morning) nextDue = new Date(Math.max(nextDue.getTime(), now.getTime() + MORNING_GAP_MS));
    await this.prisma.chatReminder.update({
      where: { id: row.id },
      data: { nextNumber, sentCount, nextDueAt: nextDue, leaseUntil: null },
    });
  }

  private async claimDue(now: Date): Promise<Stretch[]> {
    const leaseUntil = new Date(now.getTime() + LEASE_MS);
    try {
      const claimed = await this.prisma.$queryRaw<Stretch[]>`
        UPDATE chat_reminders
        SET "leaseUntil" = ${leaseUntil}
        WHERE id IN (
          SELECT id FROM chat_reminders
          WHERE status = 'active'
            AND "nextDueAt" <= ${now}
            AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
          FOR UPDATE SKIP LOCKED
        )
        RETURNING *
      `;
      return (claimed || []).map((row) => ({ ...row, pendingItems: this.items(row.pendingItems) }));
    } catch {
      const rows = await this.prisma.chatReminder.findMany({
        where: { status: 'active', nextDueAt: { lte: now } },
      });
      const claimed: Stretch[] = [];
      for (const row of rows) {
        if (row.leaseUntil && row.leaseUntil > now) continue;
        const updated = await this.prisma.chatReminder.updateMany({
          where: { id: row.id, status: 'active', OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
          data: { leaseUntil },
        });
        if (updated.count === 1) claimed.push({ ...row, pendingItems: this.items(row.pendingItems) } as Stretch);
      }
      return claimed;
    }
  }

  private async remainingItems(row: Stretch): Promise<ReminderItem[]> {
    const kept: ReminderItem[] = [];
    for (const item of this.items(row.pendingItems)) {
      if (item.type === 'message') {
        kept.push(item);
        continue;
      }
      if (await this.itemStillPending(item, row)) kept.push(item);
    }
    return kept;
  }

  private async itemStillPending(item: ReminderItem, row: Stretch) {
    if (item.type === 'quote') {
      const agreement = await this.prisma.jobAgreement.findUnique({ where: { id: item.id } }).catch(() => null);
      if (agreement) return agreement.status === 'proposed';
      const contractor = await this.prisma.projectContractor.findUnique({ where: { id: item.id } }).catch(() => null);
      return Boolean(contractor && contractor.scopeStatus === 'proposed' && !contractor.homeownerApprovedAt);
    }
    if (item.type === 'fund') {
      const job = await this.prisma.jobChat.findFirst({ where: { conversationId: row.conversationId } });
      if (job) return !job.fundingConfirmedAt;
      const stage = await this.prisma.stage.findUnique({ where: { id: item.id } }).catch(() => null);
      if (stage) return stage.status !== 'in_progress' && stage.status !== 'completed';
      const contractor = await this.prisma.projectContractor.findUnique({ where: { id: item.id } }).catch(() => null);
      return Boolean(contractor && contractor.scopeStatus === 'accepted');
    }
    if (item.type === 'review') {
      const stage = await this.prisma.stage.findUnique({ where: { id: item.id } }).catch(() => null);
      return stage?.status === 'pending_homeowner_approval';
    }
    if (item.type === 'invite') {
      const invite = await this.prisma.jobInvitation.findUnique({ where: { id: item.id } }).catch(() => null);
      return Boolean(invite && !invite.consumedAt && !invite.revokedAt && !invite.declinedAt);
    }
    return true;
  }

  private async stillMember(row: Stretch) {
    if (row.invitationId && !row.userId) {
      const invite = await this.prisma.jobInvitation.findUnique({ where: { id: row.invitationId } });
      return Boolean(invite && !invite.revokedAt && !invite.declinedAt && !invite.consumedAt);
    }
    if (!row.userId) return false;
    if (await canUseConversation(this.prisma, row.conversationId, row.userId)) return true;
    const contractor = await this.prisma.projectContractor.findFirst({
      where: { conversationId: row.conversationId, contractorUserId: row.userId },
    });
    return Boolean(contractor);
  }

  private async recipientsFor(conversationId: string, senderId: string, occurredAt = new Date()): Promise<Recipient[]> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        participants: { select: { id: true } },
        jobChat: { include: { participants: true } },
        adminThread: true,
        generalAdminThread: true,
        groupMembers: true,
        projectContractor: true,
      },
    });
    if (!conversation) return [];
    const ids = new Set<string>();
    if (conversation.kind === 'job' && conversation.jobChat) {
      if (conversation.jobChat.closedAt) return [];
      for (const row of conversation.jobChat.participants) {
        if (!row.leftAt) ids.add(row.userId);
      }
    } else if (conversation.kind === 'group') {
      if (await groupIsClosed(this.prisma, conversationId)) return [];
      const members = this.prisma.conversationGroupMember?.findMany
        ? await this.prisma.conversationGroupMember.findMany({ where: { conversationId, removedAt: null } })
        : [];
      for (const member of members) {
        if (member.joinedAt && new Date(member.joinedAt) > occurredAt) continue;
        if (await this.groupMessageHidden(conversationId, member.userId, occurredAt)) continue;
        ids.add(member.userId);
      }
      if (!members.length) {
        for (const id of await activeGroupMemberIds(this.prisma, conversationId)) ids.add(id);
      }
    } else if (conversation.kind === 'admin') {
      if (conversation.adminThread?.userId) ids.add(conversation.adminThread.userId);
      if (conversation.generalAdminThread?.userId) ids.add(conversation.generalAdminThread.userId);
    } else {
      for (const person of conversation.participants) ids.add(person.id);
      if (conversation.projectContractor?.contractorUserId) ids.add(conversation.projectContractor.contractorUserId);
      if (conversation.projectId) {
        const project = await this.prisma.project.findUnique({ where: { id: conversation.projectId }, select: { homeownerId: true } });
        if (project?.homeownerId) ids.add(project.homeownerId);
      }
    }
    ids.delete(senderId);
    const recipients: Recipient[] = [];
    for (const userId of ids) {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true, remindersPaused: true } });
      if (!user || user.role === 'admin' || user.remindersPaused) continue;
      recipients.push({ userId });
    }
    return recipients;
  }

  private async contactsForRecipient(recipient: Recipient): Promise<ContactSnapshot> {
    if (recipient.invitationId) {
      const invite = await this.prisma.jobInvitation.findUnique({ where: { id: recipient.invitationId } });
      if (invite) return contactsForJobInvite(this.prisma, invite);
    }
    if (!recipient.userId) return { phone: null, email: null, userId: null, preferredChannel: null, backupPhone: null };
    const user = await this.prisma.user.findUnique({ where: { id: recipient.userId } });
    const phone = [user?.verifiedPhone, user?.phone, user?.backupNigerianPhoneVerifiedAt ? user.backupNigerianPhone : null]
      .map((value) => (isNigerianMobile(value) ? toE164(value) : null))
      .find(Boolean) || null;
    return {
      phone,
      email: realEmail(user?.email),
      userId: user?.id || null,
      preferredChannel: user?.preferredChannel || null,
      backupPhone: user?.backupNigerianPhoneVerifiedAt ? toE164(user.backupNigerianPhone) : null,
      country: user?.country || null,
    } as ContactSnapshot & { country?: string | null };
  }

  private channelPlan(contacts: ContactSnapshot, third: boolean, _combined: boolean) {
    const nigerian = Boolean(contacts.phone && isNigerianMobile(contacts.phone));
    const country = String((contacts as ContactSnapshot & { country?: string | null }).country || '').trim().toLowerCase();
    const livesAbroad = Boolean(country && country !== 'ng' && country !== 'nigeria');
    const alsoEmail = Boolean(livesAbroad && contacts.email && nigerian);
    const preferred = contacts.preferredChannel;
    if (preferred === 'email') return { primary: 'email', alsoEmail: false };
    if (!nigerian) return { primary: 'email', alsoEmail: false };
    if (preferred === 'sms' || third) return { primary: 'sms', alsoEmail };
    if (!this.channels.reminderWhatsAppReady()) return { primary: 'sms', alsoEmail };
    return { primary: 'whatsapp', alsoEmail };
  }

  private singleText(row: Stretch, link: string) {
    const action = this.items(row.pendingItems).find((item) => item.type !== 'message');
    if (action) return actionText(action.type, row.category || 'your project', link);
    return replyText(row.lastSenderName || 'Someone', link);
  }

  private templateData(rows: Stretch[], text: string, kind: string, link: string) {
    if (kind === 'combined') return { '1': String(rows.length), '2': link, count: String(rows.length), link };
    const row = rows[0];
    const action = this.items(row.pendingItems).find((item) => item.type !== 'message');
    if (action) return { '1': safeInsert(row.category, 'your project'), '2': link, category: safeInsert(row.category, 'your project'), link };
    return { '1': safeInsert(row.lastSenderName, 'Someone'), '2': link, name: safeInsert(row.lastSenderName, 'Someone'), link };
  }

  private async groupMessageHidden(conversationId: string, userId: string, occurredAt: Date) {
    if (!this.prisma.conversationGroupAbsence?.findMany) return false;
    const absences = await this.prisma.conversationGroupAbsence.findMany({
      where: { conversationId, userId, hideMessagesWhileOut: true },
    });
    const at = occurredAt.getTime();
    return absences.some((row: { removedAt: Date; readmittedAt?: Date | null }) => {
      const start = new Date(row.removedAt).getTime();
      const end = row.readmittedAt ? new Date(row.readmittedAt).getTime() : Date.now();
      return at > start && at < end;
    });
  }

  private async createLink(recipient: Recipient, conversationIds: string[]) {
    const token = randomBytes(24).toString('hex');
    const user = recipient.userId ? await this.prisma.user.findUnique({ where: { id: recipient.userId }, select: { role: true } }) : null;
    const invite = recipient.invitationId ? await this.prisma.jobInvitation.findUnique({ where: { id: recipient.invitationId } }) : null;
    const role = user?.role === 'homeowner' || invite?.role === 'homeowner' ? 'homeowner' : 'provider';
    const host = role === 'homeowner'
      ? (process.env.JOB_CHAT_PUBLIC_URL || 'https://buildmyhouse.app').replace(/\/$/, '')
      : (process.env.JOB_CHAT_PROVIDER_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
    await this.prisma.reminderLink.create({
      data: {
        tokenHash: sha256(token),
        userId: recipient.userId || null,
        invitationId: recipient.invitationId || null,
        conversationIds,
        expiresAt: new Date(Date.now() + LINK_TTL_MS),
      },
    });
    return { token, url: `${host}/r/${token}` };
  }

  private async destination(link: { conversationIds: unknown; userId: string | null }, userId: string | null) {
    const ids = this.conversationIds(link);
    const chats = [];
    for (const conversationId of ids) {
      if (!userId) continue;
      const allowed = await canUseConversation(this.prisma, conversationId, userId)
        || Boolean(await this.prisma.projectContractor.findFirst({ where: { conversationId, contractorUserId: userId } }));
      if (!allowed) continue;
      chats.push(await this.chatTarget(conversationId, userId));
    }
    if (chats.length === 1) return { needsCode: false, ...chats[0], chats };
    return { needsCode: false, chats, path: chats[0]?.path || '/' };
  }

  private async chatTarget(conversationId: string, userId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { jobChat: true, projectContractor: true },
    });
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (conversation?.jobChat) {
      return { conversationId, path: `/job-chats/${conversation.jobChat.id}`, jobChatId: conversation.jobChat.id };
    }
    if (conversation?.kind === 'group') {
      const path = user?.role === 'homeowner'
        ? `/chat?projectId=${conversation.projectId}&groupId=${conversationId}`
        : `/contractor/chat?projectId=${conversation.projectId}&groupId=${conversationId}`;
      return { conversationId, path, projectId: conversation.projectId, groupId: conversationId };
    }
    if (conversation?.kind === 'admin') {
      const path = user?.role === 'homeowner'
        ? (conversation.projectId ? `/talk-to-buildmyhouse?projectId=${conversation.projectId}` : '/talk-to-buildmyhouse')
        : `/contractor/talk-to-buildmyhouse?projectId=${conversation.projectId || ''}`;
      return { conversationId, path };
    }
    if (conversation?.projectContractor) {
      const path = user?.role === 'homeowner'
        ? `/chat?projectId=${conversation.projectId}&contractorId=${conversation.projectContractor.id}`
        : `/contractor/chat?projectId=${conversation.projectId}`;
      return { conversationId, path, projectId: conversation.projectId, contractorId: conversation.projectContractor.id };
    }
    return { conversationId, path: user?.role === 'homeowner' ? '/chat' : '/contractor/chat' };
  }

  private async issueSession(link: { id: string; conversationIds: unknown; userId: string | null }, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('This chat is not yours.');
    const token = await this.jwt.generateToken(user.id, user.email, user.role);
    const dest = await this.destination(link, userId);
    return { token, ...dest };
  }

  private async contactsForLink(link: { userId: string | null; invitationId: string | null }) {
    return this.contactsForRecipient({ userId: link.userId, invitationId: link.invitationId });
  }

  private async loadLink(token: string) {
    if (!token) return null;
    return this.prisma.reminderLink.findUnique({ where: { tokenHash: sha256(token) } });
  }

  private async requireLink(token: string) {
    const link = await this.loadLink(token);
    if (!link || link.revokedAt || link.expiresAt < new Date()) throw new NotFoundException('This link is not valid.');
    return link;
  }

  private deviceOpen(link: { deviceSecretHash: string | null; codeVerifiedAt: Date | null; codeExpiresAt: Date | null }, deviceSecret: string) {
    return Boolean(
      deviceSecret
      && link.deviceSecretHash === sha256(deviceSecret)
      && link.codeVerifiedAt
      && link.codeExpiresAt
      && link.codeExpiresAt > new Date(),
    );
  }

  private async findActive(recipient: Recipient, conversationId: string) {
    if (recipient.userId) {
      return this.prisma.chatReminder.findFirst({ where: { userId: recipient.userId, conversationId, status: 'active' } });
    }
    if (recipient.invitationId) {
      return this.prisma.chatReminder.findFirst({ where: { invitationId: recipient.invitationId, conversationId, status: 'active' } });
    }
    return null;
  }

  private async categoryFor(conversationId: string) {
    const job = await this.prisma.jobChat.findUnique({ where: { conversationId }, select: { serviceCategory: true } });
    if (job?.serviceCategory) return job.serviceCategory;
    const contractor = await this.prisma.projectContractor.findUnique({ where: { conversationId }, select: { role: true } });
    return contractor?.role || 'your project';
  }

  private async afterLive(occurredAt: Date) {
    await this.ensureLive();
    return occurredAt >= this.liveAt;
  }

  private async ensureLive() {
    if (!this.prisma.chatReminderMeta?.findUnique) return;
    const row = await this.prisma.chatReminderMeta.findUnique({ where: { id: 'live' } });
    if (row) {
      this.liveAt = row.startedAt;
      return;
    }
    const created = await this.prisma.chatReminderMeta.create({ data: { id: 'live', startedAt: new Date() } }).catch(() => null);
    this.liveAt = created?.startedAt || new Date();
  }

  private async expirePresence(now: Date) {
    const stale = await this.prisma.chatPresence.findMany({ where: { activeUntil: { lte: now, gt: new Date(0) } } }).catch(() => []);
    for (const row of stale) {
      if (row.activeUntil <= now && row.lastSeenAt < row.activeUntil) {
        await this.prisma.chatPresence.update({
          where: { id: row.id },
          data: { lastSeenAt: row.activeUntil },
        }).catch(() => undefined);
      }
    }
  }

  private async reserveReminderSms(userId: string | null, now: Date) {
    if (!userId) return true;
    const dayKey = startOfLagosDay(now).toISOString().slice(0, 10);
    const kind = `reminder_sms_${userId}`;
    const row = await this.prisma.channelUsageCounter.upsert({
      where: { kind_dayKey: { kind, dayKey } },
      create: { kind, dayKey, count: 1 },
      update: { count: { increment: 1 } },
    });
    return row.count <= SMS_CAP;
  }

  private async phoneBudgetHit(now: Date) {
    const limit = envInt('REMINDER_DAILY_PHONE_LIMIT', 0);
    const spend = envInt('REMINDER_DAILY_SPEND_NGN', 0);
    if (!limit && !spend) return false;
    const dayStart = startOfLagosDay(now);
    const count = await this.prisma.chatReminderSend.count({
      where: { createdAt: { gte: dayStart }, channel: { in: ['whatsapp', 'sms'] }, status: { in: ['sent', 'delivered', 'sending'] } },
    });
    if (limit && count >= limit) {
      this.logger.warn('reminder_daily_phone_limit');
      return true;
    }
    if (spend) {
      const sms = await this.prisma.chatReminderSend.count({ where: { createdAt: { gte: dayStart }, channel: 'sms' } });
      const wa = await this.prisma.chatReminderSend.count({ where: { createdAt: { gte: dayStart }, channel: 'whatsapp' } });
      if (sms * 8 + wa * 4 >= spend) {
        this.logger.warn('reminder_daily_spend');
        return true;
      }
    }
    return false;
  }

  private async sendEmail(to: string, text: string) {
    return this.channels.sendReminderEmail(to, 'BuildMyHouse chat update', text, `<p>${escapeHtml(text)}</p>`);
  }

  private async clearFallbacks(where: { userId?: string; conversationId?: string; reminderId?: string }) {
    if (where.reminderId) {
      await this.prisma.chatReminderSend.updateMany({ where: { reminderId: where.reminderId, fallbackDueAt: { not: null } }, data: { fallbackDueAt: null } });
      return;
    }
    if (where.userId && where.conversationId) {
      const rows = await this.prisma.chatReminder.findMany({ where: { userId: where.userId, conversationId: where.conversationId }, select: { id: true } });
      if (rows.length) {
        await this.prisma.chatReminderSend.updateMany({
          where: { reminderId: { in: rows.map((row) => row.id) }, fallbackDueAt: { not: null } },
          data: { fallbackDueAt: null },
        });
      }
    }
  }

  private items(value: unknown): ReminderItem[] {
    return Array.isArray(value) ? value as ReminderItem[] : [];
  }

  private conversationIds(link: { conversationIds: unknown }): string[] {
    return Array.isArray(link.conversationIds) ? link.conversationIds as string[] : [];
  }

  private isMorningWindow(now: Date) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }).format(now));
    return hour === 7;
  }

  private nextMorning(now: Date) {
    const start = startOfLagosDay(now);
    const today = new Date(start.getTime() + 7 * 60 * MINUTE);
    if (now < today) return today;
    return new Date(today.getTime() + 24 * 60 * MINUTE);
  }
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
