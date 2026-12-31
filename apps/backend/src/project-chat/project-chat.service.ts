import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { EmailService } from '../email/email.service';
import { OpenAIService } from '../openai/openai.service';
import { WebSocketService } from '../websocket/websocket.service';
import { ChatRemindersService } from '../chat-reminders/chat-reminders.service';
import {
  AgreementInput,
  CONTACT_BLOCKED_LINE,
  accountRoleFits,
  agreementProblems,
  blocksSplitNumbers,
  contactAction,
  detectContact,
  draftFromConversation,
  interpretAiDraft,
  normalizeAgreement,
  priceBreakdown,
  pricesAreInSource,
} from '../job-chat/job-chat.policy';
import { canUseConversation } from '../chat/conversation-access';
import { scopeFirstStageFunded, stagesForScope } from './scope-funding';
import { hydrateConversationCards } from '../chat/card-messages';
import { filterGroupMessagesForMember, groupContactsOpen, groupUnreadCount, stripGroupSender } from '../chat/group-chat';
import {
  SCOPE_LOCKED_LINE,
  SCOPE_REWRITE_LINE,
  scopeHasMoneyOrWork,
  snapshotJson,
  stageHasMoneyOrWork,
  stageIsEmpty,
} from './scope-lock';
import { JobChatService } from '../job-chat/job-chat.service';
import { VerificationCodeService, CodeChannel } from '../verification-code/verification-code.service';
import { CHAT_CODE_ENFORCED } from '../verification-code/chat-code';
import { isNigerianMobile, realEmail, toE164 } from '../verification-code/phone';

const INVITE_DAYS = 7;
export const TALK_EMPTY_STATE =
  'Ask BuildMyHouse a question, get help with your project, or ask us to mediate.';

