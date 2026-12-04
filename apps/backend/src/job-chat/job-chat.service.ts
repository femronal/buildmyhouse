import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { EmailService } from '../email/email.service';
import { OpenAIService } from '../openai/openai.service';
import { WebSocketService } from '../websocket/websocket.service';
import {
  AgreementInput,
  CONTACT_BLOCKED_LINE,
  HOMEOWNER_PAY_LINE,
  MONITORING_LINE,
  PROVIDER_PAY_LINE,
  REPLACEMENT_LINE,
  Viewer,
  accountRoleFits,
  agreementProblems,
  canConvert,
  canReassign,
  canSeeMessage,
  detectContact,
  draftFromConversation,
  interpretAiDraft,
  normalizeAgreement,
  priceBreakdown,
  pricesAreInSource,
  providerMoneyView,
  replacementBrief,
  splitContact,
} from './job-chat.policy';

const INVITE_DAYS = 7;
const CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;

@Injectable()
export class JobChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtAuthService,
    private readonly email: EmailService,
    private readonly ws: WebSocketService,
    private readonly openai: OpenAIService,
  ) {}

  async create(adminId: string, input: {
    title: string;
    serviceCategory?: string;
    state?: string;
    city: string;
    urgency?: string;
    adminNote?: string;
    homeownerUserId?: string;
    homeownerName?: string;
    homeownerEmail?: string;
    homeownerPhone?: string;
    homeownerContact?: string;
    providerUserId?: string;
    providerName?: string;
    providerEmail?: string;
    providerPhone?: string;
    providerContact?: string;
  }) {
    this.assertEnabled();
    const title = String(input.title || '').trim();
    const city = String(input.city || '').trim();
    if (!title || !city) throw new BadRequestException('The job and the city are required.');
    const homeownerContact = splitContact(input.homeownerContact || '');
    const homeownerEmail = (input.homeownerEmail || homeownerContact.email || '').trim().toLowerCase() || null;
    const homeownerPhone = input.homeownerPhone || homeownerContact.phone || null;
    const providerContact = splitContact(input.providerContact || '');
    let providerEmail = (input.providerEmail || providerContact.email || '').trim().toLowerCase() || null;
    let providerPhone = input.providerPhone || providerContact.phone || null;
    let providerName = input.providerName?.trim() || null;
    if (input.providerUserId) {
      const provider = await this.prisma.user.findUnique({ where: { id: input.providerUserId } });
      if (!provider) throw new NotFoundException('Artisan or contractor not found.');
      providerEmail = providerEmail || provider.email;
      providerPhone = providerPhone || provider.phone;
      providerName = providerName || provider.fullName;
    }
    if (input.homeownerUserId) {
      const homeowner = await this.prisma.user.findUnique({ where: { id: input.homeownerUserId } });
      if (!homeowner || homeowner.role !== 'homeowner') throw new BadRequestException('Choose a homeowner account, or enter a name and email instead.');
    }
    const homeownerInvite = await this.issueToken();
    const providerInvite = providerName || providerEmail || providerPhone || input.providerUserId ? await this.issueToken() : null;
    const reference = await this.reference();
    const now = new Date();
    const created = await this.prisma.conversation.create({
      data: {
        kind: 'job',
        jobChat: {
          create: {
            reference,
            title,
            serviceCategory: (input.serviceCategory || 'General').trim(),
            state: (input.state || '').trim(),
            city,
            urgency: input.urgency || 'soon',
            adminNote: input.adminNote?.trim() || null,
            status: 'awaiting_participant',
            homeownerUserId: input.homeownerUserId || null,
            createdByAdminId: adminId,
            participants: input.homeownerUserId ? {
              create: { userId: input.homeownerUserId, role: 'homeowner', visibleFrom: now },
            } : undefined,
            invitations: {
              create: [
                {
                  role: 'homeowner',
                  tokenHash: homeownerInvite.hash,
                  email: homeownerEmail,
                  phone: homeownerPhone,
                  name: input.homeownerName?.trim() || null,
                  expiresAt: this.expiry(INVITE_DAYS),
                },
                ...(providerInvite ? [{
                  role: 'provider',
                  tokenHash: providerInvite.hash,
                  email: providerEmail,
                  phone: providerPhone,
                  name: providerName,
                  expiresAt: this.expiry(INVITE_DAYS),
                }] : []),
              ],
            },
            events: { create: { type: 'conversation_created', actorId: adminId } },
          },
        },
      },
      include: { jobChat: true },
    });
    const job = created.jobChat!;
    await this.system(job.id, created.id, adminId, MONITORING_LINE);
    const homeownerLink = this.link(homeownerInvite.token);
    const providerLink = providerInvite ? this.link(providerInvite.token) : null;
    await this.mail(homeownerEmail, 'Your BuildMyHouse job chat', `Open your job chat: ${homeownerLink}`);
    if (providerLink) await this.mail(providerEmail, 'A job on BuildMyHouse', `A job is waiting: ${providerLink}\n\n${PROVIDER_PAY_LINE}`);
    return {
      id: job.id,
      reference: job.reference,
      status: job.status,
      homeownerLink,
      providerLink,
      homeownerWhatsapp: this.whatsappTo(homeownerPhone, `Open your BuildMyHouse job chat: ${homeownerLink}`),
      providerWhatsapp: providerLink ? this.whatsappTo(providerPhone, `${title} in ${city}. Open the job chat: ${providerLink}`) : null,
    };
  }

  async list(filter?: string) {
    const jobs = await this.prisma.jobChat.findMany({
      orderBy: { updatedAt: 'asc' },
      include: {
        participants: true,
        flags: { where: { dismissedAt: null } },
        invitations: true,
      },
    });
    const rows = jobs.map((job) => {
      const homeownerInvite = job.invitations.find((row) => row.role === 'homeowner');
      const providerInvite = [...job.invitations].reverse().find((row) => row.role === 'provider' && !row.declinedAt && !row.revokedAt);
      return {
        id: job.id,
        reference: job.reference,
        title: job.title,
        serviceCategory: job.serviceCategory,
        city: job.city,
        state: job.state,
        status: job.status,
        urgency: job.urgency,
        updatedAt: job.updatedAt,
        openFlags: job.flags.length,
        waitingMinutes: this.waitingMinutes(job),
        projectId: job.projectId,
        homeownerName: homeownerInvite?.name || 'Homeowner',
        providerName: providerInvite?.name || null,
      };
    });
    if (!filter || filter === 'all') return rows;
    return rows.filter((row) => this.matchesFilter(row.status, filter) || (filter === 'contact_shared' && row.openFlags > 0));
  }

  async searchArtisans(query: string) {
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
            { user: { phone: { contains: term } } },
          ],
        },
        include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        take: 8,
      }),
      this.prisma.artisanListing.findMany({
        where: {
          OR: [
            { displayName: { contains: term, mode: 'insensitive' } },
            { phone: { contains: term } },
            { email: { contains: term, mode: 'insensitive' } },
            { city: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 8,
      }),
    ]);
    const fromAccounts = accounts.map((row) => ({
      userId: row.userId,
      name: row.name || row.user.fullName,
      trade: row.specialty,
      area: [row.lgaLabel, row.stateLabel].filter(Boolean).join(', ') || row.location || '',
      verified: row.verified,
      email: row.user.email,
      phone: row.user.phone,
    }));
    const seen = new Set(fromAccounts.map((row) => row.userId));
    const fromListings = listings
      .filter((row) => !row.linkedUserId || !seen.has(row.linkedUserId))
      .map((row) => ({
        userId: row.linkedUserId,
        name: row.displayName,
        trade: '',
        area: [row.city, row.state].filter(Boolean).join(', '),
        verified: false,
        email: row.email,
        phone: row.phone || row.whatsapp,
      }));
    return [...fromAccounts, ...fromListings].slice(0, 8);
  }

  async adminDetail(id: string, adminId: string) {
    const job = await this.load(id);
    await this.prisma.jobChatEvent.create({ data: { jobChatId: id, type: 'admin_opened', actorId: adminId } });
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId },
      orderBy: { createdAt: 'asc' },
      include: { sender: { select: { id: true, fullName: true, role: true } } },
    });
    const providerVerified = await this.providerVerified(job.activeProviderUserId);
    return this.present(job, messages, { role: 'admin', userId: adminId }, providerVerified);
  }

  async mine(userId: string) {
    const rows = await this.prisma.jobParticipant.findMany({
      where: { userId },
      include: { jobChat: true },
      orderBy: { joinedAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.jobChat.id,
      reference: row.jobChat.reference,
      title: row.jobChat.title,
      city: row.jobChat.city,
      status: row.leftAt ? 'ended' : row.jobChat.status,
      role: row.role,
    }));
  }

  async open(userId: string, id: string) {
    const job = await this.load(id);
    const viewer = this.viewer(job, userId);
    if (!viewer) throw new ForbiddenException('This job chat is not yours.');
    if (viewer.role === 'provider' && viewer.leftAt) {
      return { ended: true, line: 'This job chat is no longer yours.' };
    }
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all' },
      orderBy: { createdAt: 'asc' },
      include: { sender: { select: { id: true, fullName: true, role: true } } },
    });
    const providerVerified = await this.providerVerified(job.activeProviderUserId);
    return this.present(job, messages, viewer, providerVerified);
  }

  async preview(token: string) {
    const invite = await this.invite(token);
    const job = invite.jobChat;
    const provider = job.activeProviderUserId
      ? await this.prisma.user.findUnique({ where: { id: job.activeProviderUserId }, include: { contractorProfile: true } })
      : null;
    return {
      role: invite.role,
      reference: job.reference,
      title: job.title,
      serviceCategory: job.serviceCategory,
      city: job.city,
      state: job.state,
      urgency: job.urgency,
      verified: Boolean(provider?.contractorProfile?.verified),
      line: invite.role === 'provider' ? PROVIDER_PAY_LINE : HOMEOWNER_PAY_LINE,
      expired: false,
    };
  }

  async requestCode(token: string, emailRaw: string, name?: string) {
    const invite = await this.invite(token);
    const email = emailRaw.trim().toLowerCase();
    if (invite.email && invite.email.toLowerCase() !== email) {
      throw new BadRequestException('Use the email this invite was made for.');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.jobAccessCode.create({
      data: {
        jobChatId: invite.jobChatId,
        invitationId: invite.id,
        email,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
      },
    });
    if (name && !invite.name) {
      await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { name: name.trim(), email } });
    }
    await this.mail(email, 'Your BuildMyHouse code', `Your code is ${code}. It expires in ${CODE_MINUTES} minutes.`);
    return { ok: true };
  }

  async verifyCode(token: string, emailRaw: string, code: string) {
    const invite = await this.invite(token);
    const email = emailRaw.trim().toLowerCase();
    const row = await this.prisma.jobAccessCode.findFirst({
      where: { invitationId: invite.id, email, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt < new Date()) throw new BadRequestException('That code has expired. Ask for a new one.');
    if (row.attempts >= MAX_CODE_ATTEMPTS) throw new ForbiddenException('Too many tries. Wait 10 minutes and ask for a new code.');
    if (row.codeHash !== sha256(code.trim())) {
      await this.prisma.jobAccessCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('That code is not right.');
    }
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && !accountRoleFits(invite.role as 'homeowner' | 'provider', existing.role)) {
      throw new ForbiddenException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    const user = existing || await this.createParticipantUser(invite, email);
    await this.prisma.jobAccessCode.update({ where: { id: row.id }, data: { consumedAt: new Date() } });
    await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { consumedAt: new Date(), email } });
    const earlierProviders = invite.role === 'provider'
      ? await this.prisma.jobParticipant.count({ where: { jobChatId: invite.jobChatId, role: 'provider', leftAt: { not: null } } })
      : 0;
    await this.ensureParticipant(
      invite.jobChatId,
      user.id,
      invite.role === 'provider' ? 'provider' : 'homeowner',
      earlierProviders > 0,
    );
    if (invite.role === 'homeowner') {
      await this.prisma.jobChat.update({ where: { id: invite.jobChatId }, data: { homeownerUserId: user.id } });
    }
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d');
    await this.prisma.jobChatEvent.create({ data: { jobChatId: invite.jobChatId, type: 'participant_joined', actorId: user.id, payload: { role: invite.role } } });
    return { token: accessToken, jobChatId: invite.jobChatId, role: invite.role };
  }

  async accept(userId: string, jobId: string) {
    const job = await this.load(jobId);
    const member = job.participants.find((row) => row.userId === userId && row.role === 'provider' && !row.leftAt);
    if (!member) throw new ForbiddenException('Accept this job from your own invite.');
    if (job.activeProviderUserId && job.activeProviderUserId !== userId) {
      throw new BadRequestException('This job has another artisan now.');
    }
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: { activeProviderUserId: userId, status: 'negotiating' },
    });
    await this.system(jobId, job.conversationId, userId, 'The artisan joined this job chat.');
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'provider_accepted', actorId: userId } });
    return { ok: true };
  }

  async decline(userId: string, jobId: string, reason?: string) {
    const job = await this.load(jobId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    const member = job.participants.find((row) => row.userId === userId && row.role === 'provider' && !row.leftAt);
    if (!member) throw new ForbiddenException('You are not the artisan on this job.');
    await this.closeProvider(job, userId, reason || 'declined');
    return { ok: true };
  }

  async declineToken(token: string, reason?: string) {
    const invite = await this.invite(token);
    if (invite.role !== 'provider') throw new BadRequestException('Only the invited artisan can decline.');
    const job = await this.load(invite.jobChatId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { declinedAt: new Date(), consumedAt: new Date() } });
    if (job.activeProviderUserId) await this.closeProvider(job, job.activeProviderUserId, reason || 'declined');
    else {
      await this.prisma.jobChat.update({ where: { id: job.id }, data: { status: 'finding_replacement', activeProviderUserId: null } });
      if (job.createdByAdminId) await this.system(job.id, job.conversationId, job.createdByAdminId, REPLACEMENT_LINE);
    }
    await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'provider_declined', payload: { reason: reason || null } } });
    return { ok: true };
  }

  async replace(adminId: string, jobId: string, input: { providerUserId?: string; providerName?: string; providerEmail?: string; providerPhone?: string; reason?: string }) {
    const job = await this.load(jobId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    const contact = splitContact(input.providerEmail || input.providerPhone || '');
    let email = input.providerEmail?.includes('@') ? input.providerEmail.trim().toLowerCase() : contact.email || null;
    let phone = input.providerPhone || contact.phone || null;
    let name = input.providerName?.trim() || null;
    if (input.providerUserId) {
      const provider = await this.prisma.user.findUnique({ where: { id: input.providerUserId } });
      if (!provider && !name && !email && !phone) throw new NotFoundException('Artisan or contractor not found.');
      if (provider) {
        email = email || provider.email;
        phone = phone || provider.phone;
        name = name || provider.fullName;
      }
    } else if (!name && !email && !phone) {
      throw new BadRequestException('Choose an artisan, or enter a name and a phone or email.');
    }
    if (job.activeProviderUserId) await this.closeProvider(job, job.activeProviderUserId, input.reason || 'replaced');
    await this.prisma.jobAgreement.updateMany({
      where: { jobChatId: jobId, status: { in: ['draft', 'proposed'] } },
      data: { status: 'invalidated' },
    });
    const issued = await this.issueToken();
    await this.prisma.jobInvitation.create({
      data: {
        jobChatId: jobId,
        role: 'provider',
        tokenHash: issued.hash,
        email,
        phone,
        name,
        expiresAt: this.expiry(INVITE_DAYS),
      },
    });
    const homeownerText = (await this.homeownerText(job.conversationId, job.homeownerUserId)).join('\n');
    const brief = replacementBrief({ title: job.title, city: job.city, state: job.state, urgency: job.urgency, homeownerText });
    await this.system(jobId, job.conversationId, adminId, brief, 'card', { kind: 'brief' });
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'finding_replacement', activeProviderUserId: null } });
    const link = this.link(issued.token);
    await this.mail(email, 'A job on BuildMyHouse', `${brief}\n\n${link}\n\n${PROVIDER_PAY_LINE}`);
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'reassignment_started', actorId: adminId, payload: { providerUserId: input.providerUserId || null } } });
    return { providerLink: link, providerWhatsapp: this.whatsappTo(phone, `${job.title} in ${job.city}. ${link}`) };
  }

  async send(userId: string, jobId: string, content: string, type: string, actorRole?: string) {
    const job = await this.load(jobId);
    if (job.closedAt) throw new ForbiddenException('This job chat is closed.');
    const viewer = actorRole === 'admin' ? { role: 'admin' as const, userId, leftAt: null } : this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot send messages in this job chat.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) {
      throw new ForbiddenException('You are not the artisan on this job.');
    }
    const contact = type === 'text' || type === 'file' ? detectContact(content) : null;
    if (contact) {
      await this.prisma.contactShareFlag.create({ data: { jobChatId: jobId, userId, kind: contact } });
      await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'contact_blocked', actorId: userId, payload: { kind: contact } } });
      return { ok: false, code: 'contact_blocked', kind: contact, message: CONTACT_BLOCKED_LINE };
    }
    const message = await this.prisma.message.create({
      data: { conversationId: job.conversationId, senderId: userId, content, type: type || 'text', visibility: 'all' },
    });
    await this.prisma.conversation.update({ where: { id: job.conversationId }, data: { updatedAt: new Date() } });
    this.ws.emitNewMessage(job.conversationId, { id: message.id, senderId: userId, content: message.content, type: message.type, createdAt: message.createdAt });
    await this.notifyOthers(job, userId);
    return { ok: true, messageId: message.id };
  }

  async note(adminId: string, jobId: string, content: string) {
    const job = await this.load(jobId);
    const message = await this.prisma.message.create({
      data: { conversationId: job.conversationId, senderId: adminId, content, type: 'text', visibility: 'admins' },
    });
    return { messageId: message.id };
  }

  async saveAgreement(userId: string, jobId: string, input: AgreementInput, aiGenerated = false, actorRole?: string) {
    const job = await this.load(jobId);
    const viewer = actorRole === 'admin' ? { role: 'admin' as const, userId, leftAt: null } : this.viewer(job, userId);
    if (!viewer || viewer.leftAt || (viewer.role === 'provider' && job.activeProviderUserId !== userId)) {
      throw new ForbiddenException('You cannot change the agreement.');
    }
    const normalized = normalizeAgreement(input);
    const problems = agreementProblems(normalized);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    const latest = await this.prisma.jobAgreement.findFirst({ where: { jobChatId: jobId }, orderBy: { version: 'desc' } });
    if (latest && (latest.status === 'draft' || latest.status === 'proposed')) {
      await this.prisma.jobAgreement.update({ where: { id: latest.id }, data: { status: 'invalidated' } });
    }
    const agreement = await this.prisma.jobAgreement.create({
      data: {
        jobChatId: jobId,
        version: (latest?.version || 0) + 1,
        status: 'proposed',
        title: normalized.title,
        scope: normalized.scope,
        exclusions: normalized.exclusions,
        materialsBy: normalized.materialsBy,
        contractorAmount: normalized.contractorAmount,
        stages: normalized.stages,
        inspectionChoice: normalized.inspectionChoice,
        aiGenerated,
        createdById: userId,
      },
    });
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'awaiting_approval', inspectionChoice: normalized.inspectionChoice, inspectionFee: normalized.inspectionFee } });
    await this.system(jobId, job.conversationId, userId, 'An agreement draft is ready to check.');
    return agreement;
  }

  async generateAgreement(userId: string, jobId: string, actorRole?: string) {
    const job = await this.load(jobId);
    const viewer = actorRole === 'admin' ? { role: 'admin' as const, userId } : this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot write this agreement.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) {
      throw new ForbiddenException('You are not the artisan on this job.');
    }
    const text = await this.agreementSource(job);
    const choice = (job.inspectionChoice as 'required' | 'skipped' | 'undecided') || 'undecided';
    let draft: { agreement?: AgreementInput; questions?: string[] } | null = null;
    let ai = false;
    let usage = { promptTokens: 0, completionTokens: 0 };
    try {
      const generated = await this.openai.draftJobAgreementFromChat({
        title: job.title,
        city: job.city,
        state: job.state,
        serviceCategory: job.serviceCategory,
        transcript: text,
      });
      if (generated) {
        ai = true;
        usage = { promptTokens: generated.promptTokens, completionTokens: generated.completionTokens };
        draft = interpretAiDraft(generated.draft, text, choice);
      }
    } catch {
      draft = null;
    }
    if (!draft) {
      draft = draftFromConversation({
        title: job.title,
        homeownerText: text,
        inspectionChoice: choice,
        inspectionFee: job.inspectionFee,
      });
      if (draft.agreement && !pricesAreInSource(draft.agreement.contractorAmount, text) && choice !== 'required') {
        draft = { questions: ['What price, in naira, did you both agree?'] };
      }
    }
    await this.prisma.jobChatEvent.create({
      data: { jobChatId: jobId, type: 'agreement_drafted', actorId: userId, payload: { ai, ...usage, saved: Boolean(draft.agreement) } },
    });
    if (draft.questions || !draft.agreement) return { questions: draft.questions || ['What price, in naira, did you both agree?'], ai };
    const saved = await this.saveAgreement(userId, jobId, draft.agreement, ai, actorRole);
    return { agreementId: saved.id, version: saved.version, ai };
  }

  async setInspection(userId: string, jobId: string, choice: 'required' | 'skipped' | 'undecided', fee?: number | null) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot change this job.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) {
      throw new ForbiddenException('You are not the artisan on this job.');
    }
    if (choice !== 'required' && choice !== 'skipped' && choice !== 'undecided') {
      throw new BadRequestException('Choose an inspection, more information, or a direct agreement.');
    }
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: {
        inspectionChoice: choice,
        inspectionFee: fee == null ? job.inspectionFee : round(fee),
      },
    });
    return { ok: true, inspectionChoice: choice };
  }

  async approve(userId: string, jobId: string, agreementId: string) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot approve this agreement.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) throw new ForbiddenException('You are not the artisan on this job.');
    const agreement = await this.prisma.jobAgreement.findFirst({ where: { id: agreementId, jobChatId: jobId }, include: { approvals: true } });
    if (!agreement || agreement.status === 'invalidated' || agreement.status === 'withdrawn') {
      throw new BadRequestException('This agreement version is no longer open.');
    }
    await this.prisma.jobAgreementApproval.upsert({
      where: { agreementId_userId: { agreementId, userId } },
      update: {},
      create: { agreementId, userId },
    });
    const approvals = await this.prisma.jobAgreementApproval.findMany({ where: { agreementId } });
    const both = this.bothApproved(job, approvals.map((row) => row.userId));
    if (both) {
      await this.prisma.jobAgreement.update({ where: { id: agreementId }, data: { status: 'accepted' } });
      const verified = await this.providerVerified(job.activeProviderUserId);
      await this.prisma.jobChat.update({
        where: { id: jobId },
        data: { status: verified ? 'funding_pending' : 'verification_pending' },
      });
      await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'agreement_accepted', actorId: userId, payload: { version: agreement.version } } });
    }
    return { ok: true, bothApproved: both };
  }

  async declareFunding(userId: string, jobId: string, amount: number) {
    const job = await this.load(jobId);
    if (job.homeownerUserId !== userId) throw new ForbiddenException('Only the homeowner can say a payment was sent.');
    const agreement = await this.acceptedAgreement(jobId);
    const verified = await this.providerVerified(job.activeProviderUserId);
    if (!verified) throw new BadRequestException('Funding waits until the artisan is verified.');
    const due = priceBreakdown(agreement.contractorAmount, agreement.stages as any).firstStageDue;
    if (round(amount) !== round(due)) throw new BadRequestException('The amount does not match the first stage.');
    if (job.fundingConfirmedAt) return { ok: true, duplicate: true };
    if (job.fundingDeclaredAt && round(job.fundingAmount || 0) === round(amount)) return { ok: true, duplicate: true };
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: { fundingDeclaredAt: new Date(), fundingAmount: round(amount), status: 'funding_pending' },
    });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'funding_declared', actorId: userId, payload: { amount: round(amount) } } });
    return { ok: true, duplicate: false };
  }

  async confirmFunding(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    if (!job.fundingDeclaredAt) throw new BadRequestException('The homeowner has not said a payment was sent.');
    const agreement = await this.acceptedAgreement(jobId);
    const verified = await this.providerVerified(job.activeProviderUserId);
    const decision = canConvert({
      sameVersionApprovedByBoth: true,
      providerVerified: verified,
      fundingConfirmed: true,
      projectId: job.projectId,
    });
    if (decision === 'already_active') return { projectId: job.projectId, duplicate: true };
    if (decision === 'verification_pending') throw new BadRequestException('The artisan is not verified, so the project cannot start.');
    const breakdown = priceBreakdown(agreement.contractorAmount, agreement.stages as any);
    const projectId = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM job_chats WHERE id = ${jobId} FOR UPDATE`;
      const current = await tx.jobChat.findUnique({ where: { id: jobId } });
      if (current?.projectId) return current.projectId;
      const project = await tx.project.create({
        data: {
          name: agreement.title,
          address: `${job.city}, ${job.state}`,
          city: job.city,
          state: job.state,
          country: 'Nigeria',
          homeownerId: job.homeownerUserId!,
          generalContractorId: job.activeProviderUserId,
          status: 'active',
          projectType: 'renovation',
          budget: breakdown.totalPayable,
          paymentModel: 'pay_by_stage',
          paymentConfirmationStatus: 'confirmed',
          paymentDeclaredAt: job.fundingDeclaredAt,
          paymentConfirmedAt: new Date(),
          managedByAdmin: true,
          stages: {
            create: breakdown.stages.map((stage, index) => ({
              name: stage.name,
              order: index + 1,
              status: index === 0 ? 'in_progress' : 'not_started',
              estimatedCost: stage.amount,
              depositDue: stage.depositDue,
              estimatedDuration: stage.duration,
            })),
          },
        },
        include: { stages: { orderBy: { order: 'asc' } } },
      });
      await tx.payment.create({
        data: {
          projectId: project.id,
          stageId: project.stages[0]?.id,
          homeownerId: job.homeownerUserId,
          amount: breakdown.firstStageDue,
          status: 'completed',
          method: 'declared',
          confirmedById: adminId,
        },
      });
      await tx.jobChat.update({
        where: { id: jobId },
        data: { projectId: project.id, status: 'project_active', fundingConfirmedAt: new Date(), fundingAmount: breakdown.firstStageDue },
      });
      await tx.conversation.update({ where: { id: job.conversationId }, data: { projectId: project.id } });
      await tx.jobChatEvent.create({ data: { jobChatId: jobId, type: 'project_activated', actorId: adminId, payload: { projectId: project.id } } });
      return project.id;
    });
    return { projectId, duplicate: false };
  }

  async close(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'closed', closedAt: new Date() } });
    await this.system(jobId, job.conversationId, adminId, 'This job chat is closed.');
    return { ok: true };
  }

  async resend(jobId: string, role: 'homeowner' | 'provider') {
    const job = await this.load(jobId);
    const previous = job.invitations.filter((row) => row.role === role && !row.consumedAt && !row.revokedAt);
    if (previous.length) {
      await this.prisma.jobInvitation.updateMany({
        where: { id: { in: previous.map((row) => row.id) } },
        data: { revokedAt: new Date() },
      });
    }
    const email = role === 'homeowner'
      ? previous[0]?.email || job.invitations.find((row) => row.role === 'homeowner')?.email
      : previous[0]?.email || (job.activeProviderUserId ? (await this.prisma.user.findUnique({ where: { id: job.activeProviderUserId } }))?.email : job.invitations.find((row) => row.role === 'provider')?.email);
    const issued = await this.issueToken();
    await this.prisma.jobInvitation.create({
      data: {
        jobChatId: jobId,
        role,
        tokenHash: issued.hash,
        email: email || null,
        name: previous[0]?.name || null,
        expiresAt: this.expiry(INVITE_DAYS),
      },
    });
    const link = this.link(issued.token);
    await this.mail(email, 'Your BuildMyHouse job chat', link);
    return { link, whatsapp: this.whatsapp(`${job.title}: ${link}`) };
  }

  async dismissFlag(flagId: string) {
    await this.prisma.contactShareFlag.update({ where: { id: flagId }, data: { dismissedAt: new Date() } });
    return { ok: true };
  }

  async revoke(invitationId: string) {
    await this.prisma.jobInvitation.update({ where: { id: invitationId }, data: { revokedAt: new Date() } });
    return { ok: true };
  }

  async summary() {
    const events = await this.prisma.jobChatEvent.groupBy({ by: ['type'], _count: { _all: true } });
    return Object.fromEntries(events.map((row) => [row.type, row._count._all]));
  }

  private present(job: any, messages: any[], viewer: Viewer, providerVerified = false) {
    const visible = messages.filter((message) => canSeeMessage(viewer, message, job.homeownerUserId));
    const agreement = [...job.agreements].sort((a, b) => b.version - a.version)[0] || null;
    const approvalIds = agreement?.approvals?.map((row: any) => row.userId) || [];
    const money = agreement
      ? viewer.role === 'provider'
        ? providerMoneyView(agreement.contractorAmount, agreement.stages)
        : priceBreakdown(agreement.contractorAmount, agreement.stages)
      : null;
    return {
      id: job.id,
      reference: job.reference,
      title: job.title,
      serviceCategory: job.serviceCategory,
      city: job.city,
      state: job.state,
      urgency: job.urgency,
      status: job.status,
      inspectionChoice: job.inspectionChoice,
      inspectionFee: viewer.role === 'provider' ? undefined : job.inspectionFee,
      projectId: job.projectId,
      closed: Boolean(job.closedAt),
      viewerRole: viewer.role,
      providerVerified,
      fundingDeclaredAt: job.fundingDeclaredAt,
      fundingConfirmedAt: job.fundingConfirmedAt,
      fundingAmount: viewer.role === 'provider' ? undefined : job.fundingAmount,
      payLine: viewer.role === 'provider' ? PROVIDER_PAY_LINE : HOMEOWNER_PAY_LINE,
      monitoringLine: MONITORING_LINE,
      messages: visible.map((message) => ({
        id: message.id,
        senderId: message.senderId,
        mine: message.senderId === viewer.userId,
        senderName: message.visibility === 'admins' ? 'Internal note' : message.type === 'system' || message.type === 'card' ? 'BuildMyHouse' : message.sender?.fullName,
        type: message.type,
        content: message.content,
        visibility: message.visibility,
        createdAt: message.createdAt,
      })),
      agreement: agreement ? {
        id: agreement.id,
        version: agreement.version,
        status: agreement.status,
        title: agreement.title,
        scope: agreement.scope,
        exclusions: agreement.exclusions,
        materialsBy: agreement.materialsBy,
        aiGenerated: agreement.aiGenerated,
        approvedByMe: approvalIds.includes(viewer.userId),
        bothApproved: this.bothApproved(job, approvalIds),
        approvals: viewer.role === 'admin' ? approvalIds : undefined,
        money,
      } : null,
      flags: viewer.role === 'admin' ? job.flags : undefined,
      events: viewer.role === 'admin' ? job.events : undefined,
      invitations: viewer.role === 'admin' ? job.invitations.map((row: any) => ({
        id: row.id,
        role: row.role,
        email: row.email,
        phone: row.phone,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        consumedAt: row.consumedAt,
        declinedAt: row.declinedAt,
      })) : undefined,
    };
  }

  private bothApproved(job: { homeownerUserId: string | null; activeProviderUserId: string | null }, userIds: string[]) {
    return Boolean(job.homeownerUserId && job.activeProviderUserId && userIds.includes(job.homeownerUserId) && userIds.includes(job.activeProviderUserId));
  }

  private async acceptedAgreement(jobId: string) {
    const agreement = await this.prisma.jobAgreement.findFirst({ where: { jobChatId: jobId, status: 'accepted' }, orderBy: { version: 'desc' } });
    if (!agreement) throw new BadRequestException('Both sides have not approved an agreement.');
    return agreement;
  }

  private async providerVerified(userId: string | null) {
    if (!userId) return false;
    const profile = await this.prisma.contractor.findUnique({ where: { userId } });
    return Boolean(profile?.verified);
  }

  private async closeProvider(job: { id: string; conversationId: string; createdByAdminId: string | null; homeownerUserId: string | null }, userId: string, reason: string) {
    await this.prisma.jobParticipant.updateMany({
      where: { jobChatId: job.id, userId, role: 'provider', leftAt: null },
      data: { leftAt: new Date(), leftReason: reason },
    });
    await this.prisma.jobAgreement.updateMany({
      where: { jobChatId: job.id, status: { in: ['draft', 'proposed'] } },
      data: { status: 'invalidated' },
    });
    await this.prisma.jobChat.update({ where: { id: job.id }, data: { activeProviderUserId: null, status: 'finding_replacement' } });
    const sender = job.createdByAdminId || job.homeownerUserId || userId;
    await this.system(job.id, job.conversationId, sender, REPLACEMENT_LINE);
    await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'provider_left', actorId: userId, payload: { reason } } });
  }

  private async ensureParticipant(jobId: string, userId: string, role: string, pendingProvider: boolean) {
    const existing = await this.prisma.jobParticipant.findFirst({ where: { jobChatId: jobId, userId, role, leftAt: null } });
    if (existing) return existing;
    return this.prisma.jobParticipant.create({
      data: { jobChatId: jobId, userId, role, visibleFrom: pendingProvider ? new Date() : new Date(0) },
    });
  }

  private async createParticipantUser(invite: { role: string; name: string | null; jobChat: { serviceCategory: string; city: string; state: string } }, email: string) {
    const role = invite.role === 'provider' ? 'general_contractor' : 'homeowner';
    const user = await this.prisma.user.create({
      data: {
        email,
        fullName: invite.name || email,
        password: await bcrypt.hash(randomBytes(24).toString('hex'), 10),
        role,
        signupSource: 'admin_created',
        signupApp: 'job_chat',
        managedParticipant: true,
        profileSetupCompleted: false,
      },
    });
    if (role === 'general_contractor') {
      await this.prisma.contractor.create({
        data: {
          userId: user.id,
          name: user.fullName,
          specialty: invite.jobChat.serviceCategory,
          location: `${invite.jobChat.city}, ${invite.jobChat.state}`,
          verified: false,
          hiringFee: 0,
          type: 'general_contractor',
          platformKind: 'artisan',
        },
      });
    }
    return user;
  }

  private viewer(job: any, userId: string): Viewer | null {
    if (job.createdByAdminId === userId) return { role: 'admin', userId };
    const member = job.participants.find((row: any) => row.userId === userId);
    if (!member) return null;
    return { role: member.role, userId, participantId: member.id, visibleFrom: member.visibleFrom, leftAt: member.leftAt };
  }

  private async agreementSource(job: { conversationId: string; homeownerUserId: string | null; activeProviderUserId: string | null; participants: { userId: string; role: string; leftAt: Date | null; visibleFrom: Date }[] }) {
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all', type: 'text' },
      orderBy: { createdAt: 'asc' },
    });
    const provider = job.participants.find((row) => row.userId === job.activeProviderUserId && row.role === 'provider' && !row.leftAt);
    return messages
      .filter((message) => {
        if (job.homeownerUserId && message.senderId === job.homeownerUserId) return true;
        if (!provider || message.senderId !== provider.userId) return false;
        return message.createdAt >= provider.visibleFrom;
      })
      .map((message) => message.content)
      .join('\n');
  }

  private async homeownerText(conversationId: string, homeownerUserId: string | null) {
    if (!homeownerUserId) return [];
    const messages = await this.prisma.message.findMany({
      where: { conversationId, senderId: homeownerUserId, type: 'text', visibility: 'all' },
      orderBy: { createdAt: 'asc' },
    });
    return messages.map((message) => message.content);
  }

  private async system(jobId: string, conversationId: string, senderId: string, content: string, type = 'system', payload?: object) {
    if (!senderId) return;
    await this.prisma.message.create({
      data: { conversationId, senderId, content, type, visibility: 'all', payload: payload || undefined },
    });
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { updatedAt: new Date() } });
  }

  private async notifyOthers(job: any, senderId: string) {
    const recipients = job.participants.filter((row: any) => row.userId !== senderId && !row.leftAt);
    for (const recipient of recipients) {
      await this.ws.sendNotification(recipient.userId, {
        type: 'job_chat_message',
        title: 'New message',
        message: 'You have a new message in your job chat.',
        data: { jobChatId: job.id },
      }).catch(() => undefined);
    }
  }

  private async load(id: string) {
    const job = await this.prisma.jobChat.findUnique({
      where: { id },
      include: {
        participants: true,
        invitations: true,
        agreements: { include: { approvals: true }, orderBy: { version: 'desc' } },
        flags: true,
        events: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!job) throw new NotFoundException('Job chat not found.');
    return job;
  }

  private async invite(token: string) {
    const row = await this.prisma.jobInvitation.findUnique({
      where: { tokenHash: sha256(token) },
      include: { jobChat: true },
    });
    if (!row) throw new NotFoundException('This link is not valid.');
    if (row.revokedAt || row.expiresAt < new Date()) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new one.');
    if (row.declinedAt) throw new BadRequestException('This invite was declined.');
    return row;
  }

  private async issueToken() {
    const token = tokenString();
    return { token, hash: sha256(token) };
  }

  private async reference() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reference = `JC${tokenString().slice(0, 6).toUpperCase()}`;
      const existing = await this.prisma.jobChat.findUnique({ where: { reference } });
      if (!existing) return reference;
    }
    return `JC${Date.now().toString(36).toUpperCase()}`;
  }

  private link(token: string) {
    const base = (process.env.JOB_CHAT_PUBLIC_URL || 'https://buildmyhouse.app').replace(/\/$/, '');
    return `${base}/j/${token}`;
  }

  private whatsapp(text: string) {
    return this.whatsappTo(null, text);
  }

  private whatsappTo(phone: string | null, text: string) {
    const digits = String(phone || '').replace(/\D/g, '');
    const target = !digits ? '2348139036559' : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
    return `https://wa.me/${target}?text=${encodeURIComponent(text)}`;
  }

  private expiry(days: number) {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  private waitingMinutes(job: { createdAt: Date; status: string; updatedAt: Date }) {
    if (job.status !== 'awaiting_participant' && job.status !== 'finding_replacement') return 0;
    return Math.floor((Date.now() - job.updatedAt.getTime()) / 60000);
  }

  private matchesFilter(status: string, filter: string) {
    const map: Record<string, string[]> = {
      awaiting_homeowner: ['awaiting_participant'],
      awaiting_artisan: ['awaiting_participant', 'finding_replacement'],
      replacement: ['finding_replacement'],
      agreement: ['agreement_draft', 'awaiting_approval'],
      verification: ['verification_pending'],
      funding: ['funding_pending'],
      converted: ['project_active'],
      closed: ['closed'],
    };
    return (map[filter] || [filter]).includes(status);
  }

  private async mail(to: string | null | undefined, subject: string, text: string) {
    if (!to) return;
    try {
      await this.email.send({ to, subject, text, html: `<p>${text.replace(/\n/g, '<br>')}</p>` });
    } catch {
      // A missed email must not lose the job chat. The admin still has the link.
    }
  }

  private assertEnabled() {
    if (process.env.JOB_CHAT_ENABLED === 'false') throw new ForbiddenException('Job chat is turned off.');
  }
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function tokenString() {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(randomBytes(10), (byte) => alphabet[byte % alphabet.length]).join('');
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
