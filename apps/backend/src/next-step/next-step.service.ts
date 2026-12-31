import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WebSocketService } from '../websocket/websocket.service';
import { buildStageStart, readStageStartRequests } from '../projects/stage-start';
import { netReceived } from '../projects/payment-model';
import { stagesForScope } from '../project-chat/scope-funding';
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
import {
  ContractorHomeJob,
  HomeCard,
  homeownerLabel,
  projectMoney,
  readOnlyStatus,
  sheetForCard,
  shortHomeownerName,
  sortHomeJobs,
  stageView,
} from './contractor-home';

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
    const moneySeen = await this.prisma.nextStepCard.findFirst({
      where: { jobChatId: jobId, userId, cardKey: { in: ['money_gc', 'money_ho'] }, state: { in: ['tapped', 'dismissed', 'done'] } },
    });
    const contractor = job.activeProviderUserId
      ? await this.prisma.contractor.findUnique({ where: { userId: job.activeProviderUserId }, include: { bankAccounts: true } })
      : null;
    const people = await this.people(job);
    const candidates = this.jobChatCards({
      job,
      messages,
      agreement: job.agreements[0] || null,
      side,
      moneySeen: Boolean(moneySeen),
      hasBankAccount: Boolean(contractor?.bankAccounts?.length),
      people,
    });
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
    const stages = contractor
      ? stagesForScope(project.stages, contractor.id, Boolean(contractor.isPrimary)).map((stage) => project.stages.find((row) => row.id === stage.id) || stage)
      : project.stages;
    const current = this.currentProjectStage(stages);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: chatId, visibility: 'all' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const materialsClosed = current
      ? await this.prisma.nextStepCard.findFirst({
        where: { conversationId: chatId, userId, cardKey: 'add_materials', stageId: current.id, state: { in: ['dismissed', 'done', 'ignored', 'tapped'] } },
      })
      : null;
    const candidates = this.projectChatCards({
      project,
      contractor,
      stages,
      messages,
      side,
      materialsClosed: Boolean(materialsClosed),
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
    home?: boolean;
    existing?: Array<{
      id: string;
      cardKey: string;
      stageId: string | null;
      state: string;
      shownCount: number;
      lastShownAt: Date | null;
      updatedAt: Date;
      pushSent: boolean;
      jobChatId?: string | null;
      conversationId?: string | null;
    }>;
    shownToday?: { count: number };
  }) {
    const existing = input.existing || await this.prisma.nextStepCard.findMany({
      where: {
        userId: input.userId,
        ...(input.jobChatId ? { jobChatId: input.jobChatId } : {}),
        ...(input.conversationId && input.chatType === 'project' ? { conversationId: input.conversationId } : {}),
      },
    });
    const today = startOfLagosDay();
    const shownToday = input.shownToday
      ? input.shownToday.count
      : await this.prisma.nextStepCard.count({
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
    const firstShowToday = !latest || !latest.lastShownAt || latest.lastShownAt < today;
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
    if (input.shownToday && firstShowToday && !chosen.money && chosen.cardKey !== 'money_gc' && chosen.cardKey !== 'money_ho') {
      input.shownToday.count += 1;
    }
    if (input.existing) {
      const index = input.existing.findIndex((row) => row.id === stored.id);
      if (index >= 0) input.existing[index] = stored as typeof input.existing[number];
      else input.existing.push(stored as typeof input.existing[number]);
    }
    if (!input.home && PUSH_KEYS.has(chosen.cardKey) && !stored.pushSent) {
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
    const skipEmail = card.cardKey === 'quote_sent' || card.cardKey === 'fund_next_stage';
    await this.ws.sendNotification(userId, {
      type: `next_step_${card.cardKey}`,
      title: card.title,
      message: card.body,
      data: { cardId },
      skipEmail,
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

  async forContractorHome(userId: string) {
    const query = { count: 0 };
    const track = <T>(promise: Promise<T>) => {
      query.count += 1;
      return promise;
    };
    const [projects, memberships, jobChats, contractor, cards, shownTodayCount] = await Promise.all([
      track(this.prisma.project.findMany({
        where: {
          archivedAt: null,
          status: { not: 'cancelled' },
          OR: [
            { generalContractorId: userId },
            { projectContractors: { some: { contractorUserId: userId } } },
          ],
        },
        include: {
          homeowner: { select: { id: true, fullName: true } },
          stages: {
            orderBy: { order: 'asc' },
            include: { materials: true, teamMembers: true, media: true, documents: true, contractorPayouts: { select: { amount: true, voidedAt: true } } },
          },
          payments: true,
          projectContractors: true,
          projectRequests: {
            where: { status: 'accepted', stageId: null },
            select: { id: true, status: true, stageId: true },
            take: 5,
          },
        },
        orderBy: { updatedAt: 'desc' },
      })),
      track(this.prisma.jobParticipant.findMany({
        where: { userId, role: 'provider', leftAt: null },
        select: { jobChatId: true },
      })),
      track(this.prisma.jobChat.findMany({
        where: {
          activeProviderUserId: userId,
          closedAt: null,
          status: { not: 'closed' },
        },
        include: {
          agreements: { orderBy: { version: 'desc' }, take: 1, include: { approvals: true } },
          flags: true,
          events: { orderBy: { createdAt: 'desc' }, take: 40 },
        },
      })),
      track(this.prisma.contractor.findUnique({
        where: { userId },
        include: { bankAccounts: { select: { id: true } } },
      })),
      track(this.prisma.nextStepCard.findMany({ where: { userId } })),
      track(this.prisma.nextStepCard.count({
        where: { userId, lastShownAt: { gte: startOfLagosDay() }, cardKey: { notIn: ['money_gc', 'money_ho'] } },
      })),
    ]);

    const openChatIds = new Set(memberships.map((row) => row.jobChatId));
    const chats = jobChats.filter((job) => openChatIds.has(job.id));
    const conversationIds = [
      ...chats.map((job) => job.conversationId),
      ...projects.flatMap((project) => (project.projectContractors || []).filter((row) => row.contractorUserId === userId).map((row) => row.conversationId)),
    ].filter(Boolean);
    const homeownerIds = Array.from(new Set([
      ...projects.map((project) => project.homeownerId),
      ...chats.map((job) => job.homeownerUserId).filter(Boolean),
    ])) as string[];
    const [messages, people] = await Promise.all([
      conversationIds.length
        ? track(this.prisma.message.findMany({
          where: { conversationId: { in: conversationIds }, visibility: 'all' },
          orderBy: { createdAt: 'asc' },
          select: { id: true, conversationId: true, senderId: true, type: true, content: true, createdAt: true },
        }))
        : Promise.resolve([]),
      homeownerIds.length
        ? track(this.prisma.user.findMany({ where: { id: { in: homeownerIds } }, select: { id: true, fullName: true } }))
        : Promise.resolve([]),
    ]);
    const messagesByChat = new Map<string, typeof messages>();
    for (const message of messages) {
      const list = messagesByChat.get(message.conversationId) || [];
      list.push(message);
      messagesByChat.set(message.conversationId, list);
    }
    const nameById = new Map(people.map((user) => [user.id, user.fullName]));
    const earningsProjects = projects.filter((project) => project.generalContractorId === userId);
    const moneyByProject = new Map(earningsProjects.map((project) => [project.id, projectMoney(project)]));
    const shownToday = { count: shownTodayCount };
    const stored = [...cards];
    const jobs: ContractorHomeJob[] = [];
    const coveredProjects = new Set<string>();
    const hasBankAccount = Boolean(contractor?.bankAccounts?.length);
    const providerVerified = Boolean(contractor?.verified);

    for (const job of chats) {
      try {
        const linked = job.projectId ? projects.find((project) => project.id === job.projectId) : null;
        const needsJobChat = job.status !== 'project_active' && job.status !== 'closed';
        if (job.projectId && !needsJobChat) continue;
        if (job.projectId && needsJobChat) coveredProjects.add(`${job.projectId}:${userId}`);
        const homeownerName = nameById.get(job.homeownerUserId || '') || linked?.homeowner?.fullName || null;
        const built = await this.homeJobChat({
          userId,
          job,
          messages: messagesByChat.get(job.conversationId) || [],
          stored,
          shownToday,
          hasBankAccount,
          providerVerified,
          homeownerName,
          money: linked && linked.generalContractorId === userId ? moneyByProject.get(linked.id) || null : null,
        });
        jobs.push(built);
      } catch {
        jobs.push(this.neutralHomeJob({
          id: `job:${job.id}`,
          type: 'job_chat',
          projectId: job.projectId,
          jobChatId: job.id,
          conversationId: job.conversationId,
          title: job.title,
          homeownerName: shortHomeownerName(nameById.get(job.homeownerUserId || '')),
          updatedAt: job.updatedAt,
        }));
      }
    }

    for (const project of projects) {
      const mine = (project.projectContractors || []).filter((row) => row.contractorUserId === userId);
      const scopes = mine.length ? mine : (project.generalContractorId === userId ? [null] : []);
      for (const scope of scopes) {
        try {
          if (!scope && coveredProjects.has(`${project.id}:${userId}`)) continue;
          if (scope?.isPrimary && coveredProjects.has(`${project.id}:${userId}`)) continue;
          if (!this.projectVisibleOnHome(project)) continue;
          const built = await this.homeProject({
            userId,
            project,
            scope,
            messages: scope?.conversationId ? (messagesByChat.get(scope.conversationId) || []).slice(-20).reverse() : [],
            stored,
            shownToday,
            homeownerName: project.homeowner?.fullName || nameById.get(project.homeownerId) || null,
            money: project.generalContractorId === userId ? moneyByProject.get(project.id) || null : null,
          });
          if (built) jobs.push(built);
        } catch {
          jobs.push(this.neutralHomeJob({
            id: `project:${project.id}:${scope?.id || 'primary'}`,
            type: 'project',
            projectId: project.id,
            jobChatId: null,
            conversationId: scope?.conversationId || null,
            title: project.name,
            homeownerName: shortHomeownerName(project.homeowner?.fullName),
            updatedAt: project.updatedAt,
          }));
        }
      }
    }

    const current = jobs.filter((job) => job.displayState !== 'finished');
    const finished = jobs.filter((job) => job.displayState === 'finished')
      .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
    this.keepOneBankCard(current);
    return { jobs: sortHomeJobs(current), finished, queryCount: query.count };
  }

  private projectVisibleOnHome(project: { status: string; progress?: number | null; completedAt?: Date | null; updatedAt: Date }) {
    const finished = project.status === 'completed' || Number(project.progress || 0) >= 100;
    if (!finished) return true;
    const reference = project.completedAt || project.updatedAt;
    const completedAt = new Date(reference).getTime();
    if (!Number.isFinite(completedAt) || completedAt <= 0) return false;
    return Date.now() - completedAt <= 48 * 60 * 60 * 1000;
  }

  private keepOneBankCard(jobs: ContractorHomeJob[]) {
    let kept = false;
    for (const job of sortHomeJobs(jobs)) {
      const key = job.card?.cardKey || job.status?.cardKey;
      if (key !== 'payout_account') continue;
      if (!kept) {
        kept = true;
        continue;
      }
      const name = homeownerLabel(job.homeownerName);
      job.card = null;
      if (!job.status) {
        job.status = readOnlyStatus({
          title: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
          body: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
        });
      }
      job.displayState = this.homeDisplayState(job.status, false, false);
      job.sheet = sheetForCard(job.status.cardKey, job.status.action);
      job.destination = { ...job.destination, open: job.sheet, cardId: null };
    }
  }

  private async homeJobChat(input: {
    userId: string;
    job: any;
    messages: any[];
    stored: any[];
    shownToday: { count: number };
    hasBankAccount: boolean;
    providerVerified: boolean;
    homeownerName: string | null;
    money: { paidToYou: number; leftOnThisJob: number } | null;
  }): Promise<ContractorHomeJob> {
    const agreement = input.job.agreements?.[0] || null;
    const moneySeen = input.stored.some((card) => card.jobChatId === input.job.id && ['money_gc', 'money_ho'].includes(card.cardKey) && ['tapped', 'dismissed', 'done'].includes(card.state));
    const people = {
      homeownerName: input.homeownerName || 'Homeowner',
      providerName: null as string | null,
    };
    const candidates = this.jobChatCards({
      job: input.job,
      messages: input.messages,
      agreement,
      side: 'provider',
      moneySeen,
      hasBankAccount: input.hasBankAccount,
      people,
    });
    const existing = input.stored.filter((card) => card.jobChatId === input.job.id);
    const chosen = await this.chooseAndStore({
      userId: input.userId,
      side: 'provider',
      chatType: 'job',
      jobChatId: input.job.id,
      conversationId: input.job.conversationId,
      candidates,
      home: true,
      existing,
      shownToday: input.shownToday,
    });
    for (const card of existing) {
      if (!input.stored.some((row) => row.id === card.id)) input.stored.push(card);
    }
    const name = homeownerLabel(input.homeownerName);
    const status = this.jobChatHomeStatus({
      job: input.job,
      agreement,
      providerVerified: input.providerVerified,
      homeownerName: name,
      userId: input.userId,
    });
    const card = chosen.card ? this.asHomeCard(chosen.card) : null;
    const shown = card || status;
    const displayState = this.homeDisplayState(shown, false, false);
    const sheet = sheetForCard(shown?.cardKey, shown?.action);
    return {
      id: `job:${input.job.id}`,
      type: 'job_chat',
      projectId: input.job.projectId || null,
      jobChatId: input.job.id,
      conversationId: input.job.conversationId,
      title: input.job.title,
      homeownerName: shortHomeownerName(input.homeownerName),
      displayState,
      card,
      status,
      stage: null,
      money: input.money,
      destination: {
        path: `/job-chats/${input.job.id}`,
        open: sheet,
        cardId: card?.id || null,
        stageId: card?.stageId || null,
      },
      sheet,
      updatedAt: new Date(input.job.updatedAt).toISOString(),
    };
  }

  private async homeProject(input: {
    userId: string;
    project: any;
    scope: any;
    messages: any[];
    stored: any[];
    shownToday: { count: number };
    homeownerName: string | null;
    money: { paidToYou: number; leftOnThisJob: number } | null;
  }): Promise<ContractorHomeJob | null> {
    const finished = input.project.status === 'completed' || Number(input.project.progress || 0) >= 100;
    const paused = input.project.status === 'paused';
    const stages = input.scope
      ? stagesForScope(input.project.stages || [], input.scope.id, Boolean(input.scope.isPrimary)).map((stage) => (input.project.stages || []).find((row: any) => row.id === stage.id) || stage)
      : (input.project.stages || []);
    const current = this.currentProjectStage(stages);
    const next = current ? stages.find((stage: any) => stage.order === current.order + 1) : null;
    const start = this.projectStart(input.project, stages);
    const upcoming = current?.status === 'completed' && next && start && !start.funded ? next : null;
    const conversationId = input.scope?.conversationId || null;
    const name = homeownerLabel(input.homeownerName);
    let card: HomeCard | null = null;
    if (conversationId && !paused && !finished) {
      const materialsClosed = current
        ? input.stored.some((row) => row.conversationId === conversationId && row.cardKey === 'add_materials' && row.stageId === current.id && ['dismissed', 'done', 'ignored', 'tapped'].includes(row.state))
        : false;
      const candidates = this.projectChatCards({
        project: input.project,
        contractor: input.scope,
        stages,
        messages: input.messages,
        side: 'provider',
        materialsClosed,
      });
      const existing = input.stored.filter((row) => row.conversationId === conversationId);
      const chosen = await this.chooseAndStore({
        userId: input.userId,
        side: 'provider',
        chatType: 'project',
        conversationId,
        candidates,
        home: true,
        existing,
        shownToday: input.shownToday,
      });
      for (const row of existing) {
        if (!input.stored.some((item) => item.id === row.id)) input.stored.push(row);
      }
      card = chosen.card ? this.asHomeCard(chosen.card) : null;
    }
    const quote = (input.project.projectRequests || []).find((item: any) => item.status === 'accepted' && !item.stageId);
    const status = paused
      ? readOnlyStatus({ title: 'Job paused. Talk to BMH.', body: 'Job paused. Talk to BMH.', action: 'See why' })
      : finished
        ? readOnlyStatus({ title: 'Job finished', body: 'Job finished', action: 'See job' })
        : this.projectHomeStatus({
          project: input.project,
          stages,
          current,
          next,
          start,
          homeownerName: name,
          quoteId: quote?.id || null,
        });
    const shown = paused ? status : (card || status);
    const displayState = paused ? 'paused' : finished ? 'finished' : this.homeDisplayState(shown, false, false);
    const sheet = paused || finished ? null : sheetForCard(shown?.cardKey, shown?.action);
    const path = conversationId || input.project.status === 'active' || paused
      ? `/contractor/chat?projectId=${input.project.id}`
      : `/contractor/chat?projectId=${input.project.id}`;
    return {
      id: `project:${input.project.id}:${input.scope?.id || 'primary'}`,
      type: 'project',
      projectId: input.project.id,
      jobChatId: null,
      conversationId,
      title: input.scope?.scopeTitle || input.project.name,
      homeownerName: shortHomeownerName(input.homeownerName),
      displayState,
      card: paused ? null : card,
      status,
      stage: stageView(stages, current, upcoming),
      money: input.money,
      destination: {
        path: input.project.status === 'inspection' && quote?.id
          ? `/contractor/gc-request-detail?id=${quote.id}&step=quote&projectId=${input.project.id}`
          : path,
        open: sheet,
        cardId: card?.id || null,
        stageId: card?.stageId || current?.id || null,
        quoteId: quote?.id || null,
      },
      sheet,
      updatedAt: new Date(input.project.updatedAt).toISOString(),
      projectStatus: input.project.status,
      unpaid: !['active', 'paused', 'completed'].includes(input.project.status),
    };
  }

  private jobChatHomeStatus(input: {
    job: any;
    agreement: any;
    providerVerified: boolean;
    homeownerName: string;
    userId: string;
  }): HomeCard {
    const approvalIds = input.agreement?.approvals?.map((row: any) => row.userId) || [];
    const bothApproved = Boolean(input.job.homeownerUserId && input.job.activeProviderUserId && approvalIds.includes(input.job.homeownerUserId) && approvalIds.includes(input.job.activeProviderUserId));
    const providerApproved = Boolean(input.agreement && approvalIds.includes(input.userId));
    const name = input.homeownerName;
    if (input.agreement && (input.agreement.status === 'proposed' || input.agreement.status === 'draft') && !bothApproved) {
      if (input.agreement && providerApproved && !approvalIds.includes(input.job.homeownerUserId)) {
        return readOnlyStatus({
          title: `${name} is checking your quote. Nothing for you to do yet.`,
          body: `${name} is checking your quote. Nothing for you to do yet.`,
        });
      }
      return readOnlyStatus({
        title: 'Open the quote',
        body: `${name} asked for changes, or the quote still needs your approval.`,
        action: 'Open the quote',
        cardKey: 'quote',
      });
    }
    if (bothApproved && !input.providerVerified) {
      return readOnlyStatus({
        title: 'Complete your details check before work can begin.',
        body: 'Complete your details check before work can begin.',
        action: 'Complete verification',
        cardKey: 'verification',
      });
    }
    if (bothApproved && input.providerVerified && !input.job.fundingConfirmedAt) {
      if (input.job.fundingDeclaredAt) {
        return readOnlyStatus({
          title: 'BuildMyHouse is confirming the payment. Nothing for you to do yet.',
          body: 'BuildMyHouse is confirming the payment. Nothing for you to do yet.',
        });
      }
      return readOnlyStatus({
        title: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
        body: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
      });
    }
    if ((input.job.inspectionStatus === 'proposed' || input.job.inspectionStatus === 'rescheduled') && !input.agreement) {
      const canAnswer = Boolean(input.job.inspectionProposedRole && input.job.inspectionProposedRole !== 'provider');
      if (canAnswer) {
        return readOnlyStatus({
          title: `${name} has suggested a time.`,
          body: `${name} has suggested a time.`,
          action: 'Accept time',
          cardKey: 'inspection_time',
        });
      }
      return readOnlyStatus({
        title: `${name} still needs to accept this time.`,
        body: `${name} still needs to accept this time.`,
      });
    }
    if (input.job.inspectionStatus === 'accepted' && !input.agreement) {
      return readOnlyStatus({
        title: 'Your appointment time is agreed.',
        body: 'Visit the site, then send your quote.',
        action: 'Send your quote',
        cardKey: 'quote',
      });
    }
    return readOnlyStatus({
      title: `Send your quote so ${name} can check the price and stages.`,
      body: `Send your quote so ${name} can check the price and stages.`,
      action: 'Send your quote',
      cardKey: 'quote',
    });
  }

  private projectHomeStatus(input: {
    project: any;
    stages: any[];
    current: any;
    next: any;
    start: ReturnType<typeof buildStageStart>;
    homeownerName: string;
    quoteId: string | null;
  }): HomeCard {
    const name = input.homeownerName;
    if (input.project.status === 'inspection' && input.quoteId) {
      return readOnlyStatus({
        title: 'Visit the site and send your price',
        body: 'Visit the site and send your price',
        action: 'Send your price',
        cardKey: 'legacy_quote',
      });
    }
    if (input.current?.status === 'pending_homeowner_approval') {
      const n = input.current.order || 1;
      return readOnlyStatus({
        title: `${name} is checking Stage ${n}. Nothing for you to do yet.`,
        body: `${name} is checking Stage ${n}. Nothing for you to do yet.`,
      });
    }
    const nextStage = input.start;
    if (nextStage && !nextStage.funded) {
      const n = (nextStage.stageIndex ?? 0) + 1;
      return readOnlyStatus({
        title: `${name} funds Stage ${n} before it starts. Nothing for you to do yet.`,
        body: `${name} funds Stage ${n} before it starts. Nothing for you to do yet.`,
      });
    }
    if (input.project.status === 'pending_payment' || input.project.status === 'draft') {
      return readOnlyStatus({
        title: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
        body: `${name} funds Stage 1 before it starts. Nothing for you to do yet.`,
      });
    }
    const shown = input.current?.status === 'completed' && input.next ? input.next : input.current;
    const n = shown?.order || 1;
    return readOnlyStatus({
      title: `Stage ${n} is in progress.`,
      body: `Stage ${n} is in progress.`,
      action: 'See job',
    });
  }

  private homeDisplayState(card: HomeCard | null, paused: boolean, finished: boolean): ContractorHomeJob['displayState'] {
    if (finished) return 'finished';
    if (paused) return 'paused';
    if (!card) return 'neutral';
    if (card.action && card.action !== 'See job' && card.action !== 'See why') return 'action';
    if (/Nothing for you to do yet|checking|confirming|funds Stage/i.test(`${card.title} ${card.body}`)) return 'other_person';
    return 'neutral';
  }

  private asHomeCard(card: { id: string; cardKey: string; title: string; body: string; action: string; stageId?: string | null; payload?: Record<string, unknown> | null; money?: boolean }): HomeCard {
    return {
      id: card.id,
      cardKey: card.cardKey,
      title: card.title,
      body: card.body,
      action: card.cardKey === 'team_and_files' ? 'Add team and files' : card.action,
      stageId: card.stageId || null,
      payload: card.payload || null,
      money: Boolean(card.money),
    };
  }

  private neutralHomeJob(input: {
    id: string;
    type: 'project' | 'job_chat';
    projectId: string | null;
    jobChatId: string | null;
    conversationId: string | null;
    title: string;
    homeownerName: string;
    updatedAt: Date;
  }): ContractorHomeJob {
    return {
      ...input,
      displayState: 'neutral',
      card: null,
      status: readOnlyStatus({ title: 'See job', body: 'See job', action: 'See job' }),
      stage: null,
      money: null,
      destination: {
        path: input.type === 'job_chat' && input.jobChatId ? `/job-chats/${input.jobChatId}` : `/contractor/chat?projectId=${input.projectId}`,
      },
      sheet: null,
      updatedAt: new Date(input.updatedAt).toISOString(),
    };
  }

  private jobChatCards(input: {
    job: any;
    messages: any[];
    agreement: any;
    side: CardSide;
    moneySeen: boolean;
    hasBankAccount: boolean;
    people: { homeownerName: string; providerName: string | null };
  }) {
    const agreement = input.agreement;
    const approvalIds = agreement?.approvals?.map((row: any) => row.userId) || [];
    const bothApproved = Boolean(input.job.homeownerUserId && input.job.activeProviderUserId && approvalIds.includes(input.job.homeownerUserId) && approvalIds.includes(input.job.activeProviderUserId));
    const providerMessages = input.messages.filter((message) => message.senderId === input.job.activeProviderUserId);
    const lastImage = [...providerMessages].reverse().find((message) => message.type === 'image');
    const lastVoice = [...providerMessages].reverse().find((message) => message.type === 'audio' || (message.type === 'file' && /\.(webm|m4a|mp3|wav)$/i.test(message.content)));
    const lastText = [...providerMessages].reverse().find((message) => message.type === 'text');
    const homeownerAskedQuote = input.messages.some((message) => message.senderId === input.job.homeownerUserId && /\bquote\b/i.test(message.content));
    const photoSignal = (input.job.events || []).some((event: any) => event.type === 'signal_photo_quote');
    const unclearSignal = (input.job.events || []).some((event: any) => event.type === 'signal_unclear_photo');
    const voiceSignal = (input.job.events || []).some((event: any) => event.type === 'signal_voice_quote') || Boolean(lastVoice && lastText && /₦|[0-9]{4,}/.test(lastText.content));
    const bankFlag = (input.job.flags || []).some((flag: any) => flag.kind === 'bank' && !flag.dismissedAt)
      || (input.job.events || []).some((event: any) => event.type === 'contact_blocked' && (event.payload as { kind?: string } | null)?.kind === 'bank');
    const candidates = jobChatCandidates({
      side: input.side,
      moneyCard: bankFlag && !input.moneySeen && !input.job.fundingConfirmedAt,
      agreementProposed: Boolean(agreement && (agreement.status === 'proposed' || agreement.status === 'draft') && !bothApproved),
      bothApproved,
      hasBankAccount: input.hasBankAccount,
      inspectionAccepted: input.job.inspectionStatus === 'accepted',
      arrivedAt: Boolean(input.job.arrivedAt),
      inspectionDoneSignal: Boolean((lastText && looksLikeInspectionDone(lastText.content)) || (input.job.events || []).some((event: any) => event.type === 'signal_inspection_done')),
      photoQuote: Boolean(lastImage && !agreement && (photoSignal || homeownerAskedQuote || looksLikeQuotePhoto(input.messages.map((message) => message.content).join('\n')))),
      unclearPhoto: Boolean(lastImage && !agreement && unclearSignal),
      voiceQuote: Boolean(lastVoice && !agreement && voiceSignal),
      textQuote: Boolean(lastText && /₦|[0-9]{4,}/.test(lastText.content) && !agreement),
      quoteAmount: agreement?.contractorAmount || null,
      providerName: input.people.providerName,
      funded: Boolean(input.job.fundingConfirmedAt),
    });
    if (input.side === 'provider' && lastImage && !agreement) {
      const photo = candidates.find((card) => card.cardKey === 'photo_quote');
      if (photo) {
        photo.payload = { imageMessageId: lastImage.id, imageUrl: lastImage.content };
        photo.body = `${input.people.homeownerName || 'The homeowner'} asked for your quote. We can read this photo and fill in the quote form for you. You check it before anything is sent.`;
      }
    }
    if (input.side === 'provider' && lastVoice && !agreement) {
      const voice = candidates.find((card) => card.cardKey === 'voice_quote');
      if (voice) voice.payload = { audioMessageId: lastVoice.id };
    }
    return candidates;
  }

  private currentProjectStage(stages: any[]) {
    return stages.find((stage) => stage.status === 'in_progress' || stage.status === 'pending_homeowner_approval')
      || stages.find((stage) => stage.status === 'completed' && stages.some((next) => next.order === stage.order + 1 && next.status === 'not_started'))
      || stages.find((stage) => stage.status === 'not_started')
      || stages[stages.length - 1];
  }

  private projectStart(project: any, stages: any[]) {
    const deposits = stages.map((stage) => Number(stage.depositDue || 0));
    return buildStageStart({
      paymentModel: project.paymentModel,
      stages,
      deposits,
      totalPayable: deposits.reduce((sum, value) => sum + value, 0) || Number(project.budget || 0),
      received: netReceived(project.payments),
      requests: readStageStartRequests(project.aiAnalysis),
    });
  }

  private projectChatCards(input: {
    project: any;
    contractor: any;
    stages: any[];
    messages: any[];
    side: CardSide;
    materialsClosed: boolean;
  }) {
    const current = this.currentProjectStage(input.stages);
    const next = current ? input.stages.find((stage) => stage.order === current.order + 1) : null;
    const start = this.projectStart(input.project, input.stages);
    const providerText = input.messages.filter((message) => message.senderId === input.contractor?.contractorUserId && message.type === 'text').map((message) => message.content).join('\n');
    const hasMaterial = Boolean(current?.materials?.length);
    const hasTeam = Boolean(current?.teamMembers?.length);
    const gcMedia = (current?.media || []).filter((row: any) => !row.uploadedByUserId || row.uploadedByUserId === input.contractor?.contractorUserId);
    const hasPhoto = gcMedia.some((row: any) => /image|photo/i.test(row.type));
    const hasVideo = gcMedia.some((row: any) => /video/i.test(row.type));
    const hasFile = Boolean(gcMedia.length || current?.documents?.length);
    const pastEstimate = Boolean(current?.startDate && current.estimatedDuration && this.pastDuration(current.startDate, current.estimatedDuration));
    return projectChatCandidates({
      side: input.side,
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
      materialsCardClosed: Boolean(input.materialsClosed || hasMaterial),
      nextStageId: next?.id,
      nextStageNumber: next?.order,
      nextStageFunded: Boolean(start && start.stageId === next?.id ? start.funded : next && next.status !== 'not_started'),
      payByStage: input.project.paymentModel === 'pay_by_stage',
      scopeAgreed: input.contractor ? Boolean(input.contractor.scopeStatus === 'agreed' || (input.contractor.homeownerApprovedAt && input.contractor.contractorApprovedAt)) : true,
    });
  }
}

export { ACTION_KEYS, looksLikePayOutside, looksLikeQuotePhoto };
