import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthService } from '../auth/jwt-auth.service';
import { EmailService } from '../email/email.service';
import { OpenAIService } from '../openai/openai.service';
import { WebSocketService } from '../websocket/websocket.service';
import { VerificationCodeService, CodeChannel } from '../verification-code/verification-code.service';
import { CHAT_CODE_ENFORCED, DEVICE_CODE_TTL_MS } from '../verification-code/chat-code';
import { contactsForJobInvite } from './job-chat.contacts';
import { ChatRemindersService } from '../chat-reminders/chat-reminders.service';
import {
  CONTRACTOR_EMAIL_CODE,
  CONTRACTOR_EMAIL_LINE,
  renderAdminWaitingEmail,
  renderArtisanJobEmail,
} from '../email/templates/job-chat-invite.template';
import { parseFundingAccount, paymentReference } from '../funding/funding-invoice';
import { resolveAdminAppBaseUrl } from '../common/admin-app-url';
import { BMH_PUBLIC_PHONE } from '../common/public-phone';
import {
  matchingCardCopy,
  photoNudgeCopy,
  whatsappFallbackDue,
} from '../start-requests/start-intake';
import { parseAreaAnswer, titleFromHomeStart } from './home-area';
import { checkQuoteLines } from './quote-lines';
import { looksLikeInspectionDone, looksLikePayOutside, looksLikeQuotePhoto } from '../next-step/next-step.cards';
import {
  AgreementInput,
  BANK_BLOCKED_LINE,
  CONTACT_BLOCKED_LINE,
  HOMEOWNER_PAY_LINE,
  HOMEOWNER_VISIT_NOTE,
  MONITORING_LINE,
  PROVIDER_PAY_LINE,
  PROVIDER_VISIT_NOTE,
  REPLACEMENT_LINE,
  Viewer,
  accountRoleFits,
  agreementProblems,
  canConvert,
  canReassign,
  canSeeMessage,
  detectContact,
  blocksSplitNumbers,
  distanceKm,
  draftFromConversation,
  contactAction,
  formatArea,
  inspectionOffer,
  interpretAiDraft,
  normalizeAgreement,
  priceBreakdown,
  pricesAreInSource,
  providerIsSilent,
  providerMoneyView,
  replacementBrief,
  splitContact,
  suggestsDecline,
  withSafetyInspection,
  withSingleInspectionStage,
} from './job-chat.policy';
import { claimedProviderUserId, currentHomeownerInvite, currentProviderInvite, participantFor } from './job-chat.invite';

function blankMissingPrices(draft: {
  scope: string;
  exclusions: string;
  materialsBy: string;
  materialsNote: string;
  stages: { name: string; duration: string; amount: number; doneWhen: string }[];
  questions: string[];
}, title: string, transcript: string, skipInspection: boolean) {
  let stages = (draft.stages || []).filter((stage) => !skipInspection || !/inspect/i.test(stage.name));
  if (stages.length < 2) {
    stages = [
      { name: 'Preparation and materials', duration: 'As agreed', amount: 0, doneWhen: 'Materials are on site and the area is ready.' },
      { name: title || 'The work and handover', duration: 'As agreed', amount: 0, doneWhen: 'The agreed work is finished and the homeowner has checked it.' },
    ];
  }
  const priced = stages.map((stage) => {
    const amount = Math.round(Number(stage.amount) || 0);
    if (amount > 0 && pricesAreInSource(amount, transcript)) return { ...stage, amount };
    return { ...stage, amount: 0 };
  });
  const questions = [...(draft.questions || [])];
  if (priced.some((stage) => !(stage.amount > 0)) && !questions.some((item) => /price|amount|fill/i.test(item))) {
    questions.push('Please fill in any amount that is missing. BuildMyHouse did not add a price.');
  }
  return { ...draft, stages: priced, questions };
}

function writtenQuote(title: string, transcript: string) {
  return {
    scope: transcript.trim().slice(0, 500) || title,
    exclusions: '',
    materialsBy: 'To be agreed',
    materialsNote: '',
    stages: [
      { name: 'Preparation and materials', duration: 'As agreed', amount: 0, doneWhen: 'Materials are on site and the area is ready.' },
      { name: title || 'The work and handover', duration: 'As agreed', amount: 0, doneWhen: 'The agreed work is finished and the homeowner has checked it.' },
    ],
    questions: ['Please fill in any amount that is missing. BuildMyHouse did not add a price.'],
  };
}

const INVITE_DAYS = 7;

