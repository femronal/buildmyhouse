import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { VerificationCodeService, CodeChannel } from '../verification-code/verification-code.service';
import { MessagingChannelsService } from '../messaging-channels/messaging-channels.service';
import { contactsForJobInvite } from '../job-chat/job-chat.contacts';
import { envInt } from '../verification-code/chat-code';
import { isNigerianMobile, maskPhone, realEmail, toE164 } from '../verification-code/phone';
import { inQuietHours, startOfLagosDay } from '../next-step/next-step.cards';
import { ChatRemindersService } from './chat-reminders.service';

const OPEN_SCREEN_MS = 30 * 60 * 1000;
const OPEN_FIRST = 'Ask them to open their chat link first. Then you can send a new code.';

type PersonKey = { invitationId?: string | null; userId?: string | null; linkId?: string | null };

@Injectable()
export class ChatAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: VerificationCodeService,
    private readonly channels: MessagingChannelsService,
    private readonly reminders: ChatRemindersService,
  ) {}

  async jobVerification(jobChatId: string) {
    const job = await this.prisma.jobChat.findUnique({
      where: { id: jobChatId },
      include: { invitations: { orderBy: { createdAt: 'asc' } } },
    });
    if (!job) throw new NotFoundException('This job chat was not found.');
    const invites = job.invitations.filter((row) => !row.revokedAt && !row.declinedAt);
    const people = [];
    for (const invite of invites) {
      people.push(await this.personFromInvite(invite));
    }
    return { people, limits: await this.limits() };
  }

  async sendJobCode(adminId: string, jobChatId: string, body: PersonKey & { channel: CodeChannel }) {
    const invite = await this.requireJobInvite(jobChatId, body);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    const screen = await this.openScreen([
      { linkKind: 'job_invitation', linkId: invite.id },
      ...(await this.signInLinks(invite.id)),
      ...(await this.reminderLinks({ invitationId: invite.id, userId: contacts.userId })),
    ]);
    if (!screen) throw new BadRequestException(OPEN_FIRST);
    const sent = await this.codes.send({
      linkKind: screen.linkKind as any,
      linkId: screen.linkId,
      deviceSecretHash: screen.deviceSecretHash,
      contacts,
      channel: body.channel,
      ip: null,
      source: 'admin',
      adminId,
    });
    await this.prisma.jobChatEvent.create({
      data: {
        jobChatId,
        type: 'admin_code_sent',
        actorId: adminId,
        payload: { invitationId: invite.id, userId: contacts.userId, channel: sent.channel },
      },
    });
    return this.safeSend(sent);
  }

  async setJobPhone(adminId: string, jobChatId: string, body: PersonKey & { phone: string; backup?: boolean }) {
    const invite = await this.requireJobInvite(jobChatId, body);
    const phone = this.requireNigerian(body.phone);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    if (body.backup) {
      if (!contacts.userId) throw new BadRequestException('This person needs an account before a backup number can be saved.');
      await this.prisma.user.update({
        where: { id: contacts.userId },
        data: { backupNigerianPhone: phone, backupNigerianPhoneVerifiedAt: null },
      });
    } else {
      await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { phone } });
      if (contacts.userId) {
        await this.prisma.user.update({
          where: { id: contacts.userId },
          data: { phone, verifiedPhone: null, phoneVerifiedAt: null },
        });
      }
    }
    await this.codes.cancelOutstanding({
      userId: contacts.userId,
      linkKind: 'job_invitation',
      linkIds: [invite.id],
    });
    await this.prisma.jobChatEvent.create({
      data: {
        jobChatId,
        type: 'admin_phone_changed',
        actorId: adminId,
        payload: { invitationId: invite.id, userId: contacts.userId, backup: Boolean(body.backup) },
      },
    });
    return this.jobVerification(jobChatId);
  }

  async accessVerification(projectId: string) {
    const links = await this.prisma.projectAccessLink.findMany({
      where: { projectId, revokedAt: null },
      include: { participantUser: true },
      orderBy: { createdAt: 'asc' },
    });
    const people = [];
    for (const link of links) {
      people.push(await this.personFromAccess(link));
    }
    return { people, limits: await this.limits() };
  }

  async sendAccessCode(adminId: string, linkId: string, channel: CodeChannel) {
    const link = await this.prisma.projectAccessLink.findUnique({
      where: { id: linkId },
      include: { participantUser: true },
    });
    if (!link || link.revokedAt) throw new NotFoundException('This link is not valid.');
    const screen = await this.openScreen([{ linkKind: 'project_access', linkId: link.id }]);
    if (!screen) throw new BadRequestException(OPEN_FIRST);
    const sent = await this.codes.send({
      linkKind: 'project_access',
      linkId: link.id,
      deviceSecretHash: screen.deviceSecretHash,
      contacts: {
        phone: isNigerianMobile(link.contactPhone) ? toE164(link.contactPhone) : null,
        email: realEmail(link.contactEmail),
        userId: link.participantUserId,
        preferredChannel: link.participantUser?.preferredChannel || null,
        backupPhone: null,
      },
      channel,
      ip: null,
      source: 'admin',
      adminId,
    });
    return this.safeSend(sent);
  }

  async setAccessPhone(adminId: string, linkId: string, phoneRaw: string) {
    const link = await this.prisma.projectAccessLink.findUnique({ where: { id: linkId } });
    if (!link || link.revokedAt) throw new NotFoundException('This link is not valid.');
    const phone = this.requireNigerian(phoneRaw);
    await this.prisma.projectAccessLink.update({
      where: { id: link.id },
      data: { contactPhone: phone, phoneVerifiedAt: null },
    });
    await this.prisma.user.update({
      where: { id: link.participantUserId },
      data: { phone, verifiedPhone: null, phoneVerifiedAt: null },
    }).catch(() => undefined);
    await this.codes.cancelOutstanding({ userId: link.participantUserId, linkKind: 'project_access', linkIds: [link.id] });
    return this.accessVerification(link.projectId);
  }

  async jobReminders(jobChatId: string) {
    const job = await this.prisma.jobChat.findUnique({ where: { id: jobChatId } });
    if (!job) throw new NotFoundException('This job chat was not found.');
    return this.reminderLog([job.conversationId], { jobChatId });
  }

  async projectReminders(projectId: string, conversationId?: string) {
    const conversations = await this.projectConversations(projectId);
    const ids = conversationId ? conversations.filter((row) => row.id === conversationId).map((row) => row.id) : conversations.map((row) => row.id);
    if (conversationId && !ids.length) throw new NotFoundException('That chat is not on this project.');
    const log = await this.reminderLog(ids, { projectId });
    const contractorIds = conversations.map((row) => row.projectContractor?.contractorUserId).filter(Boolean) as string[];
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { homeownerId: true } });
    const peopleIds = Array.from(new Set([...contractorIds, project?.homeownerId].filter(Boolean))) as string[];
    const users = peopleIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: peopleIds } }, select: { id: true, fullName: true, remindersPaused: true } })
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return {
      ...log,
      chats: conversations.map((row) => ({
        conversationId: row.id,
        kind: row.kind,
        title: row.title || (row.kind === 'group' ? 'Group chat' : row.projectContractor?.name || 'Contractor chat'),
        people: row.kind === 'group'
          ? row.groupMembers.filter((member) => !member.removedAt).map((member) => ({
            userId: member.userId,
            name: member.user.fullName,
            remindersPaused: member.user.remindersPaused,
          }))
          : [
            project?.homeownerId ? { userId: project.homeownerId, name: byId.get(project.homeownerId)?.fullName || 'Homeowner', remindersPaused: Boolean(byId.get(project.homeownerId)?.remindersPaused) } : null,
            row.projectContractor?.contractorUserId
              ? { userId: row.projectContractor.contractorUserId, name: row.projectContractor.name, remindersPaused: Boolean(byId.get(row.projectContractor.contractorUserId)?.remindersPaused) }
              : null,
          ].filter(Boolean),
      })),
    };
  }

  async pausePerson(adminId: string, userId: string, paused: boolean) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('This person was not found.');
    await this.prisma.user.update({
      where: { id: userId },
      data: paused
        ? { remindersPaused: true, remindersPausedByAdminId: adminId, remindersPausedAt: new Date() }
        : { remindersPaused: false, remindersPausedByAdminId: adminId, remindersPausedAt: new Date() },
    });
    if (paused) {
      const active = await this.prisma.chatReminder.findMany({ where: { userId, status: 'active' } });
      for (const row of active) {
        await this.reminders.cancelUser(userId, row.conversationId);
      }
      await this.prisma.chatReminder.updateMany({ where: { userId, status: 'active' }, data: { status: 'paused' } });
    }
    return { userId, remindersPaused: paused, remindersPausedAt: new Date().toISOString() };
  }

  private async personFromInvite(invite: { id: string; role: string; name: string | null; email: string | null; phone: string | null; claimedUserId: string | null; jobChatId: string }) {
    const contacts = await contactsForJobInvite(this.prisma, invite);
    const user = contacts.userId ? await this.prisma.user.findUnique({ where: { id: contacts.userId } }) : null;
    const history = await this.codeHistory([
      { linkKind: 'job_invitation', linkId: invite.id },
      ...(await this.signInLinks(invite.id)),
      ...(await this.reminderLinks({ invitationId: invite.id, userId: contacts.userId })),
    ]);
    const firstFromLink = history.some((row) => row.fromLink);
    return {
      invitationId: invite.id,
      userId: contacts.userId,
      name: user?.fullName || invite.name || (invite.role === 'homeowner' ? 'Homeowner' : 'Artisan'),
      role: invite.role,
      maskedPhone: maskPhone(contacts.phone),
      phoneStatus: this.phoneStatus(user, contacts.phone),
      phoneVerifiedAt: user?.phoneVerifiedAt || null,
      firstPhoneFromLink: firstFromLink,
      preferredChannel: user?.preferredChannel || null,
      remindersPaused: Boolean(user?.remindersPaused),
      channels: this.codes.options(contacts, false).channels,
      history,
    };
  }

  private async personFromAccess(link: { id: string; role: string; contactName: string | null; contactEmail: string; contactPhone: string | null; participantUserId: string; phoneVerifiedAt: Date | null; participantUser?: { fullName: string; preferredChannel: string | null; phoneVerifiedAt: Date | null; remindersPaused: boolean } | null }) {
    const phone = isNigerianMobile(link.contactPhone) ? toE164(link.contactPhone) : null;
    const history = await this.codeHistory([{ linkKind: 'project_access', linkId: link.id }]);
    return {
      linkId: link.id,
      userId: link.participantUserId,
      name: link.participantUser?.fullName || link.contactName || 'Participant',
      role: link.role,
      maskedPhone: maskPhone(phone),
      phoneStatus: phone ? ((link.phoneVerifiedAt || link.participantUser?.phoneVerifiedAt) ? 'Phone verified' : 'Phone not verified') : 'No phone yet',
      phoneVerifiedAt: link.phoneVerifiedAt || link.participantUser?.phoneVerifiedAt || null,
      firstPhoneFromLink: history.some((row) => row.fromLink),
      preferredChannel: link.participantUser?.preferredChannel || null,
      remindersPaused: Boolean(link.participantUser?.remindersPaused),
      channels: this.codes.options({
        phone,
        email: realEmail(link.contactEmail),
        userId: link.participantUserId,
        preferredChannel: link.participantUser?.preferredChannel || null,
        backupPhone: null,
      }, false).channels,
      history,
    };
  }

  private phoneStatus(user: { phoneVerifiedAt: Date | null } | null, phone: string | null) {
    if (!phone) return 'No phone yet';
    return user?.phoneVerifiedAt ? 'Phone verified' : 'Phone not verified';
  }

  private async codeHistory(links: Array<{ linkKind: string; linkId: string }>) {
    if (!links.length) return [];
    const challenges = await this.prisma.verificationChallenge.findMany({
      where: { OR: links.map((link) => ({ linkKind: link.linkKind, linkId: link.linkId })) },
      include: { sends: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const rows = [];
    for (const challenge of challenges) {
      for (const send of challenge.sends) {
        rows.push({
          id: send.id,
          at: send.createdAt,
          channel: send.channel,
          status: send.status,
          sentBy: send.source === 'admin' ? 'admin' : send.source === 'fallback' ? 'automatic fallback' : 'person',
          fromLink: Boolean(challenge.pendingPhone),
        });
      }
    }
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 20);
  }

  private async reminderLog(conversationIds: string[], _scope: { jobChatId?: string; projectId?: string }) {
    if (!conversationIds.length) return { items: [], limits: await this.limits() };
    const reminders = await this.prisma.chatReminder.findMany({
      where: { conversationId: { in: conversationIds } },
      orderBy: { updatedAt: 'desc' },
    });
    const reminderIds = reminders.map((row) => row.id);
    const sends = reminderIds.length
      ? await this.prisma.chatReminderSend.findMany({
        where: { OR: [{ reminderId: { in: reminderIds } }] },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
      : [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: Array.from(new Set(reminders.map((row) => row.userId).filter(Boolean))) as string[] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    const byReminder = new Map(reminders.map((row) => [row.id, row]));
    const items = sends.map((send) => {
      const reminder = send.reminderId ? byReminder.get(send.reminderId) : null;
      return {
        id: send.id,
        at: send.createdAt,
        person: reminder?.userId ? names.get(reminder.userId) || 'Person' : 'Invitee',
        userId: reminder?.userId || send.userId,
        conversationId: reminder?.conversationId || null,
        chat: reminder?.category || 'Chat',
        channel: send.channel,
        status: this.reminderStatus(send.status),
        reason: this.reminderReason(send.reason),
      };
    });
    const now = new Date();
    for (const reminder of reminders.filter((row) => row.status === 'active' && row.nextDueAt > now && inQuietHours(now))) {
      items.push({
        id: `wait-${reminder.id}`,
        at: reminder.nextDueAt,
        person: reminder.userId ? names.get(reminder.userId) || 'Person' : 'Invitee',
        userId: reminder.userId,
        conversationId: reminder.conversationId,
        chat: reminder.category || 'Chat',
        channel: 'whatsapp',
        status: 'waiting until 7 AM',
        reason: null,
      });
    }
    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return { items, limits: await this.limits() };
  }

  private reminderStatus(status: string) {
    if (status === 'delivered') return 'Delivered';
    if (status === 'failed' || status === 'unknown') return 'Failed';
    if (status === 'skipped') return 'Skipped';
    return 'Sent';
  }

  private reminderReason(reason?: string | null) {
    if (!reason) return null;
    if (reason.includes('whatsapp')) return 'WhatsApp limit';
    if (reason.includes('sms')) return 'SMS daily limit';
    if (reason.includes('pause')) return 'paused';
    return reason.replace(/_/g, ' ');
  }

  private async limits() {
    const start = startOfLagosDay();
    const codesToday = await this.prisma.verificationSend.count({
      where: { createdAt: { gte: start }, channel: { in: ['whatsapp', 'sms'] } },
    });
    const reminderSmsToday = await this.prisma.chatReminderSend.count({
      where: { createdAt: { gte: start }, channel: 'sms' },
    });
    return {
      codesToday,
      codeLimit: envInt('SMS_DAILY_PHONE_LIMIT', 300),
      reminderSmsToday,
      reminderLimit: envInt('REMINDER_DAILY_PHONE_LIMIT', 0) || 3,
      whatsappRecipients: await this.channels.whatsappRecipientCount(),
      whatsappLimit: envInt('WHATSAPP_DAILY_RECIPIENT_LIMIT', 250),
    };
  }

  private async projectConversations(projectId: string) {
    return this.prisma.conversation.findMany({
      where: { projectId, kind: { in: ['direct', 'group', 'job'] } },
      include: {
        projectContractor: true,
        groupMembers: { include: { user: { select: { fullName: true, remindersPaused: true } } } },
      },
    });
  }

  private async requireJobInvite(jobChatId: string, body: PersonKey) {
    const invites = await this.prisma.jobInvitation.findMany({
      where: { jobChatId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const invite = body.invitationId
      ? invites.find((row) => row.id === body.invitationId)
      : invites.find((row) => row.claimedUserId && row.claimedUserId === body.userId) || invites.find((row) => row.role === 'provider' && body.userId);
    if (!invite) throw new NotFoundException('This person is not in this chat.');
    return invite;
  }

  private async openScreen(links: Array<{ linkKind: string; linkId: string }>) {
    if (!links.length) return null;
    const since = new Date(Date.now() - OPEN_SCREEN_MS);
    return this.prisma.verificationChallenge.findFirst({
      where: {
        OR: links.map((link) => ({ linkKind: link.linkKind, linkId: link.linkId })),
        createdAt: { gte: since },
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async signInLinks(invitationId: string) {
    const rows = await this.prisma.jobSignInToken.findMany({ where: { invitationId }, select: { id: true } });
    return rows.map((row) => ({ linkKind: 'job_sign_in', linkId: row.id }));
  }

  private async reminderLinks(input: { invitationId?: string | null; userId?: string | null }) {
    const rows = await this.prisma.reminderLink.findMany({
      where: {
        revokedAt: null,
        OR: [
          input.invitationId ? { invitationId: input.invitationId } : undefined,
          input.userId ? { userId: input.userId } : undefined,
        ].filter(Boolean) as any,
      },
      select: { id: true },
    });
    return rows.map((row) => ({ linkKind: 'reminder', linkId: row.id }));
  }

  private requireNigerian(phone: string) {
    const e164 = toE164(phone);
    if (!e164 || !isNigerianMobile(e164)) throw new BadRequestException('Use a Nigerian number that starts with 07, 08 or 09.');
    return e164;
  }

  private safeSend(sent: { challengeId: string; channel: string; maskedPhone: string | null; maskedEmail: string | null; expiresInSeconds: number }) {
    return {
      challengeId: sent.challengeId,
      channel: sent.channel,
      maskedPhone: sent.maskedPhone,
      maskedEmail: sent.maskedEmail,
      expiresInSeconds: sent.expiresInSeconds,
    };
  }
}
