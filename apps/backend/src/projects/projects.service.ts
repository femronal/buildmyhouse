import { Injectable, NotFoundException, ForbiddenException, BadRequestException, Logger, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { WebSocketService } from '../websocket/websocket.service';
import { ChatRemindersService } from '../chat-reminders/chat-reminders.service';
import { StripeService } from '../payments/services/stripe.service';
import { PaymentsService } from '../payments/services/payments.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateStageTeamMemberDto } from '../stages/dto/create-stage-team-member.dto';
import { UpdateStageTeamMemberDto } from '../stages/dto/update-stage-team-member.dto';
import { CreateStageMaterialDto } from '../stages/dto/create-stage-material.dto';
import { UpdateStageMaterialDto } from '../stages/dto/update-stage-material.dto';
import { materialPayWrite, materialLineAmount, summarizeJobMoney, teamLineAmount, teamPayWrite } from './job-money';
import { CreateStageMediaDto } from '../stages/dto/create-stage-media.dto';
import { UpdateStageMediaDto } from '../stages/dto/update-stage-media.dto';
import {
  distanceFromSite,
  findDuplicateMedia,
  isSha256Hex,
  normalizeCaptureLocation,
  normalizeCapturedAt,
  provenanceLabels,
  resolveSource,
  verifyFingerprint,
  type MediaViewer,
} from '../stages/stage-media-provenance';
import { CreateStageDocumentDto } from '../stages/dto/create-stage-document.dto';
import { ProjectAccessService } from '../project-access/project-access.service';
import { EmailService } from '../email/email.service';
import { resolveAdminAppBaseUrl } from '../common/admin-app-url';
import { ReferralsService } from '../referrals/referrals.service';
import { adminReferrerUpdate } from '../referrals/admin-referrer-update';
import { getPlanRequestStep } from '../contractors/plan-request-step';
import { applyDescribedEvidence, reviewForStage, storedEvidence } from '../contractors/stage-evidence';
import { OpenAIService } from '../openai/openai.service';
import { confirmAllReceipts, confirmPendingReceipt, payableFromRequest, readFundingInvoice } from '../funding/funding-invoice';
import { FundingService } from '../funding/funding.service';
import {
  buildStageStart,
  formatStageNaira,
  nextStageToStart,
  readStageStartRequests,
  withStageStartRequest,
} from './stage-start';
import { ADMIN_CHOICE_PAYMENT_ID, RECEIPT_PAYMENT_ID, canOpenProject, canStartStage, completePaymentTarget, isAdminChoicePayment, isPaymentModel, netReceived, PaymentModel } from './payment-model';
import { depositForIncrease, feesOnContractorAmount, stageDepositAmounts } from '../contractors/quote-scope';
import { notifyPlanRequestLate } from '../contractors/plan-request-notify';
import { attentionReasons, hasConfirmedMoney, isDormant, lastActivityAt } from '../admin/dashboard-rules';
import { paymentReference } from '../funding/funding-invoice';
import { checkContractorPayout } from './contractor-payouts';
import {
  assertCanManageStageItem,
  assertNotesAllowed,
  assertStageInProgress,
  hideStageContactsForHomeowner,
  loadStageForItem,
  stripMaterialContacts,
  stripTeamContacts,
  scopeFundedForStage,
} from './stage-item-access';
import { postStageCard } from '../chat/card-messages';

const stageMediaQuery = {
  orderBy: [{ order: 'asc' as const }, { createdAt: 'asc' as const }],
  include: {
    uploadedBy: { select: { id: true, fullName: true, role: true } },
    duplicateOf: {
      select: {
        id: true,
        stageId: true,
        stage: {
          select: {
            name: true,
            projectId: true,
            project: { select: { name: true } },
          },
        },
      },
    },
  },
};

@Injectable()
export class ProjectsService {
  // Use `any` for model access to reduce coupling to Prisma schema changes.
  private prisma = new PrismaClient() as any;
  private readonly logger = new Logger(ProjectsService.name);
  private readonly evidenceInflight = new Map<string, Promise<any>>();

  async recountContractorProjects(generalContractorUserId: string) {
    const userId = String(generalContractorUserId || '').trim();
    if (!userId) return;
    const count = await this.prisma.project.count({
      where: {
        generalContractorId: userId,
        OR: [
          { status: 'completed' },
          { progress: { gte: 100 }, status: { not: 'cancelled' } },
        ],
      },
    });
    await this.prisma.contractor.updateMany({
      where: { userId },
      data: { projects: count },
    });
  }

  private getHomeownerAppUrl(): string {
    return String(
      this.configService.get<string>('HOMEOWNER_APP_URL') || 'https://buildmyhouse.app',
    )
      .trim()
      .replace(/\/+$/, '');
  }

  private buildContractorReviewLink(contractorId?: string | null, projectId?: string | null): string | null {
    const id = String(contractorId || '').trim();
    if (!id) return null;
    const params = new URLSearchParams();
    params.set('contractorId', id);
    if (projectId) {
      params.set('projectId', String(projectId));
    }
    return `${this.getHomeownerAppUrl()}/review-contractor?${params.toString()}`;
  }

  constructor(
    private readonly wsService: WebSocketService,
    private readonly stripeService: StripeService,
    private readonly paymentsService: PaymentsService,
    private readonly configService: ConfigService,
    private readonly projectAccessService: ProjectAccessService,
    private readonly emailService: EmailService,
    @Optional() private readonly referrals?: ReferralsService,
    @Optional() private readonly openai?: OpenAIService,
    @Optional() private readonly funding?: FundingService,
    @Optional() private readonly reminders?: ChatRemindersService,
  ) {}

  private async referralCreateFields(
    homeownerId: string,
    code?: string | null,
    source?: string | null,
    anonymousId?: string | null,
  ) {
    if (!this.referrals) return {};
    return this.referrals.referralFieldsForNewProject(homeownerId, code, source, anonymousId);
  }

  private async evaluatePartnerCommission(projectId: string) {
    if (!this.referrals) return;
    try {
      await this.referrals.evaluateProjectCommission(projectId);
    } catch (error) {
      this.logger.error(
        `partner commission skipped projectId=${projectId} message=${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private extractDurationDays(durationText?: string | null): number | null {
    if (!durationText) return null;
    const normalized = String(durationText).toLowerCase();
    const matches = normalized.match(/(\d+)\s*(day|days|week|weeks|month|months)/g);
    if (!matches || matches.length === 0) return null;

    let total = 0;
    for (const match of matches) {
      const num = Number((match.match(/\d+/) || [])[0]);
      if (!Number.isFinite(num)) continue;
      if (match.includes('month')) total += num * 30;
      else if (match.includes('week')) total += num * 7;
      else total += num;
    }
    return total > 0 ? total : null;
  }

  private buildNextDurationText(existing: string, additionalDays: number): string {
    const baseDays = this.extractDurationDays(existing);
    if (baseDays == null) {
      return `${existing} (+${additionalDays} days approved)`;
    }
    const nextDays = baseDays + additionalDays;
    return `${nextDays} days`;
  }

  private async createStagesFromPhasesWithClient(prisma: any, projectId: string, phases: any[]): Promise<void> {
    if (!phases || !Array.isArray(phases) || phases.length === 0) {
      return;
    }

    // Check if stages already exist
    const existingStages = await prisma.stage.findMany({
      where: { projectId },
    });

    if (existingStages.length > 0) {
      // Stages already exist, don't recreate
      return;
    }

    const normalizedPhases = Array.isArray(phases) ? [...phases] : [];
    const pricedCount = normalizedPhases.filter((phase) => Number(phase?.estimatedCost || phase?.estimated_cost || 0) > 0).length;
    while (pricedCount < 2 && normalizedPhases.length < 3) {
      normalizedPhases.push({
        name: `Execution Milestone ${normalizedPhases.length + 1}`,
        description: 'Milestone added to keep project tracking practical and reviewable.',
        estimatedDuration: '3-7 days',
        estimatedCost: 0,
      });
    }

    // Create stages from phases
    const stagesToCreate = normalizedPhases.map((phase: any, index: number) => {
      // Handle different phase formats
      const phaseName = phase.name || phase.phase_name || phase.phaseName || `Phase ${index + 1}`;
      const estimatedDuration = phase.estimatedDuration || phase.time_period || phase.timePeriod || '2 weeks';
      const estimatedCost = phase.estimatedCost || phase.estimated_cost || 0;
      const depositDue = phase.depositDue ?? phase.deposit ?? null;

      return {
        projectId,
        name: phaseName,
        status: 'not_started',
        order: index + 1,
        estimatedCost: typeof estimatedCost === 'number' ? estimatedCost : parseFloat(estimatedCost) || 0,
        depositDue: depositDue == null || depositDue === '' ? null : Number(depositDue) || 0,
        estimatedDuration: typeof estimatedDuration === 'string' ? estimatedDuration : String(estimatedDuration),
      };
    });

    await prisma.stage.createMany({
      data: stagesToCreate,
    });
  }

  private async handleAutomaticStageChargeAndPayout(params: {
    stageId: string;
    projectId: string;
  }) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: params.stageId },
      include: { project: true },
    });
    if (!stage || stage.projectId !== params.projectId) {
      throw new NotFoundException('Stage not found');
    }

    const project: any = stage.project;
    if (isPaymentModel(project?.paymentModel)) {
      return;
    }
    const projectType = project?.projectType as string | null;
    if (projectType !== 'renovation' && projectType !== 'interior_design') {
      return; // Only auto-charge for renovation/interior flows.
    }

    // Do not block stage commencement when Stripe is not configured in environment.
    if (!this.stripeService.isConfigured()) {
      this.logger.warn(
        `Skipping automatic stage charge for project ${params.projectId}, stage ${params.stageId}: Stripe not configured`,
      );
      return;
    }

    const amount = Number(stage.estimatedCost || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Stage estimatedCost must be greater than 0 to start the stage');
    }

    // Idempotency: if we already have a payment for this stage, do not charge again.
    const existing = await this.prisma.payment.findFirst({
      where: {
        stageId: stage.id,
        method: 'stripe',
        status: { in: ['pending', 'processing', 'completed'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) return;

    if (!project?.homeownerId) {
      throw new BadRequestException('Project homeowner not found');
    }
    if (!project?.generalContractorId) {
      throw new BadRequestException('Project does not have a general contractor assigned');
    }

    const homeowner = await this.prisma.user.findUnique({
      where: { id: project.homeownerId },
      select: { id: true, email: true, stripeCustomerId: true },
    });
    if (!homeowner) {
      throw new BadRequestException('Homeowner not found');
    }

    // Ensure we have a Stripe customer for off-session charging.
    let stripeCustomerId = homeowner.stripeCustomerId as string | null;
    if (!stripeCustomerId) {
      const customer = await this.stripeService.getOrCreateCustomer(homeowner.email, homeowner.id);
      stripeCustomerId = customer.id;
      await this.prisma.user.update({
        where: { id: homeowner.id },
        data: { stripeCustomerId },
      });
    }

    // Find default card (isBackup=false). Fallback to most recent card if no default is set.
    const paymentMethod = await this.prisma.paymentMethod.findFirst({
      where: {
        userId: homeowner.id,
        stripePaymentMethodId: { not: null },
      },
      orderBy: [{ isBackup: 'asc' }, { createdAt: 'desc' }],
    });
    if (!paymentMethod?.stripePaymentMethodId) {
      throw new BadRequestException('No saved payment method found. Please add a card before starting this stage.');
    }

    // We route funds to the GC’s Connect account using a destination charge.
    const contractor = await this.prisma.contractor.findUnique({
      where: { userId: project.generalContractorId },
      select: { connectAccountId: true },
    });
    if (!contractor?.connectAccountId) {
      throw new BadRequestException('GC has not completed Stripe Connect onboarding. Cannot start stage.');
    }

    // Create a Payment record up-front so we can reference it in Stripe metadata.
    const payment = await this.prisma.payment.create({
      data: {
        projectId: project.id,
        stageId: stage.id,
        amount,
        status: 'processing',
        method: 'stripe',
        transactionId: null,
      },
    });

    const transferGroup = `project_${project.id}_stage_${stage.id}`;

    try {
      const intent = await this.stripeService.createOffSessionDestinationCharge({
        amount,
        currency: 'ngn',
        customerId: stripeCustomerId,
        paymentMethodId: paymentMethod.stripePaymentMethodId,
        destinationAccountId: contractor.connectAccountId,
        transferGroup,
        description: `Stage payment: ${stage.name}`,
        metadata: {
          type: 'stage_commencement',
          paymentId: payment.id,
          projectId: project.id,
          stageId: stage.id,
          homeownerId: homeowner.id,
          gcUserId: project.generalContractorId,
        },
        idempotencyKey: `stage_commencement_${stage.id}`,
      });

      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          transactionId: intent.id,
          status: intent.status === 'succeeded' ? 'completed' : 'processing',
        },
      });
    } catch (e: any) {
      // Record the failure for audit/debugging.
      try {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: 'failed',
          },
        });
      } catch {
        // Ignore DB update failure here; we still rethrow original error.
      }

      const stripeMessage =
        e?.raw?.message ||
        e?.message ||
        'Payment failed';

      // Common case for off-session charges: SCA required.
      if (e?.code === 'authentication_required' || e?.raw?.code === 'authentication_required') {
        throw new BadRequestException(
          'Card authentication required. Please update your payment method before starting this stage.',
        );
      }

      this.logger.error(`Stage commencement charge failed: ${stripeMessage}`, e?.stack);
      throw new BadRequestException(`Unable to charge for stage commencement: ${stripeMessage}`);
    }
  }

  /**
   * Update project status and emit real-time updateimage.png
   */
  async updateProjectStatus(projectId: string, status: string) {
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { status },
    });

    if (project.generalContractorId) {
      try {
        await this.recountContractorProjects(project.generalContractorId);
      } catch (error) {
        this.logger.error(
          `contractor project count failed userId=${project.generalContractorId} message=${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }

    // Emit real-time update to all clients watching this project
    this.wsService.emitProjectUpdate(projectId, {
      type: 'status_change',
      data: {
        status: project.status,
        updatedAt: project.updatedAt,
      },
    });

    return project;
  }

  /**
   * Update project budget and emit real-time update
   */
  
  async updateProjectBudget(projectId: string, budget: number) {
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { budget },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(projectId, {
      type: 'budget_update',
      data: {
        budget: project.budget,
        updatedAt: project.updatedAt,
      },
    });

    return project;
  }

  /**
   * Update project progress and emit real-time update
   */
  async updateProjectProgress(projectId: string, progress: number) {
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { progress },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(projectId, {
      type: 'progress_update',
      data: {
        progress: project.progress,
        updatedAt: project.updatedAt,
      },
    });

    return project;
  }

  // ==================== Manual payment flow ====================

  async updateProjectReviewStatus(params: {
    projectId: string;
    reviewStatus: 'pending_admin_review' | 'changes_requested' | 'approved';
  }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: {
        reviewStatus: params.reviewStatus,
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: {
        event: 'review_status_change',
        reviewStatus: (updated as any).reviewStatus,
        updatedAt: (updated as any).updatedAt,
      },
    });

    return updated;
  }

  async setProjectRiskLevel(params: { projectId: string; riskLevel: 'low' | 'medium' | 'high' }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: { riskLevel: params.riskLevel },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: {
        event: 'risk_level_change',
        riskLevel: (updated as any).riskLevel,
        updatedAt: (updated as any).updatedAt,
      },
    });

    return updated;
  }

  async activateProjectAsAdmin(params: { projectId: string }) {
    const updated = await this.prisma.$transaction(async (tx: any) => {
      const project = await tx.project.findUnique({
        where: { id: params.projectId },
        include: { stages: true },
      });
      if (!project) {
        throw new NotFoundException('Project not found');
      }

      // Idempotent: if already active, do nothing.
      if ((project as any).status === 'active') {
        return project;
      }

      const model = (project as any).paymentModel as PaymentModel | null;
      if (isPaymentModel(model)) {
        const payments = await tx.payment.findMany({
          where: { projectId: params.projectId, status: { in: ['completed', 'refunded'] } },
          select: { amount: true, status: true },
        });
        const open = canOpenProject({
          paymentModel: model,
          totalPayable: this.invoiceTotal(project),
          stageDeposits: this.stageDepositsOf(project),
          received: netReceived(payments),
        });
        if (!open) {
          throw new BadRequestException(
            model === 'pay_in_full'
              ? 'This project is paid in full. Confirm the full invoice before it opens.'
              : 'Confirm the first stage deposit before this project opens.',
          );
        }
      }

      // Unlock tracking by creating stages from aiAnalysis phases if needed.
      if (!project.stages || project.stages.length === 0) {
        const aiAnalysis = (project as any).aiAnalysis as any;
        if (aiAnalysis && aiAnalysis.phases && Array.isArray(aiAnalysis.phases)) {
          await this.createStagesFromPhasesWithClient(tx, params.projectId, aiAnalysis.phases);
        }
      }

      const now = new Date();
      return tx.project.update({
        where: { id: params.projectId },
        data: {
          status: 'active',
          startDate: (project as any).startDate ?? now,
        },
        include: {
          homeowner: {
            select: { id: true, email: true, fullName: true, phone: true },
          },
          generalContractor: {
            select: { id: true, email: true, fullName: true, phone: true },
          },
          stages: {
            orderBy: { order: 'asc' },
          },
        },
      });
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: { ...(updated as any), event: 'project_activated_by_admin' },
    });

    const homeownerId = (updated as any).homeownerId;
    const generalContractorId = (updated as any).generalContractorId;
    const projectName = (updated as any).name;

    await this.wsService.sendNotificationToUsers(
      [homeownerId, generalContractorId].filter(Boolean),
      {
        type: 'project_activated_by_admin',
        title: 'Project activated',
        message: `Admin has activated your project "${projectName}". You can now proceed with construction.`,
        data: {
          projectId: params.projectId,
          status: 'active',
        },
      },
    );

    return updated;
  }

  async archiveProjectAsAdmin(params: { projectId: string }) {
    const project = await this.prisma.project.findUnique({ where: { id: params.projectId } });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    if ((project as any).archivedAt) {
      return project;
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: { archivedAt: new Date() },
      include: {
        homeowner: { select: { id: true, email: true, fullName: true } },
        generalContractor: { select: { id: true, email: true, fullName: true } },
        stages: { orderBy: { order: 'asc' } },
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: { ...(updated as any), event: 'project_archived_by_admin' },
    });

    return updated;
  }

  async unarchiveProjectAsAdmin(params: { projectId: string }) {
    const project = await this.prisma.project.findUnique({ where: { id: params.projectId } });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    if (!(project as any).archivedAt) {
      return project;
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: { archivedAt: null },
      include: {
        homeowner: { select: { id: true, email: true, fullName: true } },
        generalContractor: { select: { id: true, email: true, fullName: true } },
        stages: { orderBy: { order: 'asc' } },
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: { ...(updated as any), event: 'project_unarchived_by_admin' },
    });

    return updated;
  }

  async archiveStaleTestProjectsAsAdmin() {
    const staleThreshold = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000);
    const candidates = await this.prisma.project.findMany({
      where: {
        archivedAt: null,
        OR: [
          { status: 'draft', generalContractorId: null },
          {
            status: { in: ['draft', 'active', 'paused', 'pending_payment'] },
            paymentConfirmationStatus: { in: ['not_declared', 'rejected'] },
            spent: 0,
            updatedAt: { lt: staleThreshold },
          },
        ],
      },
      include: {
        payments: {
          where: { status: 'completed' },
          select: { id: true },
          take: 1,
        },
      },
    });

    const toArchive = candidates.filter((project) => (project.payments?.length ?? 0) === 0);
    if (toArchive.length === 0) {
      return { archivedCount: 0, projectIds: [] as string[] };
    }

    const now = new Date();
    await this.prisma.project.updateMany({
      where: { id: { in: toArchive.map((p) => p.id) } },
      data: { archivedAt: now },
    });

    for (const project of toArchive) {
      this.wsService.emitProjectUpdate(project.id, {
        type: 'status_change',
        data: { id: project.id, event: 'project_archived_by_admin' },
      });
    }

    return {
      archivedCount: toArchive.length,
      projectIds: toArchive.map((p) => p.id),
    };
  }

  async deactivateProjectAsAdmin(params: { projectId: string }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      include: { stages: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    // Idempotent: if already paused, do nothing.
    if ((project as any).status === 'paused') {
      return project;
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: { status: 'paused' },
      include: {
        homeowner: {
          select: { id: true, email: true, fullName: true, phone: true },
        },
        generalContractor: {
          select: { id: true, email: true, fullName: true, phone: true },
        },
        stages: {
          orderBy: { order: 'asc' },
        },
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: { ...(updated as any), event: 'project_deactivated_by_admin' },
    });

    const homeownerId = (updated as any).homeownerId;
    const generalContractorId = (updated as any).generalContractorId;
    const projectName = (updated as any).name;

    await this.wsService.sendNotificationToUsers(
      [homeownerId, generalContractorId].filter(Boolean),
      {
        type: 'project_deactivated_by_admin',
        title: 'Project paused',
        message: `Admin has temporarily paused your project "${projectName}". Please wait while the matter is reviewed.`,
        data: {
          projectId: params.projectId,
          status: 'paused',
        },
      },
    );

    return updated;
  }

  async setExternalPaymentLink(params: {
    projectId: string;
    actorUserId: string;
    actorRole: string;
    externalPaymentLink: string;
  }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: {
        id: true,
        projectType: true,
        generalContractorId: true,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    // Admin can always set; GC can only set for their assigned project.
    if (params.actorRole !== 'admin' && project.generalContractorId !== params.actorUserId) {
      throw new ForbiddenException('You do not have permission to set the payment link for this project');
    }

    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: {
        externalPaymentLink: params.externalPaymentLink,
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: {
        event: 'external_payment_link_set',
        externalPaymentLink: (updated as any).externalPaymentLink,
        updatedAt: (updated as any).updatedAt,
      },
    });

    return updated;
  }

  async declareManualPayment(params: { projectId: string; homeownerId: string }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: {
        id: true,
        homeownerId: true,
        status: true,
        projectType: true,
        externalPaymentLink: true,
        paymentConfirmationStatus: true,
        paymentDeclaredAt: true,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    if (project.homeownerId !== params.homeownerId) {
      throw new ForbiddenException('You do not have permission to declare payment for this project');
    }

    if (!project.externalPaymentLink) {
      throw new BadRequestException('Payment link is not available yet for this project');
    }
    if (project.status === 'active') {
      throw new BadRequestException('Project is already active');
    }

    // Idempotency: if already declared/confirmed, do not change timestamps.
    if (project.paymentConfirmationStatus === 'declared' || project.paymentConfirmationStatus === 'confirmed') {
      return this.prisma.project.findUnique({ where: { id: params.projectId } });
    }

    const now = new Date();
    const updated = await this.prisma.project.update({
      where: { id: params.projectId },
      data: {
        paymentDeclaredAt: project.paymentDeclaredAt ?? now,
        paymentConfirmationStatus: 'declared',
        // Reuse existing status for "awaiting admin confirmation" filtering.
        status: project.status === 'draft' ? 'pending_payment' : project.status,
      },
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: {
        event: 'manual_payment_declared',
        paymentConfirmationStatus: (updated as any).paymentConfirmationStatus,
        paymentDeclaredAt: (updated as any).paymentDeclaredAt,
        status: (updated as any).status,
      },
    });

    await this.wsService.sendNotificationToRole('admin', {
      type: 'manual_payment_declared',
      title: 'Manual payment declared',
      message: `A homeowner declared payment for project ${params.projectId}.`,
      data: {
        projectId: params.projectId,
        homeownerId: params.homeownerId,
      },
    });

    return updated;
  }

  async confirmManualPayment(params: { projectId: string; amount: number; actorUserId: string }) {
    const amount = Number(params.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Enter the amount on the receipt.');
    }

    const updated = await this.prisma.$transaction(async (tx: any) => {
      const project = await tx.project.findUnique({
        where: { id: params.projectId },
        include: {
          stages: { orderBy: { order: 'asc' } },
          payments: { where: { status: { in: ['completed', 'refunded'] } } },
          projectRequests: {
            where: { stageId: null },
            orderBy: { updatedAt: 'desc' },
            take: 1,
            select: { gcNotes: true, totalQuoteAmount: true },
          },
        },
      });
      if (!project) {
        throw new NotFoundException('Project not found');
      }

      const model = project.paymentModel as PaymentModel | null;
      if (!isPaymentModel(model)) {
        throw new BadRequestException('Choose pay in full or pay stage by stage before confirming a payment.');
      }
      if (project.paymentConfirmationStatus !== 'declared') {
        throw new BadRequestException('Payment has not been declared by the homeowner yet');
      }

      const now = new Date();
      await tx.payment.create({
        data: {
          projectId: params.projectId,
          stageId: null,
          homeownerId: project.homeownerId,
          amount,
          status: 'completed',
          method: 'manual',
          transactionId: RECEIPT_PAYMENT_ID,
          snapshotProjectName: project.name,
          confirmedById: params.actorUserId,
        },
      });

      const received = netReceived([...(project.payments || []), { status: 'completed', amount }]);
      const totalPayable = this.invoiceTotal(project);
      const stageDeposits = this.stageDepositsOf(project);
      const open = canOpenProject({ paymentModel: model, totalPayable, stageDeposits, received });
      const alreadyActive = project.status === 'active';
      const nextActive = alreadyActive || open;

      if (nextActive && (!project.stages || project.stages.length === 0)) {
        const aiAnalysis = project.aiAnalysis as any;
        if (aiAnalysis && Array.isArray(aiAnalysis.phases)) {
          await this.createStagesFromPhasesWithClient(tx, params.projectId, aiAnalysis.phases);
        }
      }

      const aiAnalysis = confirmPendingReceipt(project.aiAnalysis, now.toISOString());
      const invoice = readFundingInvoice(aiAnalysis);
      const stillPending = (invoice?.receipts || []).some((receipt) => !receipt.confirmedAt);

      return tx.project.update({
        where: { id: params.projectId },
        data: {
          paymentConfirmedAt: now,
          paymentConfirmationStatus: stillPending ? 'declared' : nextActive ? 'confirmed' : 'not_declared',
          status: nextActive ? 'active' : project.status === 'draft' ? 'pending_payment' : project.status,
          startDate: nextActive ? project.startDate ?? now : project.startDate,
          aiAnalysis,
        },
      });
    });

    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: {
        event: 'manual_payment_confirmed',
        paymentConfirmationStatus: (updated as any).paymentConfirmationStatus,
        paymentConfirmedAt: (updated as any).paymentConfirmedAt,
        status: (updated as any).status,
      },
    });

    const projectWithUsers = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: {
        id: true,
        name: true,
        homeownerId: true,
        generalContractorId: true,
      },
    });

    if (projectWithUsers) {
      const opened = (updated as any).status === 'active';
      await this.wsService.sendNotificationToUsers(
        [projectWithUsers.homeownerId, projectWithUsers.generalContractorId].filter(Boolean),
        {
          type: 'manual_payment_confirmed',
          title: 'Payment confirmed',
          message: opened
            ? `BuildMyHouse confirmed a payment for "${projectWithUsers.name}".`
            : `BuildMyHouse confirmed part of the payment for "${projectWithUsers.name}". The rest still has to arrive before work opens.`,
          data: { projectId: projectWithUsers.id },
        },
      );
    }

    await this.notifyIfStageJustFunded(params.projectId);
    return updated;
  }

  async setPaymentModel(params: {
    projectId: string;
    actorUserId: string;
    actorRole: string;
    paymentModel: string;
    paymentComplete?: boolean;
  }) {
    if (!isPaymentModel(params.paymentModel)) {
      throw new BadRequestException('Choose pay in full or pay stage by stage.');
    }
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    const isAdmin = params.actorRole === 'admin';
    const isHomeowner = params.actorRole === 'homeowner' && project.homeownerId === params.actorUserId;
    if (!isAdmin && !isHomeowner) {
      throw new ForbiddenException('You cannot choose the payment model for this project.');
    }

    const paymentComplete = isAdmin && params.paymentComplete === true;
    const received = netReceived(project.payments);
    const analysis = project.aiAnalysis && typeof project.aiAnalysis === 'object' ? project.aiAnalysis as any : {};
    const published = (project.stages || []).length > 0 || analysis.inspectedScope === true;
    if (!isAdmin) {
      if (received > 0) {
        throw new BadRequestException('The payment choice is locked after the first confirmed receipt.');
      }
      if (published) {
        throw new BadRequestException('Stages are already published. Ask BuildMyHouse to change the payment choice.');
      }
    } else if (!paymentComplete && received > 0 && project.status === 'active' && params.paymentModel === 'pay_in_full') {
      const totalPayable = this.invoiceTotal({ ...project, projectRequests: [] });
      if (received + 0.5 < totalPayable) {
        throw new BadRequestException('This project is already open, and the confirmed receipts do not cover the full invoice.');
      }
    }

    const stages = project.stages || [];
    const phases = Array.isArray(analysis.phases) ? analysis.phases.map((phase: any) => ({ ...phase })) : [];
    const stageAmounts = stages.map((stage: any) => Number(stage.estimatedCost) || 0);
    const phaseAmounts = phases.map((phase: any) => Number(phase.estimatedCost) || 0);
    const sourceAmounts = stageAmounts.length ? stageAmounts : phaseAmounts;
    const contractorAmount = sourceAmounts.reduce((sum: number, value: number) => sum + value, 0) || Number(project.budget) || 0;
    const fees = feesOnContractorAmount(contractorAmount);
    const deposits = sourceAmounts.length
      ? stageDepositAmounts(sourceAmounts, fees.contractorAmount, fees.totalPayable)
      : [];
    phases.forEach((phase: any, index: number) => {
      if (deposits[index] != null) phase.depositDue = deposits[index];
    });
    const depositSum = Math.round(deposits.reduce((sum: number, value: number) => sum + value, 0) * 100) / 100;
    const totalPayable = depositSum > 0 ? depositSum : fees.totalPayable;
    const target = paymentComplete
      ? completePaymentTarget({
          paymentModel: params.paymentModel,
          totalPayable,
          stageDeposits: deposits,
          stageStatuses: stages.map((stage: any) => stage.status),
        })
      : 0;
    const choicePayments = (project.payments || []).filter((payment: any) => isAdminChoicePayment(payment));
    const otherNet = netReceived((project.payments || []).filter((payment: any) => !isAdminChoicePayment(payment)));
    const choiceAmount = paymentComplete ? Math.max(0, Math.round((target - otherNet) * 100) / 100) : 0;
    if (paymentComplete && totalPayable <= 0) {
      throw new BadRequestException('This project has no invoice amount yet.');
    }
    const receivedAfter = paymentComplete ? Math.round((otherNet + choiceAmount) * 100) / 100 : received;
    const covered = paymentComplete && canOpenProject({
      paymentModel: params.paymentModel,
      totalPayable,
      stageDeposits: deposits,
      received: receivedAfter,
    });
    const nextStatus = covered && !['completed', 'cancelled', 'active', 'paused'].includes(project.status)
      ? 'active'
      : project.status;
    const now = new Date();

    await this.prisma.$transaction(async (tx: any) => {
      let nextAnalysis: Record<string, unknown> = {
        ...analysis,
        ...(phases.length ? { phases } : {}),
        paymentModel: params.paymentModel,
      };
      if (paymentComplete) nextAnalysis = confirmAllReceipts(nextAnalysis, now.toISOString());
      if (covered && stages.length === 0 && phases.length) {
        await this.createStagesFromPhasesWithClient(tx, project.id, phases);
      }
      if (paymentComplete) {
        const [primary, ...extras] = choicePayments;
        if (choiceAmount > 0.009) {
          if (primary) {
            await tx.payment.update({
              where: { id: primary.id },
              data: {
                amount: choiceAmount,
                status: 'completed',
                method: 'manual',
                transactionId: ADMIN_CHOICE_PAYMENT_ID,
                confirmedById: params.actorRole === 'admin' ? params.actorUserId : null,
              },
            });
          } else {
            await tx.payment.create({
              data: {
                projectId: project.id,
                stageId: null,
                homeownerId: project.homeownerId,
                amount: choiceAmount,
                status: 'completed',
                method: 'manual',
                transactionId: ADMIN_CHOICE_PAYMENT_ID,
                snapshotProjectName: project.name,
                confirmedById: params.actorRole === 'admin' ? params.actorUserId : null,
              },
            });
          }
        } else if (primary) {
          await tx.payment.delete({ where: { id: primary.id } });
        }
        for (const extra of extras) {
          await tx.payment.delete({ where: { id: extra.id } });
        }
      }
      await tx.project.update({
        where: { id: project.id },
        data: {
          paymentModel: params.paymentModel,
          aiAnalysis: nextAnalysis,
          ...(paymentComplete
            ? {
                paymentConfirmationStatus: 'confirmed',
                paymentConfirmedAt: now,
                paymentDeclaredAt: project.paymentDeclaredAt ?? now,
                status: nextStatus,
                startDate: nextStatus === 'active' ? project.startDate ?? now : project.startDate,
              }
            : {}),
        },
      });
      for (let index = 0; index < stages.length; index += 1) {
        await tx.stage.update({
          where: { id: stages[index].id },
          data: { depositDue: deposits[index] },
        });
      }
    });

    if (paymentComplete && (Math.abs(received - receivedAfter) > 0.5 || project.paymentConfirmationStatus !== 'confirmed')) {
      await this.wsService.sendNotificationToUsers(
        [project.homeownerId, project.generalContractorId].filter(Boolean),
        {
          type: 'manual_payment_confirmed',
          title: 'Payment confirmed',
          message: params.paymentModel === 'pay_in_full'
            ? `BuildMyHouse recorded the full payment for "${project.name}".`
            : `BuildMyHouse recorded the stage advances for "${project.name}".`,
          data: { projectId: project.id },
        },
      );
    }

    if (paymentComplete) await this.notifyIfStageJustFunded(project.id);
    if (paymentComplete) await this.evaluatePartnerCommission(project.id);
    return this.prisma.project.findUnique({ where: { id: project.id } });
  }

  private invoiceTotal(project: any): number {
    const request = Array.isArray(project?.projectRequests) ? project.projectRequests[0] : null;
    const fromQuote = payableFromRequest(request);
    if (fromQuote > 0) return fromQuote;
    const stageSum = (project?.stages || []).reduce((sum: number, stage: any) => sum + (Number(stage.depositDue) || 0), 0);
    if (stageSum > 0) return Math.round(stageSum * 100) / 100;
    const phases = project?.aiAnalysis?.phases;
    if (Array.isArray(phases)) {
      const phaseSum = phases.reduce((sum: number, phase: any) => sum + (Number(phase.depositDue) || 0), 0);
      if (phaseSum > 0) return Math.round(phaseSum * 100) / 100;
    }
    const fromBudget = depositForIncrease(Number(project?.budget) || 0);
    return fromBudget > 0 ? fromBudget : Number(project?.budget) || 0;
  }

  private stageDepositsOf(project: any): number[] {
    const stages = [...(project?.stages || [])].sort((left: any, right: any) => Number(left.order || 0) - Number(right.order || 0));
    if (stages.some((stage) => Number(stage.depositDue) > 0)) {
      return stages.map((stage) => Number(stage.depositDue) || 0);
    }
    const phases = project?.aiAnalysis?.phases;
    if (Array.isArray(phases) && phases.some((phase) => Number(phase?.depositDue) > 0)) {
      return phases.map((phase) => Number(phase.depositDue) || 0);
    }
    return stages.map((stage) => Number(stage.estimatedCost) || 0);
  }

  private async assertStageCanStart(stage: any) {
    const project = stage?.project;
    const model = project?.paymentModel as PaymentModel | null;
    if (!isPaymentModel(model)) return;
    if (stage.projectContractorId) {
      const scope = await this.prisma.projectContractor.findUnique({ where: { id: stage.projectContractorId } });
      if (scope && !scope.isPrimary) {
        const paid = await this.prisma.payment.findFirst({ where: { stageId: stage.id, status: 'completed' } });
        if (paid) return;
        throw new BadRequestException('This stage cannot start until the homeowner has deposited the money for it.');
      }
    }
    const stages = await this.primaryStages(stage.projectId, await this.prisma.stage.findMany({
      where: { projectId: stage.projectId },
      orderBy: { order: 'asc' },
    }));
    const payments = await this.prisma.payment.findMany({
      where: { projectId: stage.projectId, status: { in: ['completed', 'refunded'] } },
      select: { amount: true, status: true },
    });
    const requests = await this.prisma.projectRequest.findMany({
      where: { projectId: stage.projectId, stageId: null },
      orderBy: { updatedAt: 'desc' },
      take: 1,
      select: { gcNotes: true, totalQuoteAmount: true },
    });
    const loaded = { ...project, stages, projectRequests: requests };
    const allowed = canStartStage({
      paymentModel: model,
      stageIndex: Math.max(0, stages.findIndex((item: any) => item.id === stage.id)),
      totalPayable: this.invoiceTotal(loaded),
      stageDeposits: this.stageDepositsOf(loaded),
      received: netReceived(payments),
    });
    if (allowed) return;
    throw new BadRequestException(
      model === 'pay_in_full'
        ? 'This project is paid in full. The full invoice has to be confirmed before a stage can start.'
        : 'This stage cannot start until the homeowner has deposited the money for it.',
    );
  }

  private stageStartContext(project: any) {
    const stages = project.stages || [];
    const scoped = { ...project, stages };
    const deposits = this.stageDepositsOf(scoped);
    const totalPayable = this.invoiceTotal(scoped);
    const received = netReceived(project.payments);
    const requests = readStageStartRequests(project.aiAnalysis);
    return {
      deposits,
      totalPayable,
      received,
      requests,
      stageStart: buildStageStart({
        paymentModel: project.paymentModel,
        stages: scoped.stages,
        deposits,
        totalPayable,
        received,
        requests,
      }),
    };
  }

  private async attachStageStart(project: any) {
    if (!project?.id) return project;
    const payments = await this.prisma.payment.findMany({
      where: { projectId: project.id, status: { in: ['completed', 'refunded'] } },
      select: { status: true, amount: true },
    });
    const planRequest = (project.projectRequests || []).find((item: any) => !item.stageId) || null;
    const stages = await this.primaryStages(project.id, project.stages || []);
    return {
      ...project,
      stageStart: this.stageStartContext({
        ...project,
        stages,
        payments,
        projectRequests: planRequest ? [planRequest] : [],
      }).stageStart,
    };
  }

  async isProjectContractor(userId: string, projectId: string) {
    const row = await this.prisma.projectContractor.findFirst({
      where: { projectId, contractorUserId: userId },
      select: { id: true },
    });
    return Boolean(row);
  }

  async scopeProjectForContractor(project: any, userId: string) {
    if (!this.prisma.projectContractor?.findFirst) return project;
    const scope = await this.prisma.projectContractor.findFirst({
      where: { projectId: project.id, contractorUserId: userId },
    });
    if (!scope || scope.isPrimary) return project;
    const stages = (project.stages || []).filter((stage: any) => stage.projectContractorId === scope.id);
    const payments = await this.prisma.payment.findMany({
      where: { projectId: project.id, status: { in: ['completed', 'refunded'] } },
      select: { stageId: true, status: true, amount: true },
    });
    const funded = stages[0]
      ? payments.some((payment: any) => payment.stageId === stages[0].id && payment.status === 'completed')
      : false;
    const homeowner = project.homeowner
      ? {
          id: project.homeowner.id,
          fullName: project.homeowner.fullName,
          ...(funded ? { email: project.homeowner.email, phone: project.homeowner.phone } : {}),
        }
      : project.homeowner;
    const generalContractor = project.generalContractor
      ? {
          id: project.generalContractor.id,
          fullName: project.generalContractor.fullName,
          contractorProfile: project.generalContractor.contractorProfile
            ? {
                id: project.generalContractor.contractorProfile.id,
                name: project.generalContractor.contractorProfile.name,
                specialty: project.generalContractor.contractorProfile.specialty,
              }
            : null,
        }
      : project.generalContractor;
    const stageIds = new Set(stages.map((stage: any) => stage.id));
    const scopedPayments = (project.payments || []).filter((payment: any) => stageIds.has(payment.stageId));
    const budget = stages.reduce((sum: number, stage: any) => sum + (Number(stage.depositDue ?? stage.estimatedCost) || 0), 0);
    return {
      ...project,
      stages,
      payments: scopedPayments,
      budget,
      homeowner,
      generalContractor,
      projectRequests: [],
      moneySummary: summarizeJobMoney({ budget, stages, payments: scopedPayments }),
    };
  }

  private async primaryStages(projectId: string, stages: any[]) {
    if (!this.prisma.projectContractor?.findMany) return stages || [];
    const extras = await this.prisma.projectContractor.findMany({
      where: { projectId, isPrimary: false },
      select: { id: true },
    });
    const extraIds = new Set(extras.map((row) => row.id));
    return (stages || []).filter((stage) => !stage.projectContractorId || !extraIds.has(stage.projectContractorId));
  }

  private async requestExtraScopeStageStart(project: any, scope: any, stage: any, actor: { userId: string; role: string }, isContractor: boolean) {
    const stages = (project.stages || []).filter((item: any) => item.projectContractorId === scope.id);
    const next = nextStageToStart(stages);
    if (!next || next.stage.id !== stage.id) {
      throw new BadRequestException('This step is not ready to start.');
    }
    const funded = (project.payments || []).some((payment: any) => payment.stageId === stage.id && payment.status === 'completed');
    if (funded && isContractor) {
      const started = await this.updateStageStatus(project.id, stage.id, 'in_progress', actor.role);
      return { outcome: 'started' as const, message: 'This step has started.', stage: started, stageStart: null };
    }
    if (funded) {
      return { outcome: 'ready_for_contractor' as const, message: 'This stage is funded. Your contractor can start it.', stageStart: null };
    }
    const amountDue = Number(stage.depositDue ?? stage.estimatedCost) || 0;
    if (scope.conversationId && project.homeownerId) {
      void this.reminders?.noteAction({
        conversationId: scope.conversationId,
        recipient: { userId: project.homeownerId },
        item: { type: 'fund', id: stage.id },
        category: scope.role,
      });
    }
    return {
      outcome: 'waiting_for_confirmation' as const,
      message: `Send the amount for ${stage.name} to the payment account, then email the receipt. BuildMyHouse opens the stage after the payment is confirmed.`,
      stageStart: { stageId: stage.id, stageName: stage.name, amountDue, funded: false },
    };
  }

  private async confirmExtraScopeStageFunding(project: any, scope: any, stage: any, actorUserId: string) {
    const stages = (project.stages || []).filter((item: any) => item.projectContractorId === scope.id);
    const next = nextStageToStart(stages);
    if (!next || next.stage.id !== stage.id) {
      throw new BadRequestException('This step is not the one ready to fund.');
    }
    const due = Number(stage.depositDue ?? stage.estimatedCost) || 0;
    const transactionId = `stage-fund-${stage.id}`;
    const already = (project.payments || []).some((payment: any) => payment.transactionId === transactionId && payment.status === 'completed');
    if (!already && due > 0) {
      await this.prisma.payment.create({
        data: {
          projectId: project.id,
          stageId: stage.id,
          homeownerId: project.homeownerId,
          amount: due,
          status: 'completed',
          method: 'manual',
          transactionId,
          confirmedById: actorUserId,
          snapshotProjectName: project.name,
          snapshotStageName: stage.name,
        },
      });
    }
    if (scope.conversationId) void this.reminders?.cancelItem(scope.conversationId, 'fund', stage.id);
    return { stageStart: { stageId: stage.id, stageName: stage.name, amountDue: due, funded: true } };
  }

  private async saveStageStartRequest(project: any, stageId: string, patch: { requestedAt?: string | null; homeownerReadyAt?: string | null; fundedNotifiedAt?: string | null }) {
    await this.prisma.project.update({
      where: { id: project.id },
      data: { aiAnalysis: withStageStartRequest(project.aiAnalysis, stageId, patch) },
    });
  }

  private async sendStageInvoice(projectId: string) {
    if (!this.funding) return;
    try {
      await this.funding.sendProjectInvoice(projectId, { resend: true });
    } catch (error) {
      this.logger.warn(`Stage invoice was not sent for ${projectId}: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async notifyIfStageJustFunded(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
        projectRequests: {
          where: { stageId: null },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { gcNotes: true, totalQuoteAmount: true },
        },
      },
    });
    if (!project?.generalContractorId || project.paymentModel !== 'pay_by_stage') return;
    const context = this.stageStartContext(project);
    const stageStart = context.stageStart;
    if (!stageStart?.funded) return;
    const request = context.requests[stageStart.stageId] || {};
    if (stageStart.stageIndex === 0 && !request.requestedAt) return;
    if (request.fundedNotifiedAt) return;
    await this.wsService.sendNotification(project.generalContractorId, {
      type: 'stage_funded',
      title: 'Stage funded',
      message: `The homeowner funded ${stageStart.stageName} on "${project.name}". You can start this step.`,
      data: {
        projectId,
        ctaLabel: 'Start this step',
      },
    });
    await this.saveStageStartRequest(project, stageStart.stageId, { fundedNotifiedAt: new Date().toISOString() });
  }

  async requestStageStart(projectId: string, stageId: string, actor: { userId: string; role: string }) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
        projectRequests: {
          where: { stageId: null },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { gcNotes: true, totalQuoteAmount: true },
        },
        homeowner: { select: { id: true, fullName: true } },
        generalContractor: { select: { id: true, fullName: true } },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    const isHomeowner = actor.role === 'homeowner' && project.homeownerId === actor.userId;
    const requested = (project.stages || []).find((stage: any) => stage.id === stageId);
    const extraScope = requested?.projectContractorId && this.prisma.projectContractor?.findUnique
      ? await this.prisma.projectContractor.findUnique({ where: { id: requested.projectContractorId } })
      : null;
    const isContractor = actor.role === 'general_contractor' && (
      project.generalContractorId === actor.userId || extraScope?.contractorUserId === actor.userId
    );
    if (!isHomeowner && !isContractor) {
      throw new ForbiddenException('You cannot start a step on this project.');
    }
    if (project.status === 'paused') {
      throw new ForbiddenException('Project is paused for admin inspection');
    }
    if (extraScope && !extraScope.isPrimary) {
      return this.requestExtraScopeStageStart(project, extraScope, requested, actor, isContractor);
    }

    const primary = await this.primaryStages(project.id, project.stages || []);
    const next = nextStageToStart(primary);
    if (!next || next.stage.id !== stageId) {
      throw new BadRequestException('This step is not ready to start.');
    }

    const context = this.stageStartContext({ ...project, stages: primary });
    const stageStart = context.stageStart;
    if (!stageStart) throw new BadRequestException('This step is not ready to start.');
    const amountLabel = formatStageNaira(stageStart.amountDue);
    const stageName = stageStart.stageName;

    if (stageStart.funded && isContractor) {
      const started = await this.updateStageStatus(projectId, stageId, 'in_progress', actor.role);
      return { outcome: 'started' as const, message: 'This step has started.', stage: started, stageStart: null };
    }
    if (stageStart.funded) {
      return {
        outcome: 'ready_for_contractor' as const,
        message: 'This stage is funded. Your contractor can start it.',
        stageStart,
      };
    }
    if (project.paymentModel !== 'pay_by_stage') {
      return {
        outcome: 'waiting_for_funding' as const,
        message: 'Waiting on the full payment to be confirmed.',
        stageStart,
      };
    }

    const current = context.requests[stageId] || {};
    const now = new Date().toISOString();
    const firstContractorAsk = isContractor && !current.requestedAt;
    const firstHomeownerAsk = isHomeowner && !current.homeownerReadyAt;
    if (firstContractorAsk || firstHomeownerAsk) {
      await this.saveStageStartRequest(project, stageId, {
        ...(firstContractorAsk ? { requestedAt: now } : {}),
        ...(firstHomeownerAsk ? { homeownerReadyAt: now } : {}),
      });
    }

    const gcFirst = String(project.generalContractor?.fullName || 'Your contractor').trim().split(/\s+/)[0] || 'Your contractor';
    if (firstContractorAsk && project.homeownerId) {
      await this.wsService.sendNotification(project.homeownerId, {
        type: 'stage_funding_requested',
        title: 'Fund the next stage',
        message: `${gcFirst} wants to start ${stageName} on "${project.name}". Send ${amountLabel} for this stage to the payment account, then email the receipt.`,
        data: { projectId, stageId, ctaLabel: 'Open project' },
        skipEmail: true,
      });
      const contractorRow = extraScope || (this.prisma.projectContractor?.findFirst
        ? await this.prisma.projectContractor.findFirst({
          where: { projectId, contractorUserId: project.generalContractorId || undefined },
        })
        : null);
      if (contractorRow?.conversationId) {
        void this.reminders?.noteAction({
          conversationId: contractorRow.conversationId,
          recipient: { userId: project.homeownerId },
          item: { type: 'fund', id: stageId },
          senderName: project.generalContractor?.fullName,
          category: contractorRow.role,
        });
      }
      const adminProjectUrl = `${resolveAdminAppBaseUrl(this.configService, {
        env: this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV,
        warn: (message) => this.logger.warn(message),
      })}/projects/${projectId}`;
      await this.wsService.sendNotificationToRole('admin', {
        type: 'stage_funding_requested',
        title: 'Homeowner funds this stage before it starts',
        message: `${gcFirst} wants to start ${stageName} on "${project.name}". The homeowner still needs to send ${amountLabel} and email the receipt.`,
        data: { projectId, stageId, ctaUrl: adminProjectUrl, ctaLabel: 'Open project' },
      });
      await this.sendStageInvoice(projectId);
    }
    if (firstHomeownerAsk) {
      const adminProjectUrl = `${resolveAdminAppBaseUrl(this.configService, {
        env: this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV,
        warn: (message) => this.logger.warn(message),
      })}/projects/${projectId}`;
      await this.wsService.sendNotificationToRole('admin', {
        type: 'stage_funding_ready',
        title: 'Homeowner is ready to fund a stage',
        message: `The homeowner is ready to fund ${stageName} on "${project.name}" (${amountLabel}). Confirm the payment, then the contractor can start.`,
        data: { projectId, stageId, ctaUrl: adminProjectUrl, ctaLabel: 'Open project' },
      });
      if (!current.requestedAt) await this.sendStageInvoice(projectId);
    }

    const saved = {
      ...stageStart,
      requestedAt: firstContractorAsk ? now : stageStart.requestedAt,
      homeownerReadyAt: firstHomeownerAsk ? now : stageStart.homeownerReadyAt,
    };
    if (isContractor) {
      return {
        outcome: 'waiting_for_funding' as const,
        message: 'Waiting on homeowner to fund the stage.',
        stageStart: saved,
      };
    }
    return {
      outcome: 'waiting_for_confirmation' as const,
      message: `Send ${amountLabel} for ${stageName} to the payment account, then email the receipt. BuildMyHouse opens the stage after the payment is confirmed.`,
      stageStart: saved,
    };
  }

  async confirmStageFunding(projectId: string, stageId: string, actorUserId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
        projectRequests: {
          where: { stageId: null },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { gcNotes: true, totalQuoteAmount: true },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    const requested = (project.stages || []).find((stage: any) => stage.id === stageId);
    const extraScope = requested?.projectContractorId && this.prisma.projectContractor?.findUnique
      ? await this.prisma.projectContractor.findUnique({ where: { id: requested.projectContractorId } })
      : null;
    if (extraScope && !extraScope.isPrimary) {
      return this.confirmExtraScopeStageFunding(project, extraScope, requested, actorUserId);
    }
    if (project.paymentModel !== 'pay_by_stage') {
      throw new BadRequestException('This project is not paid stage by stage.');
    }
    const primary = await this.primaryStages(project.id, project.stages || []);
    const next = nextStageToStart(primary);
    if (!next || next.stage.id !== stageId) {
      throw new BadRequestException('This step is not the one ready to fund.');
    }
    const context = this.stageStartContext({ ...project, stages: primary });
    const due = context.stageStart?.amountDue || 0;
    const transactionId = `stage-fund-${stageId}`;
    if (!context.stageStart?.funded && due > 0) {
      const already = (project.payments || []).some((payment: any) => payment.transactionId === transactionId && payment.status === 'completed');
      if (!already) {
        await this.prisma.payment.create({
          data: {
            projectId,
            stageId,
            homeownerId: project.homeownerId,
            amount: due,
            status: 'completed',
            method: 'manual',
            transactionId,
            confirmedById: actorUserId,
            snapshotProjectName: project.name,
            snapshotStageName: next.stage.name,
          },
        });
      }
    }
    await this.notifyIfStageJustFunded(projectId);
    const fundedChat = requested?.projectContractorId && this.prisma.projectContractor?.findUnique
      ? await this.prisma.projectContractor.findUnique({ where: { id: requested.projectContractorId } })
      : this.prisma.projectContractor?.findFirst
        ? await this.prisma.projectContractor.findFirst({ where: { projectId, contractorUserId: project.generalContractorId || undefined } })
        : null;
    if (fundedChat?.conversationId) void this.reminders?.cancelItem(fundedChat.conversationId, 'fund', stageId);
    const fresh = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: { orderBy: { order: 'asc' } },
        payments: { where: { status: { in: ['completed', 'refunded'] } } },
        projectRequests: {
          where: { stageId: null },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { gcNotes: true, totalQuoteAmount: true },
        },
      },
    });
    return { stageStart: fresh ? this.stageStartContext(fresh).stageStart : null };
  }

  private async assertAddedPayout(projectId: string, added: number, note?: string) {
    if (!(added > 0.009)) return;
    const summary = await this.getProjectMoneySummary(projectId);
    if (summary.stillWithBuildMyHouse + 0.5 >= added) return;
    if (String(note || '').trim().length >= 3) return;
    throw new BadRequestException('This payout is more than the money still with BuildMyHouse. Confirm the homeowner receipt first, or add an override note.');
  }

  async createStageDispute(params: {
    projectId: string;
    stageId: string;
    homeownerId: string;
    reasons: string[];
    otherReason?: string;
  }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: {
        id: true,
        homeownerId: true,
        generalContractorId: true,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    if (project.homeownerId !== params.homeownerId) {
      throw new ForbiddenException('You do not have permission to report disputes for this project');
    }

    const stage = await this.prisma.stage.findUnique({
      where: { id: params.stageId },
      select: { id: true, projectId: true },
    });
    if (!stage || stage.projectId !== params.projectId) {
      throw new NotFoundException('Stage not found for this project');
    }

    const normalizedReasons = (params.reasons || [])
      .map((reason) => String(reason || '').trim())
      .filter(Boolean);
    if (normalizedReasons.length === 0) {
      throw new BadRequestException('At least one dispute reason is required');
    }

    const dispute = await this.prisma.projectStageDispute.create({
      data: {
        projectId: params.projectId,
        stageId: params.stageId,
        homeownerId: params.homeownerId,
        generalContractorId: project.generalContractorId || null,
        reasons: Array.from(new Set(normalizedReasons)),
        otherReason: params.otherReason?.trim() || null,
      },
      include: {
        project: {
          select: { id: true, name: true },
        },
        stage: {
          select: { id: true, name: true },
        },
        homeowner: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        generalContractor: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
    });

    await this.wsService.sendNotificationToRole('admin', {
      type: 'new_dispute',
      title: 'New stage dispute',
      message: `A new dispute was submitted for project "${dispute.project.name}" stage "${dispute.stage.name}".`,
      data: {
        disputeId: dispute.id,
        projectId: dispute.projectId,
        stageId: dispute.stageId,
      },
    });

    if (dispute.generalContractor?.id) {
      await this.wsService.sendNotification(dispute.generalContractor.id, {
        type: 'new_dispute',
        title: 'Dispute raised on your project',
        message: `A homeowner raised a dispute on "${dispute.stage.name}" for project "${dispute.project.name}".`,
        data: {
          disputeId: dispute.id,
          projectId: dispute.projectId,
          stageId: dispute.stageId,
        },
      });
    }

    return dispute;
  }

  async getAdminDisputes(status?: 'open' | 'in_review' | 'resolved') {
    const whereClause: any = {};
    if (status) {
      whereClause.status = status;
    }

    return this.prisma.projectStageDispute.findMany({
      where: whereClause,
      include: {
        project: {
          select: { id: true, name: true },
        },
        stage: {
          select: { id: true, name: true },
        },
        homeowner: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        generalContractor: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateDisputeStatus(params: {
    disputeId: string;
    status: 'open' | 'in_review' | 'resolved';
    resolutionNotes?: string;
  }) {
    const dispute = await this.prisma.projectStageDispute.findUnique({
      where: { id: params.disputeId },
      select: { id: true },
    });
    if (!dispute) {
      throw new NotFoundException('Dispute not found');
    }

    const updated = await this.prisma.projectStageDispute.update({
      where: { id: params.disputeId },
      data: {
        status: params.status,
        resolutionNotes: params.resolutionNotes?.trim() || null,
        inReviewAt: params.status === 'in_review' ? new Date() : null,
        resolvedAt: params.status === 'resolved' ? new Date() : null,
      },
      include: {
        project: {
          select: { id: true, name: true },
        },
        stage: {
          select: { id: true, name: true },
        },
        homeowner: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        generalContractor: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
    });

    await this.wsService.sendNotification(updated.homeowner.id, {
      type: 'dispute_status_update',
      title: 'Dispute status updated',
      message: `Your dispute for "${updated.stage.name}" is now ${updated.status.replace('_', ' ')}.`,
      data: {
        disputeId: updated.id,
        projectId: updated.projectId,
        stageId: updated.stageId,
        status: updated.status,
      },
    });

    if (updated.generalContractor?.id) {
      await this.wsService.sendNotification(updated.generalContractor.id, {
        type: 'dispute_status_update',
        title: 'Dispute status updated',
        message: `Dispute for "${updated.stage.name}" is now ${updated.status.replace('_', ' ')}.`,
        data: {
          disputeId: updated.id,
          projectId: updated.projectId,
          stageId: updated.stageId,
          status: updated.status,
        },
      });
    }

    return updated;
  }

  async createStageChangeRequest(params: {
    projectId: string;
    stageId: string;
    requestedById: string;
    actorRole: string;
    requestTypes: Array<'additional_funding' | 'additional_timing' | 'change_of_site'>;
    additionalAmount?: number;
    additionalDurationDays?: number;
    requestedSiteChange?: boolean;
    siteChangeDetails?: string;
    reason: string;
    evidence: Array<{ url: string; type: string; label?: string }>;
  }) {
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      select: {
        id: true,
        name: true,
        homeownerId: true,
        generalContractorId: true,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    if (
      params.actorRole !== 'admin' &&
      (!project.generalContractorId || project.generalContractorId !== params.requestedById)
    ) {
      throw new ForbiddenException('Only the assigned GC can submit stage change requests');
    }

    const stage = await this.prisma.stage.findUnique({
      where: { id: params.stageId },
      select: { id: true, name: true, projectId: true },
    });
    if (!stage || stage.projectId !== params.projectId) {
      throw new NotFoundException('Stage not found for this project');
    }

    const requestTypes = Array.from(new Set((params.requestTypes || []).map((type) => String(type).trim())));
    if (requestTypes.length === 0) {
      throw new BadRequestException('At least one stage change type is required');
    }

    if (requestTypes.includes('additional_funding') && !(Number(params.additionalAmount) > 0)) {
      throw new BadRequestException('Additional amount is required for funding change requests');
    }
    if (requestTypes.includes('additional_timing') && !(Number(params.additionalDurationDays) > 0)) {
      throw new BadRequestException('Additional days are required for timing change requests');
    }
    if (requestTypes.includes('change_of_site')) {
      const siteReason = String(params.siteChangeDetails || '').trim();
      if (!siteReason) {
        throw new BadRequestException('Site change details are required for change of site requests');
      }
    }

    const normalizedEvidence = (params.evidence || [])
      .map((item) => ({
        url: String(item?.url || '').trim(),
        type: String(item?.type || '').trim().toLowerCase(),
        label: item?.label ? String(item.label).trim() : undefined,
      }))
      .filter((item) => !!item.url && !!item.type);
    if (normalizedEvidence.length === 0) {
      throw new BadRequestException('At least one proof file is required');
    }

    const created = await this.prisma.stageChangeRequest.create({
      data: {
        projectId: params.projectId,
        stageId: params.stageId,
        requestedById: params.requestedById,
        requestTypes,
        additionalAmount: requestTypes.includes('additional_funding') ? Number(params.additionalAmount || 0) : null,
        additionalDurationDays: requestTypes.includes('additional_timing')
          ? Number(params.additionalDurationDays || 0)
          : null,
        requestedSiteChange: requestTypes.includes('change_of_site') || !!params.requestedSiteChange,
        siteChangeDetails: requestTypes.includes('change_of_site')
          ? String(params.siteChangeDetails || '').trim()
          : null,
        reason: String(params.reason || '').trim(),
        evidence: normalizedEvidence,
      },
      include: {
        project: {
          select: { id: true, name: true, homeownerId: true, generalContractorId: true },
        },
        stage: {
          select: { id: true, name: true },
        },
        requestedBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    await this.wsService.sendNotificationToRole('admin', {
      type: 'stage_change_request_submitted',
      title: 'New stage change request',
      message: `${created.requestedBy.fullName} submitted a change request for "${created.stage.name}" in project "${created.project.name}".`,
      data: {
        stageChangeRequestId: created.id,
        projectId: created.projectId,
        stageId: created.stageId,
      },
    });

    await this.wsService.sendNotification(created.requestedById, {
      type: 'stage_change_request_submitted',
      title: 'Stage change request submitted',
      message: `Your change request for "${created.stage.name}" is pending admin review.`,
      data: {
        stageChangeRequestId: created.id,
        projectId: created.projectId,
        stageId: created.stageId,
      },
    });

    return created;
  }

  async getStageChangeRequests(status?: 'pending' | 'approved' | 'rejected') {
    const whereClause: any = {};
    if (status) whereClause.status = status;

    return this.prisma.stageChangeRequest.findMany({
      where: whereClause,
      include: {
        project: {
          select: { id: true, name: true, homeownerId: true, generalContractorId: true },
        },
        stage: {
          select: { id: true, name: true, estimatedCost: true, estimatedDuration: true },
        },
        requestedBy: {
          select: { id: true, fullName: true, email: true },
        },
        reviewedBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async reviewStageChangeRequest(params: {
    requestId: string;
    reviewedById: string;
    decision: 'approved' | 'rejected';
    adminReviewNote?: string;
  }) {
    const existing = await this.prisma.stageChangeRequest.findUnique({
      where: { id: params.requestId },
      include: {
        project: {
          select: { id: true, name: true, budget: true, dueDate: true, homeownerId: true, generalContractorId: true, paymentModel: true, aiAnalysis: true },
        },
        stage: {
          select: { id: true, name: true, estimatedCost: true, estimatedDuration: true, depositDue: true, order: true },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Stage change request not found');
    }
    if (existing.status !== 'pending') {
      throw new BadRequestException('This stage change request has already been reviewed');
    }

    const now = new Date();
    const decision = params.decision;

    const updated = await this.prisma.$transaction(async (tx: any) => {
      if (decision === 'approved') {
        const nextStageData: any = {};
        const nextProjectData: any = {};

        if (existing.requestTypes.includes('additional_funding') && Number(existing.additionalAmount || 0) > 0) {
          const increase = Number(existing.additionalAmount || 0);
          nextStageData.estimatedCost = Number(existing.stage.estimatedCost || 0) + increase;
          nextProjectData.budget = Number(existing.project.budget || 0) + increase;
          if (isPaymentModel(existing.project.paymentModel)) {
            const extraDeposit = depositForIncrease(increase);
            nextStageData.depositDue = Number(existing.stage.depositDue ?? existing.stage.estimatedCost ?? 0) + extraDeposit;
            const analysis = existing.project.aiAnalysis && typeof existing.project.aiAnalysis === 'object'
              ? { ...(existing.project.aiAnalysis as any) }
              : null;
            if (analysis && Array.isArray(analysis.phases)) {
              const phases = analysis.phases.map((phase: any) => ({ ...phase }));
              const index = phases.findIndex((phase: any) => String(phase?.name || '').trim().toLowerCase() === String(existing.stage.name || '').trim().toLowerCase());
              const phaseIndex = index >= 0 ? index : Math.max(0, Number(existing.stage.order || 1) - 1);
              if (phases[phaseIndex]) {
                phases[phaseIndex].estimatedCost = nextStageData.estimatedCost;
                phases[phaseIndex].depositDue = nextStageData.depositDue;
                nextProjectData.aiAnalysis = { ...analysis, phases };
              }
            }
          }
        }

        if (existing.requestTypes.includes('additional_timing') && Number(existing.additionalDurationDays || 0) > 0) {
          nextStageData.estimatedDuration = this.buildNextDurationText(
            String(existing.stage.estimatedDuration || ''),
            Number(existing.additionalDurationDays || 0),
          );
          if (existing.project.dueDate) {
            const dueDate = new Date(existing.project.dueDate);
            dueDate.setDate(dueDate.getDate() + Number(existing.additionalDurationDays || 0));
            nextProjectData.dueDate = dueDate;
          }
        }

        if (Object.keys(nextStageData).length > 0) {
          await tx.stage.update({
            where: { id: existing.stageId },
            data: nextStageData,
          });
        }
        if (Object.keys(nextProjectData).length > 0) {
          await tx.project.update({
            where: { id: existing.projectId },
            data: nextProjectData,
          });
        }
      }

      return tx.stageChangeRequest.update({
        where: { id: params.requestId },
        data: {
          status: decision,
          reviewedById: params.reviewedById,
          reviewedAt: now,
          adminReviewNote: params.adminReviewNote?.trim() || null,
        },
        include: {
          project: {
            select: { id: true, name: true, homeownerId: true, generalContractorId: true, budget: true, dueDate: true },
          },
          stage: {
            select: { id: true, name: true, estimatedCost: true, estimatedDuration: true },
          },
          requestedBy: {
            select: { id: true, fullName: true, email: true },
          },
          reviewedBy: {
            select: { id: true, fullName: true, email: true },
          },
        },
      });
    });

    await this.wsService.sendNotificationToUsers(
      [updated.project.homeownerId, updated.project.generalContractorId].filter(Boolean),
      {
        type: `stage_change_request_${decision}`,
        title: decision === 'approved' ? 'Stage change approved' : 'Stage change rejected',
        message: decision === 'approved'
          ? `Admin approved a stage scope change for "${updated.stage.name}" in project "${updated.project.name}".`
          : `Admin rejected a stage scope change for "${updated.stage.name}" in project "${updated.project.name}".`,
        data: {
          stageChangeRequestId: updated.id,
          projectId: updated.projectId,
          stageId: updated.stageId,
          status: updated.status,
        },
      },
    );

    this.wsService.emitProjectUpdate(updated.projectId, {
      type: 'stage_change',
      data: {
        event: 'stage_change_request_reviewed',
        stageChangeRequestId: updated.id,
        stageId: updated.stageId,
        status: updated.status,
      },
    });

    return updated;
  }

  /**
   * Validate that a stage has required documentation before completion
   */
  private async validateStageCompletion(stageId: string): Promise<void> {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: {
        teamMembers: true,
        materials: true,
        media: true,
        documents: true,
      },
    });

    if (!stage) {
      throw new NotFoundException('Stage not found');
    }

    const errors: string[] = [];

    // Team documentation check (stage-level, not same-row strict):
    // allow completeness across multiple team members.
    if (stage.teamMembers.length > 0) {
      // Accept team evidence saved either directly on team rows or uploaded in the stage Files tab.
      // This avoids false negatives when GCs upload supporting docs as general stage files.
      const hasTeamPhoto =
        stage.teamMembers.some((tm) => !!tm.photoUrl?.trim()) ||
        stage.media.some((m) => m.type === 'photo' && !!m.url?.trim());
      const hasTeamInvoice =
        stage.teamMembers.some((tm) => !!tm.invoiceUrl?.trim()) ||
        stage.documents.some((d) => !!d.url?.trim());
      if (!hasTeamPhoto || !hasTeamInvoice) {
        errors.push('Team documentation is incomplete: add at least one team photo and one team invoice/receipt');
      }
    }

    // Material documentation check (stage-level, not same-row strict):
    // allow completeness across multiple material entries.
    if (stage.materials.length > 0) {
      // Accept material evidence saved either directly on material rows or in stage documents.
      const hasMaterialPhoto =
        stage.materials.some((m) => !!m.photoUrl?.trim()) ||
        stage.media.some((m) => m.type === 'photo' && !!m.url?.trim());
      const hasMaterialReceipt =
        stage.materials.some((m) => !!m.receiptUrl?.trim()) ||
        stage.documents.some((d) => !!d.url?.trim());
      if (!hasMaterialPhoto || !hasMaterialReceipt) {
        errors.push('Material documentation is incomplete: add at least one material photo and one receipt');
      }
    }

    // Check for at least one process photo
    const processPhotos = stage.media.filter((m) => m.type === 'photo');
    if (processPhotos.length === 0) {
      errors.push('At least one process photo is required');
    }

    // Check for at least one process video
    const processVideos = stage.media.filter((m) => m.type === 'video');
    if (processVideos.length === 0) {
      errors.push('At least one process video is required');
    }

    if (errors.length > 0) {
      throw new BadRequestException(
        `Cannot complete stage. Missing required documentation: ${errors.join('; ')}`,
      );
    }
  }

  /**
   * Update stage status (start or complete)
   */
  async updateStageStatus(
    projectId: string,
    stageId: string,
    status: 'not_started' | 'in_progress' | 'completed' | 'blocked',
    actorRole?: string,
  ) {
    if (status === 'completed' && actorRole === 'general_contractor') {
      return this.submitStageForApproval(projectId, stageId);
    }

    // Verify stage belongs to project
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: { project: true },
    });

    if (!stage || stage.projectId !== projectId) {
      throw new NotFoundException('Stage not found');
    }

    // Validate completion requirements if marking as completed
    if (status === 'completed') {
      await this.validateStageCompletion(stageId);
    }

    // Automatic stage funding (renovation/interior) on stage commencement.
    // Run before updating the stage so a failed charge doesn't start the stage.
    if (status === 'in_progress' && stage.status !== 'in_progress') {
      await this.assertStageCanStart(stage);
      await this.handleAutomaticStageChargeAndPayout({ stageId, projectId });
    }

    // Update stage status
    const updateData: any = { status };
    if (status === 'in_progress' && !stage.startDate) {
      updateData.startDate = new Date();
    }
    if (status === 'completed') {
      updateData.completionDate = new Date();
    }
    if (status === 'not_started') {
      updateData.startDate = null;
      updateData.completionDate = null;
    }

    const updatedStage = await this.prisma.stage.update({
      where: { id: stageId },
      data: updateData,
      include: { project: true },
    });

    const previousProgress = Number(stage.project?.progress || 0);
    const wasProjectComplete = previousProgress >= 100 || stage.project?.status === 'completed';
    const { progress, currentStage, updatedProject } = await this.syncProjectAfterStageChange({
      projectId,
      stage: updatedStage,
      status,
      previousProgress,
      wasProjectComplete,
    });

    const stageEventTitle =
      status === 'completed'
        ? `Stage completed: ${updatedStage.name}`
        : status === 'in_progress'
          ? `Stage started: ${updatedStage.name}`
          : `Stage updated: ${updatedStage.name}`;

    await this.wsService.sendNotificationToUsers(
      [stage.project.homeownerId, stage.project.generalContractorId].filter(Boolean),
      {
        type: 'stage_update',
        title: stageEventTitle,
        message: `Project "${stage.project.name}" stage "${updatedStage.name}" is now ${status.replace('_', ' ')}.`,
        data: {
          projectId,
          stageId,
          status,
        },
      },
    );

    await this.wsService.sendNotificationToRole('admin', {
      type: 'stage_update',
      title: stageEventTitle,
      message: `Project "${stage.project.name}" stage "${updatedStage.name}" is now ${status.replace('_', ' ')}.`,
      data: {
        projectId,
        stageId,
        status,
      },
    });

    await this.projectAccessService.notifyManagedProjectUpdate({
      projectId,
      title: stageEventTitle,
      message: `Project "${stage.project.name}" — stage "${updatedStage.name}" is now ${status.replace('_', ' ')}.`,
    });

    return updatedStage;
  }

  /**
   * Admin: update stage metadata and sync matching phase in aiAnalysis.
   */
  async updateStageDetailsAsAdmin(
    projectId: string,
    stageId: string,
    dto: {
      name?: string;
      description?: string;
      order?: number;
      estimatedCost?: number;
      actualCost?: number;
      estimatedDuration?: string;
      startDate?: string | null;
      completionDate?: string | null;
    },
  ) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: { project: true },
    });

    if (!stage || stage.projectId !== projectId) {
      throw new NotFoundException('Stage not found');
    }

    const stageUpdate: Record<string, unknown> = {};
    if (dto.name !== undefined) stageUpdate.name = dto.name.trim();
    if (dto.order !== undefined) stageUpdate.order = dto.order;
    if (dto.estimatedCost !== undefined) stageUpdate.estimatedCost = dto.estimatedCost;
    if (dto.actualCost !== undefined) stageUpdate.actualCost = dto.actualCost;
    if (dto.estimatedDuration !== undefined) stageUpdate.estimatedDuration = dto.estimatedDuration;
    if (dto.startDate !== undefined) {
      stageUpdate.startDate = dto.startDate ? new Date(dto.startDate) : null;
    }
    if (dto.completionDate !== undefined) {
      stageUpdate.completionDate = dto.completionDate ? new Date(dto.completionDate) : null;
    }

    const aiAnalysis = (stage.project.aiAnalysis as Record<string, unknown> | null) || {};
    const phases = Array.isArray(aiAnalysis.phases) ? [...(aiAnalysis.phases as any[])] : [];
    const phaseIndex = stage.order;
    if (phases[phaseIndex]) {
      const phase = { ...phases[phaseIndex] };
      if (dto.name !== undefined) phase.name = dto.name.trim();
      if (dto.description !== undefined) phase.description = dto.description;
      if (dto.estimatedCost !== undefined) phase.estimatedCost = dto.estimatedCost;
      if (dto.estimatedDuration !== undefined) phase.estimatedDuration = dto.estimatedDuration;
      phases[phaseIndex] = phase;
    } else if (dto.description !== undefined || dto.name !== undefined) {
      phases[phaseIndex] = {
        name: dto.name ?? stage.name,
        description: dto.description ?? '',
        estimatedDuration: dto.estimatedDuration ?? stage.estimatedDuration,
        estimatedCost: dto.estimatedCost ?? stage.estimatedCost,
      };
    }

    const previousName = stage.name;
    const [updatedStage] = await this.prisma.$transaction([
      this.prisma.stage.update({
        where: { id: stageId },
        data: stageUpdate,
      }),
      this.prisma.project.update({
        where: { id: projectId },
        data: {
          aiAnalysis: { ...aiAnalysis, phases },
          ...(dto.name && stage.project.currentStage === previousName
            ? { currentStage: dto.name.trim() }
            : {}),
        },
      }),
    ]);

    return updatedStage;
  }

  /**
   * Admin: update project scope fields stored in aiAnalysis.
   */
  async updateProjectScopeAsAdmin(
    projectId: string,
    dto: {
      description?: string;
      scopeSummary?: string;
      rooms?: string[];
      features?: string[];
      materials?: string[];
      projectImageUrls?: string[];
      bedrooms?: number;
      bathrooms?: number;
      squareFootage?: number;
      floors?: number;
      estimatedDuration?: string;
    },
  ) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const aiAnalysis = (project.aiAnalysis as Record<string, unknown> | null) || {};
    const nextAnalysis: Record<string, unknown> = { ...aiAnalysis };

    if (dto.description !== undefined) nextAnalysis.description = dto.description;
    if (dto.scopeSummary !== undefined) {
      nextAnalysis.summary = dto.scopeSummary;
      nextAnalysis.notes = dto.scopeSummary;
    }
    if (dto.rooms !== undefined) nextAnalysis.rooms = dto.rooms;
    if (dto.features !== undefined) nextAnalysis.features = dto.features;
    if (dto.materials !== undefined) nextAnalysis.materials = dto.materials;
    if (dto.bedrooms !== undefined) nextAnalysis.bedrooms = dto.bedrooms;
    if (dto.bathrooms !== undefined) nextAnalysis.bathrooms = dto.bathrooms;
    if (dto.squareFootage !== undefined) nextAnalysis.squareFootage = dto.squareFootage;
    if (dto.floors !== undefined) nextAnalysis.floors = dto.floors;
    if (dto.estimatedDuration !== undefined) nextAnalysis.estimatedDuration = dto.estimatedDuration;
    if (dto.projectImageUrls !== undefined) {
      nextAnalysis.projectImageUrls = dto.projectImageUrls;
      nextAnalysis.projectImageUrl = dto.projectImageUrls[0] || null;
      nextAnalysis.designPlanImageUrl = dto.projectImageUrls[0] || null;
    }

    return this.prisma.project.update({
      where: { id: projectId },
      data: { aiAnalysis: nextAnalysis },
      include: {
        stages: { orderBy: { order: 'asc' } },
      },
    });
  }

  /**
   * Complete a stage and emit notification
   */
  async completeStage(projectId: string, stageId: string) {
    return this.submitStageForApproval(projectId, stageId);
  }

  async submitStageForApproval(projectId: string, stageId: string) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: {
        project: {
          include: {
            homeowner: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
    });
    if (!stage || stage.projectId !== projectId) {
      throw new NotFoundException('Stage not found');
    }
    if (stage.status === 'pending_homeowner_approval') {
      throw new BadRequestException('This stage is already sent for homeowner approval');
    }
    if (stage.status === 'completed') {
      throw new BadRequestException('This stage is already complete');
    }
    await this.validateStageCompletion(stageId);
    const updated = await this.prisma.stage.update({
      where: { id: stageId },
      data: {
        status: 'pending_homeowner_approval',
        submittedForApprovalAt: new Date(),
      },
    });
    const stageUrl = `${this.getHomeownerAppUrl()}/stage-detail?stageId=${encodeURIComponent(stageId)}&projectId=${encodeURIComponent(projectId)}`;
    const message =
      'The general contractor has marked this stage of your project as complete. Please review the evidence in the app and click Approve.';
    await this.notifyApprovalRecipient({
      userId: stage.project.homeownerId,
      email: stage.project.homeowner?.email,
      fullName: stage.project.homeowner?.fullName,
      type: 'stage_pending_approval',
      title: 'Review stage evidence',
      message,
      data: { projectId, stageId, ctaUrl: stageUrl, ctaLabel: 'Review evidence' },
    });
    const reviewChat = stage.projectContractorId && this.prisma.projectContractor?.findUnique
      ? await this.prisma.projectContractor.findUnique({ where: { id: stage.projectContractorId } })
      : this.prisma.projectContractor?.findFirst
        ? await this.prisma.projectContractor.findFirst({
          where: { projectId, contractorUserId: stage.project.generalContractorId || undefined },
        })
        : null;
    if (reviewChat?.conversationId) {
      void this.reminders?.noteAction({
        conversationId: reviewChat.conversationId,
        recipient: { userId: stage.project.homeownerId },
        item: { type: 'review', id: stageId },
        category: reviewChat.role,
      });
    }
    return updated;
  }

  async approveStage(params: {
    projectId: string;
    stageId: string;
    approverId: string;
    method: 'homeowner_app' | 'admin_on_behalf';
    note?: string | null;
    evidenceUrl?: string | null;
  }) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: params.stageId },
      include: {
        project: {
          include: {
            homeowner: { select: { id: true, email: true, fullName: true } },
            generalContractor: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
    });
    if (!stage || stage.projectId !== params.projectId) {
      throw new NotFoundException('Stage not found');
    }
    if (params.method === 'homeowner_app' && stage.project.homeownerId !== params.approverId) {
      throw new ForbiddenException('Only the homeowner of this project can approve this stage');
    }
    if (stage.status !== 'pending_homeowner_approval') {
      throw new BadRequestException('This stage is not sent for homeowner approval');
    }
    if (params.method === 'admin_on_behalf' && !String(params.note || '').trim()) {
      throw new BadRequestException('A note is required');
    }
    await this.validateStageCompletion(params.stageId);

    const now = new Date();
    const allStages = await this.prisma.stage.findMany({ where: { projectId: params.projectId } });
    const otherCompleted = allStages.filter((item) => item.id !== stage.id && item.status === 'completed').length;
    const isLastStage = allStages.length > 0 && otherCompleted + 1 === allStages.length;
    const previousProgress = Number(stage.project?.progress || 0);
    const wasProjectComplete = previousProgress >= 100 || stage.project?.status === 'completed';

    const [updatedStage] = await this.prisma.$transaction([
      this.prisma.stage.update({
        where: { id: stage.id },
        data: {
          status: 'completed',
          completionDate: now,
          approvedById: params.approverId,
          approvedAt: now,
          approvalMethod: params.method,
          approvalNote: params.note?.trim() || null,
          approvalEvidenceUrl: params.evidenceUrl?.trim() || null,
        },
        include: { project: true },
      }),
      ...(isLastStage
        ? [
            this.prisma.project.update({
              where: { id: params.projectId },
              data: {
                status: 'completed',
                completedAt: now,
                acceptedById: params.approverId,
              },
            }),
          ]
        : []),
    ]);

    await this.syncProjectAfterStageChange({
      projectId: params.projectId,
      stage: { ...stage, ...updatedStage, project: stage.project },
      status: 'completed',
      previousProgress,
      wasProjectComplete,
    });
    if (isLastStage) await this.evaluatePartnerCommission(params.projectId);
    const approvedChat = stage.projectContractorId && this.prisma.projectContractor?.findUnique
      ? await this.prisma.projectContractor.findUnique({ where: { id: stage.projectContractorId } })
      : this.prisma.projectContractor?.findFirst
        ? await this.prisma.projectContractor.findFirst({
          where: { projectId: params.projectId, contractorUserId: stage.project.generalContractorId || undefined },
        })
        : null;
    if (approvedChat?.conversationId) void this.reminders?.cancelItem(approvedChat.conversationId, 'review', params.stageId);

    const homeownerFirst = String(stage.project.homeowner?.fullName || 'The homeowner').trim().split(' ')[0];
    const approvalMessage = `${homeownerFirst} approved ${stage.name}`;
    if (stage.project.generalContractorId) {
      await this.notifyApprovalRecipient({
        userId: stage.project.generalContractorId,
        email: stage.project.generalContractor?.email,
        fullName: stage.project.generalContractor?.fullName,
        recipientRole: 'general_contractor',
        type: 'stage_approved',
        title: 'Stage approved',
        message: approvalMessage,
        data: {
          projectId: params.projectId,
          stageId: stage.id,
          ctaUrl: `${String(this.configService.get<string>('CONTRACTOR_APP_URL') || 'https://gc.buildmyhouse.app').replace(/\/+$/, '')}/contractor/gc-project-detail?id=${encodeURIComponent(params.projectId)}`,
          ctaLabel: 'Open project',
        },
      });
    }
    if (params.method === 'admin_on_behalf') {
      const behalfMessage = `${stage.name} was approved on your behalf.`;
      await this.notifyApprovalRecipient({
        userId: stage.project.homeownerId,
        email: stage.project.homeowner?.email,
        fullName: stage.project.homeowner?.fullName,
        type: 'stage_approved_on_behalf',
        title: 'Stage approved on your behalf',
        message: behalfMessage,
        data: { projectId: params.projectId, stageId: stage.id },
      });
    }
    await this.notifyIfStageJustFunded(params.projectId);
    return updatedStage;
  }

  async recordContractorPayout(params: {
    projectId: string;
    stageId: string;
    actorUserId: string;
    amount: number;
    bankReference: string;
    proofFileUrl: string;
    sentAt: string;
    bankAccountId?: string | null;
    earlyPaymentReason?: string | null;
  }) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: params.stageId },
      include: {
        contractorPayouts: true,
        project: {
          select: {
            id: true,
            generalContractorId: true,
            generalContractor: { select: { fullName: true } },
          },
        },
      },
    });
    if (!stage || stage.projectId !== params.projectId) {
      throw new NotFoundException('Stage not found');
    }
    const projectPayouts = await this.prisma.contractorPayout.findMany({
      where: { projectId: params.projectId, voidedAt: null },
      select: { amount: true, voidedAt: true, bankReference: true },
    });
    const contractor = stage.project.generalContractorId
      ? await this.prisma.contractor.findUnique({
          where: { userId: stage.project.generalContractorId },
          include: { bankAccounts: true },
        })
      : null;
    const checked = this.prepareContractorPayout(stage, projectPayouts, params);
    const gcName = String(contractor?.name || stage.project.generalContractor?.fullName || '').trim();
    if (!gcName) {
      throw new BadRequestException('This job has no general contractor yet.');
    }
    const bankLabel = this.contractorPayoutBankLabel(contractor, params.bankAccountId);
    const created = await this.prisma.$transaction(async (tx: any) => {
      const freshStage = await tx.stage.findUnique({
        where: { id: params.stageId },
        include: { contractorPayouts: true, project: { select: { generalContractorId: true } } },
      });
      if (!freshStage || freshStage.projectId !== params.projectId) {
        throw new NotFoundException('Stage not found');
      }
      const freshPayouts = await tx.contractorPayout.findMany({
        where: { projectId: params.projectId, voidedAt: null },
        select: { amount: true, voidedAt: true, bankReference: true },
      });
      const again = this.prepareContractorPayout(freshStage, freshPayouts, params);
      return tx.contractorPayout.create({
        data: {
          projectId: params.projectId,
          stageId: params.stageId,
          gcUserId: freshStage.project.generalContractorId,
          gcName,
          amount: again.amount,
          method: 'bank_transfer',
          bankReference: again.bankReference,
          proofFileUrl: String(params.proofFileUrl || '').trim(),
          bankAccountId: params.bankAccountId || null,
          bankLabel,
          sentById: params.actorUserId,
          sentAt: new Date(params.sentAt),
          earlyPaymentReason: again.earlyPaymentReason,
        },
      });
    });
    this.wsService.emitProjectUpdate(params.projectId, {
      type: 'status_change',
      data: { event: 'contractor_payout_recorded', stageId: params.stageId },
    });
    return created;
  }

  async voidContractorPayout(params: { projectId: string; payoutId: string; actorUserId: string; reason: string }) {
    const reason = String(params.reason || '').trim();
    if (reason.length < 10) {
      throw new BadRequestException('Write why this record is wrong.');
    }
    const payout = await this.prisma.contractorPayout.findFirst({
      where: { id: params.payoutId, projectId: params.projectId },
    });
    if (!payout) {
      throw new NotFoundException('Payment record not found');
    }
    if (payout.voidedAt) {
      throw new BadRequestException('This record is already voided.');
    }
    return this.prisma.contractorPayout.update({
      where: { id: payout.id },
      data: {
        voidedAt: new Date(),
        voidedById: params.actorUserId,
        voidReason: reason,
      },
    });
  }

  private prepareContractorPayout(stage: any, projectPayouts: any[], params: {
    amount: number;
    bankReference: string;
    proofFileUrl: string;
    sentAt: string;
    earlyPaymentReason?: string | null;
  }) {
    return checkContractorPayout({
      stage,
      existingPayouts: (stage.contractorPayouts || []).filter((row: any) => row.stageId ? row.stageId === stage.id : true),
      referencePayouts: projectPayouts,
      amount: params.amount,
      bankReference: params.bankReference,
      proofFileUrl: params.proofFileUrl,
      sentAt: params.sentAt,
      earlyPaymentReason: params.earlyPaymentReason,
      gcUserId: stage.project?.generalContractorId,
      now: new Date(),
    });
  }

  private contractorPayoutBankLabel(contractor: { bankAccounts?: Array<{ id: string; bankName?: string | null; accountNumber?: string | null }> } | null, bankAccountId?: string | null) {
    if (!bankAccountId) return null;
    const account = (contractor?.bankAccounts || []).find((row) => row.id === bankAccountId);
    if (!account) {
      throw new BadRequestException('That bank account does not belong to this contractor.');
    }
    const last4 = String(account.accountNumber || '').replace(/\D/g, '').slice(-4);
    return `${account.bankName}, account ending ${last4}`;
  }

  private async notifyApprovalRecipient(params: {
    userId: string;
    email?: string | null;
    fullName?: string | null;
    recipientRole?: string;
    type: string;
    title: string;
    message: string;
    data?: Record<string, unknown>;
  }) {
    try {
      await this.prisma.notification.create({
        data: {
          userId: params.userId,
          type: params.type,
          title: params.title,
          message: params.message,
          data: params.data || {},
        },
      });
    } catch (error) {
      this.logger.error(
        `approval notification failed userId=${params.userId} type=${params.type} message=${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
    const email = String(params.email || '').trim();
    if (!email || params.type === 'stage_pending_approval') return;
    try {
      await this.emailService.sendNotificationEmail({
        to: email,
        recipientName: params.fullName || undefined,
        recipientRole: params.recipientRole,
        notificationType: params.type,
        title: params.title,
        message: params.message,
        data: params.data,
      });
    } catch (error) {
      this.logger.error(
        `approval email failed userId=${params.userId} type=${params.type} message=${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private async syncProjectAfterStageChange(params: {
    projectId: string;
    stage: any;
    status: string;
    previousProgress: number;
    wasProjectComplete: boolean;
  }) {
    const { projectId, stage, status } = params;
    const allStages = await this.prisma.stage.findMany({
      where: { projectId },
      orderBy: { order: 'asc' },
    });
    const completedStages = allStages.filter((item) => item.status === 'completed');
    const progress = allStages.length > 0 ? Math.round((completedStages.length / allStages.length) * 100) : 0;
    // project.spent stays the sum of completed stage prices for older screens.
    // Paid to you and Left on this job do not read this field. They use payout lines.
    // Completing a stage does not add a remainder payout line.
    const spent = completedStages.reduce((sum, item) => sum + (item.estimatedCost || 0), 0);
    const inProgressStage = allStages.find((item) => item.status === 'in_progress');
    const currentStage = inProgressStage?.name || (completedStages.length > 0 ? completedStages[completedStages.length - 1].name : null);
    const updatedProject = await this.prisma.project.update({
      where: { id: projectId },
      data: { progress, currentStage, spent },
    });
    if (stage.project?.generalContractorId) {
      try {
        await this.recountContractorProjects(stage.project.generalContractorId);
      } catch (error) {
        this.logger.error(
          `contractor project count failed userId=${stage.project.generalContractorId} message=${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }
    const isProjectNowComplete = allStages.length > 0 && completedStages.length === allStages.length;
    if (isProjectNowComplete && !params.wasProjectComplete && stage.project?.homeownerId) {
      try {
        const contractorProfile = stage.project?.generalContractorId
          ? await this.prisma.contractor.findUnique({
              where: { userId: stage.project.generalContractorId },
              select: { id: true },
            })
          : null;
        const reviewLink = this.buildContractorReviewLink(contractorProfile?.id, projectId);
        await this.wsService.sendNotification(stage.project.homeownerId, {
          type: 'project_completed',
          title: 'Project completed - congratulations!',
          message:
            'Congratulations! Your project has been fully completed. Kindly share a short review about your GC experience.',
          data: {
            projectId,
            contractorId: contractorProfile?.id || null,
            reviewLink: reviewLink || null,
            ctaUrl: reviewLink || null,
            ctaLabel: 'Leave your review',
          },
        });
      } catch (error) {
        this.logger.error(
          `project completed notice failed projectId=${projectId} message=${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }
    this.wsService.emitStageCompletion(projectId, {
      id: stage.id,
      name: stage.name,
      status,
      completionDate: stage.completionDate,
      startDate: stage.startDate,
    });
    this.wsService.emitProjectUpdate(projectId, {
      type: 'progress_update',
      data: {
        progress,
        currentStage,
        projectStatus: updatedProject?.status,
        stageUpdated: { id: stage.id, name: stage.name, status },
      },
    });
    return { progress, currentStage, updatedProject };
  }

  /**
   * Check if a subcontractor has an accepted request for a project
   */
  async hasAcceptedRequestForProject(contractorId: string, projectId: string): Promise<boolean> {
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        contractorId,
        projectId,
        status: 'accepted',
      },
    });
    return !!request;
  }

  /**
   * Check if a subcontractor has an accepted request for a specific stage
   */
  async hasAcceptedRequestForStage(contractorId: string, projectId: string, stageId: string): Promise<boolean> {
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        contractorId,
        projectId,
        stageId,
        status: 'accepted',
      },
    });
    return !!request;
  }

  /**
   * Get project by ID
   */
  async getProject(projectId: string, viewer: 'homeowner' | 'gc' | 'admin' = 'homeowner') {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        generalContractor: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                rating: true,
                reviews: true,
                projects: true,
                verified: true,
                location: true,
              },
            },
          },
        },
        design: {
          select: {
            id: true,
            name: true,
            estimatedCost: true,
            description: true,
            estimatedDuration: true,
            images: { orderBy: { order: 'asc' }, take: 1, select: { url: true, thumbnailUrl: true } },
          },
        },
        projectRequests: {
          // Return all project requests (pending and accepted) so frontend can show proper status
          orderBy: {
            createdAt: 'desc',
          },
          include: {
            contractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
                contractorProfile: {
                  select: {
                    id: true,
                    name: true,
                    specialty: true,
                    rating: true,
                    reviews: true,
                    projects: true,
                    verified: true,
                    location: true,
                  },
                },
              },
            },
          },
        },
        acceptedBy: { select: { id: true, fullName: true } },
        stages: {
          orderBy: { order: 'asc' },
          include: {
            approvedBy: { select: { id: true, fullName: true } },
            teamMembers: true,
            materials: true,
            media: stageMediaQuery,
            documents: true,
            changeRequests: {
              orderBy: { createdAt: 'desc' },
            },
            contractorPayouts: {
              orderBy: { sentAt: 'asc' },
              include: {
                sentBy: { select: { id: true, fullName: true } },
                voidedBy: { select: { id: true, fullName: true } },
              },
            },
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const planRequest = (project.projectRequests || []).find((item: any) => !item.stageId) || null;
    if (project.designId && planRequest) {
      await notifyPlanRequestLate({
        prisma: this.prisma,
        emailService: this.emailService,
        request: planRequest,
        project,
      });
    }

    const presented = await this.presentStageEvidence(project);
    const withMoney = await this.attachMoneySummary(presented);
    const visible = await this.attachStageStart(viewer === 'admin' ? withMoney : this.hideRejectedPayoutLines(withMoney));
    const withProvenance = this.attachMediaProvenance(visible, viewer);
    const safeContacts = viewer === 'homeowner'
      ? await hideStageContactsForHomeowner(this.prisma, withProvenance)
      : withProvenance;
    if (project.designId && planRequest) {
      return {
        ...safeContacts,
        planRequestStep: getPlanRequestStep(planRequest, project, viewer),
      };
    }

    return safeContacts;
  }

  async assertCanWriteStageItem(projectId: string, stageId: string, actor: { userId: string; role: string }, mode: 'add' | 'edit' = 'add') {
    const stage = await loadStageForItem(this.prisma, stageId);
    if (stage.projectId !== projectId) throw new NotFoundException('Stage not found');
    await assertCanManageStageItem(this.prisma, stage, actor);
    if (mode === 'add') assertStageInProgress(stage, actor);
    return stage;
  }

  async assertCanManageItemById(kind: 'material' | 'team' | 'media' | 'document', itemId: string, actor: { userId: string; role: string }) {
    const item = kind === 'material'
      ? await this.prisma.stageMaterial.findUnique({ where: { id: itemId }, select: { stageId: true } })
      : kind === 'team'
        ? await this.prisma.stageTeamMember.findUnique({ where: { id: itemId }, select: { stageId: true } })
        : kind === 'media'
          ? await this.prisma.stageMedia.findUnique({ where: { id: itemId }, select: { stageId: true } })
          : await this.prisma.stageDocument.findUnique({ where: { id: itemId }, select: { stageId: true } });
    if (!item) throw new NotFoundException('Item not found');
    const stage = await loadStageForItem(this.prisma, item.stageId);
    await assertCanManageStageItem(this.prisma, stage, actor);
    return stage;
  }

  private attachMediaProvenance(project: any, viewer: MediaViewer) {
    if (!project?.stages) return project;
    return {
      ...project,
      stages: project.stages.map((stage: any) => ({
        ...stage,
        media: Array.isArray(stage.media)
          ? stage.media.map((row: any) => this.shapeStageMedia(row, viewer, project.id))
          : stage.media,
      })),
    };
  }

  private shapeStageMedia(row: any, viewer: MediaViewer, projectId?: string) {
    const provenance = provenanceLabels({ ...row, projectId: row?.projectId || projectId }, viewer);
    if (viewer === 'admin') {
      const duplicate = row?.duplicateOf;
      return {
        ...row,
        provenance,
        duplicateOf: duplicate
          ? {
              id: duplicate.id,
              stageId: duplicate.stageId,
              stageName: duplicate.stage?.name || duplicate.stageName || '',
              projectId: duplicate.stage?.projectId || duplicate.projectId || '',
              projectName: duplicate.stage?.project?.name || duplicate.projectName || '',
            }
          : null,
      };
    }
    const safe = { ...(row || {}), provenance };
    delete safe.captureLat;
    delete safe.captureLng;
    delete safe.accuracyMeters;
    delete safe.sha256;
    delete safe.originalSha256;
    delete safe.duplicateOfMediaId;
    delete safe.duplicateOf;
    delete safe.uploadedBy;
    delete safe.uploadedByUserId;
    return safe;
  }

  private hideRejectedPayoutLines(project: any) {
    if (!project?.stages) return project;
    return {
      ...project,
      stages: project.stages.map((stage: any) => ({
        ...stage,
        materials: Array.isArray(stage.materials)
          ? stage.materials.filter((row: any) => row?.status !== 'rejected')
          : stage.materials,
        teamMembers: Array.isArray(stage.teamMembers)
          ? stage.teamMembers.filter((row: any) => row?.payStatus !== 'rejected')
          : stage.teamMembers,
        contractorPayouts: Array.isArray(stage.contractorPayouts)
          ? stage.contractorPayouts
              .filter((row: any) => !row?.voidedAt)
              .map((row: any) => ({
                id: row.id,
                amount: row.amount,
                gcName: row.gcName,
                sentAt: row.sentAt,
                bankReference: row.bankReference,
              }))
          : stage.contractorPayouts,
      })),
    };
  }

  private async attachMoneySummary(project: any) {
    if (!project?.id) return project;
    return {
      ...project,
      moneySummary: await this.getProjectMoneySummary(project.id),
    };
  }

  async getProjectMoneySummary(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        budget: true,
        stages: {
          select: {
            materials: { select: { payeeKind: true, status: true, totalPrice: true, quantity: true, unitPrice: true } },
            teamMembers: {
              select: {
                payStatus: true,
                paidBy: true,
                paidAmount: true,
                dailyRate: true,
                startDate: true,
                endDate: true,
              },
            },
            contractorPayouts: { select: { amount: true, voidedAt: true } },
          },
        },
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    const payments = await this.prisma.payment.findMany({
      where: { projectId, status: { in: ['completed', 'refunded'] } },
      select: { id: true, amount: true, status: true, method: true, createdAt: true },
    });
    return summarizeJobMoney({
      budget: project.budget,
      stages: project.stages || [],
      payments,
    });
  }

  private matchEvidencePhase(phases: any[], stage: any, index: number) {
    const name = String(stage?.name || '').trim().toLowerCase();
    const byName = phases.find((phase) => String(phase?.name || '').trim().toLowerCase() === name);
    if (byName) return byName;
    const order = Number(stage?.order);
    if (Number.isFinite(order) && order > 0 && phases[order - 1]) return phases[order - 1];
    return phases[index] || null;
  }

  private async presentStageEvidence(project: any) {
    const analysis = await this.ensureStageEvidence(project);
    const phases = Array.isArray(analysis?.phases) ? analysis.phases : [];
    const stages = (project.stages || []).map((stage: any, index: number) => {
      const review = reviewForStage(stage, this.matchEvidencePhase(phases, stage, index));
      return { ...stage, doneWhen: review.objective, evidenceToReview: review.checks };
    });
    return { ...project, aiAnalysis: analysis || project.aiAnalysis, stages };
  }

  private async ensureStageEvidence(project: any): Promise<any> {
    const analysis = project?.aiAnalysis && typeof project.aiAnalysis === 'object' ? { ...project.aiAnalysis } : {};
    const phases = Array.isArray(analysis.phases) ? analysis.phases.map((phase: any) => ({ ...phase })) : [];
    const subjects = phases.length > 0
      ? phases
      : (project.stages || []).map((stage: any) => ({
          name: stage.name,
          doneWhen: '',
          description: '',
          estimatedCost: stage.estimatedCost,
          estimatedDuration: stage.estimatedDuration,
        }));
    if (subjects.length === 0 || subjects.every((phase: any) => storedEvidence(phase).length >= 2)) {
      return { ...analysis, phases: phases.length > 0 ? phases : analysis.phases };
    }
    const attemptedAt = analysis.evidenceReviewAttemptedAt ? new Date(analysis.evidenceReviewAttemptedAt).getTime() : 0;
    const recentMiss = Number.isFinite(attemptedAt) && attemptedAt > 0 && Date.now() - attemptedAt < 60 * 60 * 1000;
    if (recentMiss || !this.openai?.isConfigured()) {
      return { ...analysis, phases: subjects };
    }
    const inflight = this.evidenceInflight.get(project.id);
    if (inflight) return inflight;
    const job = this.writeStageEvidence(project, analysis, subjects).finally(() => {
      this.evidenceInflight.delete(project.id);
    });
    this.evidenceInflight.set(project.id, job);
    return job;
  }

  private async writeStageEvidence(project: any, analysis: any, subjects: any[]): Promise<any> {
    let quoteText = '';
    const quoteUrl = String(analysis.quoteFileUrl || '').trim();
    if (quoteUrl && /^https?:\/\//i.test(quoteUrl)) {
      try {
        const response = await fetch(quoteUrl, { signal: AbortSignal.timeout(8000) });
        const type = response.headers.get('content-type') || '';
        if (response.ok && (type.includes('pdf') || quoteUrl.toLowerCase().includes('.pdf'))) {
          quoteText = await this.openai!.extractTextFromPdf(Buffer.from(await response.arrayBuffer()));
        }
      } catch (error) {
        this.logger.warn(`Could not read the quote for stage evidence: ${error instanceof Error ? error.message : error}`);
      }
    }
    if (!quoteText) {
      quoteText = subjects
        .map((phase) => `${phase.name || ''}: ${phase.doneWhen || phase.description || ''}`.trim())
        .filter((line) => line.length > 2)
        .join('\n');
    }
    const described = quoteText.length > 20
      ? await this.openai!.describeStageEvidence({
          projectName: project?.name || '',
          quoteText,
          stages: subjects.map((phase) => ({
            name: String(phase?.name || ''),
            doneWhen: String(phase?.doneWhen || phase?.description || ''),
          })),
        })
      : null;
    const nextPhases = described
      ? subjects.map((phase) => {
          const applied = applyDescribedEvidence(
            [{
              name: String(phase?.name || ''),
              doneWhen: String(phase?.doneWhen || phase?.description || ''),
              evidence: storedEvidence(phase),
            }],
            described,
          )[0];
          return {
            ...phase,
            doneWhen: applied?.doneWhen || phase?.doneWhen || '',
            description: phase?.description || applied?.doneWhen || '',
            evidenceToReview: applied?.evidence || [],
          };
        })
      : subjects;
    const saved = {
      ...analysis,
      phases: nextPhases,
      evidenceReviewAttemptedAt: new Date().toISOString(),
    };
    try {
      await this.prisma.project.update({
        where: { id: project.id },
        data: { aiAnalysis: saved },
      });
    } catch (error) {
      this.logger.warn(`Could not save stage evidence: ${error instanceof Error ? error.message : error}`);
    }
    return saved;
  }

  /**
   * Get all projects for a user
   */
  async getUserProjects(userId: string, status?: string) {
    const whereClause: any = {
      archivedAt: null,
      OR: [
        { homeownerId: userId },
        { generalContractorId: userId },
        { projectContractors: { some: { contractorUserId: userId } } },
      ],
    };

    // Add status filter if provided.
    if (status) {
      whereClause.status = status;
    }

    const projects = await this.prisma.project.findMany({
      where: whereClause,
      include: {
        projectRequests: {
          where: { status: { in: ['accepted', 'pending', 'rejected'] } },
          orderBy: { updatedAt: 'desc' },
          take: 50,
          select: {
            id: true,
            status: true,
            contractorId: true,
            stageId: true,
            contractor: {
              select: {
                fullName: true,
              },
            },
            updatedAt: true,
            gcNotes: true,
            estimatedBudget: true,
            monitoringFeeAmount: true,
            coordinationFeeAmount: true,
            contingencyFeeAmount: true,
            totalQuoteAmount: true,
            quoteGeneratedAt: true,
          },
        },
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        generalContractor: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        stages: {
          orderBy: { order: 'asc' },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            amount: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return this.attachMoneySummaries(projects);
  }

  private async attachMoneySummaries(projects: any[]) {
    if (!projects.length) return projects;
    const ids = projects.map((project) => project.id);
    const stages = await this.prisma.stage.findMany({
      where: { projectId: { in: ids } },
      select: {
        projectId: true,
        materials: { select: { payeeKind: true, status: true, totalPrice: true, quantity: true, unitPrice: true } },
        teamMembers: {
          select: {
            payStatus: true,
            paidBy: true,
            paidAmount: true,
            dailyRate: true,
            startDate: true,
            endDate: true,
          },
        },
        contractorPayouts: { select: { amount: true, voidedAt: true } },
      },
    });
    const payments = await this.prisma.payment.findMany({
      where: { projectId: { in: ids }, status: { in: ['completed', 'refunded'] } },
      select: { id: true, projectId: true, amount: true, status: true, method: true, createdAt: true },
    });
    const stagesByProject = new Map<string, any[]>();
    for (const stage of stages) {
      const list = stagesByProject.get(stage.projectId) || [];
      list.push(stage);
      stagesByProject.set(stage.projectId, list);
    }
    const paymentsByProject = new Map<string, any[]>();
    for (const payment of payments) {
      const list = paymentsByProject.get(payment.projectId) || [];
      list.push(payment);
      paymentsByProject.set(payment.projectId, list);
    }
    return projects.map((project) => ({
      ...project,
      moneySummary: summarizeJobMoney({
        budget: project.budget,
        stages: stagesByProject.get(project.id) || [],
        payments: paymentsByProject.get(project.id) || [],
      }),
    }));
  }

  /**
   * Create a project from a design and send request to GC
   */
  async createProjectFromDesign(
    homeownerId: string,
    designId: string,
    address: string,
    street?: string,
    city?: string,
    state?: string,
    zipCode?: string,
    country?: string,
    latitude?: number,
    longitude?: number,
    planImageUrl?: string,
    planImageUrls?: string[],
    planPdfUrl?: string,
    planFileName?: string,
    projectDescription?: string,
    successCriteria?: string,
    referralCode?: string,
    referralSource?: string,
    anonymousId?: string,
  ) {
    // Get design with creator info
    const design = await this.prisma.design.findUnique({
      where: { id: designId, isActive: true },
      include: {
        createdBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
            contractorProfile: { select: { verified: true, name: true } },
          },
        },
        images: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          take: 1,
        },
      },
    });

    if (!design) {
      throw new NotFoundException('Design not found');
    }

    const homeownerImageUrls = Array.from(
      new Set(
        [planImageUrl, ...(Array.isArray(planImageUrls) ? planImageUrls : [])]
          .map((url) => String(url || '').trim())
          .filter(Boolean),
      ),
    ).slice(0, 5);
    const firstHomeownerImageUrl = String(planImageUrl || homeownerImageUrls[0] || '').trim() || null;
    const designCoverImageUrl = String(design.images?.[0]?.url || '').trim() || null;
    const normalizedPdfUrl = String(planPdfUrl || '').trim() || null;
    const normalizedPdfName = String(planFileName || '').trim() || null;

    let parsedDesignPhases: any[] = [];
    if (Array.isArray(design.constructionPhases)) {
      parsedDesignPhases = design.constructionPhases;
    } else if (design.constructionPhases && typeof design.constructionPhases === 'object') {
      const candidate = (design.constructionPhases as any).construction_phases;
      if (Array.isArray(candidate)) {
        parsedDesignPhases = candidate;
      }
    }

    // Create project from design
    const project = await this.prisma.project.create({
      data: {
        name: design.name,
        address,
        street: street || null,
        city: city || null,
        state: state || null,
        zipCode: zipCode || null,
        country: country || null,
        latitude: latitude || null,
        longitude: longitude || null,
        budget: design.estimatedCost,
        projectType: design.planType || 'homebuilding',
        homeownerId,
        designId: design.id,
        status: 'draft',
        progress: 0,
        spent: 0,
        needsExtraMonitoring: design.createdBy?.contractorProfile?.verified !== true,
        monitoringReason: design.createdBy?.contractorProfile?.verified !== true ? 'unverified_gc' : null,
        ...(await this.referralCreateFields(homeownerId, referralCode, referralSource, anonymousId)),
        planPdfUrl: normalizedPdfUrl,
        planFileName: normalizedPdfName,
        aiAnalysis: {
          bedrooms: design.bedrooms,
          bathrooms: design.bathrooms,
          squareFootage: design.squareFootage,
          floors: design.floors ?? (design.bedrooms ? Math.ceil(design.bedrooms / 4) : null),
          projectType: design.planType || 'homebuilding',
          estimatedBudget: design.estimatedCost,
          estimatedDuration: design.estimatedDuration || '12-18 months',
          phases: parsedDesignPhases,
          rooms: design.rooms || [],
          materials: design.materials || [],
          features: design.features || [],
          projectTypeTag: design.projectTypeTag || null,
          projectTypeFilter: design.projectTypeFilter || null,
          homeownerProjectDescription: String(projectDescription || '').trim() || null,
          successCriteria: String(successCriteria || '').trim() || null,
          projectImageUrl: firstHomeownerImageUrl,
          projectImageUrls: homeownerImageUrls,
          designPlanImageUrl: designCoverImageUrl,
          aiStatus: 'processed',
        },
      },
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
      },
    });

    // Create project request for the GC who created the design
    const projectRequest = await this.prisma.projectRequest.create({
      data: {
        projectId: project.id,
        contractorId: design.createdById,
        status: 'pending',
      },
      include: {
        contractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                rating: true,
                reviews: true,
                projects: true,
                verified: true,
                location: true,
              },
            },
          },
        },
      },
    });

    // Fetch project with all relations including the newly created request
    const projectWithRequests = await this.prisma.project.findUnique({
      where: { id: project.id },
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        projectRequests: {
          orderBy: {
            createdAt: 'desc',
          },
          include: {
            contractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
                contractorProfile: {
                  select: {
                    id: true,
                    name: true,
                    specialty: true,
                    rating: true,
                    reviews: true,
                    projects: true,
                    verified: true,
                    location: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(project.id, {
      type: 'status_change',
      data: { ...project, event: 'project_created_from_design' },
    });

    await this.notifyProjectRequest({
      project,
      contractor: projectRequest.contractor,
      planTitle: design.name,
      extraMonitoring: project.needsExtraMonitoring === true,
    });

    return projectWithRequests || project;
  }

  private async notifyProjectRequest(params: {
    project: { id: string; name: string; address?: string | null; createdAt?: Date; homeowner?: { fullName?: string | null; email?: string | null } | null };
    contractor: { fullName?: string | null; email?: string | null; contractorProfile?: { name?: string | null; verified?: boolean | null } | null } | null;
    planTitle: string;
    extraMonitoring: boolean;
  }) {
    const contractorEmail = String(params.contractor?.email || '').trim();
    const contractorName = String(params.contractor?.contractorProfile?.name || params.contractor?.fullName || 'there').trim();
    const homeownerName = String(params.project.homeowner?.fullName || 'A homeowner').trim();
    const homeownerFirstName = homeownerName.split(' ')[0] || 'A homeowner';
    try {
      if (contractorEmail) {
        await this.emailService.sendProjectRequestEmail({
          to: contractorEmail,
          contractorName,
          homeownerFirstName,
          planTitle: params.planTitle,
          location: params.project.address || 'Nigeria',
          projectId: params.project.id,
          extraMonitoring: params.extraMonitoring,
        });
      }
    } catch (error) {
      this.logger.error(
        `project request email failed projectId=${params.project.id} message=${error instanceof Error ? error.message : 'unknown'}`,
      );
    }

    if (!params.extraMonitoring) return;
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'admin' },
        select: { id: true, email: true },
      });
      const createdAt = params.project.createdAt
        ? new Date(params.project.createdAt).toISOString()
        : new Date().toISOString();
      for (const admin of admins) {
        const email = String(admin.email || '').trim();
        if (!email) continue;
        await this.emailService.sendExtraMonitoringAdminEmail({
          to: email,
          projectName: params.project.name,
          projectId: params.project.id,
          homeownerName,
          homeownerEmail: params.project.homeowner?.email || '',
          gcName: contractorName,
          gcEmail: contractorEmail,
          planTitle: params.planTitle,
          createdAt,
        });
      }
      if (admins.length) {
        await this.prisma.notification.createMany({
          data: admins.map((admin) => ({
            userId: admin.id,
            type: 'extra_monitoring_project',
            title: 'Extra monitoring: new project with an unverified contractor',
            message: `${params.project.name} was created with ${contractorName}.`,
            data: { projectId: params.project.id },
          })),
        });
      }
    } catch (error) {
      this.logger.error(
        `extra monitoring notice failed projectId=${params.project.id} message=${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  /**
   * Create a new project
   */
  async createProject(homeownerId: string, createProjectDto: CreateProjectDto) {
    const project = await this.prisma.project.create({
      data: {
        name: createProjectDto.name,
        address: createProjectDto.address,
        street: createProjectDto.street,
        city: createProjectDto.city,
        state: createProjectDto.state,
        zipCode: createProjectDto.zipCode,
        country: createProjectDto.country,
        latitude: createProjectDto.latitude,
        longitude: createProjectDto.longitude,
        budget: createProjectDto.budget,
        homeownerId,
        generalContractorId: createProjectDto.generalContractorId,
        startDate: createProjectDto.startDate ? new Date(createProjectDto.startDate) : null,
        dueDate: createProjectDto.dueDate ? new Date(createProjectDto.dueDate) : null,
        status: 'draft',
        progress: 0,
        spent: 0,
        ...(await this.referralCreateFields(
          homeownerId,
          createProjectDto.referralCode,
          createProjectDto.referralSource,
          createProjectDto.anonymousId,
        )),
      },
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        generalContractor: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        stages: true,
      },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(project.id, {
      type: 'status_change',
      data: { ...project, event: 'project_created' },
    });

    return project;
  }

  /**
   * Create stages from project phases (from aiAnalysis or design)
   */
  private async createStagesFromPhases(projectId: string, phases: any[]): Promise<void> {
    return this.createStagesFromPhasesWithClient(this.prisma, projectId, phases);
  }

  /**
   * Update a project
   */
  async updateProject(
    projectId: string,
    userId: string,
    updateProjectDto: UpdateProjectDto,
    userRole?: string,
  ) {
    // Check if project exists and user has access
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stages: true,
      },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    // Check authorization: admin, homeowner, or contractor can update
    if (
      userRole !== 'admin' &&
      project.homeownerId !== userId &&
      project.generalContractorId !== userId
    ) {
      throw new ForbiddenException('You do not have permission to update this project');
    }

    // If status is changing to 'active', create stages from phases if they don't exist
    const isActivating = updateProjectDto.status === 'active' && project.status !== 'active';
    if (isActivating && project.stages.length === 0) {
      // Get phases from aiAnalysis
      const aiAnalysis = project.aiAnalysis as any;
      if (aiAnalysis && aiAnalysis.phases && Array.isArray(aiAnalysis.phases)) {
        await this.createStagesFromPhases(projectId, aiAnalysis.phases);
      }
    }

    const updatedProject = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(updateProjectDto.name && { name: updateProjectDto.name }),
        ...(updateProjectDto.address && { address: updateProjectDto.address }),
        ...(updateProjectDto.street && { street: updateProjectDto.street }),
        ...(updateProjectDto.city && { city: updateProjectDto.city }),
        ...(updateProjectDto.state && { state: updateProjectDto.state }),
        ...(updateProjectDto.zipCode && { zipCode: updateProjectDto.zipCode }),
        ...(updateProjectDto.country && { country: updateProjectDto.country }),
        ...(updateProjectDto.latitude !== undefined && { latitude: updateProjectDto.latitude }),
        ...(updateProjectDto.longitude !== undefined && { longitude: updateProjectDto.longitude }),
        ...(updateProjectDto.budget !== undefined && { budget: updateProjectDto.budget }),
        ...(updateProjectDto.spent !== undefined && { spent: updateProjectDto.spent }),
        ...(updateProjectDto.progress !== undefined && { progress: updateProjectDto.progress }),
        ...(updateProjectDto.currentStage && { currentStage: updateProjectDto.currentStage }),
        ...(updateProjectDto.status && { status: updateProjectDto.status }),
        ...(updateProjectDto.startDate && { startDate: new Date(updateProjectDto.startDate) }),
        ...(updateProjectDto.dueDate && { dueDate: new Date(updateProjectDto.dueDate) }),
        ...(updateProjectDto.generalContractorId && { generalContractorId: updateProjectDto.generalContractorId }),
        ...adminReferrerUpdate(userRole, updateProjectDto.referrerId),
      },
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        generalContractor: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        stages: {
          orderBy: { order: 'asc' },
        },
      },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(projectId, {
      type: 'status_change',
      data: { ...updatedProject, event: 'project_updated' },
    });

    return updatedProject;
  }

  /**
   * Delete a project
   * - homeowner: can delete their own project
   * - general_contractor: can delete their own UNPAID projects (draft/pending_payment only, no completed payments)
   * - admin: can delete any project
   */
  async deleteProject(projectId: string, userId: string, userRole?: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        payments: true,
        stages: true,
        projectRequests: true,
        orders: true,
      },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    // Admin can delete anything
    if (userRole === 'admin') {
      // allowed
    } else if (userRole === 'general_contractor') {
      // GC can only delete projects assigned to them AND not yet paid/activated
      if (project.generalContractorId !== userId) {
        throw new ForbiddenException('You can only delete projects assigned to you');
      }
      if (project.status !== 'draft' && project.status !== 'pending_payment') {
        throw new ForbiddenException('Only unpaid projects can be deleted');
      }
      const hasCompletedPayment = (project.payments || []).some((p) => p.status === 'completed');
      if (hasCompletedPayment) {
        throw new ForbiddenException('This project already has a completed payment and cannot be deleted');
      }
    } else {
      // homeowner (default path)
      if (project.homeownerId !== userId) {
        throw new ForbiddenException('Only the project owner can delete this project');
      }
    }

    // Preserve financial records: Payments and Orders use onDelete: SetNull,
    // so we do NOT delete them - the DB will set projectId to null when project is deleted.

    // Delete stages (these have ON DELETE CASCADE, but being explicit for safety)
    try {
      await this.prisma.stage.deleteMany({
        where: { projectId },
      });
    } catch (error) {
      console.error(`[ProjectsService] Error deleting stages for project ${projectId}:`, error);
      // Continue - stages might not exist
    }

    // Delete project requests (these have ON DELETE CASCADE, but being explicit)
    try {
      await this.prisma.projectRequest.deleteMany({
        where: { projectId },
      });
    } catch (error) {
      console.error(`[ProjectsService] Error deleting project requests for project ${projectId}:`, error);
      // Continue - project requests might not exist
    }

    // Now delete the project (Payments and Orders will have projectId set to null via onDelete: SetNull)
    await this.prisma.project.delete({
      where: { id: projectId },
    });

    // Emit real-time update
    this.wsService.emitProjectUpdate(projectId, {
      type: 'status_change',
      data: { id: projectId, event: 'project_deleted' },
    });

    return { message: 'Project deleted successfully' };
  }

  /**
   * Get all projects (for admin or public listing)
   */
  async getAllProjects(status?: string, includeArchived = false, needsExtraMonitoring = false, waitingForApproval = false) {
    const whereClause: any = {};
    if (needsExtraMonitoring) {
      whereClause.needsExtraMonitoring = true;
    }
    if (waitingForApproval) {
      whereClause.stages = { some: { status: 'pending_homeowner_approval' } };
    }

    if (status === 'archived') {
      whereClause.archivedAt = { not: null };
    } else {
      if (!includeArchived) {
        whereClause.archivedAt = null;
      }
      if (status) {
        whereClause.status = status;
      }
    }

    const projects = await this.prisma.project.findMany({
      where: whereClause,
      include: {
        homeowner: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
        generalContractor: {
          select: {
            id: true,
            email: true,
            fullName: true,
            contractorProfile: { select: { verified: true, name: true } },
          },
        },
        projectRequests: {
          where: { stageId: null },
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            contractor: {
              select: {
                fullName: true,
                email: true,
                contractorProfile: { select: { verified: true, name: true } },
              },
            },
          },
        },
        stages: {
          orderBy: { order: 'asc' },
          include: {
            media: {
              select: { id: true, createdAt: true, duplicateOfMediaId: true, distanceFromSiteMeters: true, source: true },
            },
          },
        },
        payments: { select: { id: true, amount: true, status: true, method: true, createdAt: true } },
        disputes: {
          where: { status: { in: ['open', 'in_review'] } },
          select: { id: true, status: true, createdAt: true, stageId: true, reasons: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const now = new Date();
    return projects.map((project: any) => {
      const planRequest = project.projectRequests?.[0];
      const rest = { ...project };
      delete rest.payments;
      delete rest.disputes;
      const stages = Array.isArray(project.stages)
        ? project.stages.map((stage: any) => {
            const stageRest = { ...stage };
            delete stageRest.media;
            return stageRest;
          })
        : project.stages;
      return {
        ...rest,
        stages,
        attention: {
          reasons: attentionReasons(project, now),
          dormant: isDormant(project, now),
          hasConfirmedMoney: hasConfirmedMoney(project),
          lastActivityAt: lastActivityAt(project).toISOString(),
        },
        paymentRef: paymentReference(project.id),
        planRequestStep: project.designId && planRequest
          ? getPlanRequestStep(planRequest, project, 'admin')
          : null,
      };
    });
  }

  // ==================== Stage Documentation Methods ====================

  /**
   * Add team member to a stage
   */
  async addStageTeamMember(stageId: string, dto: CreateStageTeamMemberDto, actorRole?: string, actor?: { userId: string; role: string }) {
    const stage = await loadStageForItem(this.prisma, stageId);
    if (actor) {
      await assertCanManageStageItem(this.prisma, stage, actor);
      assertStageInProgress(stage, actor);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }

    const { payoutOverrideNote, ...fields } = dto;
    const pay = teamPayWrite(dto, undefined, 'create');
    if (pay.payStatus === 'paid' && pay.paidBy === 'bmh') {
      await this.assertAddedPayout(
        stage.projectId,
        teamLineAmount({ ...fields, ...pay }),
        actorRole === 'admin' ? payoutOverrideNote : undefined,
      );
    }
    const created = await this.prisma.stageTeamMember.create({
      data: {
        stageId,
        ...fields,
        ...pay,
      },
    });

    await postStageCard(this.prisma, this.wsService, {
      stage,
      actorId: actor?.userId || stage.project?.generalContractorId || created.id,
      kind: 'team',
      itemId: created.id,
      title: `Team member added: ${created.name}`,
    });

    return created;
  }

  /**
   * Get team members for a stage
   */
  async getStageTeamMembers(stageId: string, includeRejected = false, viewerRole?: string) {
    const rows = await this.prisma.stageTeamMember.findMany({
      where: includeRejected ? { stageId } : { stageId, payStatus: { not: 'rejected' } },
      orderBy: { createdAt: 'desc' },
    });
    if (viewerRole !== 'homeowner') return rows;
    const stage = await loadStageForItem(this.prisma, stageId);
    if (await scopeFundedForStage(this.prisma, stage)) return rows;
    return rows.map(stripTeamContacts);
  }

  /**
   * Update team member
   */
  async updateStageTeamMember(teamMemberId: string, dto: UpdateStageTeamMemberDto, actorRole?: string, actor?: { userId: string; role: string }) {
    const existing = await this.prisma.stageTeamMember.findUnique({
      where: { id: teamMemberId },
      include: { stage: { select: { projectId: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Team member not found');
    }
    if (actor) await this.assertCanManageItemById('team', teamMemberId, actor);
    if (actor && dto.notes) {
      const stage = await loadStageForItem(this.prisma, existing.stageId);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }
    const { payoutOverrideNote, ...fields } = dto;
    const pay = teamPayWrite(dto, existing, 'update');
    const next = { ...existing, ...fields, ...pay };
    const previous = String(existing.payStatus) === 'paid' && String(existing.paidBy) === 'bmh' ? teamLineAmount(existing) : 0;
    const upcoming = String(next.payStatus) === 'paid' && String(next.paidBy) === 'bmh' ? teamLineAmount(next) : 0;
    await this.assertAddedPayout(existing.stage.projectId, upcoming - previous, actorRole === 'admin' ? payoutOverrideNote : undefined);
    return this.prisma.stageTeamMember.update({
      where: { id: teamMemberId },
      data: {
        ...fields,
        ...pay,
      },
    });
  }

  /**
   * Delete team member
   */
  async deleteStageTeamMember(teamMemberId: string, actor?: { userId: string; role: string }) {
    if (actor) await this.assertCanManageItemById('team', teamMemberId, actor);
    return this.prisma.stageTeamMember.delete({
      where: { id: teamMemberId },
    });
  }

  /**
   * Add material to a stage
   */
  async addStageMaterial(stageId: string, dto: CreateStageMaterialDto, actorRole?: string, actor?: { userId: string; role: string }) {
    const stage = await loadStageForItem(this.prisma, stageId);
    if (actor) {
      await assertCanManageStageItem(this.prisma, stage, actor);
      assertStageInProgress(stage, actor);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }

    const { payoutOverrideNote, ...fields } = dto;
    const totalPrice = dto.quantity * dto.unitPrice;
    const pay = materialPayWrite(dto, undefined, 'create');
    if (pay.status === 'paid') {
      await this.assertAddedPayout(
        stage.projectId,
        materialLineAmount({ ...fields, totalPrice, ...pay }),
        actorRole === 'admin' ? payoutOverrideNote : undefined,
      );
    }

    const created = await this.prisma.stageMaterial.create({
      data: {
        stageId,
        ...fields,
        totalPrice,
        ...pay,
      },
    });

    await postStageCard(this.prisma, this.wsService, {
      stage,
      actorId: actor?.userId || stage.project?.generalContractorId || created.id,
      kind: 'material',
      itemId: created.id,
      title: `Material added: ${created.name}`,
    });

    return created;
  }

  /**
   * Get materials for a stage
   */
  async getStageMaterials(stageId: string, includeRejected = false, viewerRole?: string) {
    const rows = await this.prisma.stageMaterial.findMany({
      where: includeRejected ? { stageId } : { stageId, status: { not: 'rejected' } },
      orderBy: { createdAt: 'desc' },
    });
    if (viewerRole !== 'homeowner') return rows;
    const stage = await loadStageForItem(this.prisma, stageId);
    if (await scopeFundedForStage(this.prisma, stage)) return rows;
    return rows.map(stripMaterialContacts);
  }

  /**
   * Update material
   */
  async updateStageMaterial(materialId: string, dto: UpdateStageMaterialDto, actorRole?: string, actor?: { userId: string; role: string }) {
    const existing = await this.prisma.stageMaterial.findUnique({
      where: { id: materialId },
      include: { stage: { select: { projectId: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Material not found');
    }
    if (actor) await this.assertCanManageItemById('material', materialId, actor);
    if (actor && dto.notes) {
      const stage = await loadStageForItem(this.prisma, existing.stageId);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }

    const { payoutOverrideNote, ...fields } = dto;
    const updateData: any = { ...fields };
    if (dto.quantity !== undefined || dto.unitPrice !== undefined) {
      const quantity = dto.quantity ?? existing.quantity;
      const unitPrice = dto.unitPrice ?? existing.unitPrice;
      updateData.totalPrice = quantity * unitPrice;
    }
    Object.assign(updateData, materialPayWrite(dto, existing, 'update'));
    const previous = String(existing.status) === 'paid' ? materialLineAmount(existing) : 0;
    const upcoming = String(updateData.status ?? existing.status) === 'paid'
      ? materialLineAmount({ ...existing, ...updateData })
      : 0;
    await this.assertAddedPayout(existing.stage.projectId, upcoming - previous, actorRole === 'admin' ? payoutOverrideNote : undefined);

    return this.prisma.stageMaterial.update({
      where: { id: materialId },
      data: updateData,
    });
  }

  /**
   * Delete material
   */
  async deleteStageMaterial(materialId: string, actor?: { userId: string; role: string }) {
    if (actor) await this.assertCanManageItemById('material', materialId, actor);
    return this.prisma.stageMaterial.delete({
      where: { id: materialId },
    });
  }

  /**
   * Add media (photo/video) to a stage
   */
  async addStageMedia(
    stageId: string,
    dto: CreateStageMediaDto,
    actor: { userId: string; role: string },
    projectId: string,
  ) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: {
        project: { select: { id: true, name: true, homeownerId: true, latitude: true, longitude: true } },
      },
    });

    if (!stage || stage.projectId !== projectId) {
      throw new NotFoundException('Stage not found');
    }
    const managed = await loadStageForItem(this.prisma, stageId);
    await assertCanManageStageItem(this.prisma, managed, actor);
    assertStageInProgress(managed, actor);
    await assertNotesAllowed(this.prisma, managed, dto.caption);

    const source = resolveSource({ role: actor.role, captureMethod: dto.captureMethod });
    const capturedAt = normalizeCapturedAt(dto.capturedAt, new Date());
    let location = normalizeCaptureLocation({
      lat: dto.captureLat,
      lng: dto.captureLng,
      accuracyMeters: dto.accuracyMeters,
    });
    let distanceFromSiteMeters = distanceFromSite(location, stage.project);
    if (source === 'gallery') {
      location = { lat: null, lng: null, accuracyMeters: null };
      distanceFromSiteMeters = null;
    }

    const secret = this.configService.get<string>('JWT_SECRET') || '';
    const sha256Input = typeof dto.sha256 === 'string' ? dto.sha256.trim().toLowerCase() : '';
    const originalInput = typeof dto.originalSha256 === 'string' ? dto.originalSha256.trim().toLowerCase() : '';
    const originalForToken = isSha256Hex(originalInput) ? originalInput : '';
    const fingerprintOk = isSha256Hex(sha256Input) && verifyFingerprint(
      secret,
      { userId: actor.userId, url: dto.url, sha256: sha256Input, originalSha256: originalForToken },
      dto.fingerprintToken,
    );
    const sha256 = fingerprintOk ? sha256Input : null;
    const originalSha256 = fingerprintOk ? (originalForToken || null) : null;
    if (!fingerprintOk) {
      this.logger.warn(`Stage media fingerprint was not accepted for ${dto.url}`);
    }

    const duplicateOfMediaId = await findDuplicateMedia(this.prisma, { sha256, originalSha256 });
    let duplicateOf = null;
    if (duplicateOfMediaId && typeof this.prisma.stageMedia.findUnique === 'function') {
      duplicateOf = await this.prisma.stageMedia.findUnique({
        where: { id: duplicateOfMediaId },
        select: stageMediaQuery.include.duplicateOf.select,
      });
    }

    const created = await this.prisma.stageMedia.create({
      data: {
        stageId,
        type: dto.type,
        url: dto.url,
        thumbnailUrl: dto.thumbnailUrl,
        caption: dto.caption,
        order: dto.order ?? 0,
        uploadedByUserId: actor.userId,
        source,
        capturedAt,
        captureLat: location.lat,
        captureLng: location.lng,
        accuracyMeters: location.accuracyMeters,
        distanceFromSiteMeters,
        sha256,
        originalSha256,
        duplicateOfMediaId,
      },
    });

    await postStageCard(this.prisma, this.wsService, {
      stage: managed,
      actorId: actor.userId,
      kind: 'file',
      itemId: created.id,
      itemType: 'media',
      title: `File added: ${dto.caption || (dto.type === 'video' ? 'Video' : 'Photo')}`,
    });

    const viewer: MediaViewer = actor.role === 'admin' ? 'admin' : 'gc';
    return this.shapeStageMedia({ ...created, duplicateOf }, viewer, projectId);
  }

  /**
   * Get media for a stage
   */
  async getStageMedia(projectId: string, stageId: string, actor: { userId: string; role: string }) {
    const stage = await this.prisma.stage.findUnique({
      where: { id: stageId },
      include: {
        project: { select: { id: true, homeownerId: true, generalContractorId: true, status: true } },
        media: stageMediaQuery,
      },
    });
    if (!stage || stage.projectId !== projectId) {
      throw new NotFoundException('Stage not found');
    }
    if (actor.role !== 'admin') {
      if (stage.project?.status === 'paused') {
        throw new ForbiddenException('Project is paused for admin inspection');
      }
      if (stage.project?.homeownerId !== actor.userId && stage.project?.generalContractorId !== actor.userId) {
        const extra = await this.isProjectContractor(actor.userId, projectId);
        if (!extra) throw new ForbiddenException('You do not have permission to view this project');
      }
    }
    const viewer: MediaViewer = actor.role === 'admin' ? 'admin' : actor.role === 'general_contractor' ? 'gc' : 'homeowner';
    return (stage.media || []).map((row: any) => this.shapeStageMedia(row, viewer, projectId));
  }

  private async loadMediaForEdit(mediaId: string, actor: { userId: string; role: string }) {
    const media = await this.prisma.stageMedia.findUnique({
      where: { id: mediaId },
      include: {
        stage: { select: { project: { select: { generalContractorId: true } } } },
      },
    });
    if (!media) throw new NotFoundException('Media not found');
    if (actor.role !== 'admin') {
      await this.assertCanManageItemById('media', mediaId, actor);
    }
    return media;
  }

  /**
   * Update media
   */
  async updateStageMedia(mediaId: string, dto: UpdateStageMediaDto, actor: { userId: string; role: string }) {
    const media = await this.loadMediaForEdit(mediaId, actor);
    if (dto.caption) {
      const stage = await loadStageForItem(this.prisma, media.stageId);
      await assertNotesAllowed(this.prisma, stage, dto.caption);
    }
    const data: { caption?: string; order?: number } = {};
    if (dto.caption !== undefined) data.caption = dto.caption;
    if (dto.order !== undefined) data.order = dto.order;
    return this.prisma.stageMedia.update({
      where: { id: mediaId },
      data,
    });
  }

  /**
   * Delete media
   */
  async deleteStageMedia(mediaId: string, actor: { userId: string; role: string }) {
    await this.loadMediaForEdit(mediaId, actor);
    return this.prisma.stageMedia.delete({
      where: { id: mediaId },
    });
  }

  /**
   * Add document to a stage
   */
  async getHomeownerInvoiceAndReceiptFiles(homeownerId: string) {
    const projects = await this.prisma.project.findMany({
      where: { homeownerId },
      select: {
        id: true,
        name: true,
        stages: {
          select: {
            id: true,
            name: true,
            documents: {
              where: {
                OR: [
                  { type: { in: ['invoice', 'receipt', 'INVOICE', 'RECEIPT'] } },
                  { category: { in: ['invoice', 'receipt', 'INVOICE', 'RECEIPT'] } },
                ],
              },
              select: {
                id: true,
                name: true,
                type: true,
                category: true,
                url: true,
                createdAt: true,
              },
            },
            materials: {
              where: { receiptUrl: { not: null }, status: { not: 'rejected' } },
              select: {
                id: true,
                name: true,
                receiptUrl: true,
                createdAt: true,
              },
            },
            teamMembers: {
              where: { invoiceUrl: { not: null }, payStatus: { not: 'rejected' } },
              select: {
                id: true,
                name: true,
                role: true,
                invoiceUrl: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });

    const files: Array<{
      id: string;
      projectId: string;
      projectName: string;
      stageId: string;
      stageName: string;
      type: 'invoice' | 'receipt';
      source: 'stage_document' | 'material_receipt' | 'team_invoice';
      name: string;
      url: string;
      createdAt: Date;
    }> = [];

    for (const project of projects) {
      for (const stage of project.stages ?? []) {
        for (const doc of stage.documents ?? []) {
          files.push({
            id: `doc-${doc.id}`,
            projectId: project.id,
            projectName: project.name,
            stageId: stage.id,
            stageName: stage.name,
            type: doc.type?.toLowerCase() === 'receipt' ? 'receipt' : 'invoice',
            source: 'stage_document',
            name: doc.name || `${stage.name} ${doc.type || 'document'}`,
            url: doc.url,
            createdAt: doc.createdAt,
          });
        }
        for (const material of stage.materials ?? []) {
          if (!material.receiptUrl) continue;
          files.push({
            id: `mat-${material.id}`,
            projectId: project.id,
            projectName: project.name,
            stageId: stage.id,
            stageName: stage.name,
            type: 'receipt',
            source: 'material_receipt',
            name: `${material.name} Receipt`,
            url: material.receiptUrl,
            createdAt: material.createdAt,
          });
        }
        for (const tm of stage.teamMembers ?? []) {
          if (!tm.invoiceUrl) continue;
          files.push({
            id: `team-${tm.id}`,
            projectId: project.id,
            projectName: project.name,
            stageId: stage.id,
            stageName: stage.name,
            type: 'invoice',
            source: 'team_invoice',
            name: `${tm.name} Invoice${tm.role ? ` (${tm.role})` : ''}`,
            url: tm.invoiceUrl,
            createdAt: tm.createdAt,
          });
        }
      }
    }

    return files.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /**
   * Add document to a stage
   */
  async addStageDocument(stageId: string, dto: CreateStageDocumentDto, actor?: { userId: string; role: string }) {
    const stage = await loadStageForItem(this.prisma, stageId);
    if (actor) {
      await assertCanManageStageItem(this.prisma, stage, actor);
      assertStageInProgress(stage, actor);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }

    const created = await this.prisma.stageDocument.create({
      data: {
        stageId,
        ...dto,
      },
    });

    await postStageCard(this.prisma, this.wsService, {
      stage,
      actorId: actor?.userId || stage.project?.generalContractorId || created.id,
      kind: 'file',
      itemId: created.id,
      itemType: 'document',
      title: `File added: ${created.name}`,
    });

    return created;
  }

  /**
   * Get documents for a stage
   */
  async getStageDocuments(stageId: string) {
    return this.prisma.stageDocument.findMany({
      where: { stageId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Update document
   */
  async updateStageDocument(documentId: string, dto: Partial<CreateStageDocumentDto>, actor?: { userId: string; role: string }) {
    if (actor) await this.assertCanManageItemById('document', documentId, actor);
    if (actor && dto.notes) {
      const stage = await this.assertCanManageItemById('document', documentId, actor);
      await assertNotesAllowed(this.prisma, stage, dto.notes);
    }
    return this.prisma.stageDocument.update({
      where: { id: documentId },
      data: dto,
    });
  }

  /**
   * Delete document
   */
  async deleteStageDocument(documentId: string, actor?: { userId: string; role: string }) {
    if (actor) await this.assertCanManageItemById('document', documentId, actor);
    return this.prisma.stageDocument.delete({
      where: { id: documentId },
    });
  }
}