@Injectable()
export class ProjectChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtAuthService,
    private readonly email: EmailService,
    private readonly openai: OpenAIService,
    private readonly ws: WebSocketService,
    private readonly jobs: JobChatService,
    private readonly codes?: VerificationCodeService,
    @Optional() private readonly reminders?: ChatRemindersService,
  ) {}

  async listContractorChats(userId: string, role: string, projectId: string) {
    const project = await this.loadProject(projectId);
    await this.assertProjectMember(project, userId, role);
    await this.ensurePrimary(project);
    const rows = await this.prisma.projectContractor.findMany({
      where: { projectId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    const visible = role === 'admin' || project.homeownerId === userId
      ? rows
      : rows.filter((row) => row.contractorUserId === userId);
    const chats = [];
    for (const row of visible) {
      const unreadCount = await this.prisma.message.count({
        where: { conversationId: row.conversationId, senderId: { not: userId }, read: false },
      });
      const funded = await this.scopeFunded(row);
      const job = await this.ensureJobChatForContractor(project, row, funded);
      const contractorUser = row.contractorUserId && this.prisma.user?.findUnique
        ? await this.prisma.user.findUnique({ where: { id: row.contractorUserId }, select: { pictureUrl: true } })
        : null;
      chats.push({
        id: row.id,
        role: row.role,
        name: row.name,
        pictureUrl: contractorUser?.pictureUrl || null,
        email: project.homeownerId === userId || role === 'admin' ? row.email : undefined,
        contractorUserId: row.contractorUserId,
        conversationId: row.conversationId,
        status: row.status,
        isPrimary: row.isPrimary,
        unreadCount,
        scopeWritten: Boolean(row.scopeStatus),
        scopeStatus: row.scopeStatus,
        dashboardReady: Boolean(row.scopeStatus) || (row.isPrimary && (await this.primaryHasStages(projectId))),
        contactsOpen: funded,
        jobChatId: job?.id || null,
        needsJobChat: Boolean(job && job.status !== 'project_active' && job.status !== 'closed'),
        stages: stagesForScope(project.stages || [], row.id, row.isPrimary).map((stage) => ({
          id: stage.id,
          name: (project.stages || []).find((item) => item.id === stage.id)?.name,
          status: stage.status,
          order: stage.order,
        })),
      });
    }
    return { projectId, projectName: project.name, chats, groups: await this.listGroupsForUser(userId, role, projectId) };
  }

  async listGroupsForUser(userId: string, role: string, projectId: string) {
    if (!this.prisma.conversation?.findMany) return [];
    const groups = await this.prisma.conversation.findMany({
      where: {
        kind: 'group',
        projectId,
        ...(role === 'admin' ? {} : { groupMembers: { some: { userId, removedAt: null } } }),
      },
      include: {
        groupMembers: {
          where: { removedAt: null },
          include: { user: { select: { id: true, fullName: true, role: true, pictureUrl: true } } },
        },
        messages: { where: { visibility: 'all' }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const listed = [];
    for (const group of groups) {
      listed.push(await this.groupSummary(group, userId, role));
    }
    return listed;
  }

  async groupOptions(adminId: string, role: string, projectId: string) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can create a group.');
    const project = await this.loadProject(projectId);
    const homeowner = await this.prisma.user.findUnique({
      where: { id: project.homeownerId },
      select: { id: true, fullName: true },
    });
    const contractors = await this.prisma.projectContractor.findMany({
      where: { projectId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    return {
      projectId,
      projectName: project.name,
      homeowner: { id: homeowner?.id, name: homeowner?.fullName || 'Homeowner', alwaysIncluded: true },
      contractors: contractors.map((row) => ({
        id: row.id,
        name: row.name,
        role: row.role,
        joined: Boolean(row.contractorUserId),
      })),
    };
  }

  async createGroup(adminId: string, role: string, projectId: string, input: { name?: string; contractorIds?: string[] }) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can create a group.');
    const project = await this.loadProject(projectId);
    const name = String(input.name || '').trim();
    if (!name) throw new BadRequestException('Give the group a name.');
    const contractorIds = [...new Set((input.contractorIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
    if (contractorIds.length < 2) throw new BadRequestException('Pick at least two contractors who have joined.');
    const rows = await this.prisma.projectContractor.findMany({
      where: { projectId, id: { in: contractorIds } },
    });
    if (rows.length !== contractorIds.length) throw new BadRequestException('Every contractor must already be on this project.');
    if (rows.some((row) => !row.contractorUserId)) throw new BadRequestException('Every contractor in the group must have joined.');
    const memberIds = [project.homeownerId, ...rows.map((row) => row.contractorUserId as string)];
    const conversation = await this.prisma.conversation.create({
      data: {
        kind: 'group',
        projectId,
        title: name,
        createdByAdminId: adminId,
        participants: { connect: memberIds.map((id) => ({ id })) },
        groupMembers: {
          create: memberIds.map((userId) => ({ userId })),
        },
      },
    });
    const people = await this.prisma.user.findMany({
      where: { id: { in: memberIds } },
      select: { id: true, fullName: true },
    });
    const names = memberIds.map((id) => people.find((person) => person.id === id)?.fullName || 'Member');
    const createdLine = names.length > 1
      ? `BuildMyHouse created this group with ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`
      : `BuildMyHouse created this group with ${names[0]}.`;
    const message = await this.prisma.message.create({
      data: { conversationId: conversation.id, senderId: adminId, content: createdLine, type: 'system' },
    });
    for (const userId of memberIds) {
      await this.ws.sendNotification?.(userId, {
        type: 'group_created',
        title: name,
        message: createdLine,
        data: { projectId, conversationId: conversation.id, groupId: conversation.id, messageId: message.id },
      });
    }
    return this.openGroup(adminId, role, projectId, conversation.id);
  }

  async listProjectGroups(adminId: string, role: string, projectId: string) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can list project groups.');
    await this.loadProject(projectId);
    return this.listGroupsForUser(adminId, role, projectId);
  }

  async openGroup(userId: string, role: string, projectId: string, groupId: string) {
    const group = await this.prisma.conversation.findUnique({
      where: { id: groupId },
      include: {
        groupMembers: {
          include: { user: { select: { id: true, fullName: true, role: true, pictureUrl: true } } },
        },
      },
    });
    if (!group || group.kind !== 'group' || group.projectId !== projectId) {
      throw new NotFoundException('This group is not on the project.');
    }
    const membership = (group.groupMembers || []).find((row) => row.userId === userId);
    const member = Boolean(membership && !membership.removedAt);
    if (!member && role !== 'admin') {
      if (membership?.removedAt) {
        return {
          id: group.id,
          conversationId: group.id,
          kind: 'group',
          name: group.title || 'Group',
          projectId,
          removed: true,
          closed: Boolean(group.closedAt),
          members: [],
          messages: [],
        };
      }
      throw new ForbiddenException('You are not in this group.');
    }
    const contactsOpen = await groupContactsOpen(this.prisma, group);
    const rawMessages = await this.prisma.message.findMany({
      where: { conversationId: group.id, visibility: 'all' },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const messages = await filterGroupMessagesForMember(this.prisma, group.id, userId, role, rawMessages);
    const hideEmail = role !== 'admin' && !contactsOpen;
    const contractors = await this.prisma.projectContractor.findMany({ where: { projectId } });
    const activeMembers = (group.groupMembers || []).filter((row) => !row.removedAt);
    const removedMembers = (group.groupMembers || []).filter((row) => row.removedAt);
    const present = (row: any) => ({
      id: row.userId,
      name: row.user.fullName,
      role: row.userId === contractors.find((item) => item.contractorUserId === row.userId)?.contractorUserId
        ? (contractors.find((item) => item.contractorUserId === row.userId)?.role || 'Contractor')
        : (row.user.role === 'homeowner' ? 'Homeowner' : 'Contractor'),
      pictureUrl: row.user.pictureUrl,
      homeowner: row.user.role === 'homeowner',
      removedAt: row.removedAt,
    });
    const absences = this.prisma.conversationGroupAbsence?.findMany
      ? await this.prisma.conversationGroupAbsence.findMany({
          where: { conversationId: group.id },
          orderBy: { removedAt: 'asc' },
        })
      : [];
    const names = Object.fromEntries((group.groupMembers || []).map((row) => [row.userId, row.user.fullName]));
    const history = [
      { text: `Group created with ${(group.groupMembers || []).map((row) => row.user.fullName).join(', ')}.`, at: group.createdAt, by: 'Admin' },
      ...absences.flatMap((row: any) => {
        const name = names[row.userId] || 'A contractor';
        const lines = [{ text: `${name} removed from the group.`, at: row.removedAt, by: 'Admin' }];
        if (row.readmittedAt) lines.push({ text: `${name} readmitted to the group.`, at: row.readmittedAt, by: 'Admin' });
        return lines;
      }),
      ...(group.closedAt ? [{ text: 'This group was closed.', at: group.closedAt, by: 'Admin' }] : []),
    ];
    return {
      ...(await this.groupSummary({ ...group, groupMembers: activeMembers }, userId, role)),
      contactsOpen,
      closed: Boolean(group.closedAt),
      readOnly: Boolean(group.closedAt) || (role === 'admin' && !member),
      members: activeMembers.map(present),
      removedMembers: role === 'admin' ? removedMembers.map(present) : [],
      history: role === 'admin' ? history : [],
      messages: messages.map((message) => stripGroupSender(message, hideEmail)),
    };
  }

  async removeFromGroup(adminId: string, role: string, projectId: string, groupId: string, userId: string, reason?: string) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can remove someone from a group.');
    const group = await this.requireGroup(projectId, groupId);
    if (group.closedAt) throw new BadRequestException('This group is closed.');
    const project = await this.loadProject(projectId);
    if (userId === project.homeownerId) throw new BadRequestException('The homeowner always stays in the group.');
    const membership = await this.prisma.conversationGroupMember.findUnique({
      where: { conversationId_userId: { conversationId: groupId, userId } },
    });
    if (!membership || membership.removedAt) throw new BadRequestException('This person is not in the group.');
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const removedAt = new Date();
    await this.prisma.conversationGroupMember.updateMany({
      where: { conversationId: groupId, userId },
      data: { removedAt },
    });
    if (this.prisma.conversationGroupAbsence?.create) {
      await this.prisma.conversationGroupAbsence.create({
        data: { conversationId: groupId, userId, removedAt, hideMessagesWhileOut: false },
      });
    }
    const line = `${person?.fullName || 'A contractor'} was removed by BuildMyHouse.`;
    await this.system(groupId, adminId, line, { kind: 'group_removed', userId, reason: reason || null });
    void this.reminders?.cancelUser(userId, groupId);
    return this.openGroup(adminId, role, projectId, groupId);
  }

  async readmitToGroup(
    adminId: string,
    role: string,
    projectId: string,
    groupId: string,
    userId: string,
    hideMessagesWhileOut: boolean,
  ) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can readmit someone to a group.');
    const group = await this.requireGroup(projectId, groupId);
    if (group.closedAt) throw new BadRequestException('This group is closed.');
    const membership = await this.prisma.conversationGroupMember.findUnique({
      where: { conversationId_userId: { conversationId: groupId, userId } },
    });
    if (!membership?.removedAt) throw new BadRequestException('This person is already in the group.');
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const readmittedAt = new Date();
    await this.prisma.conversationGroupMember.updateMany({
      where: { conversationId: groupId, userId },
      data: { removedAt: null },
    });
    if (this.prisma.conversationGroupAbsence?.findFirst) {
      const absence = await this.prisma.conversationGroupAbsence.findFirst({
        where: { conversationId: groupId, userId, readmittedAt: null },
        orderBy: { removedAt: 'desc' },
      });
      if (absence) {
        await this.prisma.conversationGroupAbsence.update({
          where: { id: absence.id },
          data: { readmittedAt, hideMessagesWhileOut: Boolean(hideMessagesWhileOut) },
        });
      }
    }
    await this.system(groupId, adminId, `${person?.fullName || 'A contractor'} rejoined the group.`, { kind: 'group_readmitted', userId });
    return this.openGroup(adminId, role, projectId, groupId);
  }

  async closeGroup(adminId: string, role: string, projectId: string, groupId: string) {
    if (role !== 'admin') throw new ForbiddenException('Only BuildMyHouse can close a group.');
    const group = await this.requireGroup(projectId, groupId);
    if (group.closedAt) return this.openGroup(adminId, role, projectId, groupId);
    await this.prisma.conversation.update({ where: { id: groupId }, data: { closedAt: new Date() } });
    await this.system(groupId, adminId, 'BuildMyHouse closed this group.', { kind: 'group_closed' });
    return this.openGroup(adminId, role, projectId, groupId);
  }

  private async requireGroup(projectId: string, groupId: string) {
    const group = await this.prisma.conversation.findUnique({ where: { id: groupId } });
    if (!group || group.kind !== 'group' || group.projectId !== projectId) {
      throw new NotFoundException('This group is not on the project.');
    }
    return group;
  }

  private async groupSummary(group: any, userId: string, role: string) {
    const contractors = group.projectId
      ? await this.prisma.projectContractor.findMany({ where: { projectId: group.projectId } })
      : [];
    const members = (group.groupMembers || []).map((row: any) => {
      const contractor = contractors.find((item) => item.contractorUserId === row.userId);
      return {
        id: row.userId,
        name: row.user?.fullName || contractor?.name || 'Member',
        role: contractor ? contractor.role : 'Homeowner',
      };
    });
    return {
      id: group.id,
      conversationId: group.id,
      kind: 'group',
      name: group.title || 'Group',
      role: 'Group',
      projectId: group.projectId,
      memberCount: members.length,
      members,
      unreadCount: role === 'admin' ? 0 : await groupUnreadCount(this.prisma, group.id, userId),
      lastMessage: group.messages?.[0]?.content || '',
      contactsOpen: await groupContactsOpen(this.prisma, group),
    };
  }

  async openContractorChat(userId: string, role: string, projectId: string, contractorId?: string) {
    const listed = await this.listContractorChats(userId, role, projectId);
    const selected = contractorId
      ? listed.chats.find((chat) => chat.id === contractorId || chat.contractorUserId === contractorId)
      : listed.chats[0];
    if (!selected) throw new NotFoundException('This contractor chat is not on the project.');
    const row = await this.prisma.projectContractor.findUnique({ where: { id: selected.id } });
    if (!row) throw new NotFoundException('This contractor chat is not on the project.');
    await this.assertChatMember(row, userId, role);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: row.conversationId, visibility: 'all' },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const withScope = await this.ensureScopeCard(row, messages);
    return {
      ...selected,
      projectName: listed.projectName,
      scope: this.scopeView(row, role === 'general_contractor' || role === 'subcontractor'),
      messages: await hydrateConversationCards(this.prisma, withScope, { userId, role }),
    };
  }

  async sendContractorMessage(userId: string, role: string, conversationId: string, content: string, type: 'text' | 'image' | 'file' = 'text') {
    const row = await this.prisma.projectContractor.findUnique({ where: { conversationId } });
    if (!row) throw new NotFoundException('Conversation not found');
    await this.assertChatMember(row, userId, role);
    if (type === 'text') {
      const blocked = await this.contactBlock(row, userId, content);
      if (blocked) return blocked;
    }
    const message = await this.prisma.message.create({
      data: { conversationId, senderId: userId, content, type },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
    });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    this.ws.emitNewMessage(conversationId, message);
    void this.reminders?.noteMessage({ conversationId, senderId: userId, messageId: message.id, type: message.type, visibility: 'all' });
    return message;
  }

  async saveScope(userId: string, role: string, contractorId: string, input: AgreementInput) {
    const row = await this.requireContractorRow(contractorId);
    if (role === 'admin') throw new ForbiddenException('The contractor writes the scope in their chat.');
    if (row.contractorUserId !== userId) throw new ForbiddenException('Only this contractor can write the scope.');
    await this.assertJobChatFinished(row);
    const rewritingAgreed = row.scopeStatus === 'accepted' || Boolean(row.agreedScopeSnapshot);
    if (rewritingAgreed && (await scopeHasMoneyOrWork(this.prisma, row))) {
      throw new BadRequestException(SCOPE_LOCKED_LINE);
    }
    const normalized = normalizeAgreement(input);
    const problems = agreementProblems(normalized);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    const updated = await this.prisma.projectContractor.update({
      where: { id: row.id },
      data: {
        scopeTitle: normalized.title,
        scopeBody: normalized.scope,
        scopeExclusions: normalized.exclusions || null,
        scopeMaterialsBy: normalized.materialsBy || null,
        scopeStages: normalized.stages,
        scopeStatus: 'proposed',
        scopeVersion: row.scopeVersion + 1,
        contractorAmount: normalized.contractorAmount,
        homeownerApprovedAt: null,
        contractorApprovedAt: new Date(),
        status: 'scoped',
        ...(row.scopeStatus === 'accepted' ? { agreedScopeSnapshot: snapshotJson(row) } : {}),
      },
    });
    await this.system(
      row.conversationId,
      userId,
      rewritingAgreed ? SCOPE_REWRITE_LINE : 'The contractor sent a scope for this work.',
      { kind: rewritingAgreed ? 'scope_rewritten' : 'scope_proposed', version: updated.scopeVersion },
    );
    await this.postScopeCard(updated, userId);
    if (this.reminders) {
      const project = await this.loadProject(row.projectId);
      void this.reminders.noteAction({
        conversationId: row.conversationId,
        recipient: { userId: project.homeownerId },
        item: { type: 'quote', id: updated.id, version: updated.scopeVersion },
        category: row.role,
      });
    }
    return this.scopeView(updated, true);
  }

  async generateScope(userId: string, role: string, contractorId: string) {
    const row = await this.requireContractorRow(contractorId);
    if (role === 'admin') throw new ForbiddenException('The contractor writes the scope in their chat.');
    if (row.contractorUserId !== userId) throw new ForbiddenException('Only this contractor can write the scope.');
    await this.assertJobChatFinished(row);
    const project = await this.loadProject(row.projectId);
    const transcript = await this.transcript(row.conversationId);
    let draft: { agreement?: AgreementInput; questions?: string[] } | null = null;
    try {
      const generated = await this.openai.draftJobAgreementFromChat({
        title: project.name,
        city: project.city || '',
        state: project.state || '',
        serviceCategory: row.role,
        transcript,
      });
      if (generated) draft = interpretAiDraft(generated.draft, transcript, 'undecided');
    } catch {
      draft = null;
    }
    if (!draft) {
      draft = draftFromConversation({ title: project.name, homeownerText: transcript, inspectionChoice: 'skipped' });
      if (draft.agreement && !pricesAreInSource(draft.agreement.contractorAmount, transcript)) {
        draft = { questions: ['What price, in naira, did you both agree?'] };
      }
    }
    if (draft.questions || !draft.agreement) {
      return { questions: draft.questions || ['What price, in naira, did you both agree?'] };
    }
    return this.saveScope(userId, role, contractorId, draft.agreement);
  }

  async suggestScope(userId: string, role: string, contractorId: string, input: { transcript?: string; audioBase64?: string; mimeType?: string }) {
    const row = await this.requireContractorRow(contractorId);
    if (row.contractorUserId !== userId) throw new ForbiddenException('Only this contractor can write the scope.');
    await this.assertJobChatFinished(row);
    const project = await this.loadProject(row.projectId);
    let voice = '';
    if (input.audioBase64) {
      const audio = Buffer.from(input.audioBase64, 'base64');
      if (audio.length > 8 * 1024 * 1024) throw new BadRequestException('That voice note is too long.');
      voice = (await this.openai.transcribeJobAudio(audio, input.mimeType || 'audio/webm')) || '';
    }
    const transcript = [await this.transcript(row.conversationId), input.transcript || '', voice].filter(Boolean).join('\n');
    const suggested = await this.openai.suggestJobQuote({
      title: project.name,
      area: [project.city, project.state].filter(Boolean).join(', '),
      transcript,
    });
    if (!suggested) {
      const fallback = draftFromConversation({ title: project.name, homeownerText: transcript, inspectionChoice: 'skipped' });
      if (!fallback.agreement) return { questions: fallback.questions || ['What price, in naira, did you both agree?'], voiceTranscript: voice };
      return { ...fallback.agreement, voiceTranscript: voice };
    }
    return { ...suggested, voiceTranscript: voice, voiceMissing: Boolean(input.audioBase64) && !voice };
  }

  async approveScope(userId: string, contractorId: string) {
    const row = await this.requireContractorRow(contractorId);
    const project = await this.loadProject(row.projectId);
    if (project.homeownerId !== userId && row.contractorUserId !== userId) {
      throw new ForbiddenException('You cannot approve this scope.');
    }
    if (!row.scopeStatus || row.scopeStatus === 'accepted') {
      if (row.scopeStatus === 'accepted') return this.scopeView(row, row.contractorUserId === userId);
      throw new BadRequestException('There is no scope to approve yet.');
    }
    const data = project.homeownerId === userId
      ? { homeownerApprovedAt: new Date() }
      : { contractorApprovedAt: new Date() };
    const updated = await this.prisma.projectContractor.update({ where: { id: row.id }, data });
    const both = Boolean(updated.homeownerApprovedAt && updated.contractorApprovedAt);
    if (both) {
      await this.prisma.projectContractor.update({
        where: { id: row.id },
        data: { scopeStatus: 'accepted', agreedScopeSnapshot: snapshotJson(updated) },
      });
      await this.writeScopeStages(updated);
      await this.system(row.conversationId, userId, 'Both people approved this scope. The dashboard is ready.', { kind: 'scope_accepted' });
      void this.reminders?.cancelItem(row.conversationId, 'quote', row.id);
      void this.reminders?.noteAction({
        conversationId: row.conversationId,
        recipient: { userId: project.homeownerId },
        item: { type: 'fund', id: row.id },
        category: row.role,
      });
    }
    const fresh = await this.requireContractorRow(contractorId);
    return this.scopeView(fresh, row.contractorUserId === userId);
  }

  async requestScopeChanges(userId: string, contractorId: string) {
    const row = await this.requireContractorRow(contractorId);
    const project = await this.loadProject(row.projectId);
    if (project.homeownerId !== userId) throw new ForbiddenException('Only the homeowner can ask for changes.');
    if (!row.scopeStatus || row.scopeStatus === 'accepted') {
      throw new BadRequestException('This scope is no longer open.');
    }
    const updated = await this.prisma.projectContractor.update({
      where: { id: row.id },
      data: { scopeStatus: 'changes_requested', homeownerApprovedAt: null, contractorApprovedAt: null },
    });
    await this.system(row.conversationId, userId, 'The homeowner asked for changes to the scope.', { kind: 'scope_changes' });
    return this.scopeView(updated, false);
  }

  async scopeDashboard(userId: string, role: string, projectId: string, contractorId: string) {
    const row = await this.requireContractorRow(contractorId);
    if (row.projectId !== projectId) throw new NotFoundException('This scope is not on the project.');
    await this.assertChatMember(row, userId, role);
    const project = await this.loadProject(projectId);
    const stages = stagesForScope(project.stages || [], row.id, row.isPrimary);
    if (!row.scopeStatus && !(row.isPrimary && stages.length)) {
      throw new BadRequestException('The dashboard opens after the scope is written.');
    }
    const money = stages.reduce((sum, stage) => sum + (Number(stage.estimatedCost) || 0), 0);
    const deposits = stages.reduce((sum, stage) => sum + (Number(stage.depositDue ?? stage.estimatedCost) || 0), 0);
    return {
      projectId,
      contractorId: row.id,
      name: row.name,
      role: row.role,
      stages,
      contractorAmount: row.contractorAmount ?? money,
      totalPayable: deposits,
      funded: await this.scopeFunded(row),
      agreedVersion: Boolean(row.agreedScopeSnapshot) && row.scopeStatus !== 'accepted',
    };
  }

  async addContractor(adminId: string, role: string, projectId: string, input: { role: string; name: string; email: string }) {
    if (role !== 'admin') throw new ForbiddenException('Only admin can add a contractor.');
    const project = await this.loadProject(projectId);
    await this.ensurePrimary(project);
    const name = String(input.name || '').trim();
    const email = String(input.email || '').trim().toLowerCase();
    const contractorRole = String(input.role || '').trim();
    if (!name || !email.includes('@') || !contractorRole) {
      throw new BadRequestException('Enter the role, name, and email.');
    }
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser && !accountRoleFits('provider', existingUser.role)) {
      throw new BadRequestException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    const already = await this.prisma.projectContractor.findFirst({
      where: {
        projectId,
        OR: [
          { email },
          ...(existingUser ? [{ contractorUserId: existingUser.id }] : []),
        ],
      },
    });
    if (already) throw new BadRequestException('This contractor is already on the project.');
    const conversation = await this.prisma.conversation.create({
      data: {
        kind: 'direct',
        projectId,
        participants: {
          connect: [
            { id: project.homeownerId },
            ...(existingUser ? [{ id: existingUser.id }] : []),
          ],
        },
      },
    });
    const issued = this.issueToken();
    const row = await this.prisma.projectContractor.create({
      data: {
        projectId,
        contractorUserId: existingUser?.id || null,
        role: contractorRole,
        name,
        email,
        conversationId: conversation.id,
        status: existingUser ? 'joined' : 'invited',
        inviteTokenHash: issued.hash,
        inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
      },
    });
    if (existingUser) {
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { participants: { connect: { id: existingUser.id } } },
      });
    }
    const homeowner = await this.prisma.user.findUnique({
      where: { id: project.homeownerId },
      select: { fullName: true, email: true },
    });
    const job = await this.jobs.createForProjectContractor(adminId, {
      projectId,
      projectContractorId: row.id,
      title: `${project.name} · ${contractorRole}`,
      serviceCategory: contractorRole,
      city: project.city || 'Lagos',
      state: project.state || '',
      homeownerUserId: project.homeownerId,
      homeownerName: homeowner?.fullName || 'Homeowner',
      homeownerEmail: homeowner?.email || null,
      providerName: name,
      providerEmail: email,
      providerUserId: existingUser?.id || null,
      alreadyJoined: false,
    });
    if (!job.providerLink) {
      const link = `${this.providerUrl()}/p/${issued.token}`;
      await this.mail(
        email,
        `BuildMyHouse added you to ${project.name}`,
        `Hello ${name}, BuildMyHouse added you to ${project.name} as ${contractorRole}. Open this link and enter the code we send you: ${link}`,
      );
    }
    const thread = await this.ensureAdminThread(projectId, project.homeownerId);
    await this.prisma.message.create({
      data: {
        conversationId: thread.conversationId,
        senderId: adminId,
        content: `${name} was added as ${contractorRole}. The job chat is open for the inspection and quote.`,
        type: 'system',
      },
    });
    return { id: row.id, conversationId: conversation.id, inviteSent: true, jobChatId: job.id, providerLink: job.providerLink };
  }

  async previewInvite(token: string) {
    const row = await this.invite(token);
    const project = await this.loadProject(row.projectId);
    return {
      name: row.name,
      role: row.role,
      projectName: project.name,
      city: project.city,
      expired: false,
    };
  }

  async requestInviteCode(_token: string, _emailRaw: string, _name?: string) {
    throw new BadRequestException('This chat now opens from a sign-in email. Ask for a new Open my chat link.');
  }

  async verifyInviteCode(_token: string, _emailRaw: string, _code: string) {
    throw new BadRequestException('This chat now opens from a sign-in email. Ask for a new Open my chat link.');
  }

  async requestInviteSignIn(token: string) {
    const row = await this.invite(token);
    const email = row.email.trim().toLowerCase();
    const recent = await this.prisma.projectSignInToken.count({
      where: { projectContractorId: row.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (recent >= 3) throw new BadRequestException('Too many sign-in emails. Wait 10 minutes and try again.');
    const signToken = randomBytes(32).toString('hex');
    await this.prisma.projectSignInToken.create({
      data: {
        projectContractorId: row.id,
        email,
        tokenHash: sha256(signToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    const base = (process.env.JOB_CHAT_PROVIDER_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
    const link = `${base}/s/${signToken}`;
    const sent = await this.email.send({
      to: email,
      subject: 'Open my chat',
      text: `Open this link and enter the code we send you:\n\n${link}\n\nThis link works once and lasts 30 minutes.`,
      html: `<p><a href="${link}" style="display:inline-block;background:#C6F432;color:#0A1628;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:15px;font-weight:700;">Open my chat</a></p><p>${link}</p><p>Open this link and enter the code we send you. This link works once and lasts 30 minutes.</p>`,
    }).catch(() => false);
    if (!sent) throw new BadRequestException('The sign-in email was not sent. Try again.');
    return { ok: true };
  }

  async resendInviteSignIn(signToken: string) {
    const hash = sha256(signToken);
    const stored = await this.prisma.projectSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!stored) throw new ForbiddenException('This sign-in link is no longer valid');
    const row = await this.prisma.projectContractor.findUnique({ where: { id: stored.projectContractorId } });
    if (!row) throw new NotFoundException('This link is not valid.');
    const recent = await this.prisma.projectSignInToken.count({
      where: { projectContractorId: row.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (recent >= 3) throw new BadRequestException('Too many sign-in emails. Wait 10 minutes and try again.');
    const next = randomBytes(32).toString('hex');
    await this.prisma.projectSignInToken.create({
      data: {
        projectContractorId: row.id,
        email: stored.email,
        tokenHash: sha256(next),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    const base = (process.env.JOB_CHAT_PROVIDER_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
    const link = `${base}/s/${next}`;
    const sent = await this.email.send({
      to: stored.email,
      subject: 'Open my chat',
      text: `Open this link and enter the code we send you:\n\n${link}\n\nThis link works once and lasts 30 minutes.`,
      html: `<p><a href="${link}" style="display:inline-block;background:#C6F432;color:#0A1628;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:15px;font-weight:700;">Open my chat</a></p><p>${link}</p><p>Open this link and enter the code we send you. This link works once and lasts 30 minutes.</p>`,
    }).catch(() => false);
    if (!sent) throw new BadRequestException('The sign-in email was not sent. Try again.');
    return { ok: true };
  }

  async inviteVerificationOptions(token: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    const row = await this.invite(token);
    return { ...this.codes.options(await this.contactsForContractor(row), false), name: row.name };
  }

  async sendInviteVerification(token: string, deviceSecret: string, channel: CodeChannel, ip: string | null, newPhone?: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const row = await this.invite(token);
    return this.codes.send({
      linkKind: 'project_invite',
      linkId: row.id,
      deviceSecretHash: sha256(deviceSecret),
      contacts: await this.contactsForContractor(row),
      channel,
      ip,
      newPhone,
    });
  }

  async inviteVerificationStatus(token: string, deviceSecret: string, challengeId: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    await this.invite(token);
    return this.codes.status(challengeId, sha256(deviceSecret));
  }

  async verifyInviteAndEnter(token: string, deviceSecret: string, challengeId: string, code: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    const row = await this.invite(token);
    await this.codes.verify({
      challengeId,
      deviceSecretHash: sha256(deviceSecret),
      code,
      linkKind: 'project_invite',
      linkId: row.id,
    });
    const fresh = await this.prisma.projectContractor.findUnique({ where: { id: row.id } });
    if (!fresh) throw new NotFoundException('This link is not valid.');
    return this.finishContractorJoin(fresh, deviceSecret);
  }

  async inviteSignInVerificationOptions(signToken: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    const stored = await this.loadInviteSignIn(signToken);
    const row = await this.prisma.projectContractor.findUnique({ where: { id: stored.projectContractorId } });
    if (!row) throw new NotFoundException('This link is not valid.');
    return { ...this.codes.options(await this.contactsForContractor(row), false), name: row.name };
  }

  async sendInviteSignInVerification(signToken: string, deviceSecret: string, channel: CodeChannel, ip: string | null, newPhone?: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const stored = await this.loadInviteSignIn(signToken);
    const row = await this.prisma.projectContractor.findUnique({ where: { id: stored.projectContractorId } });
    if (!row) throw new NotFoundException('This link is not valid.');
    return this.codes.send({
      linkKind: 'project_invite',
      linkId: row.id,
      deviceSecretHash: sha256(deviceSecret),
      contacts: await this.contactsForContractor(row),
      channel,
      ip,
      newPhone,
    });
  }

  async inviteSignInVerificationStatus(signToken: string, deviceSecret: string, challengeId: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    await this.loadInviteSignIn(signToken);
    return this.codes.status(challengeId, sha256(deviceSecret));
  }

  async verifyInviteSignInAndEnter(signToken: string, deviceSecret: string, challengeId: string, code: string) {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
    const stored = await this.loadInviteSignIn(signToken);
    const row = await this.prisma.projectContractor.findUnique({ where: { id: stored.projectContractorId } });
    if (!row) throw new NotFoundException('This link is not valid.');
    await this.codes.verify({
      challengeId,
      deviceSecretHash: sha256(deviceSecret),
      code,
      linkKind: 'project_invite',
      linkId: row.id,
    });
    return this.consumeInviteSignIn(signToken, deviceSecret, true);
  }

  async reopenInvite(token: string, deviceSecret: string) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const row = await this.invite(token);
    const project = await this.loadProject(row.projectId);
    const job = await this.ensureJobChatForContractor(project, row, false);
    if (!job?.id) throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    const device = await this.prisma.jobInviteDevice.findFirst({
      where: { jobChatId: job.id, secretHash: sha256(deviceSecret), revokedAt: null },
    });
    if (!device || (CHAT_CODE_ENFORCED && !(device.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date()))) {
      throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    }
    const user = await this.prisma.user.findUnique({ where: { id: device.userId } });
    if (!user) throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, device.sessionId);
    return { token: accessToken, projectId: row.projectId, contractorId: row.id, conversationId: row.conversationId, jobChatId: job.id };
  }

  private async loadInviteSignIn(signToken: string) {
    const hash = sha256(signToken);
    const stored = await this.prisma.projectSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!stored || stored.consumedAt || stored.expiresAt < new Date()) {
      throw new ForbiddenException('This sign-in link is no longer valid');
    }
    return stored;
  }

  async consumeInviteSignIn(signToken: string, deviceSecret?: string, codePassed = false) {
    if (CHAT_CODE_ENFORCED && !codePassed) {
      await this.loadInviteSignIn(signToken);
      return { needsVerification: true, signIn: true };
    }
    if (CHAT_CODE_ENFORCED && (!deviceSecret || deviceSecret.length < 32)) {
      throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    }
    const hash = sha256(signToken);
    const stored = await this.prisma.projectSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!stored || stored.consumedAt || stored.expiresAt < new Date()) {
      throw new ForbiddenException('This sign-in link is no longer valid');
    }
    const taken = await this.prisma.projectSignInToken.updateMany({
      where: { id: stored.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (taken.count !== 1) throw new ForbiddenException('This sign-in link is no longer valid');
    await this.prisma.projectSignInToken.updateMany({
      where: { projectContractorId: stored.projectContractorId, consumedAt: null, id: { not: stored.id } },
      data: { consumedAt: new Date() },
    });
    const row = await this.prisma.projectContractor.findUnique({ where: { id: stored.projectContractorId } });
    if (!row) throw new NotFoundException('This link is not valid.');
    const email = stored.email;
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== 'admin' && !accountRoleFits('provider', existing.role)) {
      throw new ForbiddenException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    const user = existing || await this.createContractorUser(row.name, email, row.role);
    await this.prisma.projectContractor.update({
      where: { id: row.id },
      data: { contractorUserId: user.id, status: 'joined', inviteConsumedAt: new Date() },
    });
    await this.prisma.conversation.update({
      where: { id: row.conversationId },
      data: { participants: { connect: { id: user.id } } },
    });
    const project = await this.loadProject(row.projectId);
    const job = await this.ensureJobChatForContractor(project, { ...row, contractorUserId: user.id, status: 'joined' }, false);
    if (job?.id) await this.jobs.attachJoinedProvider(job.id, user.id);
    if (job?.id && deviceSecret) await this.jobs.bindVerifiedInviteDevice(job.id, user.id, deviceSecret);
    const device = job?.id && deviceSecret
      ? await this.prisma.jobInviteDevice.findFirst({ where: { jobChatId: job.id, secretHash: sha256(deviceSecret), revokedAt: null } })
      : null;
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, device?.sessionId);
    return {
      token: accessToken,
      projectId: row.projectId,
      contractorId: row.id,
      conversationId: row.conversationId,
      jobChatId: job?.id || null,
    };
  }

  async openAdminThread(userId: string, role: string, projectId: string, personId?: string) {
    const project = await this.loadProject(projectId);
    const targetId = role === 'admin' ? (personId || project.homeownerId) : userId;
    if (role !== 'admin') {
      await this.assertProjectMember(project, userId, role);
      if (targetId !== userId) throw new ForbiddenException('You can only open your own Talk to BuildMyHouse thread.');
    }
    const thread = await this.ensureAdminThread(projectId, targetId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: thread.conversationId, ...(role === 'admin' ? {} : { visibility: 'all' }) },
      include: { sender: { select: { id: true, fullName: true, email: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const person = await this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, fullName: true, role: true } });
    return {
      id: thread.id,
      projectId,
      projectName: project.name,
      conversationId: thread.conversationId,
      person,
      emptyState: TALK_EMPTY_STATE,
      messages,
    };
  }

  async sendAdminThreadMessage(userId: string, role: string, projectId: string, content: string, personId?: string, type: 'text' | 'image' | 'file' = 'text') {
    const opened = await this.openAdminThread(userId, role, projectId, personId);
    const text = String(content || '').trim();
    if (!text) throw new BadRequestException('Write a message.');
    const message = await this.prisma.message.create({
      data: { conversationId: opened.conversationId, senderId: userId, content: text, type },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
    });
    await this.prisma.conversation.update({ where: { id: opened.conversationId }, data: { updatedAt: new Date() } });
    await this.prisma.projectAdminThread.update({ where: { id: opened.id }, data: { updatedAt: new Date() } });
    this.ws.emitNewMessage(opened.conversationId, message);
    if (role !== 'admin') await this.notifyTalkAdmins(userId, opened.projectName, text);
    void this.reminders?.noteMessage({ conversationId: opened.conversationId, senderId: userId, messageId: message.id, type: message.type, visibility: 'all' });
    return message;
  }

  async openGeneralTalk(userId: string, role: string, personId?: string) {
    const targetId = role === 'admin' ? String(personId || '') : userId;
    if (!targetId) throw new BadRequestException('Choose a homeowner.');
    if (role !== 'admin' && role !== 'homeowner') throw new ForbiddenException('Only the homeowner can open this Talk thread.');
    if (role !== 'admin' && targetId !== userId) throw new ForbiddenException('You can only open your own Talk to BuildMyHouse thread.');
    const person = await this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, fullName: true, role: true } });
    if (!person || person.role !== 'homeowner') throw new NotFoundException('This Talk thread is not available.');
    const thread = await this.ensureGeneralThread(targetId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: thread.conversationId, ...(role === 'admin' ? {} : { visibility: 'all' }) },
      include: { sender: { select: { id: true, fullName: true, email: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      id: thread.id,
      projectId: null,
      projectName: 'General',
      conversationId: thread.conversationId,
      person,
      emptyState: TALK_EMPTY_STATE,
      messages,
      general: true,
    };
  }

  async sendGeneralTalk(userId: string, role: string, content: string, personId?: string, type: 'text' | 'image' | 'file' | 'video' = 'text') {
    const opened = await this.openGeneralTalk(userId, role, personId);
    const text = String(content || '').trim();
    if (!text) throw new BadRequestException('Write a message.');
    const message = await this.prisma.message.create({
      data: { conversationId: opened.conversationId, senderId: userId, content: text, type, visibility: 'all' },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
    });
    await this.prisma.conversation.update({ where: { id: opened.conversationId }, data: { updatedAt: new Date() } });
    await this.prisma.generalAdminThread.update({ where: { id: opened.id }, data: { updatedAt: new Date() } });
    this.ws.emitNewMessage(opened.conversationId, message);
    if (role !== 'admin') await this.notifyTalkAdmins(userId, 'General', text);
    void this.reminders?.noteMessage({ conversationId: opened.conversationId, senderId: userId, messageId: message.id, type: message.type, visibility: 'all' });
    return message;
  }

  async markTalkRead(userId: string, conversationId: string) {
    await this.prisma.message.updateMany({
      where: { conversationId, senderId: { not: userId }, read: false, visibility: 'all' },
      data: { read: true },
    });
    return { success: true };
  }

  async markGeneralTalkRead(userId: string, role: string, personId?: string) {
    const opened = await this.openGeneralTalk(userId, role, personId);
    return this.markTalkRead(userId, opened.conversationId);
  }

  async markProjectTalkRead(userId: string, role: string, projectId: string, personId?: string) {
    const opened = await this.openAdminThread(userId, role, projectId, personId);
    return this.markTalkRead(userId, opened.conversationId);
  }

  async requestAddContractor(userId: string, projectId: string, note?: string) {
    const project = await this.loadProject(projectId);
    if (project.homeownerId !== userId) throw new ForbiddenException('Only the homeowner can ask to add a contractor.');
    const text = String(note || '').trim() || 'Add a contractor';
    return this.sendAdminThreadMessage(userId, 'homeowner', projectId, text.startsWith('Add a contractor') ? text : `Add a contractor: ${text}`);
  }

  async listAdminThreads() {
    const threads = await this.prisma.projectAdminThread.findMany({
      include: {
        project: { select: { id: true, name: true, city: true, status: true, address: true } },
        user: { select: { id: true, fullName: true, role: true, email: true } },
        conversation: {
          include: { messages: { where: { visibility: 'all' }, orderBy: { createdAt: 'desc' }, take: 1 } },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const general = this.prisma.generalAdminThread?.findMany
      ? await this.prisma.generalAdminThread.findMany({
          include: {
            user: { select: { id: true, fullName: true, role: true, email: true } },
            conversation: {
              include: { messages: { where: { visibility: 'all' }, orderBy: { createdAt: 'desc' }, take: 1 } },
            },
          },
          orderBy: { updatedAt: 'desc' },
        })
      : [];
    const projectRows = threads.map((thread) => ({
      id: thread.id,
      projectId: thread.projectId,
      projectName: thread.project.name,
      city: thread.project.city,
      projectStatus: thread.project.status,
      address: thread.project.address,
      person: thread.user,
      lastMessage: thread.conversation.messages[0]?.content || '',
      updatedAt: thread.updatedAt,
      general: false,
    }));
    const generalRows = general.map((thread) => ({
      id: thread.id,
      projectId: '',
      projectName: 'General',
      city: null,
      projectStatus: null,
      address: null,
      person: thread.user,
      lastMessage: thread.conversation.messages[0]?.content || '',
      updatedAt: thread.updatedAt,
      general: true,
    }));
    return [...generalRows, ...projectRows].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  async searchContractors(role: string, query: string) {
    if (role !== 'admin') throw new ForbiddenException('Only admin can search contractors.');
    const term = query.trim();
    if (term.length < 2) return [];
    const [accounts, listings] = await Promise.all([
      this.prisma.contractor.findMany({
        where: {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { specialty: { contains: term, mode: 'insensitive' } },
            { location: { contains: term, mode: 'insensitive' } },
            { user: { fullName: { contains: term, mode: 'insensitive' } } },
            { user: { email: { contains: term, mode: 'insensitive' } } },
          ],
        },
        include: { user: { select: { id: true, fullName: true, email: true } } },
        take: 8,
      }),
      this.prisma.artisanListing?.findMany
        ? this.prisma.artisanListing.findMany({
            where: {
              OR: [
                { displayName: { contains: term, mode: 'insensitive' } },
                { email: { contains: term, mode: 'insensitive' } },
                { city: { contains: term, mode: 'insensitive' } },
              ],
            },
            take: 8,
          })
        : Promise.resolve([]),
    ]);
    const fromAccounts = accounts.map((row) => ({
      userId: row.userId,
      name: row.name || row.user.fullName,
      trade: row.specialty,
      area: [row.lgaLabel, row.stateLabel].filter(Boolean).join(', ') || row.location || '',
      verified: row.verified,
      email: row.user.email,
    }));
    const seen = new Set(fromAccounts.map((row) => (row.email || '').toLowerCase()).filter(Boolean));
    const fromListings = listings
      .filter((row) => row.email && !seen.has(row.email.toLowerCase()))
      .map((row) => ({
        userId: null as string | null,
        name: row.displayName,
        trade: '',
        area: [row.city, row.state].filter(Boolean).join(', '),
        verified: false,
        email: row.email,
      }));
    return [...fromAccounts, ...fromListings].slice(0, 8);
  }

  async listStageDisputesForPerson(userId: string, role: string, projectId: string) {
    const project = await this.loadProject(projectId);
    await this.assertProjectMember(project, userId, role);
    const where = role === 'admin' || project.homeownerId === userId
      ? { projectId }
      : { projectId, generalContractorId: userId };
    return this.prisma.projectStageDispute.findMany({
      where,
      include: { stage: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async conversationContactsOpen(conversationId: string): Promise<boolean> {
    const row = await this.prisma.projectContractor.findUnique({ where: { conversationId } });
    if (!row) {
      const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!conversation?.projectId || conversation.kind !== 'direct') return true;
      const project = await this.prisma.project.findUnique({
        where: { id: conversation.projectId },
        include: { stages: { orderBy: { order: 'asc' } } },
      });
      if (!project) return true;
      await this.ensurePrimary(project);
      const primary = await this.prisma.projectContractor.findFirst({ where: { projectId: project.id, isPrimary: true } });
      if (!primary) return false;
      return this.scopeFunded(primary);
    }
    return this.scopeFunded(row);
  }

  async assertConversationAccess(conversationId: string, userId: string, role?: string) {
    const allowed = await canUseConversation(this.prisma, conversationId, userId, role);
    if (!allowed) throw new ForbiddenException('You do not have access to this conversation.');
  }

  async isProjectContractor(userId: string, projectId: string) {
    const row = await this.prisma.projectContractor.findFirst({
      where: { projectId, contractorUserId: userId },
    });
    return Boolean(row);
  }

  private async ensureJobChatForContractor(
    project: { id: string; name: string; city?: string | null; state?: string | null; homeownerId: string },
    row: { id: string; isPrimary: boolean; role: string; name: string; email: string; contractorUserId: string | null; status: string; scopeStatus: string | null },
    funded: boolean,
  ) {
    if (!this.prisma.jobChat?.findUnique || !this.jobs?.createForProjectContractor) return null;
    if (row.isPrimary || funded || row.scopeStatus === 'accepted') {
      return this.prisma.jobChat.findUnique({ where: { projectContractorId: row.id } });
    }
    const existing = await this.prisma.jobChat.findUnique({ where: { projectContractorId: row.id } });
    if (existing) {
      if (row.contractorUserId && existing.status !== 'project_active' && existing.status !== 'closed') {
        await this.jobs.attachJoinedProvider(existing.id, row.contractorUserId);
      }
      return existing;
    }
    if (row.scopeStatus) return null;
    const homeowner = await this.prisma.user.findUnique({
      where: { id: project.homeownerId },
      select: { fullName: true, email: true },
    });
    try {
      return await this.jobs.createForProjectContractor(null, {
        projectId: project.id,
        projectContractorId: row.id,
        title: `${project.name} · ${row.role}`,
        serviceCategory: row.role,
        city: project.city || 'Lagos',
        state: project.state || '',
        homeownerUserId: project.homeownerId,
        homeownerName: homeowner?.fullName || 'Homeowner',
        homeownerEmail: homeowner?.email || null,
        providerName: row.name,
        providerEmail: row.email,
        providerUserId: row.contractorUserId,
        alreadyJoined: Boolean(row.contractorUserId),
      });
    } catch {
      return null;
    }
  }

  private async assertJobChatFinished(row: { id: string; isPrimary: boolean; scopeStatus: string | null }) {
    if (row.isPrimary || row.scopeStatus === 'accepted' || !this.prisma.jobChat?.findUnique) return;
    const job = await this.prisma.jobChat.findUnique({ where: { projectContractorId: row.id } });
    if (job && job.status !== 'project_active' && job.status !== 'closed') {
      throw new BadRequestException('Finish the job chat inspection and quote first.');
    }
  }

  private async ensurePrimary(project: { id: string; homeownerId: string; generalContractorId: string | null; name: string }) {
    if (!project.generalContractorId) return null;
    const existing = await this.prisma.projectContractor.findFirst({
      where: { projectId: project.id, isPrimary: true },
    });
    if (existing) {
      await this.prisma.stage.updateMany({
        where: { projectId: project.id, projectContractorId: null },
        data: { projectContractorId: existing.id },
      });
      return existing;
    }
    const gc = await this.prisma.user.findUnique({
      where: { id: project.generalContractorId },
      select: { id: true, fullName: true, email: true },
    });
    if (!gc) return null;
    const candidates = await this.prisma.conversation.findMany({
      where: { kind: 'direct', projectId: project.id, participants: { some: { id: project.homeownerId } } },
      include: { participants: { select: { id: true } } },
    });
    let conversation = candidates.find((row) => row.participants.some((person) => person.id === gc.id));
    if (!conversation) {
      conversation = await this.prisma.conversation.create({
        data: {
          kind: 'direct',
          projectId: project.id,
          participants: { connect: [{ id: project.homeownerId }, { id: gc.id }] },
        },
        include: { participants: { select: { id: true } } },
      });
    }
    const row = await this.prisma.projectContractor.create({
      data: {
        projectId: project.id,
        contractorUserId: gc.id,
        role: 'GC',
        name: gc.fullName,
        email: gc.email,
        conversationId: conversation.id,
        status: 'joined',
        isPrimary: true,
        scopeStatus: (await this.primaryHasStages(project.id)) ? 'accepted' : null,
      },
    });
    await this.prisma.stage.updateMany({
      where: { projectId: project.id, projectContractorId: null },
      data: { projectContractorId: row.id },
    });
    return row;
  }

  private async writeScopeStages(row: { id: string; projectId: string; isPrimary: boolean; scopeStages: unknown; contractorAmount: number | null }) {
    const stages = Array.isArray(row.scopeStages) ? row.scopeStages as Array<{ name: string; amount: number; duration?: string; doneWhen?: string }> : [];
    if (!stages.length) return;
    const breakdown = priceBreakdown(row.contractorAmount || stages.reduce((sum, stage) => sum + Number(stage.amount || 0), 0), stages.map((stage) => ({
      name: stage.name,
      doneWhen: stage.doneWhen || 'The agreed work for this stage is done.',
      amount: Number(stage.amount) || 0,
      duration: stage.duration || 'As agreed',
    })));
    const existing = this.prisma.stage.findMany
      ? await this.prisma.stage.findMany({
          where: row.isPrimary
            ? { projectId: row.projectId, OR: [{ projectContractorId: row.id }, { projectContractorId: null }] }
            : { projectContractorId: row.id },
          orderBy: { order: 'asc' },
        })
      : [];
    const last = await this.prisma.stage.findFirst({ where: { projectId: row.projectId }, orderBy: { order: 'desc' } });
    let order = (last?.order || 0) + 1;
    for (let index = 0; index < breakdown.stages.length; index += 1) {
      const stage = breakdown.stages[index];
      const current = existing[index];
      const payload = {
        name: stage.name,
        estimatedCost: stage.amount,
        depositDue: stage.depositDue,
        estimatedDuration: stage.duration,
        doneWhen: stage.doneWhen,
        projectContractorId: row.id,
      };
      if (current) {
        const locked = current.status !== 'not_started' || (await stageHasMoneyOrWork(this.prisma, current));
        if (!locked && this.prisma.stage.update) {
          await this.prisma.stage.update({ where: { id: current.id }, data: payload });
        }
        continue;
      }
      await this.prisma.stage.create({
        data: {
          projectId: row.projectId,
          order,
          status: 'not_started',
          ...payload,
        },
      });
      order += 1;
    }
    for (const extra of existing.slice(breakdown.stages.length)) {
      if (await stageIsEmpty(this.prisma, extra.id) && extra.status === 'not_started' && this.prisma.stage.delete) {
        await this.prisma.stage.delete({ where: { id: extra.id } });
      }
    }
  }

  private async scopeFunded(row: { id: string; projectId: string; isPrimary: boolean }) {
    const project = await this.prisma.project.findUnique({
      where: { id: row.projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
      },
    });
    if (!project) return false;
    const stages = stagesForScope(project.stages, row.id, row.isPrimary);
    const totalPayable = stages.reduce((sum, stage) => sum + (Number(stage.depositDue ?? stage.estimatedCost) || 0), 0);
    return scopeFirstStageFunded({
      isPrimary: row.isPrimary,
      paymentModel: row.isPrimary ? project.paymentModel : 'pay_by_stage',
      stages,
      payments: project.payments,
      totalPayable: row.isPrimary ? (project.budget || totalPayable) : totalPayable,
    });
  }

  private async contactBlock(row: { conversationId: string; id: string; projectId: string; isPrimary: boolean }, userId: string, content: string) {
    if (await this.scopeFunded(row)) return null;
    const recentRows = await this.prisma.message.findMany({
      where: {
        conversationId: row.conversationId,
        senderId: userId,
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

  private async ensureAdminThread(projectId: string, userId: string) {
    const existing = await this.prisma.projectAdminThread.findUnique({
      where: { projectId_userId: { projectId, userId } },
    });
    if (existing) return existing;
    const conversation = await this.prisma.conversation.create({
      data: {
        kind: 'admin',
        projectId,
        participants: { connect: [{ id: userId }] },
      },
    });
    return this.prisma.projectAdminThread.create({
      data: { projectId, userId, conversationId: conversation.id },
    });
  }

  private async ensureGeneralThread(userId: string) {
    const existing = await this.prisma.generalAdminThread.findUnique({ where: { userId } });
    if (existing) return existing;
    const conversation = await this.prisma.conversation.create({
      data: {
        kind: 'admin',
        title: 'Talk to BuildMyHouse',
        participants: { connect: [{ id: userId }] },
      },
    });
    try {
      return await this.prisma.generalAdminThread.create({
        data: { userId, conversationId: conversation.id },
      });
    } catch (error) {
      const again = await this.prisma.generalAdminThread.findUnique({ where: { userId } });
      if (again) return again;
      throw error;
    }
  }

  private async notifyTalkAdmins(userId: string, place: string, text: string) {
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const admins = await this.prisma.user.findMany({ where: { role: 'admin' }, select: { id: true } }).catch(() => []);
    if (!admins.length || !this.prisma.notification?.createMany) return;
    const preview = text.length > 80 ? `${text.slice(0, 77)}...` : text;
    await this.prisma.notification.createMany({
      data: admins.map((row) => ({
        userId: row.id,
        type: 'talk_message',
        title: 'New Talk to BuildMyHouse message',
        message: `${person?.fullName || 'A homeowner'} wrote in ${place}: ${preview}`,
        data: { homeownerId: userId, general: place === 'General' },
      })),
    }).catch(() => undefined);
  }

  private async loadProject(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { stages: { orderBy: { order: 'asc' } } },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  private async assertProjectMember(project: { id: string; homeownerId: string; generalContractorId: string | null }, userId: string, role: string) {
    if (role === 'admin') return;
    if (project.homeownerId === userId || project.generalContractorId === userId) return;
    if (await this.isProjectContractor(userId, project.id)) return;
    throw new ForbiddenException('You do not have access to this project.');
  }

  private async assertChatMember(row: { projectId: string; contractorUserId: string | null; conversationId: string }, userId: string, role: string) {
    const project = await this.loadProject(row.projectId);
    if (role === 'admin') throw new ForbiddenException('Open this person in Talk to BuildMyHouse.');
    if (project.homeownerId === userId) return;
    if (row.contractorUserId === userId) return;
    throw new ForbiddenException('You do not have access to this conversation.');
  }

  private async requireContractorRow(id: string) {
    const row = await this.prisma.projectContractor.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Contractor not found');
    return row;
  }

  private scopeView(row: any, contractorView: boolean) {
    const stages = Array.isArray(row.scopeStages) ? row.scopeStages : [];
    const title = String(row.scopeTitle || '').trim();
    const body = String(row.scopeBody || '').trim();
    if (!title && !body && !stages.length) return null;
    return {
      title: row.scopeTitle,
      scope: row.scopeBody,
      exclusions: row.scopeExclusions,
      materialsBy: row.scopeMaterialsBy,
      stages: contractorView
        ? stages.map((stage: any) => ({ name: stage.name, amount: stage.amount, doneWhen: stage.doneWhen, duration: stage.duration }))
        : stages,
      contractorAmount: row.contractorAmount,
      status: row.scopeStatus,
      version: row.scopeVersion,
      homeownerApproved: Boolean(row.homeownerApprovedAt),
      contractorApproved: Boolean(row.contractorApprovedAt),
      agreedVersion: Boolean(row.agreedScopeSnapshot) && row.scopeStatus !== 'accepted',
      agreed: row.agreedScopeSnapshot || null,
    };
  }

  private async transcript(conversationId: string) {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, type: 'text', visibility: 'all' },
      orderBy: { createdAt: 'asc' },
      select: { content: true },
    });
    return rows.map((row) => row.content).join('\n');
  }

  private async system(conversationId: string, senderId: string, content: string, payload: Record<string, unknown>) {
    await this.prisma.message.create({
      data: { conversationId, senderId, content, type: 'system', payload: payload as any },
    });
  }

  private async postScopeCard(row: { id: string; conversationId: string; scopeTitle?: string | null }, senderId: string) {
    const existing = await this.prisma.message.findFirst({
      where: { conversationId: row.conversationId, type: 'card', payload: { path: ['kind'], equals: 'scope' } },
    });
    if (existing) {
      await this.prisma.message.update({
        where: { id: existing.id },
        data: { content: row.scopeTitle || 'Scope', payload: { kind: 'scope', contractorId: row.id } },
      });
      return existing;
    }
    return this.prisma.message.create({
      data: {
        conversationId: row.conversationId,
        senderId,
        content: row.scopeTitle || 'Scope',
        type: 'card',
        payload: { kind: 'scope', contractorId: row.id },
      },
    });
  }

  private async ensureScopeCard(row: { id: string; conversationId: string; contractorUserId: string | null; scopeTitle?: string | null; scopeBody?: string | null; scopeStages?: unknown }, messages: any[]) {
    const hasScope = Boolean(String(row.scopeTitle || '').trim() || String(row.scopeBody || '').trim() || (Array.isArray(row.scopeStages) && row.scopeStages.length));
    if (!hasScope) return messages;
    const existing = messages.find((message) => message.type === 'card' && (message.payload as any)?.kind === 'scope');
    if (existing) return messages;
    const created = await this.postScopeCard(row, row.contractorUserId || messages[0]?.senderId || row.id);
    return [...messages, created].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }

  private async primaryHasStages(projectId: string) {
    return (await this.prisma.stage.count({ where: { projectId } })) > 0;
  }

  private async invite(token: string) {
    const row = await this.prisma.projectContractor.findUnique({ where: { inviteTokenHash: sha256(token) } });
    if (!row || !row.inviteExpiresAt || row.inviteExpiresAt < new Date()) {
      throw new NotFoundException('This link is not valid.');
    }
    return row;
  }

  private async contactsForContractor(row: { id: string; email: string; phone?: string | null; contractorUserId: string | null }) {
    const user = row.contractorUserId ? await this.prisma.user.findUnique({ where: { id: row.contractorUserId } }) : null;
    const phone = [user?.verifiedPhone, row.phone, user?.phone].map((value) => (isNigerianMobile(value) ? toE164(value) : null)).find(Boolean) || null;
    return {
      phone,
      email: realEmail(row.email) || realEmail(user?.email),
      userId: user?.id || null,
      preferredChannel: user?.preferredChannel || null,
      backupPhone: user?.backupNigerianPhoneVerifiedAt ? toE164(user.backupNigerianPhone) : null,
    };
  }

  private async finishContractorJoin(row: { id: string; isPrimary: boolean; name: string; email: string; phone?: string | null; role: string; projectId: string; conversationId: string; contractorUserId: string | null; status: string; scopeStatus: string | null }, deviceSecret?: string) {
    if (CHAT_CODE_ENFORCED && (!deviceSecret || deviceSecret.length < 32)) {
      throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    }
    const email = realEmail(row.email) || `managed.${row.id}@participants.buildmyhouse.invalid`;
    const existing = realEmail(row.email) ? await this.prisma.user.findUnique({ where: { email } }) : (row.contractorUserId ? await this.prisma.user.findUnique({ where: { id: row.contractorUserId } }) : null);
    if (existing && existing.role !== 'admin' && !accountRoleFits('provider', existing.role)) {
      throw new ForbiddenException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    const user = existing || await this.createContractorUser(row.name, email, row.role);
    if (row.phone && isNigerianMobile(row.phone)) {
      await this.prisma.user.update({ where: { id: user.id }, data: { phone: toE164(row.phone) } });
    }
    await this.prisma.projectContractor.update({
      where: { id: row.id },
      data: { contractorUserId: user.id, status: 'joined', inviteConsumedAt: new Date() },
    });
    await this.prisma.conversation.update({
      where: { id: row.conversationId },
      data: { participants: { connect: { id: user.id } } },
    });
    const project = await this.loadProject(row.projectId);
    const job = await this.ensureJobChatForContractor(project, { ...row, contractorUserId: user.id, status: 'joined' }, false);
    if (job?.id) await this.jobs.attachJoinedProvider(job.id, user.id);
    if (job?.id && deviceSecret) await this.jobs.bindVerifiedInviteDevice(job.id, user.id, deviceSecret);
    const device = job?.id && deviceSecret
      ? await this.prisma.jobInviteDevice.findFirst({ where: { jobChatId: job.id, secretHash: sha256(deviceSecret), revokedAt: null } })
      : null;
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, device?.sessionId);
    return {
      token: accessToken,
      projectId: row.projectId,
      contractorId: row.id,
      conversationId: row.conversationId,
      jobChatId: job?.id || null,
    };
  }

  private async createContractorUser(name: string, email: string, specialty: string) {
    const user = await this.prisma.user.create({
      data: {
        email,
        fullName: name,
        password: await bcrypt.hash(randomBytes(24).toString('hex'), 10),
        role: 'general_contractor',
        signupSource: 'admin_created',
        signupApp: 'project_chat',
        managedParticipant: true,
        profileSetupCompleted: false,
      },
    });
    await this.prisma.contractor.create({
      data: {
        userId: user.id,
        name,
        specialty,
        location: 'Nigeria',
        verified: false,
        hiringFee: 0,
        type: 'general_contractor',
        platformKind: 'artisan',
      },
    });
    return user;
  }

  private issueToken() {
    const token = tokenString();
    return { token, hash: sha256(token) };
  }

  private providerUrl() {
    return (process.env.JOB_CHAT_PROVIDER_URL || process.env.CONTRACTOR_APP_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
  }

  private async mail(to: string, subject: string, text: string) {
    try {
      await this.email.send({ to, subject, text, html: `<p>${text.replace(/\n/g, '<br>')}</p>` });
    } catch {
      // The invite row stays even if the email misses.
    }
  }
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function tokenString() {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(randomBytes(10), (byte) => alphabet[byte % alphabet.length]).join('');
}
