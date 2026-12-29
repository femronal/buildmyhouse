import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WebSocketService } from '../websocket/websocket.service';
import { buildStageStart, readStageStartRequests } from '../projects/stage-start';
import { netReceived } from '../projects/payment-model';
import {
  CardSide,
  NextStepCandidate,
  inQuietHours,
  jobChatCandidates,
  looksLikeInspectionDone,
  looksLikePayOutside,
  looksLikeQuotePhoto,
  looksLikeStageDone,
  pickCard,
  projectChatCandidates,
  startOfLagosDay,
} from './next-step.cards';

const ACTION_KEYS = new Set(['quote_sent', 'stage_review', 'fund_next_stage', 'changes_asked', 'payout_account']);
const PUSH_KEYS = new Set(['quote_sent', 'fund_next_stage', 'changes_asked']);

@Injectable()
export class NextStepService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ws: WebSocketService,
  ) {}

  async forJob(userId: string, jobId: string) {
    const job = await this.prisma.jobChat.findUnique({
      where: { id: jobId },
      include: {
        agreements: { orderBy: { version: 'desc' }, take: 1, include: { approvals: true } },
        participants: true,
        flags: true,
        events: { orderBy: { createdAt: 'desc' }, take: 40 },
      },
    });
    if (!job) throw new NotFoundException('This job chat was not found.');
    const side = this.jobSide(job, userId);
    if (!side) throw new ForbiddenException('This job chat is not yours.');
    const messages = await this.prisma.message.findMany({
      where: { conversationId: job.conversationId, visibility: 'all' },
      orderBy: { createdAt: 'asc' },
    });
    const agreement = job.agreements[0] || null;
    const approvalIds = agreement?.approvals?.map((row) => row.userId) || [];
    const bothApproved = Boolean(job.homeownerUserId && job.activeProviderUserId && approvalIds.includes(job.homeownerUserId) && approvalIds.includes(job.activeProviderUserId));
    const providerMessages = messages.filter((message) => message.senderId === job.activeProviderUserId);
    const lastImage = [...providerMessages].reverse().find((message) => message.type === 'image');
    const lastVoice = [...providerMessages].reverse().find((message) => message.type === 'audio' || (message.type === 'file' && /\.(webm|m4a|mp3|wav)$/i.test(message.content)));
    const lastText = [...providerMessages].reverse().find((message) => message.type === 'text');
    const homeownerAskedQuote = messages.some((message) => message.senderId === job.homeownerUserId && /\bquote\b/i.test(message.content));
    const photoSignal = job.events.some((event) => event.type === 'signal_photo_quote');
    const unclearSignal = job.events.some((event) => event.type === 'signal_unclear_photo');
    const voiceSignal = job.events.some((event) => event.type === 'signal_voice_quote') || Boolean(lastVoice && lastText && /₦|[0-9]{4,}/.test(lastText.content));
    const bankFlag = (job.flags || []).some((flag) => flag.kind === 'bank' && !flag.dismissedAt)
      || job.events.some((event) => event.type === 'contact_blocked' && (event.payload as { kind?: string } | null)?.kind === 'bank');
    const moneySeen = await this.prisma.nextStepCard.findFirst({
      where: { jobChatId: jobId, userId, cardKey: { in: ['money_gc', 'money_ho'] }, state: { in: ['tapped', 'dismissed', 'done'] } },
    });
    const contractor = job.activeProviderUserId
      ? await this.prisma.contractor.findUnique({ where: { userId: job.activeProviderUserId }, include: { bankAccounts: true } })
      : null;
    const people = await this.people(job);
    const candidates = jobChatCandidates({
      side,
      moneyCard: bankFlag && !moneySeen && !job.fundingConfirmedAt,
      agreementProposed: Boolean(agreement && (agreement.status === 'proposed' || agreement.status === 'draft') && !bothApproved),
      bothApproved,
      hasBankAccount: Boolean(contractor?.bankAccounts?.length),
      inspectionAccepted: job.inspectionStatus === 'accepted',
      arrivedAt: Boolean(job.arrivedAt),
      inspectionDoneSignal: Boolean((lastText && looksLikeInspectionDone(lastText.content)) || job.events.some((event) => event.type === 'signal_inspection_done')),
      photoQuote: Boolean(lastImage && !agreement && (photoSignal || homeownerAskedQuote || looksLikeQuotePhoto(messages.map((message) => message.content).join('\n')))),
      unclearPhoto: Boolean(lastImage && !agreement && unclearSignal),
      voiceQuote: Boolean(lastVoice && !agreement && voiceSignal),
      textQuote: Boolean(lastText && /₦|[0-9]{4,}/.test(lastText.content) && !agreement),
      quoteAmount: agreement?.contractorAmount || null,
      providerName: people.providerName,
      funded: Boolean(job.fundingConfirmedAt),
    });
    if (side === 'provider' && lastImage && !agreement) {
      const photo = candidates.find((card) => card.cardKey === 'photo_quote');
      if (photo) {
        photo.payload = { imageMessageId: lastImage.id, imageUrl: lastImage.content };
        photo.body = `${people.homeownerName || 'The homeowner'} asked for your quote. We can read this photo and fill in the quote form for you. You check it before anything is sent.`;
      }
    }
    if (side === 'provider' && lastVoice && !agreement) {
      const voice = candidates.find((card) => card.cardKey === 'voice_quote');
      if (voice) voice.payload = { audioMessageId: lastVoice.id };
    }
    return this.chooseAndStore({
      userId,
      side,
      chatType: 'job',
      jobChatId: jobId,
      conversationId: job.conversationId,
      candidates,
    });
  }

  async forProject(userId: string, role: string, projectId: string, conversationId?: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: {
          orderBy: { order: 'asc' },
          include: { materials: true, teamMembers: true, media: true, documents: true },
        },
        payments: true,
        projectContractors: true,
      },
    });
    if (!project) throw new NotFoundException('This project was not found.');
    const contractor = conversationId
      ? project.projectContractors.find((row) => row.conversationId === conversationId)
      : project.projectContractors[0];
    const chatId = conversationId || contractor?.conversationId;
    if (!chatId) return { card: null };
    const isHomeowner = project.homeownerId === userId;
    const isProvider = contractor?.contractorUserId === userId || role === 'general_contractor' && contractor?.contractorUserId === userId;
    if (!isHomeowner && !isProvider && role !== 'admin') throw new ForbiddenException('This project chat is not yours.');
    const side: CardSide = isHomeowner ? 'homeowner' : 'provider';
    const stages = project.stages.filter((stage) => !contractor?.id || !stage.projectContractorId || stage.projectContractorId === contractor.id);
    const current = stages.find((stage) => stage.status === 'in_progress' || stage.status === 'pending_homeowner_approval')
      || stages.find((stage) => stage.status === 'completed' && stages.some((next) => next.order === stage.order + 1 && next.status === 'not_started'))
      || stages.find((stage) => stage.status === 'not_started')
      || stages[stages.length - 1];
    const next = current ? stages.find((stage) => stage.order === current.order + 1) : null;
    const deposits = stages.map((stage) => Number(stage.depositDue || 0));
    const start = buildStageStart({
      paymentModel: project.paymentModel,
      stages,
      deposits,
      totalPayable: deposits.reduce((sum, value) => sum + value, 0) || Number(project.budget || 0),
      received: netReceived(project.payments),
      requests: readStageStartRequests(project.aiAnalysis),
    });
    const messages = await this.prisma.message.findMany({
      where: { conversationId: chatId, visibility: 'all' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const providerText = messages.filter((message) => message.senderId === contractor?.contractorUserId && message.type === 'text').map((message) => message.content).join('\n');
    const materialsClosed = current
      ? await this.prisma.nextStepCard.findFirst({
        where: { conversationId: chatId, userId, cardKey: 'add_materials', stageId: current.id, state: { in: ['dismissed', 'done', 'ignored', 'tapped'] } },
      })
      : null;
    const hasMaterial = Boolean(current?.materials?.length);
    const hasTeam = Boolean(current?.teamMembers?.length);
    const gcMedia = (current?.media || []).filter((row) => !row.uploadedByUserId || row.uploadedByUserId === contractor?.contractorUserId);
    const hasPhoto = gcMedia.some((row) => /image|photo/i.test(row.type));
    const hasVideo = gcMedia.some((row) => /video/i.test(row.type));
    const hasFile = Boolean(gcMedia.length || current?.documents?.length);
    const pastEstimate = Boolean(current?.startDate && current.estimatedDuration && this.pastDuration(current.startDate, current.estimatedDuration));
    const candidates = projectChatCandidates({
      side,
      stageId: current?.id,
      stageName: current?.name,
      stageNumber: current ? current.order : 1,
      stageStatus: current?.status,
      hasMaterial,
      hasTeam,
      hasFile,
      hasPhoto,
      hasVideo,
      stageDoneSignal: looksLikeStageDone(providerText),
      pastEstimate,
      materialsCardClosed: Boolean(materialsClosed || hasMaterial),
      nextStageId: next?.id,
      nextStageNumber: next?.order,
      nextStageFunded: Boolean(start && start.stageId === next?.id ? start.funded : next && next.status !== 'not_started'),
      payByStage: project.paymentModel === 'pay_by_stage',
      scopeAgreed: contractor ? Boolean(contractor.scopeStatus === 'agreed' || (contractor.homeownerApprovedAt && contractor.contractorApprovedAt)) : true,
    });
    return this.chooseAndStore({
      userId,
      side,
      chatType: 'project',
      conversationId: chatId,
      candidates,
    });
  }

  async record(userId: string, cardId: string, action: 'tapped' | 'dismissed' | 'tutorial' | 'done' | 'ignored') {
    const card = await this.prisma.nextStepCard.findUnique({ where: { id: cardId } });
    if (!card || card.userId !== userId) throw new ForbiddenException('This card is not yours.');
    const data = action === 'tutorial'
      ? { tutorialOpened: true }
      : { state: action === 'tapped' ? 'tapped' : action };
    return this.prisma.nextStepCard.update({ where: { id: cardId }, data });
  }

  async adminForJob(jobId: string) {
    const job = await this.prisma.jobChat.findUnique({ where: { id: jobId }, select: { id: true, projectId: true, conversationId: true, homeownerUserId: true, activeProviderUserId: true } });
    if (!job) throw new NotFoundException('This job chat was not found.');
    const projectChat = job.projectId
      ? await this.prisma.projectContractor.findFirst({ where: { projectId: job.projectId }, select: { conversationId: true } })
      : null;
    const cards = await this.prisma.nextStepCard.findMany({
      where: {
        OR: [
          { jobChatId: jobId },
          ...(projectChat?.conversationId ? [{ conversationId: projectChat.conversationId }] : []),
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
    const today = startOfLagosDay();
    const pushesToday = cards.filter((card) => card.pushSent && card.updatedAt >= today).length;
    return {
      cards: cards.map((card) => this.adminCard(card, job.homeownerUserId, job.activeProviderUserId)),
      jobChat: cards.filter((card) => card.chatType === 'job').map((card) => this.adminCard(card, job.homeownerUserId, job.activeProviderUserId)),
      projectChat: cards.filter((card) => card.chatType === 'project').map((card) => this.adminCard(card, job.homeownerUserId, job.activeProviderUserId)),
      pushesToday,
    };
  }

  async adminForProject(projectId: string) {
    const chats = await this.prisma.projectContractor.findMany({ where: { projectId }, select: { conversationId: true, contractorUserId: true } });
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { homeownerId: true } });
    const ids = chats.map((row) => row.conversationId).filter(Boolean) as string[];
    const cards = ids.length
      ? await this.prisma.nextStepCard.findMany({ where: { conversationId: { in: ids } }, orderBy: { createdAt: 'asc' } })
      : [];
    const today = startOfLagosDay();
    return {
      cards: cards.map((card) => this.adminCard(card, project?.homeownerId || null, chats[0]?.contractorUserId || null)),
      pushesToday: cards.filter((card) => card.pushSent && card.updatedAt >= today).length,
    };
  }

  async noteSignal(jobChatId: string, type: string, payload?: Record<string, unknown>) {
    await this.prisma.jobChatEvent.create({ data: { jobChatId, type, payload: payload as any } });
  }

  private async chooseAndStore(input: {
    userId: string;
    side: CardSide;
    chatType: 'job' | 'project';
    jobChatId?: string;
    conversationId?: string;
    candidates: NextStepCandidate[];
  }) {
    const existing = await this.prisma.nextStepCard.findMany({
      where: {
        userId: input.userId,
        ...(input.jobChatId ? { jobChatId: input.jobChatId } : {}),
        ...(input.conversationId && input.chatType === 'project' ? { conversationId: input.conversationId } : {}),
      },
    });
    const today = startOfLagosDay();
    const shownToday = await this.prisma.nextStepCard.count({
      where: {
        userId: input.userId,
        lastShownAt: { gte: today },
        cardKey: { notIn: ['money_gc', 'money_ho'] },
      },
    });
    const allowed: NextStepCandidate[] = [];
    for (const candidate of input.candidates) {
      const prior = existing.filter((row) => row.cardKey === candidate.cardKey && (!candidate.stageId || row.stageId === candidate.stageId));
      const latest = prior.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
      if (latest && ['done', 'ignored'].includes(latest.state) && candidate.oncePerStage) continue;
      if (latest && latest.state === 'dismissed') {
        if (candidate.oncePerStage) continue;
        const age = Date.now() - latest.updatedAt.getTime();
        if (age < 24 * 60 * 60 * 1000 && latest.shownCount >= 1) continue;
      }
      if (input.chatType === 'job' && latest && latest.shownCount >= 3 && latest.state !== 'shown') continue;
      if (!candidate.money && !candidate.actionNow && shownToday >= 3 && (!latest || !latest.lastShownAt || latest.lastShownAt < today)) continue;
      allowed.push(candidate);
    }
    const chosen = pickCard(allowed);
    if (!chosen) return { card: null };
    const latest = existing
      .filter((row) => row.cardKey === chosen.cardKey && (!chosen.stageId || row.stageId === chosen.stageId))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
    const stored = latest && latest.state === 'shown'
      ? await this.prisma.nextStepCard.update({
        where: { id: latest.id },
        data: { lastShownAt: new Date(), shownCount: latest.shownCount + (latest.lastShownAt && latest.lastShownAt >= today ? 0 : 1), reason: chosen.reason },
      })
      : await this.prisma.nextStepCard.create({
        data: {
          chatType: input.chatType,
          jobChatId: input.jobChatId || null,
          conversationId: input.conversationId || null,
          stageId: chosen.stageId || null,
          userId: input.userId,
          side: input.side,
          cardKey: chosen.cardKey,
          reason: chosen.reason,
          shownCount: 1,
          lastShownAt: new Date(),
          state: 'shown',
        },
      });
    if (PUSH_KEYS.has(chosen.cardKey) && !stored.pushSent) {
      await this.maybePush(input.userId, stored.id, chosen);
    }
    return {
      card: {
        id: stored.id,
        cardKey: chosen.cardKey,
        label: chosen.label,
        title: chosen.title,
        body: chosen.body,
        action: chosen.action,
        secondary: chosen.secondary || null,
        showHow: Boolean(chosen.showHow),
        dismissLabel: chosen.dismissLabel || 'Not now',
        stageId: chosen.stageId || null,
        payload: chosen.payload || null,
        money: Boolean(chosen.money),
      },
    };
  }

  private async maybePush(userId: string, cardId: string, card: NextStepCandidate) {
    if (inQuietHours()) return;
    const today = startOfLagosDay();
    const sent = await this.prisma.nextStepCard.count({ where: { userId, pushSent: true, updatedAt: { gte: today } } });
    if (sent >= 2) return;
    await this.ws.sendNotification(userId, {
      type: `next_step_${card.cardKey}`,
      title: card.title,
      message: card.body,
      data: { cardId },
    }).catch(() => undefined);
    await this.prisma.nextStepCard.update({ where: { id: cardId }, data: { pushSent: true } });
  }

  private jobSide(job: { homeownerUserId: string | null; activeProviderUserId: string | null; participants: { userId: string; role: string; leftAt: Date | null }[] }, userId: string): CardSide | null {
    if (job.homeownerUserId === userId) return 'homeowner';
    if (job.activeProviderUserId === userId) return 'provider';
    const participant = job.participants.find((row) => row.userId === userId && !row.leftAt);
    if (participant?.role === 'homeowner') return 'homeowner';
    if (participant?.role === 'provider') return 'provider';
    return null;
  }

  private async people(job: { homeownerUserId: string | null; activeProviderUserId: string | null }) {
    const ids = [job.homeownerUserId, job.activeProviderUserId].filter(Boolean) as string[];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    return {
      homeownerName: users.find((user) => user.id === job.homeownerUserId)?.fullName || 'Homeowner',
      providerName: users.find((user) => user.id === job.activeProviderUserId)?.fullName || null,
    };
  }

  private pastDuration(start: Date, duration: string) {
    const days = Number((duration.match(/(\d+)/) || [])[1] || 0);
    if (!days) return false;
    return Date.now() - start.getTime() > days * 24 * 60 * 60 * 1000;
  }

  private adminCard(card: { id: string; chatType: string; cardKey: string; reason: string; state: string; side: string; userId: string; shownCount: number; tutorialOpened: boolean; pushSent: boolean; lastShownAt: Date | null; createdAt: Date }, homeownerId: string | null, providerId: string | null) {
    return {
      id: card.id,
      chatType: card.chatType,
      cardKey: card.cardKey,
      reason: card.reason,
      state: card.state,
      side: card.side,
      app: card.side === 'provider' ? 'GC APP' : 'HOMEOWNER APP',
      who: card.userId === providerId ? 'GC' : card.userId === homeownerId ? 'Homeowner' : 'Person',
      shownCount: card.shownCount,
      tutorialOpened: card.tutorialOpened,
      pushSent: card.pushSent,
      lastShownAt: card.lastShownAt,
      createdAt: card.createdAt,
    };
  }
}

export { ACTION_KEYS, looksLikePayOutside, looksLikeQuotePhoto };