@Injectable()
export class JobChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtAuthService,
    private readonly email: EmailService,
    private readonly ws: WebSocketService,
    private readonly openai: OpenAIService,
    private readonly codes?: VerificationCodeService,
    @Optional() private readonly reminders?: ChatRemindersService,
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
    const homeownerLink = this.link(homeownerInvite.token, 'homeowner');
    const providerLink = providerInvite ? this.link(providerInvite.token, 'provider') : null;
    await this.mail(homeownerEmail, 'Your BuildMyHouse job chat', `Open this link and enter the code we send you: ${homeownerLink}\n\nThis link is only for you. Please do not forward it.`);
    if (providerLink) {
      await this.mailArtisanInvite({
        email: providerEmail,
        name: providerName || 'there',
        trade: input.serviceCategory || 'artisan',
        title,
        area: formatArea(city, input.state || ''),
        homeownerWords: '',
        photoCount: 0,
        link: providerLink,
      });
    }
    void this.reminders?.queueLatestInvite(job.id, 'homeowner');
    if (providerInvite) void this.reminders?.queueLatestInvite(job.id, 'provider');
    return {
      id: job.id,
      reference: job.reference,
      status: job.status,
      homeownerLink,
      providerLink,
      homeownerWhatsapp: this.whatsappTo(homeownerPhone, `Open this link and enter the code we send you: ${homeownerLink}`),
      providerWhatsapp: providerLink ? this.whatsappTo(providerPhone, `${title} in ${city}. Open this link and enter the code we send you: ${providerLink}`) : null,
    };
  }

  async createForProjectContractor(adminId: string | null, input: {
    projectId: string;
    projectContractorId: string;
    title: string;
    serviceCategory: string;
    city: string;
    state: string;
    homeownerUserId: string;
    homeownerName?: string | null;
    homeownerEmail?: string | null;
    providerName: string;
    providerEmail: string;
    providerUserId?: string | null;
    alreadyJoined?: boolean;
  }) {
    this.assertEnabled();
    const existing = await this.prisma.jobChat.findUnique({ where: { projectContractorId: input.projectContractorId } });
    if (existing) {
      if (input.alreadyJoined && input.providerUserId) await this.attachJoinedProvider(existing.id, input.providerUserId);
      return { id: existing.id, providerLink: null as string | null, status: existing.status };
    }
    const title = String(input.title || '').trim();
    const city = String(input.city || '').trim();
    if (!title || !city) throw new BadRequestException('The job and the city are required.');
    const providerInvite = await this.issueToken();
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
            urgency: 'soon',
            status: input.alreadyJoined && input.providerUserId ? 'negotiating' : 'awaiting_participant',
            homeownerUserId: input.homeownerUserId,
            activeProviderUserId: input.alreadyJoined && input.providerUserId ? input.providerUserId : null,
            projectContractorId: input.projectContractorId,
            createdByAdminId: adminId,
            participants: {
              create: [
                { userId: input.homeownerUserId, role: 'homeowner', visibleFrom: now },
                ...(input.alreadyJoined && input.providerUserId
                  ? [{ userId: input.providerUserId, role: 'provider', visibleFrom: new Date(0) }]
                  : []),
              ],
            },
            invitations: {
              create: {
                role: 'provider',
                tokenHash: providerInvite.hash,
                email: input.providerEmail.trim().toLowerCase(),
                name: input.providerName.trim() || null,
                expiresAt: this.expiry(INVITE_DAYS),
              },
            },
            events: { create: { type: 'conversation_created', actorId: adminId } },
          },
        },
      },
      include: { jobChat: true },
    });
    const job = created.jobChat!;
    const providerLink = this.link(providerInvite.token, 'provider');
    await this.system(
      job.id,
      job.conversationId,
      adminId || input.homeownerUserId,
      'Arrange the inspection, then send a quote. After the first stage is paid, send the material scope.',
      'system',
      { kind: 'project_join' },
    );
    if (input.homeownerEmail) {
      await this.mail(
        input.homeownerEmail,
        'Your BuildMyHouse job chat',
        `A contractor was added to ${title}. Open Job chats in BuildMyHouse to arrange the inspection and review the quote.`,
      );
    }
    await this.mailArtisanInvite({
      email: input.providerEmail,
      name: input.providerName || 'there',
      trade: input.serviceCategory || 'artisan',
      title,
      area: formatArea(city, input.state || ''),
      homeownerWords: '',
      photoCount: 0,
      link: providerLink,
    });
    void this.reminders?.queueLatestInvite(job.id, 'provider');
    return { id: job.id, providerLink, status: job.status };
  }

  async attachJoinedProvider(jobId: string, userId: string) {
    const job = await this.prisma.jobChat.findUnique({ where: { id: jobId } });
    if (!job || job.status === 'project_active' || job.status === 'closed') return job;
    await this.ensureParticipant(jobId, userId, 'provider', false);
    if (!job.activeProviderUserId || job.activeProviderUserId === userId) {
      await this.prisma.jobChat.update({
        where: { id: jobId },
        data: { activeProviderUserId: userId, status: job.status === 'awaiting_participant' ? 'negotiating' : job.status },
      });
    }
    if (job.projectContractorId) {
      const row = await this.prisma.projectContractor.findUnique({ where: { id: job.projectContractorId } });
      if (row && !row.contractorUserId) {
        await this.prisma.projectContractor.update({
          where: { id: row.id },
          data: { contractorUserId: userId, status: 'joined' },
        });
      }
      if (row?.conversationId) {
        await this.prisma.conversation.update({
          where: { id: row.conversationId },
          data: { participants: { connect: { id: userId } } },
        });
      }
    }
    return this.prisma.jobChat.findUnique({ where: { id: jobId } });
  }

  async createFromStart(input: {
    title: string;
    serviceCategory: string;
    state: string;
    city: string;
    urgency: string;
    homeownerName: string;
    homeownerEmail: string;
    homeownerPhone: string;
    firstMessage: string;
    adminNote?: string;
  }) {
    this.assertEnabled();
    const title = String(input.title || '').trim();
    const city = String(input.city || '').trim();
    const email = String(input.homeownerEmail || '').trim().toLowerCase();
    if (!title || !city) throw new BadRequestException('The job and the city are required.');
    if (!email) throw new BadRequestException('An email address is required.');

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && !accountRoleFits('homeowner', existing.role)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: CONTRACTOR_EMAIL_CODE,
        message: CONTRACTOR_EMAIL_LINE,
      });
    }

    const homeownerInvite = await this.issueToken();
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
            invitations: {
              create: {
                role: 'homeowner',
                tokenHash: homeownerInvite.hash,
                email,
                phone: input.homeownerPhone || null,
                name: input.homeownerName.trim() || null,
                expiresAt: this.expiry(INVITE_DAYS),
              },
            },
            events: { create: { type: 'conversation_created' } },
          },
        },
      },
      include: { jobChat: true },
    });
    const job = created.jobChat!;
    const card = matchingCardCopy(input.homeownerName);
    const nudge = photoNudgeCopy();

    if (existing) {
      await this.seedStartMessages(job.conversationId, existing.id, input.firstMessage, card, nudge);
      await this.prisma.jobInvitation.update({
        where: { tokenHash: homeownerInvite.hash },
        data: { emailLinkOnly: true },
      });
      await this.sendSignInEmail(job.id, email, 'homeowner', homeownerInvite.hash);
      return {
        id: job.id,
        reference: job.reference,
        needsVerification: true,
        inviteToken: null as string | null,
        token: null as string | null,
        checkEmail: true,
      };
    }

    const user = await this.createParticipantUser(
      {
        role: 'homeowner',
        name: input.homeownerName.trim() || email,
        jobChat: { serviceCategory: input.serviceCategory, city, state: input.state },
      },
      email,
    );
    if (input.homeownerPhone) {
      await this.prisma.user.update({ where: { id: user.id }, data: { phone: input.homeownerPhone } });
    }
    await this.ensureParticipant(job.id, user.id, 'homeowner', false);
    await this.prisma.jobChat.update({ where: { id: job.id }, data: { homeownerUserId: user.id } });
    await this.seedStartMessages(job.conversationId, user.id, input.firstMessage, card, nudge);
    if (CHAT_CODE_ENFORCED) {
      await this.prisma.jobInvitation.update({
        where: { tokenHash: homeownerInvite.hash },
        data: { email },
      });
      return {
        id: job.id,
        reference: job.reference,
        needsVerification: true,
        inviteToken: homeownerInvite.token,
        token: null as string | null,
      };
    }
    await this.prisma.jobInvitation.update({
      where: { tokenHash: homeownerInvite.hash },
      data: { consumedAt: now, email },
    });
    await this.prisma.jobChatEvent.create({
      data: { jobChatId: job.id, type: 'participant_joined', actorId: user.id, payload: { role: 'homeowner' } },
    });
    const token = await this.jwt.generateToken(user.id, user.email, user.role, '30d');
    const homeownerApp = (process.env.JOB_CHAT_PUBLIC_URL || 'https://buildmyhouse.app').replace(/\/$/, '');
    await this.mail(
      email,
      'Your BuildMyHouse job chat',
      `Your job chat is open. You can add photos or more details there.\n\n${homeownerApp}/job-chats/${job.id}`,
    );
    return {
      id: job.id,
      reference: job.reference,
      needsVerification: false,
      inviteToken: homeownerInvite.token,
      token,
    };
  }

  async createFromHome(
    userId: string,
    role: string | undefined,
    input: { text?: string; category?: string; photoUrl?: string; clientRequestId?: string },
  ) {
    this.assertEnabled();
    if (role && role !== 'homeowner') throw new ForbiddenException('Only a homeowner can start a job chat from Home.');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== 'homeowner') throw new ForbiddenException('Only a homeowner can start a job chat from Home.');

    const text = String(input.text || '').trim();
    const photoUrl = String(input.photoUrl || '').trim();
    const requestId = String(input.clientRequestId || '').trim();
    if (!text && !photoUrl) throw new BadRequestException('Write a message or add a photo.');

    if (photoUrl && !/^https?:\/\//i.test(photoUrl)) throw new BadRequestException('Add the photo again.');

    const title = titleFromHomeStart(text, Boolean(photoUrl));
    if (text) {
      const contact = detectContact(text) || detectContact(title);
      const action = contact ? contactAction(text) : 'allow';
      const splitNumbers = blocksSplitNumbers(text, []);
      if ((action === 'block' && contact) || splitNumbers) {
        throw new BadRequestException(CONTACT_BLOCKED_LINE);
      }
    }

    if (requestId) {
      const existing = await this.prisma.jobChat.findUnique({ where: { startRequestId: requestId } });
      if (existing) {
        if (existing.homeownerUserId !== userId) throw new ForbiddenException('This job chat is not yours.');
        return { id: existing.id, reference: existing.reference };
      }
    }

    const reference = await this.reference();
    const category = String(input.category || '').trim() || 'General';
    const parsedArea = text ? parseAreaAnswer(text) : null;
    const city = parsedArea?.city || '';
    const state = parsedArea?.state || '';
    const asksArea = !(city && state);
    let created;
    try {
      created = await this.prisma.conversation.create({
        data: {
          kind: 'job',
          jobChat: {
            create: {
              reference,
              title,
              serviceCategory: category,
              state,
              city,
              urgency: 'soon',
              status: 'awaiting_participant',
              homeownerUserId: user.id,
              startRequestId: requestId || null,
              asksArea,
              events: { create: { type: 'conversation_created' } },
            },
          },
        },
        include: { jobChat: true },
      });
    } catch (error) {
      if (requestId) {
        const existing = await this.prisma.jobChat.findUnique({ where: { startRequestId: requestId } });
        if (existing && existing.homeownerUserId === userId) return { id: existing.id, reference: existing.reference };
      }
      throw error;
    }

    const job = created.jobChat!;
    await this.ensureParticipant(job.id, user.id, 'homeowner', false);
    const card = matchingCardCopy(user.fullName, asksArea);
    const nudge = photoNudgeCopy();
    await this.seedStartMessages(job.conversationId, user.id, text, card, nudge, photoUrl || undefined);
    if (text) {
      const contact = detectContact(text);
      if (contact && contactAction(text) === 'flag') {
        await this.prisma.contactShareFlag.create({ data: { jobChatId: job.id, userId: user.id, kind: contact } }).catch(() => undefined);
      }
    }
    await this.prisma.jobChatEvent.create({
      data: { jobChatId: job.id, type: 'participant_joined', actorId: user.id, payload: { role: 'homeowner' } },
    });
    await this.notifyStartStaff({ ...job, city, state }, user.fullName);
    return { id: job.id, reference: job.reference };
  }

  async notifyStartStaff(job: { id: string; title: string; city: string; state: string }, homeownerName: string) {
    const link = `${resolveAdminAppBaseUrl()}/job-chats/${job.id}`;
    const area = [job.city, job.state].filter(Boolean).join(', ');
    const mail = renderAdminWaitingEmail({
      homeownerName,
      title: job.title,
      area,
      link,
    });
    const recipients = await this.adminNotifyEmails();
    await Promise.all(recipients.map((to) => this.mail(to, mail.subject, mail.text, mail.html)));
    const admins = await this.prisma.user.findMany({ where: { role: 'admin' }, select: { id: true } }).catch(() => []);
    if (admins.length) {
      await this.prisma.notification.createMany({
        data: admins.map((row) => ({
          userId: row.id,
          type: 'job_chat_waiting',
          title: 'A homeowner is waiting for an artisan',
          message: `${homeownerName} started ${job.title}${area ? ` in ${area}` : ''}.`,
          data: { jobChatId: job.id },
        })),
      }).catch(() => undefined);
    }
    await this.ws.sendNotificationToRole('admin', {
      type: 'job_chat_waiting',
      title: 'A homeowner is waiting for an artisan',
      message: `${homeownerName} started ${job.title}${area ? ` in ${area}` : ''}.`,
      data: { jobChatId: job.id },
    }).catch(() => undefined);
    return recipients.length > 0 || admins.length > 0;
  }

  async resumeStartChat(jobChatId: string) {
    const job = await this.load(jobChatId);
    if (job.homeownerUserId) {
      return {
        id: job.id,
        reference: job.reference,
        needsVerification: false,
        inviteToken: null as string | null,
        token: null as string | null,
        alreadyOpen: true,
      };
    }
    const previous = currentHomeownerInvite(job);
    const email = (previous?.email || '').trim().toLowerCase();
    if (email) {
      const recent = await this.prisma.jobSignInToken.count({
        where: { jobChatId: job.id, email, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
      });
      if (recent < 3) await this.sendSignInEmail(job.id, email, 'homeowner', previous?.tokenHash, previous?.id);
    }
    return {
      id: job.id,
      reference: job.reference,
      needsVerification: true,
      inviteToken: null as string | null,
      token: null as string | null,
      alreadyOpen: false,
      checkEmail: Boolean(email),
    };
  }

  async list(filter?: string) {
    await this.sweepSilence();
    const jobs = await this.prisma.jobChat.findMany({
      orderBy: { updatedAt: 'asc' },
      include: {
        participants: { orderBy: { joinedAt: 'asc' } },
        flags: { where: { dismissedAt: null } },
        invitations: { orderBy: { createdAt: 'asc' } },
        conversation: {
          include: {
            messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { content: true, createdAt: true, type: true } },
          },
        },
      },
    });
    const today = new Date().toISOString().slice(0, 10);
    const claimedIds = Array.from(new Set(jobs.map((job) => claimedProviderUserId(job)).filter(Boolean))) as string[];
    const claimedUsers = claimedIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: claimedIds } }, select: { id: true, fullName: true } })
      : [];
    const claimedById = new Map(claimedUsers.map((user) => [user.id, user.fullName]));
    const rows = jobs.map((job) => {
      const homeownerInvite = currentHomeownerInvite(job);
      const providerInvite = currentProviderInvite(job);
      const claimedId = claimedProviderUserId(job);
      const providerName = (job.activeProviderUserId ? null : claimedById.get(claimedId || '')) || providerInvite?.name || null;
      const last = job.conversation.messages[0];
      const silentMinutes = Math.floor((Date.now() - job.updatedAt.getTime()) / 60000);
      return {
        id: job.id,
        reference: job.reference,
        title: job.title,
        serviceCategory: job.serviceCategory,
        city: job.city,
        state: job.state,
        area: formatArea(job.city, job.state),
        status: job.status,
        urgency: job.urgency,
        updatedAt: job.updatedAt,
        openFlags: job.flags.length,
        waitingMinutes: this.waitingMinutes(job),
        silentMinutes,
        inspectionDay: job.inspectionDay,
        inspectionStatus: job.inspectionStatus,
        projectId: job.projectId,
        homeownerName: homeownerInvite?.name || 'Homeowner',
        providerName,
        providerOpenedNotAccepted: Boolean(claimedId),
        providerAcceptLabel: claimedId && providerName ? `${providerName} opened the chat but hasn't accepted yet.` : null,
        declined: !job.activeProviderUserId && job.invitations.some((row) => row.role === 'provider' && row.declinedAt),
        homeownerJoined: job.participants.some((row) => row.role === 'homeowner' && !row.leftAt),
        providerJoined: Boolean(job.activeProviderUserId),
        lastMessage: last ? String(last.content).slice(0, 80) : '',
        lastMessageAt: last?.createdAt || job.updatedAt,
      };
    });
    if (!filter) return rows;
    if (filter === 'all') return rows.filter((row) => row.status !== 'closed');
    if (filter === 'attention') {
      return rows.filter((row) => row.status === 'finding_replacement' || row.openFlags > 0 || row.status === 'funding_pending' || row.status === 'verification_pending' || (!row.providerJoined && row.status !== 'closed' && row.status !== 'project_active') || row.silentMinutes >= 15 && row.status !== 'project_active' && row.status !== 'closed');
    }
    if (filter === 'no_reply') return rows.filter((row) => row.silentMinutes >= 15 && row.status !== 'project_active' && row.status !== 'closed');
    if (filter === 'inspection_today') return rows.filter((row) => row.inspectionDay === today && row.inspectionStatus && row.inspectionStatus !== 'rescheduled');
    if (filter === 'declined') return rows.filter((row) => row.declined);
    if (filter === 'awaiting_homeowner') return rows.filter((row) => row.status === 'awaiting_participant' && !row.homeownerJoined);
    if (filter === 'awaiting_artisan') return rows.filter((row) => row.status === 'awaiting_participant' && !row.providerJoined);
    if (filter === 'contact_shared') return rows.filter((row) => row.openFlags > 0);
    return rows.filter((row) => this.matchesFilter(row.status, filter));
  }

  async searchArtisans(query: string) {
    const term = query.trim();
    if (!term) {
      const accounts = await this.prisma.contractor.findMany({
        include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      });
      return accounts.map((row) => ({
        userId: row.userId,
        name: row.name || row.user.fullName,
        trade: row.specialty,
        area: [row.lgaLabel, row.stateLabel].filter(Boolean).join(', ') || row.location || '',
        verified: row.verified,
        email: row.user.email,
        phone: row.user.phone,
        availability: row.availability,
        availabilityConfirmedAt: row.availabilityConfirmedAt,
      }));
    }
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
      availability: row.availability,
      availabilityConfirmedAt: row.availabilityConfirmedAt,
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
        availability: 'unknown',
        availabilityConfirmedAt: null,
      }));
    const needle = term.toLowerCase();
    return [...fromAccounts, ...fromListings]
      .sort((a, b) => this.artisanRank(b, needle) - this.artisanRank(a, needle))
      .slice(0, 8);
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
    const people = await this.people(job);
    const detail = this.present(job, messages, { role: 'admin', userId: adminId }, providerVerified, people);
    const actorIds = Array.from(new Set((detail.events || []).map((event: { actorId?: string | null }) => event.actorId).filter(Boolean))) as string[];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, role: true } })
      : [];
    const byActor = new Map(actors.map((actor) => [actor.id, actor]));
    return {
      ...detail,
      events: (detail.events || []).map((event: { actorId?: string | null }) => {
        const actor = event.actorId ? byActor.get(event.actorId) : null;
        return {
          ...event,
          actorName: actor?.fullName || null,
          actorOps: Boolean(actor && (actor.role === 'admin' || actor.role === 'super_admin')),
        };
      }),
    };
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
    await this.sweepSilence();
    const job = await this.load(id);
    const viewer = this.viewer(job, userId);
    if (!viewer) throw new ForbiddenException('This job chat is not yours.');
    if (viewer.role === 'provider' && viewer.leftAt) {
      return { ended: true, line: 'This job chat is no longer yours.' };
    }
    await this.prisma.message.updateMany({
      where: { conversationId: job.conversationId, senderId: { not: userId }, read: false, visibility: 'all' },
      data: { read: true },
    });
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all' },
      orderBy: { createdAt: 'asc' },
      include: { sender: { select: { id: true, fullName: true, role: true } } },
    });
    const providerVerified = await this.providerVerified(job.activeProviderUserId);
    const people = await this.people(job);
    const paymentAccount = viewer.role === 'provider' ? null : await this.paymentAccount();
    return this.present(job, messages, viewer, providerVerified, people, paymentAccount);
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
      jobChatId: job.id,
      name: invite.name,
      emailLinkOnly: Boolean(invite.emailLinkOnly),
      claimed: Boolean(invite.consumedAt || invite.claimedAt),
      hasEmail: Boolean(invite.email && !invite.email.endsWith('@participants.buildmyhouse.invalid')),
    };
  }

  async requestCode(_token: string, _emailRaw: string, _name?: string) {
    throw new BadRequestException('This chat now opens from the link. Ask for a sign-in email if you need another phone.');
  }

  async verifyCode(_token: string, _emailRaw: string, _code: string) {
    throw new BadRequestException('This chat now opens from the link. Ask for a sign-in email if you need another phone.');
  }

  async resumeInvitation(userId: string, token: string) {
    const row = await this.prisma.jobInvitation.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row) throw new NotFoundException('This link is not valid.');
    this.assertHash(row.tokenHash, sha256(token));
    if (row.revokedAt) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    const job = await this.load(row.jobChatId);
    const member = participantFor(job, userId);
    if (!member || member.leftAt) throw new ForbiddenException('Open this chat from your own link, or ask for a sign-in email.');
    const needsAccept = member.role === 'provider' && job.activeProviderUserId !== userId;
    return { jobChatId: job.id, role: member.role, needsAccept };
  }

  async verificationOptions(token: string, deviceSecret: string) {
    this.requireCodes();
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const invite = await this.invite(token);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    const device = await this.findDevice(invite.id, invite.jobChatId, sha256(deviceSecret));
    const verified = Boolean(device?.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date());
    return { ...this.codes!.options(contacts, verified), role: invite.role, jobChatId: invite.jobChatId, name: invite.name };
  }

  async sendVerification(token: string, deviceSecret: string, channel: CodeChannel, ip: string | null, newPhone?: string, name?: string) {
    this.requireCodes();
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const invite = await this.invite(token);
    await this.fillMissingInviteName(invite.id, invite.name, name);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    return this.codes!.send({
      linkKind: 'job_invitation',
      linkId: invite.id,
      deviceSecretHash: sha256(deviceSecret),
      contacts,
      channel,
      ip,
      newPhone,
    });
  }

  async verificationStatus(token: string, deviceSecret: string, challengeId: string) {
    this.requireCodes();
    await this.invite(token);
    return this.codes!.status(challengeId, sha256(deviceSecret));
  }

  async verifyAndEnter(token: string, deviceSecret: string, challengeId: string, code: string, signedInUserId?: string) {
    this.requireCodes();
    const invite = await this.invite(token);
    const verified = await this.codes!.verify({
      challengeId,
      deviceSecretHash: sha256(deviceSecret),
      code,
      linkKind: 'job_invitation',
      linkId: invite.id,
    });
    if (verified.pendingPhone && verified.userId) {
      // Phone is saved only after the code is correct, inside VerificationCodeService.
    }
    const entered = await this.claimInvitation(token, deviceSecret, signedInUserId, true);
    await this.markDeviceVerified(invite.id, invite.jobChatId, sha256(deviceSecret));
    return entered;
  }

  async signInVerificationOptions(signToken: string, deviceSecret: string) {
    this.requireCodes();
    const invite = await this.inviteFromSignIn(signToken);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    return { ...this.codes!.options(contacts, false), role: invite.role, jobChatId: invite.jobChatId, name: invite.name };
  }

  async signInVerificationStatus(signToken: string, deviceSecret: string, challengeId: string) {
    this.requireCodes();
    await this.loadSignIn(signToken);
    return this.codes!.status(challengeId, sha256(deviceSecret));
  }

  async sendSignInVerification(signToken: string, deviceSecret: string, channel: CodeChannel, ip: string | null, newPhone?: string, name?: string) {
    this.requireCodes();
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const row = await this.loadSignIn(signToken);
    const invite = await this.inviteFromSignIn(signToken);
    await this.fillMissingInviteName(invite.id, invite.name, name);
    const contacts = await contactsForJobInvite(this.prisma, invite);
    return this.codes!.send({
      linkKind: 'job_sign_in',
      linkId: row.id,
      deviceSecretHash: sha256(deviceSecret),
      contacts,
      channel,
      ip,
      newPhone,
    });
  }

  async verifySignInAndEnter(signToken: string, deviceSecret: string, challengeId: string, code: string) {
    this.requireCodes();
    const row = await this.loadSignIn(signToken);
    await this.codes!.verify({
      challengeId,
      deviceSecretHash: sha256(deviceSecret),
      code,
      linkKind: 'job_sign_in',
      linkId: row.id,
    });
    const entered = await this.consumeSignIn(signToken, deviceSecret, true);
    const invite = row.invitationId
      ? await this.prisma.jobInvitation.findUnique({ where: { id: row.invitationId } })
      : null;
    if (invite) await this.markDeviceVerified(invite.id, invite.jobChatId, sha256(deviceSecret));
    return entered;
  }

  async claimInvitation(token: string, deviceSecret: string, signedInUserId?: string, codePassed = false) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const invite = await this.invite(token);
    if (invite.emailLinkOnly && !codePassed) throw new ForbiddenException('Open this chat from the email we sent you.');
    if (CHAT_CODE_ENFORCED && !codePassed) {
      const secretHash = sha256(deviceSecret);
      const device = await this.findDevice(invite.id, invite.jobChatId, secretHash);
      const deviceOk = Boolean(device?.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date());
      if (deviceOk) return this.reopenWithDevice(invite, device!.userId, deviceSecret);
      const intended = invite.role === 'homeowner' ? invite.jobChat.homeownerUserId : invite.jobChat.activeProviderUserId;
      if (!(signedInUserId && intended && intended === signedInUserId)) {
        throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
      }
    }
    const secretHash = sha256(deviceSecret);
    if (invite.consumedAt || invite.claimedAt) {
      const device = await this.findDevice(invite.id, invite.jobChatId, secretHash);
      if (device) return this.reopenWithDevice(invite, device.userId, deviceSecret);
      if (CHAT_CODE_ENFORCED && codePassed) {
        const userId = invite.claimedUserId
          || (invite.role === 'homeowner' ? invite.jobChat.homeownerUserId : invite.jobChat.activeProviderUserId);
        if (!userId) throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
        return this.reopenWithDevice(invite, userId, deviceSecret);
      }
      throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
    }
    if (signedInUserId) {
      const signed = await this.prisma.user.findUnique({ where: { id: signedInUserId } });
      if (signed?.role === 'admin') throw new ForbiddenException('Use your normal login, or ask for a sign-in email.');
    }
    const job = invite.jobChat;
    const chosenId = invite.role === 'homeowner' ? job.homeownerUserId : null;
    const email = (invite.email || '').trim().toLowerCase();
    let user = chosenId ? await this.prisma.user.findUnique({ where: { id: chosenId } }) : null;
    if (!user && email) user = await this.prisma.user.findUnique({ where: { email } });
    if (user?.role === 'admin') throw new ForbiddenException('Use your normal login, or ask for a sign-in email.');
    if (signedInUserId && user && signedInUserId !== user.id) {
      throw new ForbiddenException('This browser is signed in to another account.');
    }
    if (signedInUserId && !user) {
      throw new ForbiddenException('This browser is signed in to another account.');
    }
    if (user && !accountRoleFits(invite.role as 'homeowner' | 'provider', user.role)) {
      throw new ForbiddenException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    if (invite.role === 'homeowner' && job.homeownerUserId && user && job.homeownerUserId !== user.id) {
      throw new ForbiddenException('This chat already belongs to another homeowner.');
    }
    if (invite.role === 'provider' && job.activeProviderUserId && user && job.activeProviderUserId !== user.id) {
      throw new BadRequestException('This job has another artisan now.');
    }
    const created = !user;
    if (!user) {
      const internal = email || `managed.${invite.id}@participants.buildmyhouse.invalid`;
      user = await this.createParticipantUser(invite, internal);
    }
    const claimed = await this.prisma.jobInvitation.updateMany({
      where: { id: invite.id, consumedAt: null, claimedAt: null, revokedAt: null },
      data: { consumedAt: new Date(), claimedAt: new Date(), claimedUserId: user.id, email: email || user.email },
    });
    if (claimed.count !== 1) {
      if (created) await this.prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
      const device = await this.findDevice(invite.id, invite.jobChatId, secretHash);
      if (device) return this.reopenWithDevice(invite, device.userId, deviceSecret);
      throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
    }
    try {
      const earlierProviders = invite.role === 'provider'
        ? await this.prisma.jobParticipant.count({ where: { jobChatId: invite.jobChatId, role: 'provider', leftAt: { not: null } } })
        : 0;
      await this.ensureParticipant(invite.jobChatId, user.id, invite.role === 'provider' ? 'provider' : 'homeowner', earlierProviders > 0);
      if (invite.role === 'homeowner' && !job.homeownerUserId) {
        await this.prisma.jobChat.update({ where: { id: invite.jobChatId }, data: { homeownerUserId: user.id } });
      }
      if (invite.role === 'provider' && invite.jobChat.projectContractorId) {
        await this.attachJoinedProvider(invite.jobChatId, user.id);
      }
      const session = await this.bindDevice(invite.id, invite.jobChatId, user.id, secretHash);
      const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, session.sessionId);
      await this.prisma.jobChatEvent.create({ data: { jobChatId: invite.jobChatId, type: 'participant_joined', actorId: user.id, payload: { role: invite.role } } });
      const needsAccept = invite.role === 'provider' && job.activeProviderUserId !== user.id;
      return { token: accessToken, jobChatId: invite.jobChatId, role: invite.role, needsAccept };
    } catch (error) {
      await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { consumedAt: null, claimedAt: null, claimedUserId: null } });
      if (created) await this.prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
      throw error;
    }
  }

  async reopenInvitation(token: string, deviceSecret: string) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const invite = await this.invite(token);
    const device = await this.findDevice(invite.id, invite.jobChatId, sha256(deviceSecret));
    if (!device) {
      if (CHAT_CODE_ENFORCED) throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
      throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
    }
    if (CHAT_CODE_ENFORCED && !(device.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date())) {
      throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
    }
    return this.reopenWithDevice(invite, device.userId, deviceSecret);
  }

  async requestSignIn(token: string) {
    const invite = await this.invite(token);
    const email = await this.savedInviteEmail(invite);
    if (!email) throw new BadRequestException('This chat has no email on file. Ask BuildMyHouse for a new link.');
    const recent = await this.prisma.jobSignInToken.count({
      where: { invitationId: invite.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (recent >= 3) throw new BadRequestException('Too many sign-in emails. Wait 10 minutes and try again.');
    await this.sendSignInEmail(invite.jobChatId, email, invite.role === 'provider' ? 'provider' : 'homeowner', invite.tokenHash, invite.id);
    return { ok: true };
  }

  async resendSignIn(signToken: string) {
    const hash = sha256(signToken);
    const row = await this.prisma.jobSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!row) throw new NotFoundException('This sign-in link is no longer valid');
    this.assertHash(row.tokenHash, hash);
    const invite = row.invitationId
      ? await this.prisma.jobInvitation.findUnique({ where: { id: row.invitationId } })
      : await this.prisma.jobInvitation.findFirst({ where: { jobChatId: row.jobChatId, email: row.email, revokedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!invite || invite.revokedAt) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    const recent = await this.prisma.jobSignInToken.count({
      where: { invitationId: invite.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (recent >= 3) throw new BadRequestException('Too many sign-in emails. Wait 10 minutes and try again.');
    await this.sendSignInEmail(invite.jobChatId, row.email, invite.role === 'provider' ? 'provider' : 'homeowner', invite.tokenHash, invite.id);
    return { ok: true };
  }

  async consumeSignIn(signToken: string, deviceSecret: string, codePassed = false) {
    if (!deviceSecret || deviceSecret.length < 32) throw new BadRequestException('Open this link in Chrome or Safari.');
    const hash = sha256(signToken);
    const row = await this.prisma.jobSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!row) throw new NotFoundException('This sign-in link is no longer valid');
    this.assertHash(row.tokenHash, hash);
    if (row.consumedAt || row.expiresAt < new Date()) throw new ForbiddenException('This sign-in link is no longer valid');
    if (CHAT_CODE_ENFORCED && !codePassed) {
      return { needsVerification: true, signIn: true };
    }
    const taken = await this.prisma.jobSignInToken.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (taken.count !== 1) throw new ForbiddenException('This sign-in link is no longer valid');
    await this.prisma.jobSignInToken.updateMany({
      where: { jobChatId: row.jobChatId, email: row.email, consumedAt: null, id: { not: row.id } },
      data: { consumedAt: new Date() },
    });
    const invite = row.invitationId
      ? await this.prisma.jobInvitation.findUnique({ where: { id: row.invitationId }, include: { jobChat: true } })
      : await this.prisma.jobInvitation.findFirst({ where: { jobChatId: row.jobChatId, email: row.email, revokedAt: null }, include: { jobChat: true }, orderBy: { createdAt: 'desc' } });
    if (!invite || invite.revokedAt) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    const email = row.email;
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== 'admin' && !accountRoleFits(invite.role as 'homeowner' | 'provider', existing.role)) {
      throw new ForbiddenException('This email already belongs to a different kind of BuildMyHouse account. It was not changed.');
    }
    const user = existing || await this.createParticipantUser(invite, email);
    const jobNow = await this.load(invite.jobChatId);
    if (invite.role === 'homeowner' && jobNow.homeownerUserId && jobNow.homeownerUserId !== user.id) {
      throw new ForbiddenException('This chat already belongs to another homeowner.');
    }
    if (invite.role === 'provider' && jobNow.activeProviderUserId && jobNow.activeProviderUserId !== user.id) {
      throw new BadRequestException('This job has another artisan now.');
    }
    if (!invite.consumedAt) {
      await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { consumedAt: new Date(), claimedAt: new Date(), claimedUserId: user.id } });
    }
    const earlierProviders = invite.role === 'provider'
      ? await this.prisma.jobParticipant.count({ where: { jobChatId: invite.jobChatId, role: 'provider', leftAt: { not: null } } })
      : 0;
    await this.ensureParticipant(invite.jobChatId, user.id, invite.role === 'provider' ? 'provider' : 'homeowner', earlierProviders > 0);
    if (invite.role === 'homeowner' && !jobNow.homeownerUserId) {
      await this.prisma.jobChat.update({ where: { id: invite.jobChatId }, data: { homeownerUserId: user.id } });
    }
    if (invite.role === 'provider' && invite.jobChat.projectContractorId) {
      await this.attachJoinedProvider(invite.jobChatId, user.id);
    }
    const session = await this.bindDevice(invite.id, invite.jobChatId, user.id, sha256(deviceSecret));
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, session.sessionId);
    const job = await this.load(invite.jobChatId);
    const needsAccept = invite.role === 'provider' && job.activeProviderUserId !== user.id;
    return { token: accessToken, jobChatId: invite.jobChatId, role: invite.role, needsAccept };
  }

  async askNewLink(token: string) {
    const row = await this.prisma.jobInvitation.findUnique({ where: { tokenHash: sha256(token) }, include: { jobChat: true } });
    if (!row) throw new NotFoundException('This link is not valid.');
    this.assertHash(row.tokenHash, sha256(token));
    const recent = await this.prisma.jobChatEvent.count({
      where: { jobChatId: row.jobChatId, type: 'new_link_requested', createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (recent >= 3) throw new BadRequestException('BuildMyHouse already has your request. Wait a few minutes.');
    await this.prisma.jobChatEvent.create({ data: { jobChatId: row.jobChatId, type: 'new_link_requested', payload: { role: row.role } } });
    const emails = await this.adminNotifyEmails();
    for (const email of emails) {
      await this.mail(email, 'A job chat needs a new link', `${row.jobChat.title}: someone asked for a new ${row.role} link.`);
    }
    return { ok: true, line: 'BuildMyHouse has your request.' };
  }

  private async reopenWithDevice(invite: { id: string; jobChatId: string; role: string }, userId: string, deviceSecret: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('This chat link is already open on another phone. Ask BuildMyHouse for a new link.');
    const job = await this.load(invite.jobChatId);
    const member = participantFor(job, userId);
    if (!member || member.leftAt) throw new ForbiddenException('This chat is no longer yours.');
    const session = await this.bindDevice(invite.id, invite.jobChatId, userId, sha256(deviceSecret));
    const accessToken = await this.jwt.generateToken(user.id, user.email, user.role, '30d', undefined, session.sessionId);
    const needsAccept = invite.role === 'provider' && job.activeProviderUserId !== userId;
    return { token: accessToken, jobChatId: invite.jobChatId, role: invite.role, needsAccept };
  }

  private async findDevice(invitationId: string, jobChatId: string, secretHash: string) {
    return this.prisma.jobInviteDevice.findFirst({
      where: {
        secretHash,
        revokedAt: null,
        OR: [{ invitationId }, { jobChatId }],
      },
    });
  }

  private async savedInviteEmail(invite: { email: string | null; claimedUserId: string | null; jobChatId: string; role: string }) {
    const fromInvite = (invite.email || '').trim().toLowerCase();
    if (fromInvite && !fromInvite.endsWith('@participants.buildmyhouse.invalid')) return fromInvite;
    const userId = invite.claimedUserId
      || (invite.role === 'homeowner'
        ? (await this.prisma.jobChat.findUnique({ where: { id: invite.jobChatId } }))?.homeownerUserId
        : (await this.prisma.jobChat.findUnique({ where: { id: invite.jobChatId } }))?.activeProviderUserId);
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const email = (user?.email || '').trim().toLowerCase();
    if (!email || email.endsWith('@participants.buildmyhouse.invalid')) return null;
    return email;
  }

  private async bindDevice(invitationId: string, jobChatId: string, userId: string, secretHash: string) {
    const existing = await this.prisma.jobInviteDevice.findFirst({ where: { invitationId, secretHash, revokedAt: null } });
    if (existing) return existing;
    return this.prisma.jobInviteDevice.create({
      data: { invitationId, jobChatId, userId, secretHash, sessionId: randomBytes(32).toString('hex') },
    });
  }

  private async markDeviceVerified(invitationId: string, jobChatId: string, secretHash: string) {
    const device = await this.findDevice(invitationId, jobChatId, secretHash);
    if (!device) return;
    if (device.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date()) return;
    await this.prisma.jobInviteDevice.update({
      where: { id: device.id },
      data: { codeVerifiedAt: new Date(), codeExpiresAt: new Date(Date.now() + DEVICE_CODE_TTL_MS) },
    });
  }

  private async fillMissingInviteName(inviteId: string, current: string | null, name?: string) {
    const next = String(name || '').trim().slice(0, 80);
    if (!next || current) return;
    await this.prisma.jobInvitation.update({ where: { id: inviteId }, data: { name: next } });
  }

  async bindVerifiedInviteDevice(jobChatId: string, userId: string, deviceSecret: string) {
    if (!deviceSecret || deviceSecret.length < 32) return;
    const invite = await this.prisma.jobInvitation.findFirst({
      where: { jobChatId, role: 'provider', revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!invite) return;
    const secretHash = sha256(deviceSecret);
    await this.bindDevice(invite.id, jobChatId, userId, secretHash);
    await this.markDeviceVerified(invite.id, jobChatId, secretHash);
  }

  private requireCodes() {
    if (!this.codes) throw new BadRequestException('Verification is not available.');
  }

  private async loadSignIn(signToken: string) {
    const hash = sha256(signToken);
    const row = await this.prisma.jobSignInToken.findUnique({ where: { tokenHash: hash } });
    if (!row) throw new NotFoundException('This sign-in link is no longer valid');
    this.assertHash(row.tokenHash, hash);
    if (row.expiresAt < new Date()) throw new ForbiddenException('This sign-in link is no longer valid');
    return row;
  }

  private async inviteFromSignIn(signToken: string) {
    const row = await this.loadSignIn(signToken);
    const invite = row.invitationId
      ? await this.prisma.jobInvitation.findUnique({ where: { id: row.invitationId }, include: { jobChat: true } })
      : await this.prisma.jobInvitation.findFirst({ where: { jobChatId: row.jobChatId, email: row.email, revokedAt: null }, include: { jobChat: true }, orderBy: { createdAt: 'desc' } });
    if (!invite || invite.revokedAt) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    return invite;
  }

  private async sendSignInEmail(jobChatId: string, email: string, role: 'homeowner' | 'provider', invitationHash?: string, invitationId?: string) {
    if (!email || email.endsWith('@participants.buildmyhouse.invalid')) return;
    const token = randomBytes(32).toString('hex');
    const invite = invitationId
      ? { id: invitationId }
      : invitationHash
        ? await this.prisma.jobInvitation.findUnique({ where: { tokenHash: invitationHash } })
        : await this.prisma.jobInvitation.findFirst({ where: { jobChatId, role, revokedAt: null }, orderBy: { createdAt: 'desc' } });
    await this.prisma.jobSignInToken.create({
      data: {
        jobChatId,
        invitationId: invite?.id || null,
        email,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    const base = role === 'provider'
      ? (process.env.JOB_CHAT_PROVIDER_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '')
      : (process.env.JOB_CHAT_PUBLIC_URL || 'https://buildmyhouse.app').replace(/\/$/, '');
    const link = `${base}/s/${token}`;
    const sent = await this.email.send({
      to: email,
      subject: 'Open my chat',
      text: `Open this link and enter the code we send you:\n\n${link}\n\nThis link works once and lasts 30 minutes.`,
      html: `<p><a href="${link}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:15px;font-weight:700;">Open my chat</a></p><p>${link}</p><p>Open this link and enter the code we send you. This link works once and lasts 30 minutes.</p>`,
    }).catch(() => false);
    if (!sent) throw new BadRequestException('The sign-in email was not sent. Try again.');
  }

  async accept(userId: string, jobId: string) {
    const job = await this.load(jobId);
    const member = participantFor(job, userId);
    if (!member || member.leftAt || member.role !== 'provider') throw new ForbiddenException('Accept this job from your own invite.');
    if (job.activeProviderUserId && job.activeProviderUserId !== userId) {
      throw new BadRequestException('This job has another artisan now.');
    }
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: { activeProviderUserId: userId, status: 'negotiating' },
    });
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const first = (person?.fullName || 'Your artisan').split(' ')[0];
    await this.system(jobId, job.conversationId, userId, `${first} joined your job`, 'system', { kind: 'provider_joined' });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'provider_accepted', actorId: userId } });
    await this.notice(job, 'accepted', 'An artisan joined', `${first} joined ${job.title}.`);
    return { ok: true };
  }

  async decline(userId: string, jobId: string, reason?: string) {
    const job = await this.load(jobId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    const member = participantFor(job, userId);
    if (!member || member.leftAt || member.role !== 'provider') throw new ForbiddenException('You are not the artisan on this job.');
    await this.closeProvider(job, userId, reason || 'declined');
    await this.notice(job, 'decline', 'An artisan declined', `${job.title}: the artisan declined this job.`, userId);
    return { ok: true };
  }

  async declineToken(token: string, reason?: string, deviceSecret?: string, userId?: string) {
    const invite = await this.invite(token);
    if (invite.role !== 'provider') throw new BadRequestException('Only the invited artisan can decline.');
    if (CHAT_CODE_ENFORCED && (invite.consumedAt || invite.claimedAt)) {
      const device = deviceSecret ? await this.findDevice(invite.id, invite.jobChatId, sha256(deviceSecret)) : null;
      const verified = Boolean(device?.codeVerifiedAt && device.codeExpiresAt && device.codeExpiresAt > new Date());
      const signedIn = Boolean(userId && (invite.claimedUserId === userId || invite.jobChat.activeProviderUserId === userId));
      if (!verified && !signedIn) {
        throw new ForbiddenException({ statusCode: 403, code: 'CODE_REQUIRED', message: 'Enter the code we send you to open this chat.' });
      }
    }
    if (invite.consumedAt || invite.claimedAt) {
      const device = deviceSecret ? await this.findDevice(invite.id, invite.jobChatId, sha256(deviceSecret)) : null;
      const signedIn = userId && (invite.claimedUserId === userId || invite.jobChat.activeProviderUserId === userId);
      if (!device && !signedIn) throw new ForbiddenException('Open this chat from your own phone, or ask for a sign-in email.');
    }
    const job = await this.load(invite.jobChatId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    await this.prisma.jobInvitation.update({ where: { id: invite.id }, data: { declinedAt: new Date(), consumedAt: new Date() } });
    const leavingId = job.activeProviderUserId || invite.claimedUserId;
    if (leavingId) {
      await this.prisma.jobInviteDevice.updateMany({
        where: { jobChatId: job.id, userId: leavingId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (job.activeProviderUserId) await this.closeProvider(job, job.activeProviderUserId, reason || 'declined');
    else {
      if (invite.claimedUserId) {
        await this.prisma.jobParticipant.updateMany({
          where: { jobChatId: job.id, userId: invite.claimedUserId, role: 'provider', leftAt: null },
          data: { leftAt: new Date(), leftReason: reason || 'declined' },
        });
      }
      await this.prisma.jobChat.update({ where: { id: job.id }, data: { status: 'finding_replacement', activeProviderUserId: null } });
      if (job.createdByAdminId) await this.system(job.id, job.conversationId, job.createdByAdminId, REPLACEMENT_LINE, 'system', { kind: 'finding_replacement' });
    }
    await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'provider_declined', payload: { reason: reason || null } } });
    await this.notice(job, 'decline', 'An artisan declined', `${job.title}: the artisan declined this job.`, job.activeProviderUserId || undefined);
    return { ok: true };
  }

  async replace(adminId: string, jobId: string, input: { providerUserId?: string; providerName?: string; providerEmail?: string; providerPhone?: string; reason?: string }) {
    const job = await this.load(jobId);
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    const leavingId = job.activeProviderUserId || currentProviderInvite(job)?.claimedUserId || null;
    if (leavingId) {
      await this.prisma.jobInviteDevice.updateMany({
        where: { jobChatId: jobId, userId: leavingId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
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
    const previousInvite = job.invitations.some((row) => row.role === 'provider' && !row.declinedAt && !row.revokedAt);
    if (job.activeProviderUserId) await this.closeProvider(job, job.activeProviderUserId, input.reason || 'replaced');
    else if (leavingId) {
      await this.prisma.jobParticipant.updateMany({
        where: { jobChatId: jobId, userId: leavingId, role: 'provider', leftAt: null },
        data: { leftAt: new Date(), leftReason: input.reason || 'replaced' },
      });
    }
    await this.prisma.jobInvitation.updateMany({
      where: { jobChatId: jobId, role: 'provider', revokedAt: null, declinedAt: null },
      data: { revokedAt: new Date() },
    });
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
    const photoCount = await this.prisma.message.count({
      where: {
        conversationId: job.conversationId,
        type: 'image',
        ...(job.homeownerUserId ? { senderId: job.homeownerUserId } : {}),
      },
    });
    const written = replacementBrief({ title: job.title, city: job.city, state: job.state, urgency: job.urgency, homeownerText });
    const aiBrief = await this.openai.draftReplacementBrief({
      title: job.title,
      area: formatArea(job.city, job.state),
      urgency: job.urgency,
      homeownerText,
      photoCount,
    });
    const brief = aiBrief || written;
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: {
        status: job.activeProviderUserId || previousInvite ? 'finding_replacement' : 'awaiting_participant',
        activeProviderUserId: null,
        providerBrief: brief,
      },
    });
    const link = this.link(issued.token, 'provider');
    await this.mailArtisanInvite({
      email,
      name: name || 'there',
      trade: job.serviceCategory || 'artisan',
      title: job.title,
      area: formatArea(job.city, job.state),
      homeownerWords: homeownerText,
      photoCount,
      link,
    });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'reassignment_started', actorId: adminId, payload: { providerUserId: input.providerUserId || null } } });
    void this.reminders?.queueLatestInvite(jobId, 'provider');
    return { providerLink: link, providerWhatsapp: this.whatsappTo(phone, `${job.title} in ${job.city}. ${link}`) };
  }

  async send(userId: string, jobId: string, content: string, type: string, actorRole?: string, payload?: Record<string, unknown>) {
    const job = await this.load(jobId);
    if (job.closedAt) throw new ForbiddenException('This job chat is closed.');
    const viewer = actorRole === 'admin' ? { role: 'admin' as const, userId, leftAt: null } : this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot send messages in this job chat.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) {
      throw new ForbiddenException('You are not the artisan on this job.');
    }
    const burst = await this.prisma.message.count({
      where: { conversationId: job.conversationId, senderId: userId, createdAt: { gte: new Date(Date.now() - 60 * 1000) } },
    });
    if (burst >= 20) throw new BadRequestException('Too many messages. Wait a minute and try again.');
    const clientMessageId = String(payload?.clientMessageId || '').trim();
    if (clientMessageId) {
      const already = await this.prisma.message.findFirst({
        where: { conversationId: job.conversationId, senderId: userId, payload: { path: ['clientMessageId'], equals: clientMessageId } },
      });
      if (already) return { ok: true, messageId: already.id, suggestDecline: false };
    }
    if ((type || 'text') === 'text') {
      const duplicate = await this.prisma.message.findFirst({
        where: {
          conversationId: job.conversationId,
          senderId: userId,
          type: 'text',
          content,
          createdAt: { gte: new Date(Date.now() - 10 * 1000) },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (duplicate) return { ok: true, messageId: duplicate.id, suggestDecline: false };
    }
    const unlocked = Boolean(job.fundingConfirmedAt) && await this.providerVerified(job.activeProviderUserId);
    const checkingContact = !unlocked && (type === 'text' || type === 'file');
    const recentRows = checkingContact
      ? await this.prisma.message.findMany({
        where: { conversationId: job.conversationId, type: 'text', visibility: 'all' },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { content: true, senderId: true },
      })
      : [];
    const recent = recentRows.map((row) => row.content).join('\n');
    const ownRecent = checkingContact && type === 'text'
      ? await this.prisma.message.findMany({
        where: {
          conversationId: job.conversationId,
          senderId: userId,
          type: 'text',
          visibility: 'all',
          createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        },
        orderBy: { createdAt: 'asc' },
        select: { content: true },
      })
      : [];
    const contact = checkingContact ? detectContact(content, recent) : null;
    const splitNumbers = checkingContact && type === 'text' && blocksSplitNumbers(content, ownRecent.map((row) => row.content));
    const action = splitNumbers ? 'block' : contact ? contactAction(content, recent) : 'allow';
    const contactKind = splitNumbers ? 'phone' : contact;
    if (action === 'block' && contactKind) {
      await this.prisma.contactShareFlag.create({ data: { jobChatId: jobId, userId, kind: contactKind } });
      await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'contact_blocked', actorId: userId, payload: { kind: contactKind } } });
      return {
        ok: false,
        code: contactKind === 'bank' ? 'bank_blocked' : 'contact_blocked',
        kind: contactKind,
        message: contactKind === 'bank' ? BANK_BLOCKED_LINE : CONTACT_BLOCKED_LINE,
      };
    }
    if (action === 'flag' && contact) {
      await this.prisma.contactShareFlag.create({ data: { jobChatId: jobId, userId, kind: contact } });
    }
    const message = await this.prisma.message.create({
      data: { conversationId: job.conversationId, senderId: userId, content, type: type || 'text', visibility: 'all', payload: payload ? (payload as Prisma.InputJsonValue) : undefined },
    });
    await this.prisma.conversation.update({ where: { id: job.conversationId }, data: { updatedAt: new Date() } });
    if (job.asksArea && viewer.role === 'homeowner' && (!String(job.city || '').trim() || !String(job.state || '').trim())) {
      await this.captureHomeArea(job, type || 'text', content, payload);
    }
    this.ws.emitNewMessage(job.conversationId, { id: message.id, senderId: userId, content: message.content, type: message.type, createdAt: message.createdAt });
    await this.noteChatSignals(job, userId, viewer.role, type || 'text', content);
    await this.notifyOthers(job, userId);
    if (type === 'text' || type === 'image' || type === 'file') {
      await this.notice(job, 'message', 'New message in your job chat', `${job.title}: you have a new message.`, userId);
    }
    if ((type || 'text') !== 'system' && (type || 'text') !== 'card') {
      void this.reminders?.noteMessage({ conversationId: job.conversationId, senderId: userId, messageId: message.id, type: message.type, visibility: 'all' });
    }
    return { ok: true, messageId: message.id, suggestDecline: viewer.role === 'provider' && type === 'text' && suggestsDecline(content) };
  }

  private async noteChatSignals(job: { id: string; conversationId: string; homeownerUserId: string | null }, userId: string, role: string, type: string, content: string) {
    if (role !== 'provider') return;
    if (type === 'text' && looksLikeInspectionDone(content)) {
      await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'signal_inspection_done', actorId: userId } });
    }
    if (type === 'text' && looksLikePayOutside(content)) {
      await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'signal_pay_outside', actorId: userId } });
    }
    if (type === 'image') {
      const asked = job.homeownerUserId
        ? await this.prisma.message.findFirst({
          where: { conversationId: job.conversationId, senderId: job.homeownerUserId, type: 'text', content: { contains: 'quote', mode: 'insensitive' } },
        })
        : null;
      if (asked || looksLikeQuotePhoto(content)) {
        await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'signal_photo_quote', actorId: userId } });
      }
    }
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
    let normalized = withSafetyInspection(normalizeAgreement(input), `${job.title}\n${input.scope || ''}`);
    const bookedFee = job.inspectionStatus && job.inspectionFee ? job.inspectionFee : normalized.inspectionFee;
    if (job.inspectionStatus && job.inspectionFee) normalized = { ...normalized, inspectionChoice: 'required' };
    normalized = withSingleInspectionStage(normalized, bookedFee ?? null);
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
        lineItems: Array.isArray((input as AgreementInput & { lineItems?: unknown }).lineItems)
          ? ((input as AgreementInput & { lineItems?: unknown }).lineItems as Prisma.InputJsonValue)
          : undefined,
        aiGenerated,
        createdById: userId,
      },
    });
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'awaiting_approval', inspectionChoice: normalized.inspectionChoice, inspectionFee: normalized.inspectionFee } });
    await this.system(jobId, job.conversationId, userId, 'An agreement draft is ready to check.', 'system', { kind: `agreement_v${agreement.version}` });
    await this.notice(job, 'agreement', 'An agreement is ready', `${job.title}: an agreement is ready to check.`);
    if (job.homeownerUserId) {
      void this.reminders?.noteAction({
        conversationId: job.conversationId,
        recipient: { userId: job.homeownerUserId },
        item: { type: 'quote', id: agreement.id, version: agreement.version },
        senderName: 'Someone',
        category: job.serviceCategory,
      });
    }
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
    const choice = job.inspectionFee && job.inspectionStatus
      ? 'required'
      : ((job.inspectionChoice as 'required' | 'skipped' | 'undecided') || 'undecided');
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

  async requestReplacement(userId: string, jobId: string) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.role !== 'homeowner') throw new ForbiddenException('Only the homeowner can ask for another artisan.');
    const blocked = canReassign({ fundingDeclaredAt: job.fundingDeclaredAt, projectId: job.projectId });
    if (blocked) throw new BadRequestException(blocked);
    if (job.activeProviderUserId) await this.closeProvider(job, job.activeProviderUserId, 'homeowner_requested');
    else {
      await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'finding_replacement', activeProviderUserId: null } });
      await this.system(jobId, job.conversationId, userId, REPLACEMENT_LINE, 'system', { kind: 'finding_replacement' });
    }
    return { ok: true, status: 'finding_replacement' };
  }

  async proposeInspection(userId: string, jobId: string, input: {
    day: string;
    window: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    landmark?: string;
    fee?: number | null;
  }) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot book this inspection.');
    if (viewer.role === 'provider' && job.activeProviderUserId !== userId) throw new ForbiddenException('You are not the artisan on this job.');
    const day = String(input.day || '').trim();
    const window = String(input.window || '').trim();
    if (!day || !window) throw new BadRequestException('Choose a day and a time.');
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: {
        inspectionChoice: 'required',
        inspectionDay: day,
        inspectionWindow: window,
        inspectionAddress: input.address?.trim() || job.inspectionAddress,
        inspectionLatitude: input.latitude ?? job.inspectionLatitude,
        inspectionLongitude: input.longitude ?? job.inspectionLongitude,
        inspectionLandmark: input.landmark?.trim() || job.inspectionLandmark,
        inspectionStatus: 'proposed',
        inspectionProposedRole: viewer.role,
        ...(input.fee != null && Number.isFinite(Number(input.fee)) && Number(input.fee) >= 0
          ? { inspectionFee: Math.round(Number(input.fee)) }
          : {}),
        enRouteAt: null,
        arrivedAt: null,
      },
    });
    const who = viewer.role === 'provider' ? 'The artisan' : 'The homeowner';
    await this.system(jobId, job.conversationId, userId, `${who} proposed ${day}, ${window}.`, 'system', { kind: `inspection_${day}_${window}`.slice(0, 80) });
    return { ok: true };
  }

  async respondInspection(userId: string, jobId: string, action: 'accept' | 'propose') {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot change this inspection.');
    if (!job.inspectionDay || !job.inspectionWindow) throw new BadRequestException('There is no inspection time to answer.');
    if (action === 'accept') {
      if (job.inspectionProposedRole && viewer.role === job.inspectionProposedRole) {
        throw new BadRequestException('The other person accepts this time.');
      }
      await this.prisma.jobChat.update({ where: { id: jobId }, data: { inspectionStatus: 'accepted' } });
      await this.system(jobId, job.conversationId, userId, `Inspection booked for ${job.inspectionDay}, ${job.inspectionWindow}.`, 'system', { kind: `inspection_accepted_${job.inspectionDay}_${job.inspectionWindow}`.slice(0, 80) });
      await this.system(jobId, job.conversationId, userId, HOMEOWNER_VISIT_NOTE, 'system', { kind: 'visit_pay_homeowner', audience: 'homeowner' });
      await this.system(jobId, job.conversationId, userId, PROVIDER_VISIT_NOTE, 'system', { kind: 'visit_pay_provider', audience: 'provider' });
      return { ok: true, status: 'accepted' };
    }
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { inspectionStatus: 'rescheduled', enRouteAt: null, arrivedAt: null } });
    return { ok: true, status: 'rescheduled' };
  }

  async travel(userId: string, jobId: string, step: 'en_route' | 'arrived') {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.role !== 'provider' || job.activeProviderUserId !== userId) {
      throw new ForbiddenException('Only the artisan on this job can update the visit.');
    }
    if (job.inspectionStatus !== 'accepted') throw new BadRequestException('Book the inspection before heading out.');
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const first = (person?.fullName || 'Your artisan').split(' ')[0];
    if (step === 'en_route') {
      await this.prisma.jobChat.update({ where: { id: jobId }, data: { enRouteAt: new Date() } });
      await this.system(jobId, job.conversationId, userId, `${first} is on the way.`, 'system', { kind: 'en_route' });
      return { ok: true };
    }
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { arrivedAt: new Date() } });
    await this.system(jobId, job.conversationId, userId, `${first} has arrived.`, 'system', { kind: 'arrived' });
    return { ok: true };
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
      let projectId = job.projectId;
      if (verified && !projectId) {
        projectId = job.projectContractorId
          ? await this.attachHostProject(job, agreement)
          : await this.createDraftProject(job, agreement);
      }
      await this.prisma.jobChat.update({
        where: { id: jobId },
        data: { status: verified ? 'funding_pending' : 'verification_pending', projectId },
      });
      await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'agreement_accepted', actorId: userId, payload: { version: agreement.version } } });
      await this.notice(job, 'agreement_accepted', 'The agreement is accepted', `${job.title}: both people accepted the agreement.`);
      if (job.homeownerUserId) {
        void this.reminders?.noteAction({
          conversationId: job.conversationId,
          recipient: { userId: job.homeownerUserId },
          item: { type: 'fund', id: agreement.id, version: agreement.version },
          category: job.serviceCategory,
        });
      }
      void this.reminders?.cancelItem(job.conversationId, 'quote', agreement.id);
    }
    return { ok: true, bothApproved: both };
  }

  async requestChanges(userId: string, jobId: string, agreementId: string) {
    const job = await this.load(jobId);
    if (job.closedAt) throw new ForbiddenException('This job chat is closed.');
    if (job.homeownerUserId !== userId) throw new ForbiddenException('Only the homeowner can ask for changes.');
    if (job.fundingConfirmedAt || job.fundingDeclaredAt) {
      throw new BadRequestException('Payment has already started, so this quotation stays as it is.');
    }
    const agreement = await this.prisma.jobAgreement.findFirst({ where: { id: agreementId, jobChatId: jobId } });
    if (!agreement || agreement.status === 'invalidated' || agreement.status === 'withdrawn') {
      throw new BadRequestException('This quotation is no longer open.');
    }
    if (agreement.status === 'accepted') {
      await this.prisma.jobAgreement.update({ where: { id: agreementId }, data: { status: 'proposed' } });
    }
    await this.prisma.jobAgreementApproval.deleteMany({ where: { agreementId } });
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'awaiting_approval' } });
    await this.system(jobId, job.conversationId, userId, 'The homeowner asked for changes to the quotation.', 'system', { kind: `changes_${agreementId}` });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'changes_requested', actorId: userId, payload: { agreementId } } });
    return { ok: true };
  }

  async suggestQuote(userId: string, jobId: string, input: { transcript?: string; audioBase64?: string; mimeType?: string; imageMessageId?: string; audioMessageId?: string }) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.role !== 'provider' || job.activeProviderUserId !== userId) {
      throw new ForbiddenException('Only the artisan on this job can build the quotation.');
    }
    let voice = '';
    if (input.audioBase64) {
      const audio = Buffer.from(input.audioBase64, 'base64');
      if (audio.length > 8 * 1024 * 1024) throw new BadRequestException('That voice note is too long.');
      voice = (await this.openai.transcribeJobAudio(audio, input.mimeType || 'audio/webm')) || '';
    }
    let photoText = '';
    let unclear = false;
    let lineItems: { item: string; quantity: number | null; unitPrice: number | null; amount: number | null; flag?: string | null; ask?: string | null }[] = [];
    if (input.imageMessageId) {
      const image = await this.prisma.message.findFirst({
        where: { id: input.imageMessageId, conversationId: job.conversationId, type: 'image' },
      });
      if (!image) throw new BadRequestException('That photo is not in this chat.');
      const read = await this.openai.readQuotePhoto(image.content);
      if (!read || read.unclear) {
        unclear = true;
        await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'signal_unclear_photo', actorId: userId, payload: { imageMessageId: image.id } } });
      } else {
        photoText = read.text;
        lineItems = checkQuoteLines(read.lines || [], `${read.text}\n${input.transcript || ''}`);
        await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'signal_photo_quote', actorId: userId, payload: { imageMessageId: image.id } } });
      }
    }
    if (input.audioMessageId && !voice) {
      const note = await this.prisma.message.findFirst({
        where: { id: input.audioMessageId, conversationId: job.conversationId },
      });
      if (note) voice = String((note.payload as { transcript?: string } | null)?.transcript || '');
    }
    const homeowner = (await this.homeownerText(job.conversationId, job.homeownerUserId)).join('\n');
    const providerRows = job.activeProviderUserId
      ? await this.prisma.message.findMany({
        where: { conversationId: job.conversationId, senderId: job.activeProviderUserId, type: 'text', visibility: 'all' },
        orderBy: { createdAt: 'asc' },
        select: { content: true },
      })
      : [];
    const transcript = [homeowner, providerRows.map((row) => row.content).join('\n'), input.transcript || '', voice, photoText].filter(Boolean).join('\n');
    if (unclear) {
      return {
        unclear: true,
        scope: '',
        exclusions: '',
        materialsBy: 'To be agreed',
        materialsNote: '',
        stages: [],
        questions: ['We could not read this photo clearly. Send a clearer photo, or write the quote yourself.'],
        lineItems: [],
        voiceTranscript: voice,
        voiceMissing: Boolean(input.audioBase64) && !voice,
      };
    }
    const suggested = await this.openai.suggestJobQuote({
      title: job.title,
      area: formatArea(job.city, job.state),
      transcript,
      inspectionAlreadySet: Boolean(job.inspectionStatus === 'accepted' || job.arrivedAt),
    });
    const draft = blankMissingPrices(suggested || writtenQuote(job.title, transcript), job.title, transcript, Boolean(job.inspectionStatus === 'accepted' || job.arrivedAt));
    if (!lineItems.length && photoText) lineItems = checkQuoteLines([], photoText);
    return { ...draft, lineItems, photoText, unclear: false, voiceTranscript: voice, voiceMissing: Boolean(input.audioBase64) && !voice };
  }

  async declareFunding(userId: string, jobId: string, amount: number) {
    const job = await this.load(jobId);
    if (job.homeownerUserId !== userId) throw new ForbiddenException('Only the homeowner can say a payment was sent.');
    const agreement = await this.acceptedAgreement(jobId);
    const verified = await this.providerVerified(job.activeProviderUserId);
    if (!verified) throw new BadRequestException('Funding opens once BuildMyHouse has checked the artisan\'s details.');
    const due = priceBreakdown(agreement.contractorAmount, agreement.stages as any).firstStageDue;
    if (round(amount) !== round(due)) throw new BadRequestException('The amount does not match the first stage.');
    if (job.fundingConfirmedAt) return { ok: true, duplicate: true };
    if (job.fundingDeclaredAt && round(job.fundingAmount || 0) === round(amount)) return { ok: true, duplicate: true };
    await this.prisma.jobChat.update({
      where: { id: jobId },
      data: { fundingDeclaredAt: new Date(), fundingAmount: round(amount), status: 'funding_pending' },
    });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'funding_declared', actorId: userId, payload: { amount: round(amount) } } });
    await this.notice(job, 'funding', 'A payment was declared', `${job.title}: the homeowner says the first stage was paid.`);
    return { ok: true, duplicate: false };
  }

  async confirmFunding(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    if (job.fundingConfirmedAt && job.projectId) {
      await this.copyJobChatIntoProject(job, job.projectId);
      return { projectId: job.projectId, duplicate: true };
    }
    if (!job.fundingDeclaredAt) throw new BadRequestException('The homeowner has not said a payment was sent.');
    const agreement = await this.acceptedAgreement(jobId);
    const verified = await this.providerVerified(job.activeProviderUserId);
    const decision = canConvert({
      sameVersionApprovedByBoth: true,
      providerVerified: verified,
      fundingConfirmed: true,
      projectId: null,
    });
    if (decision === 'verification_pending') throw new BadRequestException('BuildMyHouse still needs to check the artisan\'s details before the project can start.');
    const breakdown = priceBreakdown(agreement.contractorAmount, agreement.stages as any);
    const projectId = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM job_chats WHERE id = ${jobId} FOR UPDATE`;
      const current = await tx.jobChat.findUnique({ where: { id: jobId } });
      if (current?.fundingConfirmedAt && current.projectId) return current.projectId;
      if (current?.projectContractorId) {
        return this.confirmHostContractorFunding(tx, job, current, agreement, breakdown, adminId);
      }
      if (current?.projectId) {
        await tx.project.update({
          where: { id: current.projectId },
          data: { status: 'active', paymentConfirmationStatus: 'confirmed', paymentConfirmedAt: new Date(), paymentDeclaredAt: job.fundingDeclaredAt },
        });
        const stages = await tx.stage.findMany({ where: { projectId: current.projectId }, orderBy: { order: 'asc' } });
        const paid = await tx.payment.findFirst({ where: { projectId: current.projectId, status: 'completed' } });
        if (!paid) {
          await tx.payment.create({
            data: {
              projectId: current.projectId,
              stageId: stages[0]?.id,
              homeownerId: job.homeownerUserId,
              amount: breakdown.firstStageDue,
              status: 'completed',
              method: 'declared',
              confirmedById: adminId,
            },
          });
        }
        await tx.conversation.update({ where: { id: job.conversationId }, data: { projectId: current.projectId } });
        await tx.jobChat.update({
          where: { id: jobId },
          data: { status: 'project_active', fundingConfirmedAt: new Date(), fundingAmount: breakdown.firstStageDue },
        });
        await tx.jobChatEvent.create({ data: { jobChatId: jobId, type: 'project_activated', actorId: adminId, payload: { projectId: current.projectId } } });
        return current.projectId;
      }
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
              doneWhen: stage.doneWhen,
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
    if (projectId) await this.copyJobChatIntoProject(job, projectId);
    void this.reminders?.cancelItem(job.conversationId, 'fund', (await this.acceptedAgreement(jobId).catch(() => null))?.id || jobId);
    await this.notice(job, 'payment', 'A payment was confirmed', `${job.title}: the first stage payment was confirmed.`);
    await this.notice(job, 'project', 'The project is open', `${job.title} is now a BuildMyHouse project.`);
    return { projectId, duplicate: false };
  }

  async close(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    await this.prisma.jobChat.update({ where: { id: jobId }, data: { status: 'closed', closedAt: new Date() } });
    await this.system(jobId, job.conversationId, adminId, 'This job chat is closed.');
    void this.reminders?.cancelConversation(job.conversationId);
    return { ok: true };
  }

  async resend(jobId: string, role: 'homeowner' | 'provider', adminId?: string) {
    const job = await this.load(jobId);
    const current = role === 'provider' ? currentProviderInvite(job) : currentHomeownerInvite(job);
    const userId = role === 'homeowner'
      ? (job.homeownerUserId || current?.claimedUserId || null)
      : (job.activeProviderUserId || current?.claimedUserId || null);
    if (role === 'provider' && !userId && !current) {
      throw new BadRequestException('Pick the artisan first with Replace.');
    }
    if (role === 'homeowner' && !userId && !current) {
      throw new BadRequestException('This job has no homeowner invite to send.');
    }
    const user = userId ? await this.prisma.user.findUnique({ where: { id: userId } }) : null;
    const userEmail = (user?.email || '').trim().toLowerCase();
    const email = (userEmail && !userEmail.endsWith('@participants.buildmyhouse.invalid') ? userEmail : null)
      || (current?.email || '').trim().toLowerCase()
      || null;
    const name = user?.fullName || current?.name || null;
    const phone = user?.phone || current?.phone || null;
    const targetInviteIds = (job.invitations || [])
      .filter((row) => row.role === role && !row.revokedAt && (
        (current && row.id === current.id)
        || (userId && row.claimedUserId === userId)
      ))
      .map((row) => row.id);
    if (targetInviteIds.length) {
      await this.prisma.jobInvitation.updateMany({
        where: { id: { in: targetInviteIds } },
        data: { revokedAt: new Date() },
      });
    }
    if (userId) {
      await this.prisma.jobInviteDevice.updateMany({
        where: { jobChatId: jobId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (targetInviteIds.length || email) {
      await this.prisma.jobSignInToken.updateMany({
        where: {
          jobChatId: jobId,
          consumedAt: null,
          OR: [
            ...(targetInviteIds.length ? [{ invitationId: { in: targetInviteIds } }] : []),
            ...(email ? [{ email }] : []),
          ],
        },
        data: { consumedAt: new Date() },
      });
    }
    const issued = await this.issueToken();
    await this.prisma.jobInvitation.create({
      data: {
        jobChatId: jobId,
        role,
        tokenHash: issued.hash,
        email: email || null,
        phone: phone || null,
        name: name || null,
        expiresAt: this.expiry(INVITE_DAYS),
      },
    });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'invitation_reissued', actorId: adminId || null, payload: { role } } });
    const link = this.link(issued.token, role);
    await this.mail(email, 'Your BuildMyHouse job chat', `Open this link and enter the code we send you:\n\n${link}\n\nThis link is only for you. Please do not forward it.`);
    void this.reminders?.queueLatestInvite(jobId, role);
    return { link, whatsapp: this.whatsapp(`${job.title}: ${link}`) };
  }

  async dismissFlag(flagId: string) {
    await this.prisma.contactShareFlag.update({ where: { id: flagId }, data: { dismissedAt: new Date() } });
    return { ok: true };
  }

  async revoke(invitationId: string) {
    const invite = await this.prisma.jobInvitation.update({ where: { id: invitationId }, data: { revokedAt: new Date() } });
    await this.prisma.jobInviteDevice.updateMany({ where: { invitationId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.prisma.jobSignInToken.updateMany({ where: { invitationId, consumedAt: null }, data: { consumedAt: new Date() } });
    return { ok: true, jobChatId: invite.jobChatId };
  }

  async summary() {
    const events = await this.prisma.jobChatEvent.groupBy({ by: ['type'], _count: { _all: true } });
    const counts = Object.fromEntries(events.map((row) => [row.type, row._count._all]));
    const jobs = await this.prisma.jobChat.findMany({
      include: { events: { orderBy: { createdAt: 'asc' } } },
      take: 200,
    });
    const minutes = (from?: Date, to?: Date) => (from && to ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000)) : null);
    const samples = jobs.map((job) => {
      const at = (type: string) => (job.events || []).find((event) => event.type === type)?.createdAt;
      return {
        toReply: minutes(job.createdAt, at('provider_accepted')),
        toAgreement: minutes(job.createdAt, at('agreement_accepted')),
        toPayment: minutes(job.createdAt, at('project_activated')),
      };
    });
    const average = (key: 'toReply' | 'toAgreement' | 'toPayment') => {
      const values = samples.map((row) => row[key]).filter((value): value is number => value != null);
      return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
    };
    return { counts, minutesToReply: average('toReply'), minutesToAgreement: average('toAgreement'), minutesToPayment: average('toPayment') };
  }

  private present(job: any, messages: any[], viewer: Viewer, providerVerified = false, people?: { homeownerName: string; providerName: string | null; homeownerPhone: string | null; providerPhone: string | null }, paymentAccount?: { bankName: string; accountNumber: string; accountName: string } | null) {
    const visible = messages.filter((message) => {
      const payload = message.payload && typeof message.payload === 'object' ? message.payload as { kind?: string; audience?: string } : null;
      if (payload?.audience && viewer.role !== 'admin' && payload.audience !== viewer.role) return false;
      const kind = payload?.kind;
      if (kind === 'brief') return false;
      if (message.type === 'system' && message.content === MONITORING_LINE) return false;
      return canSeeMessage(viewer, message, job.homeownerUserId);
    });
    const joined = visible.filter((message) => message.type === 'system' && /joined/i.test(message.content));
    const keptJoined = joined.find((message) => (message.payload as { kind?: string } | null)?.kind === 'provider_joined') || joined[joined.length - 1];
    const shown = joined.length > 1 ? visible.filter((message) => !joined.includes(message) || message === keptJoined) : visible;
    const agreement = [...(job.agreements || [])].sort((a, b) => b.version - a.version)[0] || null;
    const approvalIds = agreement?.approvals?.map((row: any) => row.userId) || [];
    const money = agreement
      ? viewer.role === 'provider'
        ? providerMoneyView(agreement.contractorAmount, agreement.stages)
        : priceBreakdown(agreement.contractorAmount, agreement.stages)
      : null;
    const photos = messages.filter((message) => message.type === 'image' && message.senderId === job.homeownerUserId);
    const providerJoined = (job.participants || []).find((row: any) => row.userId === job.activeProviderUserId && row.role === 'provider' && !row.leftAt);
    const providerMessages = messages.filter((message) => message.senderId === job.activeProviderUserId && message.type !== 'system' && message.type !== 'card');
    const lastProviderMessageAt = providerMessages.length ? providerMessages[providerMessages.length - 1].createdAt : null;
    const homePin = job.inspectionLatitude != null && job.inspectionLongitude != null
      ? { latitude: Number(job.inspectionLatitude), longitude: Number(job.inspectionLongitude) }
      : this.locationPin(messages, job.homeownerUserId);
    const providerPin = this.locationPin(messages, job.activeProviderUserId);
    const distance = distanceKm(homePin, providerPin);
    const fee = inspectionOffer(distance, job.inspectionFee ?? null);
    return {
      id: job.id,
      conversationId: job.conversationId,
      reference: job.reference,
      title: job.title,
      serviceCategory: job.serviceCategory,
      city: job.city,
      state: job.state,
      area: formatArea(job.city, job.state),
      urgency: job.urgency,
      status: job.status,
      inspectionChoice: job.inspectionChoice,
      inspectionFee: job.inspectionFee,
      inspection: {
        day: job.inspectionDay,
        window: job.inspectionWindow,
        address: job.inspectionAddress,
        latitude: job.inspectionLatitude,
        longitude: job.inspectionLongitude,
        landmark: job.inspectionLandmark,
        status: job.inspectionStatus,
        proposedRole: job.inspectionProposedRole,
        feeLabel: fee.label,
        free: fee.free,
        distanceKm: distance,
      },
      enRouteAt: job.enRouteAt,
      arrivedAt: job.arrivedAt,
      photoCount: photos.length,
      homeownerName: people?.homeownerName || null,
      providerName: people?.providerName || null,
      providerOpenedNotAccepted: Boolean(claimedProviderUserId(job)),
      providerAcceptLabel: claimedProviderUserId(job) && people?.providerName
        ? `${people.providerName} opened the chat but hasn't accepted yet.`
        : null,
      homeownerPhone: viewer.role === 'admin' ? people?.homeownerPhone || null : undefined,
      providerPhone: viewer.role === 'admin' ? people?.providerPhone || null : undefined,
      providerJoinedAt: providerJoined?.joinedAt || null,
      lastProviderMessageAt,
      createdAt: job.createdAt,
      whatsappFallbackUrl:
        viewer.role === 'homeowner' &&
        whatsappFallbackDue(
          new Date(job.createdAt),
          Boolean(job.activeProviderUserId),
          Date.now(),
          Number(process.env.JOB_CHAT_WHATSAPP_FALLBACK_MINUTES || 10),
        )
          ? this.whatsappTo(null, `Hello BuildMyHouse, I need help with ${job.title} in ${job.city}.`)
          : null,
      projectId: job.projectId,
      projectContractorId: job.projectContractorId || null,
      closed: Boolean(job.closedAt),
      viewerRole: viewer.role,
      providerVerified,
      fundingDeclaredAt: job.fundingDeclaredAt,
      fundingConfirmedAt: job.fundingConfirmedAt,
      fundingAmount: viewer.role === 'provider' ? undefined : job.fundingAmount,
      paymentAccount: viewer.role === 'provider' ? undefined : paymentAccount || null,
      paymentCode: viewer.role === 'provider' ? undefined : paymentReference(job.projectId || job.id),
      payLine: viewer.role === 'provider' ? PROVIDER_PAY_LINE : HOMEOWNER_PAY_LINE,
      monitoringLine: MONITORING_LINE,
      providerBrief: viewer.role === 'homeowner' ? undefined : job.providerBrief,
      messages: shown.map((message) => {
        const participant = participantFor(job, message.senderId);
        const senderRole = message.senderId === job.homeownerUserId
          ? 'homeowner'
          : participant?.role === 'provider'
            ? 'provider'
            : message.sender?.role || null;
        const senderName = message.visibility === 'admins'
          ? (message.sender?.fullName || 'Admin')
          : message.type === 'system' || message.type === 'card'
            ? 'BuildMyHouse'
            : senderRole === 'homeowner'
              ? (people?.homeownerName || 'Homeowner')
              : senderRole === 'provider'
                ? (message.senderId === job.activeProviderUserId
                  ? (people?.providerName || message.sender?.fullName || 'Artisan')
                  : (message.sender?.fullName || 'Previous artisan'))
                : message.sender?.fullName;
        return {
          id: message.id,
          senderId: message.senderId,
          mine: message.senderId === viewer.userId,
          senderName,
          senderRole,
          type: message.type,
          content: message.content,
          payload: message.payload || null,
          visibility: message.visibility,
          read: Boolean(message.read),
          createdAt: message.createdAt,
        };
      }),
      agreement: agreement && agreement.status !== 'invalidated' && agreement.status !== 'withdrawn' ? {
        id: agreement.id,
        version: agreement.version,
        status: agreement.status,
        title: agreement.title,
        scope: agreement.scope,
        exclusions: agreement.exclusions,
        materialsBy: agreement.materialsBy,
        aiGenerated: agreement.aiGenerated,
        approvedByMe: approvalIds.includes(viewer.userId),
        changesRequested: shown.some((message) => (
          message.createdAt > agreement.createdAt && (
            (message.senderId === job.homeownerUserId && /please change the agreement/i.test(message.content || ''))
            || (message.payload as { kind?: string } | null)?.kind === `changes_${agreement.id}`
          )
        )),
        homeownerApproved: Boolean(job.homeownerUserId && approvalIds.includes(job.homeownerUserId)),
        bothApproved: this.bothApproved(job, approvalIds),
        approvals: viewer.role === 'admin' ? approvalIds : undefined,
        money,
        lineItems: Array.isArray(agreement.lineItems) ? agreement.lineItems : [],
      } : null,
      flags: viewer.role === 'admin' ? (job.flags || []).map((flag: any) => ({
        id: flag.id,
        kind: flag.kind,
        userId: flag.userId,
        messageId: flag.messageId,
        note: flag.note,
        dismissedAt: flag.dismissedAt,
        createdAt: flag.createdAt,
        personName: flag.userId === job.homeownerUserId
          ? (people?.homeownerName || 'Homeowner')
          : flag.userId === job.activeProviderUserId
            ? (people?.providerName || 'Artisan')
            : 'Someone in the chat',
        personRole: flag.userId === job.homeownerUserId ? 'Homeowner' : flag.userId === job.activeProviderUserId ? 'Artisan' : 'Person',
      })) : undefined,
      previousProviders: viewer.role === 'admin'
        ? (job.participants || []).filter((row: any) => row.role === 'provider' && row.leftAt).map((row: any) => ({ userId: row.userId, leftAt: row.leftAt, leftReason: row.leftReason }))
        : undefined,
      agreementVersions: viewer.role === 'admin'
        ? [...(job.agreements || [])].sort((a, b) => b.version - a.version).map((row: any) => ({ id: row.id, version: row.version, status: row.status }))
        : undefined,
      events: viewer.role === 'admin' ? job.events : undefined,
      invitations: viewer.role === 'admin' ? (job.invitations || []).map((row: any) => ({
        id: row.id,
        role: row.role,
        name: row.name,
        email: row.email,
        phone: row.phone,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        consumedAt: row.consumedAt,
        declinedAt: row.declinedAt,
      })) : undefined,
    };
  }

  private async people(job: any) {
    const claimedId = claimedProviderUserId(job);
    const ids = [job.homeownerUserId, job.activeProviderUserId, claimedId].filter(Boolean);
    const users = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, phone: true } })
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    const homeownerInvite = currentHomeownerInvite(job);
    const providerInvite = currentProviderInvite(job);
    const providerId = job.activeProviderUserId || claimedId;
    return {
      homeownerName: byId.get(job.homeownerUserId)?.fullName || homeownerInvite?.name || 'Homeowner',
      providerName: byId.get(providerId)?.fullName || providerInvite?.name || null,
      homeownerPhone: byId.get(job.homeownerUserId)?.phone || homeownerInvite?.phone || null,
      providerPhone: byId.get(providerId)?.phone || providerInvite?.phone || null,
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
    await this.system(job.id, job.conversationId, sender, REPLACEMENT_LINE, 'system', { kind: 'finding_replacement' });
    await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: 'provider_left', actorId: userId, payload: { reason } } });
    await this.notice(job, 'replacement', 'Finding another artisan', REPLACEMENT_LINE, userId);
    void this.reminders?.cancelUser(userId, job.conversationId);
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
          location: formatArea(invite.jobChat.city, invite.jobChat.state),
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
    const member = participantFor(job, userId);
    if (!member) return null;
    return {
      role: member.role as Viewer['role'],
      userId,
      participantId: member.id,
      visibleFrom: member.visibleFrom as Date,
      leftAt: (member.leftAt as Date | null) || null,
    };
  }

  private async agreementSource(job: { conversationId: string; homeownerUserId: string | null; activeProviderUserId: string | null; participants: { userId: string; role: string; leftAt: Date | null; visibleFrom: Date }[] }) {
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all', type: { in: ['text', 'file'] } },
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

  private async captureHomeArea(
    job: { id: string; city: string; state: string },
    type: string,
    content: string,
    payload?: Record<string, unknown>,
  ) {
    const data: { city?: string; state?: string; inspectionLatitude?: number; inspectionLongitude?: number; inspectionAddress?: string } = {};
    if (type === 'location') {
      const latitude = Number(payload?.latitude);
      const longitude = Number(payload?.longitude);
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        data.inspectionLatitude = latitude;
        data.inspectionLongitude = longitude;
      }
      const address = String(payload?.address || content || '').trim();
      if (address) data.inspectionAddress = address;
      const parsed = parseAreaAnswer(address);
      if (parsed?.city && !String(job.city || '').trim()) data.city = parsed.city;
      if (parsed?.state && !String(job.state || '').trim()) data.state = parsed.state;
    } else if (type === 'text') {
      const parsed = parseAreaAnswer(content);
      if (parsed?.city && !String(job.city || '').trim()) data.city = parsed.city;
      if (parsed?.state && !String(job.state || '').trim()) data.state = parsed.state;
    }
    if (!Object.keys(data).length) return;
    await this.prisma.jobChat.update({ where: { id: job.id }, data });
  }

  private async seedStartMessages(
    conversationId: string,
    senderId: string,
    firstMessage: string,
    card: { title: string; body: string; content: string },
    nudge: { title: string; action: string; content: string },
    photoUrl?: string,
  ) {
    if (firstMessage) {
      await this.prisma.message.create({
        data: {
          conversationId,
          senderId,
          content: firstMessage,
          type: 'text',
          visibility: 'all',
        },
      });
    }
    if (photoUrl) {
      await this.prisma.message.create({
        data: {
          conversationId,
          senderId,
          content: photoUrl,
          type: 'image',
          visibility: 'all',
        },
      });
    }
    await this.prisma.message.create({
      data: {
        conversationId,
        senderId,
        content: card.content,
        type: 'card',
        visibility: 'all',
        payload: { kind: 'intake_matching', title: card.title, body: card.body },
      },
    });
    await this.prisma.message.create({
      data: {
        conversationId,
        senderId,
        content: nudge.content,
        type: 'card',
        visibility: 'all',
        payload: { kind: 'intake_photos', title: nudge.title, action: nudge.action, audience: 'homeowner' },
      },
    });
  }

  private async homeownerText(conversationId: string, homeownerUserId: string | null) {
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        type: 'text',
        visibility: 'all',
        ...(homeownerUserId ? { senderId: homeownerUserId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    return messages.map((message) => message.content);
  }

  private locationPin(messages: any[], userId?: string | null) {
    if (!userId) return null;
    const message = [...messages].reverse().find((row) => row.senderId === userId && row.type === 'location');
    const payload = message?.payload;
    if (!payload || typeof payload !== 'object') return null;
    const latitude = Number((payload as { latitude?: unknown }).latitude);
    const longitude = Number((payload as { longitude?: unknown }).longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return { latitude, longitude };
  }

  private async copyJobChatIntoProject(job: { id: string; conversationId: string; homeownerUserId: string | null; activeProviderUserId: string | null }, projectId: string) {
    if (!job.homeownerUserId || !job.activeProviderUserId) return;
    const candidates = await this.prisma.conversation.findMany({
      where: {
        kind: 'direct',
        projectId,
        participants: { some: { id: job.homeownerUserId } },
      },
      include: { participants: { select: { id: true } } },
    });
    let conversation = candidates.find((row) => row.participants.some((person) => person.id === job.activeProviderUserId));
    if (!conversation) {
      conversation = await this.prisma.conversation.create({
        data: {
          kind: 'direct',
          projectId,
          participants: { connect: [{ id: job.homeownerUserId }, { id: job.activeProviderUserId }] },
        },
        include: { participants: { select: { id: true } } },
      });
    }
    const copied = await this.prisma.message.findFirst({
      where: { conversationId: conversation.id, payload: { path: ['kind'], equals: 'pre_job_imported' } },
    });
    if (copied) return;
    await this.prisma.message.deleteMany({
      where: {
        conversationId: conversation.id,
        OR: [
          { payload: { path: ['importedFromJobChat'], equals: job.id } },
          { payload: { path: ['jobChatId'], equals: job.id } },
        ],
      },
    });
    const source = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all' },
      orderBy: { createdAt: 'asc' },
    });
    for (const message of source) {
      if (message.type === 'system' && /joined this job chat/i.test(message.content || '')) continue;
      let content = message.content;
      let type = message.type === 'card' ? 'text' : message.type;
      if (type === 'location') {
        const pin = message.payload as { address?: string } | null;
        content = pin?.address ? `Location: ${pin.address}` : (content || 'A location was shared.');
        type = 'text';
      }
      if (!content) continue;
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          senderId: message.senderId,
          content,
          type,
          visibility: 'all',
          read: true,
          payload: { importedFromJobChat: job.id, originalId: message.id },
          createdAt: message.createdAt,
        },
      });
    }
    const firstAt = source[0]?.createdAt || new Date();
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: job.homeownerUserId,
        type: 'system',
        content: 'The job has started. New messages belong in this project chat.',
        payload: { kind: 'job_started', jobChatId: job.id },
      },
    });
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: job.homeownerUserId,
        type: 'system',
        content: 'Conversation before this job was paid for.',
        payload: { kind: 'pre_job_imported', jobChatId: job.id },
        createdAt: new Date(firstAt.getTime() - 1000),
      },
    });
    void this.reminders?.cancelConversation(job.conversationId);
  }

  private async paymentAccount() {
    const row = await this.prisma.priceIntelligenceSetting.findUnique({ where: { key: 'funding_payment_account' } });
    return parseFundingAccount(row?.valueJson);
  }

  private async system(jobId: string, conversationId: string, senderId: string, content: string, type = 'system', payload?: { kind?: string; audience?: string }) {
    if (!senderId) return;
    if (payload?.kind) {
      const existing = await this.prisma.message.findFirst({
        where: { conversationId, payload: { path: ['kind'], equals: payload.kind } },
      });
      if (existing) return;
    }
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
        skipEmail: true,
      }).catch(() => undefined);
    }
  }

  private async load(id: string) {
    const job = await this.prisma.jobChat.findUnique({
      where: { id },
      include: {
        participants: { orderBy: { joinedAt: 'asc' } },
        invitations: { orderBy: { createdAt: 'asc' } },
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
    this.assertHash(row.tokenHash, sha256(token));
    if (row.revokedAt) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    if (!row.consumedAt && !row.claimedAt && row.expiresAt < new Date()) throw new ForbiddenException('This link has expired. Ask BuildMyHouse for a new link.');
    if (row.declinedAt) throw new BadRequestException('This invite was declined.');
    return row;
  }

  private async issueToken() {
    const token = randomBytes(32).toString('hex');
    return { token, hash: sha256(token) };
  }

  private assertHash(stored: string, incoming: string) {
    const left = Buffer.from(stored);
    const right = Buffer.from(incoming);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new NotFoundException('This link is not valid.');
    }
  }

  private async reference() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reference = `JC${tokenString().slice(0, 6).toUpperCase()}`;
      const existing = await this.prisma.jobChat.findUnique({ where: { reference } });
      if (!existing) return reference;
    }
    return `JC${Date.now().toString(36).toUpperCase()}`;
  }

  private link(token: string, role: 'homeowner' | 'provider' = 'homeowner') {
    const homeowner = (process.env.JOB_CHAT_PUBLIC_URL || 'https://buildmyhouse.app').replace(/\/$/, '');
    const provider = (process.env.JOB_CHAT_PROVIDER_URL || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
    return `${role === 'provider' ? provider : homeowner}/j/${token}`;
  }

  private whatsapp(text: string) {
    return this.whatsappTo(null, text);
  }

  private whatsappTo(phone: string | null, text: string) {
    const digits = String(phone || '').replace(/\D/g, '');
    const target = !digits ? BMH_PUBLIC_PHONE.waMe : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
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

  private artisanRank(row: { verified?: boolean; availability?: string; availabilityConfirmedAt?: Date | null; trade?: string; area?: string; name?: string }, needle: string) {
    let score = 0;
    if (row.verified) score += 4;
    if (row.availability === 'available' || row.availability === 'available_today') score += 3;
    if (row.availability === 'by_appointment') score += 1;
    if (row.availabilityConfirmedAt && Date.now() - new Date(row.availabilityConfirmedAt).getTime() < 7 * 24 * 60 * 60 * 1000) score += 2;
    const text = `${row.trade || ''} ${row.area || ''} ${row.name || ''}`.toLowerCase();
    if (needle && text.includes(needle)) score += 2;
    return score;
  }

  private async sweepSilence() {
    const minutes = Number(process.env.JOB_CHAT_NO_REPLY_MINUTES || 15);
    const cutoff = new Date(Date.now() - minutes * 60 * 1000);
    const jobs = await this.prisma.jobChat.findMany({
      where: {
        activeProviderUserId: { not: null },
        status: { in: ['negotiating', 'awaiting_participant'] },
        agreements: { none: { status: { in: ['draft', 'proposed', 'accepted'] } } },
      },
      include: {
        participants: { orderBy: { joinedAt: 'asc' } },
        agreements: true,
        conversation: { include: { messages: { where: { type: { notIn: ['system', 'card'] } }, orderBy: { createdAt: 'desc' }, take: 20 } } },
      },
    });
    for (const job of jobs) {
      const provider = (job.participants || []).find((row) => row.userId === job.activeProviderUserId && row.role === 'provider' && !row.leftAt);
      const last = job.conversation?.messages?.find((message) => message.senderId === job.activeProviderUserId) || null;
      if (!providerIsSilent({
        joinedAt: provider?.joinedAt || null,
        lastProviderMessageAt: last?.createdAt || null,
        inspectionStatus: job.inspectionStatus,
        agreementOpen: false,
        minutes,
      })) continue;
      if (provider && provider.joinedAt > cutoff) continue;
      await this.closeProvider(job, job.activeProviderUserId!, 'no_reply');
    }
  }

  private async notice(job: { id: string; title?: string; participants?: { userId: string; leftAt: Date | null }[] }, type: string, subject: string, text: string, exceptUserId?: string) {
    const windowMs = type === 'message' ? 15 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const prior = await this.prisma.jobChatEvent.findFirst({
      where: { jobChatId: job.id, type: `notice_${type}`, createdAt: { gte: new Date(Date.now() - windowMs) } },
    });
    if (prior) return;
    await this.prisma.jobChatEvent.create({ data: { jobChatId: job.id, type: `notice_${type}` } });
    const participants = job.participants || (await this.prisma.jobParticipant.findMany({ where: { jobChatId: job.id } }));
    for (const participant of participants) {
      if (participant.leftAt || participant.userId === exceptUserId) continue;
      const covered = ['message', 'agreement', 'agreement_accepted', 'reminder'].includes(type);
      const user = await this.prisma.user.findUnique({ where: { id: participant.userId }, select: { email: true } });
      if (!covered) await this.mail(user?.email, subject, text);
      await this.ws.sendNotification(participant.userId, {
        type: `job_chat_${type}`,
        title: subject,
        message: text,
        data: { jobChatId: job.id },
        skipEmail: covered,
      }).catch(() => undefined);
    }
  }

  async markRead(userId: string, jobId: string) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot update this job chat.');
    await this.prisma.message.updateMany({
      where: { conversationId: job.conversationId, senderId: { not: userId }, read: false, visibility: 'all' },
      data: { read: true },
    });
    return { ok: true };
  }

  async withdrawAgreement(userId: string, jobId: string, agreementId: string) {
    const job = await this.load(jobId);
    const viewer = this.viewer(job, userId);
    if (!viewer || viewer.leftAt) throw new ForbiddenException('You cannot change this agreement.');
    await this.prisma.jobAgreement.updateMany({
      where: { id: agreementId, jobChatId: jobId, status: { in: ['draft', 'proposed'] } },
      data: { status: 'withdrawn' },
    });
    return { ok: true };
  }

  async getAvailability(userId: string) {
    const contractor = await this.prisma.contractor.findUnique({ where: { userId }, select: { availability: true } });
    return { availability: contractor?.availability || 'unknown' };
  }

  async setAvailability(userId: string, status: string) {
    const allowed = ['available', 'available_today', 'by_appointment', 'busy', 'unavailable', 'unknown'];
    if (!allowed.includes(status)) throw new BadRequestException('Choose an availability.');
    const contractor = await this.prisma.contractor.findUnique({ where: { userId }, select: { id: true } });
    if (!contractor) throw new BadRequestException('Your artisan profile is not ready for availability yet.');
    await this.prisma.contractor.update({
      where: { userId },
      data: { availability: status, availabilityConfirmedAt: new Date() },
    });
    return { ok: true, availability: status };
  }

  async remind(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    await this.reminders?.manual(jobId);
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'reminder_sent', actorId: adminId } });
    return { ok: true };
  }

  async requestVerification(adminId: string, jobId: string) {
    const job = await this.load(jobId);
    await this.notice(job, 'verification', 'Details check is needed', `${job.title} can start after BuildMyHouse checks the artisan's details.`);
    await this.prisma.jobChatEvent.create({ data: { jobChatId: jobId, type: 'verification_requested', actorId: adminId } });
    return { ok: true };
  }

  private async attachHostProject(job: { id: string; conversationId: string; projectContractorId: string | null }, agreement: any) {
    if (!job.projectContractorId) throw new BadRequestException('This job chat is not attached to a project contractor.');
    const row = await this.prisma.projectContractor.findUnique({ where: { id: job.projectContractorId } });
    if (!row) throw new NotFoundException('This contractor is not on the project.');
    await this.writeHostStages(row, agreement);
    await this.prisma.conversation.update({ where: { id: job.conversationId }, data: { projectId: row.projectId } });
    return row.projectId;
  }

  private async writeHostStages(
    row: { id: string; projectId: string },
    agreement: { contractorAmount: number; stages: unknown },
  ) {
    const existing = await this.prisma.stage.count({ where: { projectContractorId: row.id } });
    if (existing) return;
    const breakdown = priceBreakdown(agreement.contractorAmount, agreement.stages as any);
    const last = await this.prisma.stage.findFirst({ where: { projectId: row.projectId }, orderBy: { order: 'desc' } });
    let order = (last?.order || 0) + 1;
    for (const stage of breakdown.stages) {
      await this.prisma.stage.create({
        data: {
          projectId: row.projectId,
          projectContractorId: row.id,
          name: stage.name,
          order,
          status: 'not_started',
          estimatedCost: stage.amount,
          depositDue: stage.depositDue,
          estimatedDuration: stage.duration,
          doneWhen: stage.doneWhen,
        },
      });
      order += 1;
    }
  }

  private async confirmHostContractorFunding(
    tx: any,
    job: { id: string; conversationId: string; homeownerUserId: string | null; fundingDeclaredAt: Date | null },
    current: { projectContractorId: string | null },
    agreement: any,
    breakdown: { firstStageDue: number },
    adminId: string,
  ) {
    if (!current.projectContractorId) throw new BadRequestException('This job chat is not attached to a project contractor.');
    const row = await tx.projectContractor.findUnique({ where: { id: current.projectContractorId } });
    if (!row) throw new NotFoundException('This contractor is not on the project.');
    const existing = await tx.stage.count({ where: { projectContractorId: row.id } });
    if (!existing) {
      const priced = priceBreakdown(agreement.contractorAmount, agreement.stages as any);
      const last = await tx.stage.findFirst({ where: { projectId: row.projectId }, orderBy: { order: 'desc' } });
      let order = (last?.order || 0) + 1;
      for (const stage of priced.stages) {
        await tx.stage.create({
          data: {
            projectId: row.projectId,
            projectContractorId: row.id,
            name: stage.name,
            order,
            status: 'not_started',
            estimatedCost: stage.amount,
            depositDue: stage.depositDue,
            estimatedDuration: stage.duration,
            doneWhen: stage.doneWhen,
          },
        });
        order += 1;
      }
    }
    const stages = await tx.stage.findMany({ where: { projectContractorId: row.id }, orderBy: { order: 'asc' } });
    const first = stages[0];
    const paid = first
      ? await tx.payment.findFirst({ where: { stageId: first.id, status: 'completed' } })
      : null;
    if (!paid) {
      await tx.payment.create({
        data: {
          projectId: row.projectId,
          stageId: first?.id,
          homeownerId: job.homeownerUserId,
          amount: breakdown.firstStageDue,
          status: 'completed',
          method: 'declared',
          confirmedById: adminId,
        },
      });
    }
    if (first) {
      await tx.stage.update({ where: { id: first.id }, data: { status: 'in_progress' } });
    }
    await tx.projectContractor.update({
      where: { id: row.id },
      data: {
        scopeTitle: agreement.title,
        scopeBody: agreement.scope,
        scopeExclusions: agreement.exclusions || null,
        scopeMaterialsBy: agreement.materialsBy || null,
        scopeStages: agreement.stages,
        scopeStatus: 'accepted',
        contractorAmount: agreement.contractorAmount,
        homeownerApprovedAt: new Date(),
        contractorApprovedAt: new Date(),
        status: 'scoped',
      },
    });
    await tx.conversation.update({ where: { id: job.conversationId }, data: { projectId: row.projectId } });
    await tx.jobChat.update({
      where: { id: job.id },
      data: {
        projectId: row.projectId,
        status: 'project_active',
        fundingConfirmedAt: new Date(),
        fundingAmount: breakdown.firstStageDue,
      },
    });
    await tx.jobChatEvent.create({
      data: { jobChatId: job.id, type: 'project_activated', actorId: adminId, payload: { projectId: row.projectId, projectContractorId: row.id } },
    });
    return row.projectId;
  }

  private async createDraftProject(job: any, agreement: any) {
    const breakdown = priceBreakdown(agreement.contractorAmount, agreement.stages as any);
    const project = await this.prisma.project.create({
      data: {
        name: agreement.title,
        address: `${job.city}, ${job.state}`,
        city: job.city,
        state: job.state,
        country: 'Nigeria',
        homeownerId: job.homeownerUserId!,
        generalContractorId: job.activeProviderUserId,
        status: 'draft',
        projectType: 'renovation',
        budget: breakdown.totalPayable,
        paymentModel: 'pay_by_stage',
        managedByAdmin: true,
        stages: {
          create: breakdown.stages.map((stage: any, index: number) => ({
            name: stage.name,
            order: index + 1,
            status: 'not_started',
            estimatedCost: stage.amount,
            depositDue: stage.depositDue,
            estimatedDuration: stage.duration,
            doneWhen: stage.doneWhen,
          })),
        },
      },
    });
    await this.prisma.conversation.update({ where: { id: job.conversationId }, data: { projectId: project.id } });
    return project.id;
  }

  private async mail(to: string | null | undefined, subject: string, text: string, html?: string) {
    if (!to || to.endsWith('@participants.buildmyhouse.invalid')) return;
    try {
      await this.email.send({ to, subject, text, html: html || `<p>${text.replace(/\n/g, '<br>')}</p>` });
    } catch {
      // A missed email must not lose the job chat. The admin still has the link.
    }
  }

  private async mailArtisanInvite(input: {
    email: string | null | undefined;
    name: string;
    trade: string;
    title: string;
    area: string;
    homeownerWords: string;
    photoCount: number;
    link: string;
  }) {
    const mail = renderArtisanJobEmail({
      artisanName: input.name,
      trade: input.trade,
      title: input.title,
      area: input.area,
      homeownerWords: input.homeownerWords,
      photoCount: input.photoCount,
      link: input.link,
    });
    await this.mail(input.email, mail.subject, `${mail.text}\n\n${PROVIDER_PAY_LINE}`, `${mail.html}<p>${PROVIDER_PAY_LINE}</p>`);
  }

  private async adminNotifyEmails() {
    const listed = [
      process.env.ADMIN_NOTIFY_EMAIL,
      process.env.SUPPORT_EMAIL,
      ...(process.env.ADMIN_DASHBOARD_ALLOWED_EMAILS || '').split(','),
    ]
      .map((value) => String(value || '').trim().toLowerCase())
      .filter((value) => value.includes('@'));
    const admins = await this.prisma.user.findMany({
      where: { role: 'admin' },
      select: { email: true },
    }).catch(() => []);
    return Array.from(new Set([...listed, ...admins.map((row) => String(row.email || '').trim().toLowerCase()).filter((value) => value.includes('@'))]));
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
