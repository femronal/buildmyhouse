import {
  Injectable,
  Inject,
  forwardRef,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { WebSocketService } from '../websocket/websocket.service';
import { StripeService } from '../payments/services/stripe.service';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '../email/email.service';
import { FundingService } from '../funding/funding.service';
import { FUND_INVOICE_LINE } from '../funding/funding-invoice';
import { BMH_PUBLIC_PHONE } from '../common/public-phone';
import PDFDocument = require('pdfkit');
import { OpenAIService, RerankContractorInput } from '../openai/openai.service';
import { effectiveRatingForRanking } from '../marketplace/constants/contractor-rating-policy';
import {
  GC_VERIFICATION_REQUIRED_DOCUMENTS,
  GCVerificationDocumentType,
  deriveProofStatus,
  ProofAnswerValue,
} from './constants/gc-verification-documents';
import { UpsertVerificationDocumentDto } from './dto/upsert-verification-document.dto';
import { GCSpecialtyCategory } from './dto/set-gc-verification.dto';
import {
  ContractorMatcherCandidateInput,
  ContractorMatcherDisputeStats,
  ContractorMatcherRequestStats,
  ContractorMatcherService,
} from './contractor-matcher.service';
import { getPlanRequestStep, PlanStepViewer } from './plan-request-step';
import { buildInspectionScope, homeownerScopeNotice, normalizeSubmittedStages, QuoteStageDraft, stageDepositAmounts } from './quote-scope';
import { applyDescribedEvidence } from './stage-evidence';
import { notifyPlanRequestLate } from './plan-request-notify';
import { summarizeJobMoney, teamDayCount, fundedContractorPrice } from '../projects/job-money';
import {
  composeLocationLabel,
  isValidStateLga,
  NIGERIA_STATE_LGAS,
  parseLocationToStateLga,
  resolvePopularAreaToLga,
} from '../common/nigeria-lgas';

const GC_SPECIALTY_LABELS: Record<GCSpecialtyCategory, string> = {
  repairer: 'Repairer',
  upgrader: 'Upgrader',
  renovator: 'Renovator',
  general_contractor: 'General Contractor',
};

const BMH_MONITORING_FEE_RATE = 0.05;
const BMH_COORDINATION_FEE_RATE = 0.05;
const BMH_CONTINGENCY_FEE_RATE = 0.2;

@Injectable()
export class ContractorsService {
  private readonly logger = new Logger(ContractorsService.name);

  private normalizeSpecialtyTags(tags?: string[]) {
    const normalized = Array.from(
      new Set(
        (tags || [])
          .map((tag) => String(tag || '').trim())
          .filter(Boolean),
      ),
    );
    return normalized.slice(0, 30);
  }

  private buildContractorSpecialtyDisplay(params: {
    category?: GCSpecialtyCategory | null;
    tags?: string[];
    fallback?: string | null;
  }) {
    if (params.category && GC_SPECIALTY_LABELS[params.category]) {
      return GC_SPECIALTY_LABELS[params.category];
    }
    const firstTag = this.normalizeSpecialtyTags(params.tags)[0];
    if (firstTag) return firstTag;
    return params.fallback || 'General Contractor';
  }

  private formatVerifiedSpecialtyForEmail(params: {
    category?: GCSpecialtyCategory | null;
    tags?: string[];
    fallback?: string | null;
  }) {
    const categoryLabel =
      params.category && GC_SPECIALTY_LABELS[params.category]
        ? GC_SPECIALTY_LABELS[params.category]
        : null;
    const tags = this.normalizeSpecialtyTags(params.tags);
    if (categoryLabel && tags.length > 0) {
      return `${categoryLabel} — ${tags.join(', ')}`;
    }
    if (categoryLabel) return categoryLabel;
    if (tags.length > 0) return tags.join(', ');
    return params.fallback || 'General Contractor';
  }

  private getHomeownerAppUrl(): string {
    return String(
      this.configService.get<string>('HOMEOWNER_APP_URL') || 'https://buildmyhouse.app',
    )
      .trim()
      .replace(/\/+$/, '');
  }

  private buildContractorReviewLink(contractorId?: string | null): string | null {
    const id = String(contractorId || '').trim();
    if (!id) return null;
    return `${this.getHomeownerAppUrl()}/review-contractor?contractorId=${encodeURIComponent(id)}`;
  }

  // Use `any` for model access to reduce coupling to Prisma schema changes.
  private prisma = new PrismaClient() as any;

  private normalizeAssetUrl(url?: string | null): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^\/+https?:\/\//i.test(raw)) return raw.replace(/^\/+/, '');
    return raw;
  }

  private extractProjectImageUrls(aiAnalysis: any): string[] {
    if (!aiAnalysis || typeof aiAnalysis !== 'object') return [];
    const candidates = [
      ...(Array.isArray(aiAnalysis.projectImageUrls) ? aiAnalysis.projectImageUrls : []),
      aiAnalysis.projectImageUrl,
    ];
    const normalized = Array.from(
      new Set(
        candidates
          .map((url) => this.normalizeAssetUrl(String(url || '').trim()))
          .filter(Boolean),
      ),
    );
    return normalized.slice(0, 20);
  }

  private inferFileNameFromUrl(url?: string | null, fallback: string = 'file') {
    const raw = String(url || '').trim();
    if (!raw) return fallback;
    const sanitized = raw.split('?')[0].split('#')[0];
    const parts = sanitized.split('/').filter(Boolean);
    return parts[parts.length - 1] || fallback;
  }

  private moneyToCents(value: unknown): number {
    const n =
      typeof value === 'number'
        ? value
        : typeof value === 'string'
          ? Number(value.replace(/[^0-9.-]/g, ''))
          : NaN;
    if (!Number.isFinite(n)) return NaN;
    return Math.round(n * 100);
  }

  private centsToMoney(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value) / 100;
  }

  private calculateBmhQuoteBreakdown(baseBudgetAmount: number) {
    const baseBudgetCents = this.moneyToCents(baseBudgetAmount);
    if (!Number.isFinite(baseBudgetCents) || baseBudgetCents <= 0) {
      throw new BadRequestException('estimatedBudget is required and must be greater than 0');
    }

    const monitoringFeeCents = Math.round(baseBudgetCents * BMH_MONITORING_FEE_RATE);
    const coordinationFeeCents = Math.round(baseBudgetCents * BMH_COORDINATION_FEE_RATE);
    const contingencyFeeCents = Math.round(baseBudgetCents * BMH_CONTINGENCY_FEE_RATE);
    const totalQuoteCents =
      baseBudgetCents + monitoringFeeCents + coordinationFeeCents + contingencyFeeCents;

    return {
      baseBudgetAmount: this.centsToMoney(baseBudgetCents),
      monitoringFeeAmount: this.centsToMoney(monitoringFeeCents),
      coordinationFeeAmount: this.centsToMoney(coordinationFeeCents),
      contingencyFeeAmount: this.centsToMoney(contingencyFeeCents),
      totalQuoteAmount: this.centsToMoney(totalQuoteCents),
    };
  }

  private formatNaira(amount: number): string {
    return `₦${Number(amount || 0).toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  private sanitizeFileNameSegment(input: string): string {
    const normalized = String(input || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return normalized || 'project';
  }

  private generateHomeownerQuotePdfBuffer(params: {
    quoteReference: string;
    generatedAt: Date;
    projectName: string;
    projectAddress?: string | null;
    homeownerName: string;
    contractorName: string;
    estimatedDuration?: string | null;
    baseQuoteAmount: number;
    monitoringFeeAmount: number;
    coordinationFeeAmount: number;
    contingencyFeeAmount: number;
    totalQuoteAmount: number;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk as Buffer));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(20).text('BuildMyHouse Quote', { align: 'left' });
      doc.moveDown(0.25);
      doc.fontSize(10).fillColor('#6b7280').text(`Reference: ${params.quoteReference}`);
      doc.text(`Generated: ${params.generatedAt.toISOString()}`);
      doc.fillColor('#111827');
      doc.moveDown(1.2);

      doc.fontSize(13).text('Project Details', { underline: true });
      doc.moveDown(0.4);
      doc.fontSize(11).text(`Project: ${params.projectName}`);
      doc.text(`Address: ${params.projectAddress || 'Address not provided'}`);
      doc.text(`Homeowner: ${params.homeownerName}`);
      doc.text(`Contractor: ${params.contractorName}`);
      doc.text(`Estimated Duration: ${params.estimatedDuration || 'To be confirmed'}`);
      doc.moveDown(1.2);

      doc.fontSize(13).text('Quote Breakdown', { underline: true });
      doc.moveDown(0.4);
      doc.fontSize(11).text(`Engineer Quote: ${this.formatNaira(params.baseQuoteAmount)}`);
      doc.text(
        `BuildMyHouse Monitoring Fee (5%): ${this.formatNaira(params.monitoringFeeAmount)}`,
      );
      doc.text(
        `BuildMyHouse Coordination Fee (5%): ${this.formatNaira(params.coordinationFeeAmount)}`,
      );
      doc.text(
        `BuildMyHouse Contingency Fee (20%): ${this.formatNaira(params.contingencyFeeAmount)}`,
      );
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold').text(`Total Amount Payable: ${this.formatNaira(params.totalQuoteAmount)}`);
      doc.font('Helvetica');
      doc.moveDown(1.2);

      doc.fontSize(13).text('Payment Instructions', { underline: true });
      doc.moveDown(0.4);
      doc.fontSize(11).text('Pay to BuildMyHouse Verified Account:');
      doc.text('Monipoint MFB');
      doc.text('8139036559');
      doc.text('Amala Class Concepts (or Godswill Oluwafemi Okunola)');
      doc.moveDown(0.8);
      doc.text(
        'After payment, send the receipt together with this quote PDF to BuildMyHouse WhatsApp for approval to begin:',
      );
      doc.font('Helvetica-Bold').text(BMH_PUBLIC_PHONE.e164);
      doc.font('Helvetica');

      doc.end();
    });
  }

  private extractEditedAnalysisFromNotes(gcNotes?: string): any | null {
    if (!gcNotes) return null;
    const marker = '[Edited AI Analysis]';
    const idx = gcNotes.indexOf(marker);
    if (idx === -1) return null;
    const jsonPart = gcNotes.slice(idx + marker.length).trim();
    if (!jsonPart) return null;
    try {
      return JSON.parse(jsonPart);
    } catch {
      return null;
    }
  }

  private validateEditedProjectAnalysisOrThrow(analysis: any, estimatedBudget?: number) {
    const budgetCents = this.moneyToCents(estimatedBudget);
    if (!Number.isFinite(budgetCents) || budgetCents <= 0) {
      throw new BadRequestException('estimatedBudget is required and must be greater than 0');
    }

    const rooms = analysis?.rooms;
    const materials = analysis?.materials;
    const features = analysis?.features;
    const phases = analysis?.phases;
    const summary = analysis?.summary;

    if (!Array.isArray(rooms) || rooms.length === 0 || rooms.some((r) => !String(r || '').trim())) {
      throw new BadRequestException('All rooms are required (none can be empty)');
    }
    if (!Array.isArray(materials) || materials.length === 0 || materials.some((m) => !String(m || '').trim())) {
      throw new BadRequestException('All materials are required (none can be empty)');
    }
    if (!Array.isArray(features) || features.length === 0 || features.some((f) => !String(f || '').trim())) {
      throw new BadRequestException('All features are required (none can be empty)');
    }
    if (!Array.isArray(phases) || phases.length === 0) {
      throw new BadRequestException('Construction phases are required');
    }
    if (!String(summary || '').trim()) {
      throw new BadRequestException('Project summary is required');
    }

    let totalPhaseCents = 0;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      if (!String(p?.name || '').trim()) throw new BadRequestException(`Phase ${i + 1}: name is required`);
      if (!String(p?.description || '').trim()) throw new BadRequestException(`Phase ${i + 1}: description is required`);
      if (!String(p?.estimatedDuration || '').trim()) throw new BadRequestException(`Phase ${i + 1}: estimatedDuration is required`);
      const cents = this.moneyToCents(p?.estimatedCost);
      if (!Number.isFinite(cents) || cents <= 0) throw new BadRequestException(`Phase ${i + 1}: estimatedCost must be greater than 0`);
      totalPhaseCents += cents;
    }

    if (totalPhaseCents !== budgetCents) {
      throw new BadRequestException(
        `Construction phase costs must sum exactly to estimatedBudget. Phase total: ${(totalPhaseCents / 100).toFixed(2)}, estimatedBudget: ${(budgetCents / 100).toFixed(2)}`,
      );
    }
  }

  constructor(
    @Inject(forwardRef(() => WebSocketService))
    private readonly wsService: WebSocketService,
    private readonly stripeService: StripeService,
    private readonly configService: ConfigService,
    private readonly contractorMatcherService: ContractorMatcherService,
    private readonly emailService: EmailService,
    private readonly openAIService: OpenAIService,
    private readonly fundingService: FundingService,
  ) {}

  private async getContractorProfileOrThrow(userId: string) {
    const contractor = await this.prisma.contractor.findUnique({
      where: { userId },
      select: {
        id: true,
        userId: true,
        type: true,
        connectAccountId: true,
      },
    });
    if (!contractor) {
      throw new NotFoundException('Contractor profile not found');
    }
    if (contractor.type !== 'general_contractor') {
      throw new BadRequestException('Only general contractors can onboard Stripe Connect');
    }
    return contractor;
  }

  /**
   * Stripe Connect: create (or fetch existing) Connect account for a GC.
   * Persists `connectAccountId` on the Contractor profile.
   */
  async createOrGetConnectAccountForGC(userId: string) {
    const [user, contractor] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true },
      }),
      this.getContractorProfileOrThrow(userId),
    ]);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (contractor.connectAccountId) {
      return {
        connectAccountId: contractor.connectAccountId,
        created: false,
      };
    }

    const account = await this.stripeService.createConnectedAccount(
      user.email,
      contractor.id,
    );

    await this.prisma.contractor.update({
      where: { userId },
      data: { connectAccountId: account.id },
    });

    return {
      connectAccountId: account.id,
      created: true,
    };
  }

  /**
   * Stripe Connect: create an onboarding link for the GC.
   * If the GC doesn't yet have a Connect account, one is created first.
   */
  async createConnectAccountLinkForGC(userId: string, params: { returnUrl?: string; refreshUrl?: string }) {
    const { connectAccountId } = await this.createOrGetConnectAccountForGC(userId);

    const defaultReturnUrl =
      this.configService.get<string>('STRIPE_CONNECT_RETURN_URL') ||
      this.configService.get<string>('CONNECT_ONBOARDING_RETURN_URL') ||
      '';
    const defaultRefreshUrl =
      this.configService.get<string>('STRIPE_CONNECT_REFRESH_URL') ||
      this.configService.get<string>('CONNECT_ONBOARDING_REFRESH_URL') ||
      '';

    const returnUrl = params.returnUrl || defaultReturnUrl;
    const refreshUrl = params.refreshUrl || defaultRefreshUrl || returnUrl;

    if (!returnUrl) {
      throw new BadRequestException('returnUrl is required (or set CONNECT_ONBOARDING_RETURN_URL)');
    }
    if (!refreshUrl) {
      throw new BadRequestException('refreshUrl is required (or set CONNECT_ONBOARDING_REFRESH_URL)');
    }

    const link = await this.stripeService.createAccountLink(
      connectAccountId,
      returnUrl,
      refreshUrl,
    );

    return {
      url: link.url,
      expiresAt: link.expires_at,
      connectAccountId,
    };
  }

  /**
   * Stripe Connect: get current onboarding status for the GC's Connect account.
   */
  async getConnectStatusForGC(userId: string) {
    const contractor = await this.getContractorProfileOrThrow(userId);

    if (!contractor.connectAccountId) {
      return {
        connected: false,
        onboardingStatus: 'not_started' as const,
        connectAccountId: null,
      };
    }

    const account = await this.stripeService.getAccount(contractor.connectAccountId);

    const onboardingStatus =
      account.details_submitted && account.charges_enabled && account.payouts_enabled
        ? ('complete' as const)
        : ('pending' as const);

    return {
      connected: true,
      onboardingStatus,
      connectAccountId: account.id,
      detailsSubmitted: account.details_submitted,
      chargesEnabled: account.charges_enabled,
      payoutsEnabled: account.payouts_enabled,
      requirements: account.requirements
        ? {
            currentlyDue: account.requirements.currently_due,
            eventuallyDue: account.requirements.eventually_due,
            pastDue: account.requirements.past_due,
            disabledReason: account.requirements.disabled_reason,
          }
        : null,
    };
  }

  private getMatchingVersion(): string {
    return String(this.configService.get<string>('MATCHING_ALGO_VERSION') || 'v1')
      .trim()
      .toLowerCase();
  }

  private isAiRerankEnabled(): boolean {
    const raw = String(this.configService.get<string>('GC_MATCHING_AI_RERANK_ENABLED') || '')
      .trim()
      .toLowerCase();
    return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
  }

  private getAiRerankPoolLimit(requestedLimit: number): number {
    const configured = Number(this.configService.get<string>('GC_MATCHING_AI_POOL_LIMIT') || 20);
    const safeConfigured = Number.isFinite(configured) ? configured : 20;
    const minByLimit = Math.max(requestedLimit * 4, requestedLimit + 2);
    return Math.max(3, Math.min(40, Math.max(minByLimit, Math.round(safeConfigured))));
  }

  private buildAiRerankCandidatePool(params: {
    project: any;
    deterministicMatches: any[];
    enrichedCandidates: ContractorMatcherCandidateInput[];
    limit: number;
  }): any[] {
    const poolLimit = this.getAiRerankPoolLimit(params.limit);
    const safeFallbackPool = this.capabilitySafeFallbackRecommendGCs(
      params.project,
      params.enrichedCandidates,
      poolLimit,
    );
    const merged = [...(params.deterministicMatches || []), ...(safeFallbackPool || [])];
    const unique = new Map<string, any>();
    for (const candidate of merged) {
      const id = String(candidate?.id || '').trim();
      if (!id || unique.has(id)) continue;
      unique.set(id, candidate);
    }
    return Array.from(unique.values()).slice(0, poolLimit);
  }

  private normalizeText(value?: string | null): string {
    return String(value || '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }

  private inferProjectCapabilityTag(project: any): 'repair' | 'upgrades' | 'renovation' | 'full_builds' | 'unknown' {
    const rawAi = project?.aiAnalysis;
    const ai =
      typeof rawAi === 'string'
        ? (() => {
            try {
              return JSON.parse(rawAi);
            } catch {
              return {};
            }
          })()
        : rawAi || {};
    const inputs = [
      ai?.projectTypeTag,
      ai?.projectTypeFilter,
      ai?.projectType,
      ai?.planType,
      ai?.summary,
      project?.projectType,
      project?.name,
    ]
      .map((value: any) => this.normalizeText(String(value || '')))
      .filter(Boolean);

    for (const value of inputs) {
      if (value.includes('full_build') || value.includes('homebuilding')) return 'full_builds';
      if (
        value.includes('build from scratch') ||
        value.includes('ground up') ||
        value.includes('new build') ||
        value.includes('full build') ||
        value.includes('bungalow') ||
        value.includes('duplex') ||
        value.includes('triplex')
      ) {
        return 'full_builds';
      }
      if (value.includes('renovat')) return 'renovation';
      if (value.includes('upgrade') || value.includes('fitout') || value.includes('fit-out')) {
        return 'upgrades';
      }
      if (value.includes('repair') || value.includes('maintenance') || value.includes('fix')) {
        return 'repair';
      }
    }

    return 'unknown';
  }

  private capabilitySafeFallbackRecommendGCs(project: any, contractors: any[], limit: number) {
    const projectTag = this.inferProjectCapabilityTag(project);
    const requiredByTag: Record<string, string[]> = {
      repair: ['repairer'],
      upgrades: ['upgrader', 'renovator'],
      renovation: ['renovator', 'general_contractor'],
      full_builds: ['general_contractor'],
      unknown: ['general_contractor', 'renovator', 'upgrader'],
    };
    const required = new Set(requiredByTag[projectTag] || requiredByTag.unknown);
    const city = this.normalizeText(project?.city || '');
    const state = this.normalizeText(project?.state || '');

    const filtered = (contractors || []).filter((contractor: any) => {
      if (!contractor?.verified || !contractor?.user?.verified) return false;
      if (this.normalizeText(contractor?.user?.role) !== 'general_contractor') return false;

      const category = this.normalizeText(contractor?.specialtyCategory || '');
      const tokens = this.normalizeText(
        [
          contractor?.specialty,
          ...(Array.isArray(contractor?.specialtyTags) ? contractor.specialtyTags : []),
          contractor?.description,
          ...(Array.isArray(contractor?.designProjectTypeFilters)
            ? contractor.designProjectTypeFilters
            : []),
        ]
          .filter(Boolean)
          .join(' '),
      );

      const hasRepairSignals =
        tokens.includes('repair') || tokens.includes('maintenance') || tokens.includes('fix');
      const hasFullBuildSignals =
        tokens.includes('full build') ||
        tokens.includes('new build') ||
        tokens.includes('bungalow') ||
        tokens.includes('duplex') ||
        tokens.includes('general contractor') ||
        tokens.includes('construction');

      if (projectTag === 'full_builds') {
        if (category !== 'general_contractor') return false;
        if (hasRepairSignals && !hasFullBuildSignals) return false;
        const projects = Number(contractor?.projects || 0);
        const years = Number(contractor?.experienceYears || 0);
        if (!hasFullBuildSignals && projects < 20 && years < 6) return false;
      } else if (projectTag !== 'unknown') {
        if (!required.has(category)) return false;
      } else if (!required.has(category)) {
        return false;
      }

      return true;
    });

    const scored = filtered.map((contractor: any) => {
      let score = 60;
      const location = this.normalizeText(contractor?.location || '');
      if (city && location.includes(city)) score += 18;
      if (state && location.includes(state)) score += 10;
      score += Math.min(12, effectiveRatingForRanking(contractor?.rating, contractor?.reviews) * 2);
      score += Math.min(8, Math.log10(Number(contractor?.reviews || 0) + 1) * 4);
      score += Math.min(8, Math.log10(Number(contractor?.projects || 0) + 1) * 4);
      return {
        ...contractor,
        matchScore: Math.min(100, Math.round(score)),
      };
    });

    scored.sort((a: any, b: any) => b.matchScore - a.matchScore);
    return scored.slice(0, limit);
  }

  private mapToAiRerankInput(candidates: any[]): RerankContractorInput[] {
    return (candidates || []).map((candidate) => ({
      id: candidate.id,
      name: candidate.name || candidate.user?.fullName || null,
      specialty: candidate.specialty || null,
      specialtyCategory: candidate.specialtyCategory || null,
      specialtyTags: candidate.specialtyTags || [],
      location: candidate.location || null,
      rating: candidate.rating ?? null,
      reviews: candidate.reviews ?? null,
      isNew: Number(candidate.reviews || 0) === 0,
      projects: candidate.projects ?? null,
      experienceYears: candidate.experienceYears ?? null,
      verified: candidate.verified ?? candidate.user?.verified ?? null,
      matchScore: candidate.matchScore ?? null,
      matchReasons: candidate.matchReasons || [],
      requestStats: candidate.requestStats || null,
      disputeStats: candidate.disputeStats || null,
    }));
  }

  private buildRequestStats(requestRows: any[]): ContractorMatcherRequestStats {
    const total = requestRows.length;
    const accepted = requestRows.filter((row) => row.status === 'accepted').length;
    const rejected = requestRows.filter((row) => row.status === 'rejected').length;
    const pending = requestRows.filter((row) => row.status === 'pending').length;
    const respondedRows = requestRows.filter((row) => !!row.respondedAt);
    const responded = respondedRows.length;
    const responseRate = total > 0 ? responded / total : 0;
    const acceptanceRate = total > 0 ? accepted / total : 0;

    const responseHours = respondedRows
      .map((row) => {
        const sentAt = new Date(row.sentAt || 0).getTime();
        const respondedAt = new Date(row.respondedAt || 0).getTime();
        if (!sentAt || !respondedAt || respondedAt < sentAt) return null;
        return (respondedAt - sentAt) / (1000 * 60 * 60);
      })
      .filter((value): value is number => Number.isFinite(value) && value >= 0);

    const avgResponseHours =
      responseHours.length > 0
        ? responseHours.reduce((sum, value) => sum + value, 0) / responseHours.length
        : null;

    return {
      total,
      accepted,
      rejected,
      pending,
      responded,
      responseRate,
      acceptanceRate,
      avgResponseHours,
    };
  }

  private buildDisputeStats(disputeRows: any[]): ContractorMatcherDisputeStats {
    const total = disputeRows.length;
    const open = disputeRows.filter((row) => row.status === 'open').length;
    const inReview = disputeRows.filter((row) => row.status === 'in_review').length;
    const resolved = disputeRows.filter((row) => row.status === 'resolved').length;
    return { total, open, inReview, resolved };
  }

  private legacyRecommendGCs(project: any, contractors: any[], limit: number) {
    const strict = contractors.filter((contractor) => {
      const ratingOk = Number(contractor.rating || 0) >= 4.5;
      const cityOk = project.city
        ? String(contractor.location || '')
            .toLowerCase()
            .includes(String(project.city || '').toLowerCase())
        : true;
      return ratingOk && cityOk;
    });
    const pool = strict.length > 0 ? strict : contractors;

    const scored = pool.map((contractor) => {
      let matchScore = 70;
      if (
        project.city &&
        String(contractor.location || '')
          .toLowerCase()
          .includes(String(project.city || '').toLowerCase())
      ) {
        matchScore += 15;
      }
      if (
        project.state &&
        String(contractor.location || '')
          .toLowerCase()
          .includes(String(project.state || '').toLowerCase())
      ) {
        matchScore += 10;
      }
      if (Number(contractor.rating || 0) >= 4.9) matchScore += 5;
      else if (Number(contractor.rating || 0) >= 4.7) matchScore += 3;
      if (Number(contractor.projects || 0) >= 80) matchScore += 5;
      else if (Number(contractor.projects || 0) >= 50) matchScore += 3;
      if (contractor.verified) matchScore += 5;

      return {
        ...contractor,
        matchScore: Math.min(100, Math.round(matchScore)),
      };
    });

    scored.sort((a, b) => b.matchScore - a.matchScore);
    return scored.slice(0, limit);
  }

  /**
   * Recommend GCs for a project with deterministic scoring.
   * Unverified contractors stay eligible and rank below verified peers.
   */
  async recommendGCs(projectId: string, limit: number = 3) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        state: true,
        budget: true,
        projectType: true,
        aiAnalysis: true,
      },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const contractors = await this.prisma.contractor.findMany({
      where: {
        type: 'general_contractor',
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            pictureUrl: true,
            role: true,
            verified: true,
            createdDesigns: {
              select: {
                projectTypeFilter: true,
                projectTypeTag: true,
                planType: true,
              },
            },
          },
        },
        _count: {
          select: {
            certifications: true,
          },
        },
      },
      orderBy: [{ rating: 'desc' }, { projects: 'desc' }],
    });

    if (contractors.length === 0) {
      return [];
    }

    const contractorUserIds = contractors.map((contractor) => contractor.userId);

    const [requestRows, disputeRows] = await Promise.all([
      this.prisma.projectRequest.findMany({
        where: {
          contractorId: { in: contractorUserIds },
        },
        select: {
          contractorId: true,
          status: true,
          sentAt: true,
          respondedAt: true,
        },
      }),
      this.prisma.projectStageDispute.findMany({
        where: {
          generalContractorId: { in: contractorUserIds },
        },
        select: {
          generalContractorId: true,
          status: true,
        },
      }),
    ]);

    const requestRowsByContractor = new Map<string, any[]>();
    for (const row of requestRows) {
      if (!requestRowsByContractor.has(row.contractorId)) {
        requestRowsByContractor.set(row.contractorId, []);
      }
      requestRowsByContractor.get(row.contractorId)!.push(row);
    }

    const disputeRowsByContractor = new Map<string, any[]>();
    for (const row of disputeRows) {
      if (!row.generalContractorId) continue;
      if (!disputeRowsByContractor.has(row.generalContractorId)) {
        disputeRowsByContractor.set(row.generalContractorId, []);
      }
      disputeRowsByContractor.get(row.generalContractorId)!.push(row);
    }

    const enrichedCandidates: ContractorMatcherCandidateInput[] = contractors.map(
      (contractor: any) => {
        const requestStats = this.buildRequestStats(
          requestRowsByContractor.get(contractor.userId) || [],
        );
        const disputeStats = this.buildDisputeStats(
          disputeRowsByContractor.get(contractor.userId) || [],
        );

        return {
          ...contractor,
          designProjectTypeFilters: Array.from(
            new Set(
              (contractor?.user?.createdDesigns || [])
                .flatMap((design: any) => [
                  String(design?.projectTypeFilter || '').trim(),
                  String(design?.projectTypeTag || '').trim(),
                  String(design?.planType || '').trim(),
                ])
                .filter(Boolean),
            ),
          ),
          certificationCount: Number(contractor?._count?.certifications || 0),
          requestStats,
          disputeStats,
        };
      },
    );

    const matchingVersion = this.getMatchingVersion();
    if (matchingVersion === 'legacy') {
      const legacy = this.legacyRecommendGCs(project, enrichedCandidates, limit);
      this.logger.log(
        JSON.stringify({
          event: 'gc_matching_completed',
          algorithmVersion: 'legacy',
          projectId,
          requestedLimit: limit,
          totalCandidates: contractors.length,
          selectedCount: legacy.length,
        }),
      );
      return legacy.map((contractor: any) => ({
        ...contractor,
        reviewLink: this.buildContractorReviewLink(contractor?.id),
      }));
    }

    const result = this.contractorMatcherService.recommend({
      project,
      candidates: enrichedCandidates,
      limit,
    });

    // Empty-result protection with capability-safe fallback.
    // This fallback keeps category safety and never returns cross-category matches.
    let selectedMatches: any[] = result.matches;
    let fallbackApplied = false;
    if (selectedMatches.length === 0 && enrichedCandidates.length > 0) {
      selectedMatches = this.capabilitySafeFallbackRecommendGCs(project, enrichedCandidates, limit);
      fallbackApplied = true;
    }

    // Optional AI rerank behind feature flag. This reorders a constrained pool and never blocks
    // response if AI is unavailable/fails.
    let aiRerankApplied = false;
    if (
      this.isAiRerankEnabled() &&
      this.openAIService.isConfigured() &&
      enrichedCandidates.length > 0
    ) {
      const pool = this.buildAiRerankCandidatePool({
        project,
        deterministicMatches: selectedMatches,
        enrichedCandidates,
        limit,
      });
      if (pool.length > 0) {
        const aiResult = await this.openAIService.rerankContractorMatches({
          project,
          candidates: this.mapToAiRerankInput(pool),
          limit,
        });
        if (aiResult?.orderedContractorIds?.length) {
          const byId = new Map<string, any>(pool.map((candidate) => [candidate.id, candidate]));
          const reranked = aiResult.orderedContractorIds
            .map((id) => byId.get(id))
            .filter(Boolean)
            .slice(0, limit)
            .map((candidate: any) => {
              const aiReasons = aiResult.reasonsById?.[candidate.id] || [];
              return {
                ...candidate,
                matchReasons:
                  aiReasons.length > 0
                    ? aiReasons
                    : Array.isArray(candidate.matchReasons)
                      ? candidate.matchReasons
                      : [],
                aiReranked: true,
              };
            });

          if (reranked.length > 0) {
            selectedMatches = reranked;
            aiRerankApplied = true;
          }
        }
      }
    }

    this.logger.log(
      JSON.stringify({
        event: 'gc_matching_completed',
        ...result.diagnostics,
        fallbackApplied,
        aiRerankApplied,
        finalSelectedCount: selectedMatches.length,
      }),
    );

    return selectedMatches.map((contractor: any) => ({
      ...contractor,
      reviewLink: this.buildContractorReviewLink(contractor?.id),
    }));
  }

  /**
   * Send project request to contractors/subcontractors
   */
  async sendProjectRequests(
    projectId: string,
    contractorIds: string[],
    stageId?: string,
    workDetails?: string,
    estimatedBudget?: number,
    estimatedDuration?: string,
    senderId?: string, // GC who is sending the request
  ) {
    const sender =
      senderId &&
      (await this.prisma.user.findUnique({
        where: { id: senderId },
        select: { id: true, role: true },
      }));

    // A GC sending work onward can be recorded as the project GC. A homeowner request stays unassigned until that GC accepts.
    if (sender?.role === 'general_contractor') {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { generalContractorId: true },
      });

      if (!project?.generalContractorId) {
        await this.prisma.project.update({
          where: { id: projectId },
          data: { generalContractorId: senderId },
        });
      }
    }

    // Guard: never allow sending a request to yourself.
    // Also de-dupe contractorIds to avoid duplicate requests.
    const normalizedContractorIds = [...new Set(contractorIds)].filter(
      (id) => !senderId || id !== senderId,
    );

    if (normalizedContractorIds.length === 0) {
      return [];
    }

    let contractorIdsForRequest = normalizedContractorIds;
    if (sender?.role === 'homeowner') {
      const eligible = await this.prisma.contractor.findMany({
        where: {
          userId: { in: normalizedContractorIds },
          type: 'general_contractor',
        },
        select: { userId: true },
      });
      const eligibleIds = new Set(eligible.map((item: any) => item.userId));
      const invalidIds = normalizedContractorIds.filter((id) => !eligibleIds.has(id));
      if (invalidIds.length > 0) {
        throw new BadRequestException(
          'Only general contractors can receive homeowner project requests',
        );
      }
      contractorIdsForRequest = normalizedContractorIds.filter((id) => eligibleIds.has(id));
    }

    const requests = await Promise.all(
      contractorIdsForRequest.map((contractorId) =>
        this.prisma.projectRequest.create({
          data: {
            projectId,
            contractorId,
            senderId: senderId || undefined, // Track who sent the request
            status: 'pending',
            stageId,
            estimatedBudget,
            estimatedDuration,
            gcNotes: workDetails || undefined, // Store work details in gcNotes for now
          },
          include: {
            project: {
              select: {
                id: true,
                name: true,
                address: true,
                budget: true,
                aiAnalysis: true,
              },
            },
            contractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        }),
      ),
    );

    // Notify recipients about the incoming project offer so they can review before accepting.
    const projectName = requests[0]?.project?.name || 'a project';
    await Promise.allSettled(
      contractorIdsForRequest.map((contractorId) =>
        this.wsService.sendNotification(contractorId, {
          type: 'project_offer_received',
          title: 'New Project Offer',
          message:
            sender?.role === 'homeowner'
              ? `You have a new project offer for "${projectName}". Please review carefully before accepting.`
              : `You have received a new project request for "${projectName}". Please review carefully before accepting.`,
          data: {
            projectId,
            senderId: senderId || null,
            senderRole: sender?.role || null,
          },
        }),
      ),
    );

    return requests;
  }

  /**
   * Get pending requests for a contractor
   */
  async getPendingRequests(contractorId: string) {
    const requests = await this.prisma.projectRequest.findMany({
      where: {
        contractorId,
        status: 'pending',
      },
      include: {
        sender: {
          select: {
            id: true,
            email: true,
            phone: true,
          },
        },
        project: {
          include: {
            design: {
              select: {
                id: true,
                name: true,
                estimatedCost: true,
                estimatedDuration: true,
                images: { orderBy: { order: 'asc' }, take: 1, select: { url: true, thumbnailUrl: true } },
              },
            },
            homeowner: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
              },
            },
            generalContractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                pictureUrl: true,
              },
            },
          },
        },
      },
      orderBy: {
        sentAt: 'desc',
      },
    });

    const decorated = [];
    for (const request of requests as any[]) {
      if (request?.project?.designId) {
        await notifyPlanRequestLate({
          prisma: this.prisma,
          emailService: this.emailService,
          request,
          project: request.project,
        });
      }
      decorated.push(request);
    }

    return decorated.map((request: any) => {
      const fallbackPhone = request?.sender?.phone || null;
      const fallbackEmail = request?.sender?.email || null;
      const photoUrls = this.extractProjectImageUrls(request?.project?.aiAnalysis);
      const rawPlanPdfUrl = this.normalizeAssetUrl(request?.project?.planPdfUrl);
      const planFileName =
        request?.project?.planFileName ||
        this.inferFileNameFromUrl(rawPlanPdfUrl, 'plan.pdf');

      return {
        ...request,
        project: {
          ...request.project,
          homeownerFiles: {
            photoUrls,
            photos: photoUrls.map((url, index) => ({
              url,
              name: this.inferFileNameFromUrl(url, `project-photo-${index + 1}.jpg`),
            })),
            totalPhotos: photoUrls.length,
            pdfUrl: rawPlanPdfUrl || null,
            pdfFileName: rawPlanPdfUrl ? planFileName : null,
            hasPdf: !!rawPlanPdfUrl,
          },
          planPdfUrl: rawPlanPdfUrl || request?.project?.planPdfUrl || null,
          planFileName,
          planRequestStep: request.project?.designId
            ? getPlanRequestStep(request, request.project, 'gc')
            : null,
          homeowner: {
            ...request.project.homeowner,
            phone: request.project?.homeowner?.phone || fallbackPhone,
            email: request.project?.homeowner?.email || fallbackEmail,
          },
        },
      };
    });
  }

  async updatePlanRequestStep(
    requestId: string,
    actor: { userId: string; role: string },
    body: {
      action: string;
      inspectionDate?: string;
      inspectionFee?: number;
      photoUrls?: string[];
      materials?: string;
      labour?: string;
      stages?: QuoteStageDraft[];
      quoteFileUrl?: string;
      quoteTotal?: number;
      lumpSum?: boolean;
      fileReadable?: boolean;
      estimatedBudget?: number;
      estimatedDuration?: string;
      result?: 'fair' | 'too_high' | 'too_low';
      note?: string;
    },
  ) {
    const request = await this.prisma.projectRequest.findUnique({
      where: { id: requestId },
      include: {
        project: {
          include: {
            homeowner: { select: { id: true, fullName: true, email: true } },
            design: { select: { id: true, name: true, estimatedCost: true } },
          },
        },
        contractor: { select: { id: true, fullName: true, email: true, contractorProfile: { select: { name: true } } } },
      },
    });
    if (!request || request.stageId) {
      throw new BadRequestException('Request not found');
    }
    if (!request.project?.designId) {
      throw new BadRequestException('This request is not a project plan request');
    }
    if (request.status === 'rejected') {
      throw new BadRequestException('This request was declined');
    }

    const viewer: PlanStepViewer = actor.role === 'admin' ? 'admin' : actor.role === 'homeowner' ? 'homeowner' : 'gc';
    const current = getPlanRequestStep(request, request.project, viewer);
    const gcName = request.contractor?.contractorProfile?.name || request.contractor?.fullName || 'Your contractor';
    const firstName = String(gcName).split(' ')[0] || 'Your contractor';
    const homeownerName = request.project.homeowner?.fullName || 'The homeowner';

    const isGc = actor.role === 'general_contractor' && request.contractorId === actor.userId;
    const isHomeowner = actor.role === 'homeowner' && request.project.homeownerId === actor.userId;
    const isAdmin = actor.role === 'admin';

    if (body.action === 'contacted') {
      if (!isGc || current.step !== 1) throw new BadRequestException('You cannot mark contact at this step');
      const inspectionDate = body.inspectionDate ? new Date(body.inspectionDate) : null;
      const fee = Number(body.inspectionFee);
      if (!inspectionDate || !Number.isFinite(inspectionDate.getTime()) || !Number.isFinite(fee) || fee < 0) {
        throw new BadRequestException('Inspection date and fee are required');
      }
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { contactedAt: new Date(), inspectionDate, inspectionFee: fee, homeownerDisputedStep: null },
      });
      await this.prisma.project.update({
        where: { id: request.projectId },
        data: { generalContractorId: request.contractorId },
      });
      await this.notifyPlanSide({
        userId: request.project.homeownerId,
        email: request.project.homeowner?.email,
        name: homeownerName,
        title: `${firstName} contacted you`,
        message: `${firstName} says they contacted you. Please confirm in the app.`,
      });
    } else if (body.action === 'inspection_done') {
      if (!isGc || current.step !== 3 || current.actor !== 'gc') {
        throw new BadRequestException('You cannot mark the inspection at this step');
      }
      const photos = (body.photoUrls || []).map((url) => String(url || '').trim()).filter(Boolean);
      if (photos.length < 2) throw new BadRequestException('Add at least 2 site photos');
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { inspectedAt: new Date(), inspectionPhotoIds: photos, homeownerDisputedStep: null },
      });
      await this.notifyPlanSide({
        userId: request.project.homeownerId,
        email: request.project.homeowner?.email,
        name: homeownerName,
        title: 'Inspection photos are in',
        message: `${firstName} marked the inspection done. Please confirm in the app.`,
      });
    } else if (body.action === 'prepare_quote') {
      if (!isGc || current.step !== 4 || current.actor !== 'gc') {
        throw new BadRequestException('You cannot prepare a quote at this step');
      }
      this.requirePaymentModel(request.project);
      const draft = await this.draftInspectionScope(request, body);
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: {
          quoteFileId: draft.quoteFileUrl || null,
          gcNotes: JSON.stringify({ kind: 'plan_quote_draft', ...draft.scope }),
        },
      });
    } else if (body.action === 'quote_uploaded') {
      if (!isGc || current.step !== 4 || current.actor !== 'gc') {
        throw new BadRequestException('You cannot upload a quote at this step');
      }
      const signedTotal = Number(body.quoteTotal);
      const paymentModel = this.requirePaymentModel(request.project);
      let stages: QuoteStageDraft[];
      try {
        let incoming = Array.isArray(body.stages) ? body.stages : [];
        try {
          const previous = JSON.parse(String(request.gcNotes || '{}'));
          const drafted = Array.isArray(previous?.stages) ? previous.stages : [];
          incoming = incoming.map((stage: any) => {
            const match = drafted.find((item: any) => String(item?.name || '').trim().toLowerCase() === String(stage?.name || '').trim().toLowerCase());
            const evidence = Array.isArray(stage?.evidence) && stage.evidence.length > 0 ? stage.evidence : match?.evidence;
            return { ...stage, evidence };
          });
        } catch {
          incoming = Array.isArray(body.stages) ? body.stages : [];
        }
        stages = normalizeSubmittedStages(signedTotal, incoming, paymentModel);
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Check the stages and try again');
      }
      if (stages.some((stage) => (stage.evidence || []).length < 2)) {
        const quoteText = await this.readQuoteText(String(body.quoteFileUrl || ''));
        const described = await this.openAIService.describeStageEvidence({
          projectName: request.project?.name || '',
          quoteText: quoteText || stages.map((stage) => `${stage.name}: ${stage.doneWhen}`).join('\n'),
          stages: stages.map((stage) => ({ name: stage.name, doneWhen: stage.doneWhen })),
        });
        if (described) stages = applyDescribedEvidence(stages, described);
      }
      const quoteFileUrl = String(body.quoteFileUrl || '').trim();
      const breakdown = this.calculateBmhQuoteBreakdown(signedTotal);
      const deposits = stageDepositAmounts(
        stages.map((stage) => stage.amount),
        breakdown.baseBudgetAmount,
        breakdown.totalQuoteAmount,
      );
      stages = stages.map((stage, index) => ({ ...stage, deposit: deposits[index] }));
      const scope = {
        kind: 'plan_quote',
        signedTotal,
        lumpSum: body.lumpSum !== false,
        fileReadable: body.fileReadable !== false,
        paymentModel,
        notice: homeownerScopeNotice(paymentModel),
        quoteFileUrl,
        stages,
        contractorAmount: breakdown.baseBudgetAmount,
        monitoringFee: breakdown.monitoringFeeAmount,
        coordinationFee: breakdown.coordinationFeeAmount,
        contingencyFee: breakdown.contingencyFeeAmount,
        totalPayable: breakdown.totalQuoteAmount,
      };
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: {
          quoteGeneratedAt: new Date(),
          quoteFileId: quoteFileUrl || null,
          estimatedBudget: signedTotal,
          estimatedDuration: stages.map((stage) => stage.duration).filter(Boolean).slice(0, 3).join(', ') || null,
          monitoringFeeAmount: breakdown.monitoringFeeAmount,
          coordinationFeeAmount: breakdown.coordinationFeeAmount,
          contingencyFeeAmount: breakdown.contingencyFeeAmount,
          totalQuoteAmount: breakdown.totalQuoteAmount,
          homeownerAcceptedQuoteAt: null,
          bmhCheckResult: null,
          homeownerDisputedStep: null,
          gcNotes: JSON.stringify(scope),
        },
      });
      const existingAnalysis = (request.project?.aiAnalysis && typeof request.project.aiAnalysis === 'object')
        ? request.project.aiAnalysis
        : {};
      await this.prisma.project.update({
        where: { id: request.projectId },
        data: {
          budget: signedTotal,
          aiAnalysis: {
            ...existingAnalysis,
            estimatedBudget: signedTotal,
            inspectedScope: true,
            paymentModel,
            quoteFileUrl: quoteFileUrl || null,
            phases: stages.map((stage) => ({
              name: stage.name,
              description: stage.doneWhen,
              doneWhen: stage.doneWhen,
              estimatedDuration: stage.duration,
              estimatedCost: stage.amount,
              depositDue: stage.deposit,
              evidenceToReview: stage.evidence || [],
            })),
          },
        },
      });
      await this.notifyPlanSide({
        userId: request.project.homeownerId,
        email: request.project.homeowner?.email,
        name: homeownerName,
        title: 'Scope after inspection',
        message: `${firstName} sent the project scope from the inspection. Check it in the app.`,
      });
    } else if (body.action === 'revise_quote') {
      if (!isHomeowner || current.step !== 4 || current.actor !== 'homeowner') {
        throw new BadRequestException('You cannot send this quote back at this step');
      }
      let previous: any = {};
      try {
        previous = JSON.parse(String(request.gcNotes || '{}'));
      } catch {
        previous = {};
      }
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: {
          quoteGeneratedAt: null,
          homeownerAcceptedQuoteAt: null,
          bmhCheckResult: null,
          gcNotes: JSON.stringify({
            ...previous,
            kind: 'plan_quote_draft',
            homeownerNote: String(body.note || 'This is not the quote I signed.').trim(),
          }),
        },
      });
      await this.notifyPlanSide({
        userId: request.contractorId,
        email: request.contractor?.email,
        name: gcName,
        title: 'Quote needs another look',
        message: `${homeownerName} says this is not the quote they signed. Update the scope and send it again.`,
      });
    } else if (body.action === 'confirm_contact') {
      if (!isHomeowner || current.step !== 2) throw new BadRequestException('You cannot confirm contact at this step');
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { homeownerConfirmedContactAt: new Date(), homeownerDisputedStep: null },
      });
      await this.notifyPlanSide({
        userId: request.contractorId,
        email: request.contractor?.email,
        name: gcName,
        title: 'Contact confirmed',
        message: `${homeownerName} confirmed you contacted them.`,
      });
    } else if (body.action === 'confirm_inspection') {
      if (!isHomeowner || current.step !== 3 || current.actor !== 'homeowner') {
        throw new BadRequestException('You cannot confirm the inspection at this step');
      }
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { homeownerConfirmedInspectionAt: new Date(), homeownerDisputedStep: null },
      });
      await this.notifyPlanSide({
        userId: request.contractorId,
        email: request.contractor?.email,
        name: gcName,
        title: 'Inspection confirmed',
        message: `${homeownerName} confirmed the inspection.`,
      });
    } else if (body.action === 'accept_quote') {
      if (!isHomeowner || current.step !== 4 || current.actor !== 'homeowner') {
        throw new BadRequestException('You cannot accept the quote at this step');
      }
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { homeownerAcceptedQuoteAt: new Date(), homeownerDisputedStep: null },
      });
      await this.notifyPlanSide({
        userId: request.contractorId,
        email: request.contractor?.email,
        name: gcName,
        title: 'Quote accepted',
        message: `${homeownerName} accepted the quote. BuildMyHouse will check it.`,
      });
      await this.wsService.sendNotificationToRole('admin', {
        type: 'plan_quote_check',
        title: 'Quote needs a BuildMyHouse check',
        message: `${gcName}’s quote for ${request.project?.name || 'a project'} is waiting. Decide if it is fair, too high, or too low before the project can proceed.`,
        data: { projectId: request.projectId, requestId },
      });
    } else if (body.action === 'dispute') {
      if (!isHomeowner) throw new BadRequestException('Only the homeowner can say this did not happen');
      if (current.actor !== 'homeowner') throw new BadRequestException('There is nothing to confirm right now');
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: { homeownerDisputedStep: current.step },
      });
      await notifyPlanRequestLate({
        prisma: this.prisma,
        emailService: this.emailService,
        request: { ...request, homeownerDisputedStep: current.step },
        project: request.project,
        force: true,
      });
    } else if (body.action === 'quote_check') {
      if (!isAdmin || current.step !== 5) throw new BadRequestException('The quote is not ready for a BuildMyHouse check');
      const result = body.result;
      if (result !== 'fair' && result !== 'too_high' && result !== 'too_low') {
        throw new BadRequestException('Choose fair, too high, or too low');
      }
      const note = String(body.note || '').trim();
      await this.prisma.projectRequest.update({
        where: { id: requestId },
        data: {
          bmhCheckResult: result,
          bmhCheckNote: note || null,
          bmhCheckAt: new Date(),
          ...(result !== 'fair' ? { homeownerAcceptedQuoteAt: null } : {}),
        },
      });
      const line = result === 'fair'
        ? 'BuildMyHouse checked the quote: Fair. You can now accept the job.'
        : `BuildMyHouse asked for the quote to be looked at again: ${note || result.replace('_', ' ')}`;
      await this.notifyPlanSide({
        userId: request.contractorId,
        email: request.contractor?.email,
        name: gcName,
        title: 'Quote check',
        message: line,
      });
      await this.notifyPlanSide({
        userId: request.project.homeownerId,
        email: request.project.homeowner?.email,
        name: homeownerName,
        title: 'Quote check',
        message: line,
      });
    } else if (body.action === 'accept_job') {
      if (!isGc || current.step !== 6 || current.actor !== 'gc') {
        throw new BadRequestException('You cannot accept this job yet');
      }
      this.requirePaymentModel(request.project);
      if (request.bmhCheckResult !== 'fair') {
        throw new BadRequestException('BuildMyHouse has not marked this quote fair');
      }
      const currentStatus = request.project.status;
      const nextStatus = currentStatus === 'active' || currentStatus === 'pending_payment' || currentStatus === 'completed'
        ? currentStatus
        : 'pending_payment';
      await this.prisma.$transaction([
        this.prisma.projectRequest.update({
          where: { id: requestId },
          data: { status: 'accepted', respondedAt: new Date() },
        }),
        this.prisma.project.update({
          where: { id: request.projectId },
          data: {
            status: nextStatus,
            generalContractorId: request.contractorId,
          },
        }),
      ]);
      let invoiceSent = false;
      try {
        const invoice = await this.fundingService.sendProjectInvoice(request.projectId);
        invoiceSent = invoice.sent;
      } catch (error) {
        this.logger.warn(`Funding invoice failed: ${error instanceof Error ? error.message : error}`);
      }
      await this.notifyPlanSide({
        userId: request.project.homeownerId,
        email: request.project.homeowner?.email,
        name: homeownerName,
        title: 'Contractor accepted the job',
        message: invoiceSent
          ? `${firstName} accepted the job. ${FUND_INVOICE_LINE} Work starts after BuildMyHouse confirms that payment.`
          : `${firstName} accepted the job. BuildMyHouse will email your invoice. Reply to that email with your receipt. Work starts after BuildMyHouse confirms that payment.`,
      });
    } else {
      throw new BadRequestException('Unknown step action');
    }

    return this.prisma.projectRequest.findUnique({ where: { id: requestId } });
  }

  private requirePaymentModel(project: { paymentModel?: string | null }) {
    if (project?.paymentModel !== 'pay_in_full' && project?.paymentModel !== 'pay_by_stage') {
      throw new BadRequestException('The homeowner has not chosen pay in full or pay stage by stage.');
    }
    return project.paymentModel;
  }

  private cataloguePhases(project: any) {
    const analysis = project?.aiAnalysis;
    const phases = analysis && typeof analysis === 'object' ? analysis.phases : null;
    return Array.isArray(phases) ? phases : [];
  }

  private async readQuoteText(url: string): Promise<string> {
    const raw = String(url || '').trim();
    if (!/^https?:\/\//i.test(raw)) return '';
    try {
      const response = await fetch(raw, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return '';
      const type = response.headers.get('content-type') || '';
      if (!type.includes('pdf') && !raw.toLowerCase().includes('.pdf')) return '';
      const bytes = Buffer.from(await response.arrayBuffer());
      return this.openAIService.extractTextFromPdf(bytes);
    } catch (error) {
      this.logger.warn(`Could not read quote file: ${error instanceof Error ? error.message : error}`);
      return '';
    }
  }

  private async draftInspectionScope(request: any, body: { quoteFileUrl?: string; quoteTotal?: number }) {
    const signedTotal = Number(body.quoteTotal);
    if (!Number.isFinite(signedTotal) || signedTotal <= 0) {
      throw new BadRequestException('Enter the signed quote total.');
    }
    const quoteFileUrl = String(body.quoteFileUrl || '').trim();
    if (!quoteFileUrl) throw new BadRequestException('Upload the quote the homeowner signed.');
    const quoteText = await this.readQuoteText(quoteFileUrl);
    const phases = this.cataloguePhases(request.project);
    const paymentModel = this.requirePaymentModel(request.project);
    let suggestion = null;
    if (quoteText) {
      suggestion = await this.openAIService.suggestInspectionStages({
        quoteText,
        signedTotal,
        phaseNames: phases.map((phase: any) => String(phase?.name || '')).filter(Boolean),
        paymentModel,
      });
    }
    let scope = buildInspectionScope({
      signedTotal,
      quoteText,
      cataloguePhases: phases,
      suggestion,
      fileReadable: quoteText.length > 0,
      paymentModel,
    });
    if (quoteText && scope.stages.some((stage) => (stage.evidence || []).length < 2)) {
      const described = await this.openAIService.describeStageEvidence({
        projectName: request.project?.name || '',
        quoteText,
        stages: scope.stages.map((stage) => ({ name: stage.name, doneWhen: stage.doneWhen })),
      });
      if (described) scope = { ...scope, stages: applyDescribedEvidence(scope.stages, described) };
    }
    return { quoteFileUrl, scope };
  }

  private async notifyPlanSide(params: { userId?: string | null; email?: string | null; name?: string | null; title: string; message: string }) {
    if (params.userId) {
      this.wsService.sendNotification(params.userId, {
        type: 'plan_request_step',
        title: params.title,
        message: params.message,
        data: {},
      });
    }
    const email = String(params.email || '').trim();
    if (!email) return;
    try {
      await this.emailService.sendNotificationEmail({
        to: email,
        recipientName: params.name || undefined,
        title: params.title,
        message: params.message,
      });
    } catch (error) {
      console.warn(`plan request email failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  /**
   * Accept a project request
   */
  async acceptRequest(
    requestId: string,
    contractorId: string,
    estimatedBudget?: number,
    estimatedDuration?: string,
    gcNotes?: string,
  ) {
    // Verify the request belongs to this contractor
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        id: requestId,
        contractorId,
        status: 'pending',
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            address: true,
            designId: true,
            homeownerId: true,
            homeowner: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        },
      },
    });

    if (!request) {
      console.error('❌ [ContractorsService] Request not found or already processed');
      console.error('  Request ID:', requestId);
      console.error('  Contractor ID:', contractorId);
      throw new Error('Request not found or already processed');
    }

    if (!request.stageId && request.project?.designId && request.bmhCheckResult !== 'fair') {
      throw new BadRequestException('Waiting for BuildMyHouse check');
    }


    // Get contractor info to determine role
    const contractor = await this.prisma.user.findUnique({
      where: { id: contractorId },
      select: { role: true },
    });

    // Accepting a project means the contractor will inspect. The agreed quote is a later step.
    const quoteGeneratedAt = new Date();
    const quoteBreakdown = null;

    // Update request
    const updatedRequest = await this.prisma.projectRequest.update({
      where: { id: requestId },
      data: {
        status: 'accepted',
        respondedAt: new Date(),
        estimatedBudget,
        monitoringFeeAmount: quoteBreakdown?.monitoringFeeAmount,
        coordinationFeeAmount: quoteBreakdown?.coordinationFeeAmount,
        contingencyFeeAmount: quoteBreakdown?.contingencyFeeAmount,
        totalQuoteAmount: quoteBreakdown?.totalQuoteAmount,
        quoteGeneratedAt: quoteBreakdown ? quoteGeneratedAt : null,
        estimatedDuration,
        gcNotes,
      },
      include: {
        project: {
          include: {
            generalContractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
              },
            },
          },
        },
        contractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                imageUrl: true,
                type: true,
              },
            },
          },
        },
      },
    });

    // Only update project generalContractorId if the contractor accepting is a GC
    // (This happens when a GC accepts a homeowner's request)
    // For subcontractors accepting GC requests, we don't change the project's GC
    if (contractor?.role === 'general_contractor') {
      // If this is a project-level request (not a single stage request), persist the edited analysis
      // to the project so the homeowner can see it even if they left the AI summary screen.
      const editedAnalysis = !request.stageId ? this.extractEditedAnalysisFromNotes(gcNotes) : null;

      const updatedProject = await this.prisma.project.update({
        where: { id: request.projectId },
        data: {
          generalContractorId: contractorId,
          // Inspection comes before a price. Funding starts only after the agreed quote.
          ...( !request.stageId && { status: 'inspection' } ),
          // Persist edited analysis for homeowner visibility (and future stage generation)
          ...(editedAnalysis && { aiAnalysis: editedAnalysis, aiProcessedAt: new Date() }),
        },
      });
      // Emit real-time update to homeowner that GC has accepted
      this.wsService.emitProjectUpdate(request.projectId, {
        type: 'status_change',
        data: {
          event: 'gc_accepted',
          projectId: request.projectId,
          generalContractorId: contractorId,
          message: request.stageId
            ? 'A contractor has accepted your project request'
            : 'A contractor will inspect your project. The price is agreed after the inspection.',
        },
      });
      
      // Also send notification to homeowner
      if (request.project?.homeownerId) {
        const quoteTotalText = quoteBreakdown
          ? ` Total payable: ${this.formatNaira(quoteBreakdown.totalQuoteAmount)}.`
          : '';
        this.wsService.sendNotification(request.project.homeownerId, {
          type: 'gc_accepted',
          title: request.stageId ? 'Project Request Accepted!' : 'Inspection next',
          message: request.stageId
            ? `A contractor has accepted your project: ${request.project.name}.${quoteTotalText}`
            : `A contractor will inspect your project: ${request.project.name}. The price is agreed after the inspection.`,
          data: {
            projectId: request.projectId,
            requestId: updatedRequest.id,
            quoteBreakdown: quoteBreakdown || undefined,
          },
        });
      }

      if (quoteBreakdown && request.project?.homeowner?.email) {
        const homeownerName = request.project?.homeowner?.fullName || 'Homeowner';
        const quoteReference = `BMH-${request.projectId.slice(0, 8).toUpperCase()}-${updatedRequest.id
          .slice(0, 6)
          .toUpperCase()}`;
        const projectNameForFile = this.sanitizeFileNameSegment(request.project.name);
        const quotePdfFileName = `buildmyhouse-quote-${projectNameForFile}-${quoteReference
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '')}.pdf`;

        try {
          const quotePdfBuffer = await this.generateHomeownerQuotePdfBuffer({
            quoteReference,
            generatedAt: quoteGeneratedAt,
            projectName: request.project.name,
            projectAddress: request.project.address,
            homeownerName,
            contractorName:
              updatedRequest.contractor?.contractorProfile?.name ||
              updatedRequest.contractor?.fullName ||
              'General Contractor',
            estimatedDuration: estimatedDuration || null,
            baseQuoteAmount: quoteBreakdown.baseBudgetAmount,
            monitoringFeeAmount: quoteBreakdown.monitoringFeeAmount,
            coordinationFeeAmount: quoteBreakdown.coordinationFeeAmount,
            contingencyFeeAmount: quoteBreakdown.contingencyFeeAmount,
            totalQuoteAmount: quoteBreakdown.totalQuoteAmount,
          });

          const quoteEmailSent = await this.emailService.sendHomeownerQuoteEmail({
            to: request.project.homeowner.email,
            homeownerName,
            projectName: request.project.name,
            projectAddress: request.project.address,
            contractorName:
              updatedRequest.contractor?.contractorProfile?.name ||
              updatedRequest.contractor?.fullName ||
              'General Contractor',
            estimatedDuration: estimatedDuration || null,
            baseQuoteAmount: quoteBreakdown.baseBudgetAmount,
            monitoringFeeAmount: quoteBreakdown.monitoringFeeAmount,
            coordinationFeeAmount: quoteBreakdown.coordinationFeeAmount,
            contingencyFeeAmount: quoteBreakdown.contingencyFeeAmount,
            totalQuoteAmount: quoteBreakdown.totalQuoteAmount,
            quotePdfBuffer,
            quotePdfFileName,
          });
          if (!quoteEmailSent) {
            this.logger.warn(
              `Homeowner quote email not delivered for request ${requestId}. Check Resend configuration/domain verification.`,
            );
          }
        } catch (emailError: any) {
          this.logger.warn(
            `Failed to send homeowner quote email for request ${requestId}: ${
              emailError?.message || 'unknown error'
            }`,
          );
        }
      }
    } else {
      // Non-GC accept: do not modify project generalContractorId.
    }

    // Notifications intentionally deferred for MVP.

    // Get project with GC info for response (ensure we have the GC)
    const projectWithGC = await this.prisma.project.findUnique({
      where: { id: request.projectId },
      include: {
        generalContractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            pictureUrl: true,
          },
        },
      },
    });

    // If project doesn't have a GC but the request was sent by a GC, try to find who sent it
    // This can happen if the project GC wasn't set when the request was sent
    if (!projectWithGC?.generalContractor) {
      // For now, we'll return what we have - the GC should be set when sending requests
    }

    return {
      success: true,
      message: 'Project request accepted successfully',
      request: updatedRequest,
      project: projectWithGC,
    };
  }

  /**
   * Get sent requests by GC (requests sent by the GC that are pending)
   */
  async getSentRequests(gcId: string) {
    // Get all requests sent by this GC (using senderId) - including rejected ones
    const requests = await this.prisma.projectRequest.findMany({
      where: {
        senderId: gcId, // Requests sent by this GC
        status: { in: ['pending', 'rejected'] }, // Include both pending and rejected
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            address: true,
          },
        },
        contractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                imageUrl: true,
                type: true,
              },
            },
          },
        },
      },
      orderBy: {
        sentAt: 'desc',
      },
    });

    return requests;
  }

  /**
   * Get accepted GCs for a subcontractor (GCs who sent requests that were accepted)
   */
  async getAcceptedGCsForSubcontractor(subcontractorId: string) {
    try {
      // Get all accepted requests for this subcontractor
      const acceptedRequests = await this.prisma.projectRequest.findMany({
        where: {
          contractorId: subcontractorId,
          status: 'accepted',
        },
        include: {
          project: {
            include: {
              generalContractor: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  pictureUrl: true,
                  role: true,
                },
              },
            },
          },
        },
        orderBy: {
          respondedAt: 'desc',
        },
      });

      // Map to return GC info, filtering out requests without GC
      const gcs = acceptedRequests
        .filter(req => req.project?.generalContractor) // Only include requests where GC exists
        .map(req => ({
          id: req.project.generalContractor!.id,
          fullName: req.project.generalContractor!.fullName,
          email: req.project.generalContractor!.email,
          phone: req.project.generalContractor!.phone,
          imageUrl: req.project.generalContractor!.pictureUrl,
          role: req.project.generalContractor!.role,
          projectId: req.projectId,
          projectName: req.project.name,
          requestId: req.id,
        }));

      return gcs;
    } catch (error) {
      console.error('❌ [ContractorsService] Error fetching accepted GCs for subcontractor:', error);
      throw error;
    }
  }

  /**
   * Get all accepted contractors (subs, vendors, homeowners) for GC's projects
   */
  async getAcceptedContractorsForGC(gcId: string) {
    // Get all projects where this user is the GC
    const projects = await this.prisma.project.findMany({
      where: {
        generalContractorId: gcId,
      },
      select: {
        id: true,
        name: true,
      },
    });

    const extraRows = this.prisma.projectContractor?.findMany
      ? await this.prisma.projectContractor.findMany({
          where: { contractorUserId: gcId },
          include: {
            project: {
              select: {
                id: true,
                name: true,
                homeowner: {
                  select: {
                    id: true,
                    fullName: true,
                    email: true,
                    phone: true,
                    role: true,
                    pictureUrl: true,
                  },
                },
              },
            },
          },
        })
      : [];

    const projectIds = projects.map(p => p.id);

    // If no projects, return empty array
    if (projectIds.length === 0 && extraRows.length === 0) {
      return [];
    }

    // Get all accepted requests for these projects
    const acceptedRequests = projectIds.length === 0 ? [] : await this.prisma.projectRequest.findMany({
      where: {
        projectId: { in: projectIds },
        status: 'accepted',
        // Guard: never treat the GC as their own accepted "contractor".
        contractorId: { not: gcId },
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        contractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            pictureUrl: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                imageUrl: true,
                type: true,
              },
            },
          },
        },
      },
      orderBy: {
        respondedAt: 'desc',
      },
    });

    // Also include homeowners from GC's projects
    const projectsWithHomeowners = await this.prisma.project.findMany({
      where: {
        generalContractorId: gcId,
      },
      include: {
        homeowner: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            pictureUrl: true,
          },
        },
      },
    });
    const seenProjects = new Set(projectsWithHomeowners.map((project) => project.id));
    for (const row of extraRows) {
      if (!row.project?.homeowner || seenProjects.has(row.project.id)) continue;
      seenProjects.add(row.project.id);
      projectsWithHomeowners.push({
        id: row.project.id,
        name: row.project.name,
        homeowner: row.project.homeowner,
      } as any);
    }

    // Combine accepted contractors and homeowners
    const contractors = acceptedRequests.map(req => ({
      id: req.contractor.id,
      fullName: req.contractor.contractorProfile?.name || req.contractor.fullName,
      email: req.contractor.email,
      phone: req.contractor.phone,
      role: req.contractor.role,
      imageUrl: req.contractor.contractorProfile?.imageUrl || req.contractor.pictureUrl,
      specialty: req.contractor.contractorProfile?.specialty,
      type: req.contractor.contractorProfile?.type,
      projectId: req.projectId,
      projectName: req.project.name,
      requestId: req.id,
    }));

    const homeowners = projectsWithHomeowners.map(project => ({
      id: project.homeowner.id,
      fullName: project.homeowner.fullName,
      email: project.homeowner.email,
      phone: project.homeowner.phone,
      role: project.homeowner.role,
      imageUrl: project.homeowner.pictureUrl,
      projectId: project.id,
      projectName: project.name,
      requestId: `homeowner-${project.homeowner.id}-${project.id}`, // Create unique ID for homeowners
    }));

    const groups = this.prisma.conversation?.findMany
      ? await this.prisma.conversation.findMany({
          where: { kind: 'group', groupMembers: { some: { userId: gcId, removedAt: null } } },
          include: {
            groupMembers: {
              where: { removedAt: null },
              include: { user: { select: { id: true, fullName: true } } },
            },
            messages: { where: { visibility: 'all' }, orderBy: { createdAt: 'desc' }, take: 1 },
          },
          orderBy: { updatedAt: 'desc' },
        })
      : [];
    const groupProjectIds = [...new Set(groups.map((group) => group.projectId).filter(Boolean))] as string[];
    const groupProjects = groupProjectIds.length && this.prisma.project?.findMany
      ? await this.prisma.project.findMany({
          where: { id: { in: groupProjectIds } },
          select: { id: true, name: true },
        })
      : [];
    const groupRows = [];
    for (const group of groups) {
      const member = await this.prisma.conversationGroupMember.findUnique({
        where: { conversationId_userId: { conversationId: group.id, userId: gcId } },
      });
      const unreadCount = await this.prisma.message.count({
        where: {
          conversationId: group.id,
          senderId: { not: gcId },
          visibility: 'all',
          ...(member?.lastReadAt ? { createdAt: { gt: member.lastReadAt } } : {}),
        },
      });
      const others = group.groupMembers.filter((row) => row.userId !== gcId).map((row) => row.user.fullName);
      groupRows.push({
        id: group.id,
        fullName: group.title || 'Group',
        role: 'group',
        kind: 'group',
        projectId: group.projectId,
        projectName: groupProjects.find((project) => project.id === group.projectId)?.name || '',
        requestId: `group-${group.id}`,
        memberNames: others,
        unreadCount,
        lastMessage: group.messages[0] || null,
        lastActivityAt: group.messages[0]?.createdAt || group.updatedAt,
      });
    }

    return [...contractors, ...homeowners, ...groupRows];
  }

  /**
   * Record the price agreed after inspection. This is the step that asks the homeowner to fund.
   */
  async agreeQuote(
    requestId: string,
    contractorId: string,
    estimatedBudget?: number,
    estimatedDuration?: string,
    gcNotes?: string,
  ) {
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        id: requestId,
        contractorId,
        status: 'accepted',
        stageId: null,
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            status: true,
            homeownerId: true,
          },
        },
      },
    });

    if (!request) {
      throw new BadRequestException('Inspect the project before submitting the agreed quote.');
    }
    if (request.project.status === 'pending_payment' || request.project.status === 'active') {
      throw new BadRequestException('This project already has an agreed quote.');
    }
    if (!estimatedDuration || !String(estimatedDuration).trim()) {
      throw new BadRequestException('estimatedDuration is required');
    }
    const editedAnalysis = this.extractEditedAnalysisFromNotes(gcNotes);
    if (!editedAnalysis) {
      throw new BadRequestException('Edited project analysis is required');
    }
    this.validateEditedProjectAnalysisOrThrow(editedAnalysis, estimatedBudget);

    const quoteGeneratedAt = new Date();
    const quoteBreakdown = this.calculateBmhQuoteBreakdown(Number(estimatedBudget || 0));
    const updatedRequest = await this.prisma.projectRequest.update({
      where: { id: requestId },
      data: {
        estimatedBudget,
        monitoringFeeAmount: quoteBreakdown.monitoringFeeAmount,
        coordinationFeeAmount: quoteBreakdown.coordinationFeeAmount,
        contingencyFeeAmount: quoteBreakdown.contingencyFeeAmount,
        totalQuoteAmount: quoteBreakdown.totalQuoteAmount,
        quoteGeneratedAt,
        estimatedDuration,
        gcNotes,
      },
    });

    await this.prisma.project.update({
      where: { id: request.projectId },
      data: {
        status: 'pending_payment',
        ...(estimatedBudget ? { budget: estimatedBudget } : {}),
        aiAnalysis: editedAnalysis,
        aiProcessedAt: new Date(),
      },
    });

    if (request.project.homeownerId) {
      this.wsService.sendNotification(request.project.homeownerId, {
        type: 'gc_accepted',
        title: 'Quote agreed',
        message: `Your quote is agreed for ${request.project.name}. Fund the project to start. Total payable: ${this.formatNaira(quoteBreakdown.totalQuoteAmount)}.`,
        data: {
          projectId: request.projectId,
          requestId: updatedRequest.id,
        },
      });
    }

    return updatedRequest;
  }

  /**
   * Reject a project request
   */
  async rejectRequest(requestId: string, contractorId: string, reason?: string) {
    const rejectionReason = String(reason || '').trim();
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        id: requestId,
        contractorId,
        status: 'pending',
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            address: true,
            homeownerId: true,
            homeowner: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        },
      },
    });

    if (!request) {
      throw new Error('Request not found or already processed');
    }

    const updatedRequest = await this.prisma.projectRequest.update({
      where: { id: requestId },
      data: {
        status: 'rejected',
        respondedAt: new Date(),
        declineReason: rejectionReason || null,
        gcNotes: rejectionReason || null,
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            address: true,
            homeownerId: true,
            homeowner: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        },
        contractor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                imageUrl: true,
                type: true,
              },
            },
          },
        },
      },
    });

    // Emit real-time update to homeowner that GC has rejected
    this.wsService.emitProjectUpdate(request.projectId, {
      type: 'status_change',
      data: {
        event: 'gc_rejected',
        projectId: request.projectId,
        requestId: updatedRequest.id,
        message: rejectionReason
          ? `A contractor has declined your project request. Reason: ${rejectionReason}`
          : 'A contractor has declined your project request',
      },
    });

    // Send notification to homeowner
    if (request.project?.homeownerId) {
      this.wsService.sendNotification(request.project.homeownerId, {
        type: 'gc_rejected',
        title: 'Request Declined',
        message: rejectionReason
          ? `A contractor has declined your project: ${request.project.name}. Reason: ${rejectionReason}`
          : `A contractor has declined your project: ${request.project.name}`,
        data: {
          projectId: request.projectId,
          requestId: updatedRequest.id,
          reason: rejectionReason || undefined,
        },
      });
    }

    return updatedRequest;
  }

  /**
   * Delete a request (only for rejected requests by GC)
   */
  async deleteRequest(requestId: string, gcId: string) {
    // Verify the request was sent by this GC and is rejected
    const request = await this.prisma.projectRequest.findFirst({
      where: {
        id: requestId,
        senderId: gcId,
        status: 'rejected',
      },
    });

    if (!request) {
      throw new Error('Request not found or cannot be deleted');
    }

    return this.prisma.projectRequest.delete({
      where: { id: requestId },
    });
  }

  /**
   * Get accepted subcontractors for a project
   */
  async getAcceptedSubcontractors(projectId: string) {
    const requests = await this.prisma.projectRequest.findMany({
      where: {
        projectId,
        status: 'accepted',
      },
      include: {
        contractor: {
          include: {
            contractorProfile: {
              select: {
                id: true,
                name: true,
                specialty: true,
                type: true,
                rating: true,
                reviews: true,
                imageUrl: true,
                verified: true,
              },
            },
          },
        },
        stage: {
          select: {
            id: true,
            name: true,
            status: true,
            order: true,
          },
        },
      },
    });

    // Filter to only return subcontractors (not GCs)
    const subcontractors = requests
      .filter(req => req.contractor.contractorProfile?.type === 'subcontractor')
      .map(req => ({
        id: req.contractor.contractorProfile?.id || '',
        userId: req.contractor.id,
        name: req.contractor.contractorProfile?.name || req.contractor.fullName,
        specialty: req.contractor.contractorProfile?.specialty || '',
        rating: req.contractor.contractorProfile?.rating || 0,
        reviews: req.contractor.contractorProfile?.reviews || 0,
        imageUrl: req.contractor.contractorProfile?.imageUrl,
        verified: req.contractor.contractorProfile?.verified || false,
        stageId: req.stageId,
        stageName: req.stage?.name || 'General Work',
        stageStatus: req.stage?.status || 'not_started', // 'not_started' | 'in_progress' | 'completed' | 'blocked'
        requestId: req.id,
        user: {
          id: req.contractor.id,
          fullName: req.contractor.fullName,
          email: req.contractor.email,
          phone: req.contractor.phone,
        },
      }));

    return subcontractors;
  }

  /**
   * Get all accepted projects for a subcontractor
   */
  async getAcceptedProjectsForSubcontractor(subcontractorId: string) {
    // Get all accepted requests for this subcontractor
    const acceptedRequests = await this.prisma.projectRequest.findMany({
      where: {
        contractorId: subcontractorId,
        status: 'accepted',
      },
      include: {
        project: {
          include: {
            generalContractor: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                pictureUrl: true,
              },
            },
            homeowner: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
              },
            },
            stages: {
              orderBy: { order: 'asc' },
            },
          },
        },
        stage: {
          select: {
            id: true,
            name: true,
            status: true,
            order: true,
            estimatedCost: true,
            estimatedDuration: true,
            startDate: true,
            completionDate: true,
          },
        },
      },
      orderBy: {
        respondedAt: 'desc',
      },
    });

    // Map to project format with request details
    return acceptedRequests.map((request) => ({
      id: request.project.id,
      projectName: request.project.name,
      address: request.project.address,
      status: request.project.status,
      budget: request.project.budget,
      progress: request.project.progress,
      dueDate: request.project.dueDate,
      startDate: request.project.startDate,
      gcName: request.project.generalContractor?.fullName || 'General Contractor',
      gcId: request.project.generalContractor?.id,
      gcEmail: request.project.generalContractor?.email,
      gcPhone: request.project.generalContractor?.phone,
      homeownerName: request.project.homeowner?.fullName,
      requestId: request.id,
      stageId: request.stageId,
      stageName: request.stage?.name || 'General Work',
      stageStatus: request.stage?.status || 'not_started',
      workDetails: request.gcNotes || '',
      estimatedBudget: request.estimatedBudget,
      estimatedDuration: request.estimatedDuration,
      sentAt: request.sentAt,
      respondedAt: request.respondedAt,
      // Get current stage from project stages
      currentStage: request.stage?.name || request.project.stages?.[0]?.name || 'Not Started',
      stages: request.project.stages || [],
    }));
  }

  /**
   * Get full GC profile for the profile page (user + contractor + stats)
   */
  async getGCProfile(userId: string) {
    const [user, contractor, earnings, certifications] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          pictureUrl: true,
          verified: true,
          profileSetupCompleted: true,
        },
      }),
      this.prisma.contractor.findUnique({
        where: { userId },
      }),
      this.getGCEarnings(userId),
      this.getCertificationsForUser(userId),
    ]);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const verification = this.stripAdminIdentity(await this.getVerificationDocumentStatus(contractor?.id));

    const activeProjects = earnings.filter((p: any) => p.status === 'active');
    const completedProjects = earnings.filter((p: any) => p.status === 'completed');
    const totalEarnings = earnings.reduce((sum: number, p: any) => sum + (p.earned || 0), 0);

    return {
      id: user.id,
      contractorProfileId: contractor?.id || null,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      pictureUrl: user.pictureUrl,
      verified: user.verified,
      profileSetupCompleted: user.profileSetupCompleted,
      location: contractor?.location || null,
      stateLabel: contractor?.stateLabel || null,
      lgaLabel: contractor?.lgaLabel || null,
      specialty: this.buildContractorSpecialtyDisplay({
        category: contractor?.specialtyCategory as GCSpecialtyCategory | null,
        tags: contractor?.specialtyTags || [],
        fallback: contractor?.specialty || 'General Contractor',
      }),
      specialtyCategory: (contractor?.specialtyCategory as GCSpecialtyCategory | null) || null,
      specialtyTags: contractor?.specialtyTags || [],
      experienceYears: contractor?.experienceYears ?? null,
      experience: contractor?.experienceYears
        ? `${contractor.experienceYears} years`
        : null,
      rating: contractor?.rating ?? 0,
      reviews: contractor?.reviews ?? 0,
      reviewLink: this.buildContractorReviewLink(contractor?.id),
      totalProjects: contractor?.projects ?? 0,
      activeProjects: activeProjects.length,
      completedProjects: completedProjects.length,
      totalEarnings,
      certifications: (certifications || []).map((c: any) => ({
        id: c.id,
        name: c.name,
        fileUrl: c.fileUrl,
        documentType: c.documentType ?? null,
        expiryYear: c.expiryYear,
        createdAt: c.createdAt,
      })),
      verificationRequiredDocuments: verification.requiredDocuments,
      verificationUploadedDocuments: verification.uploadedDocuments,
      verificationUploadedCount: verification.uploadedRequiredCount,
      verificationRequiredCount: verification.totalRequiredCount,
      verificationMissingDocuments: verification.missingRequiredDocuments,
      hasUploadedAllVerificationDocuments: verification.hasUploadedAllRequiredDocuments,
      professionalOnboardingCompleted: contractor?.professionalOnboardingCompleted ?? false,
      professionalOnboardingSkipped: contractor?.professionalOnboardingSkipped ?? false,
    };
  }

  async getPublicContractorSummary(contractorId: string) {
    const contractor = await this.prisma.contractor.findUnique({
      where: { id: contractorId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            pictureUrl: true,
          },
        },
      },
    });
    if (!contractor) {
      throw new NotFoundException('Contractor not found');
    }

    return {
      id: contractor.id,
      userId: contractor.userId,
      fullName: contractor.user?.fullName || contractor.name || 'General Contractor',
      pictureUrl: contractor.user?.pictureUrl || contractor.imageUrl || null,
      specialty: this.buildContractorSpecialtyDisplay({
        category: contractor.specialtyCategory as GCSpecialtyCategory | null,
        tags: contractor.specialtyTags || [],
        fallback: contractor.specialty || 'General Contractor',
      }),
      specialtyCategory: (contractor.specialtyCategory as GCSpecialtyCategory | null) || null,
      rating: contractor.rating ?? 0,
      reviews: contractor.reviews ?? 0,
      reviewLink: this.buildContractorReviewLink(contractor.id),
    };
  }

  async getCertificationsForUser(userId: string): Promise<any[]> {
    try {
      const contractor = await this.prisma.contractor.findUnique({
        where: { userId },
      });
      if (!contractor) return [];
      const model = this.prisma.contractorCertification;
      if (!model?.findMany) return [];
      const certs = await model.findMany({
        where: { contractorId: contractor.id },
        orderBy: { createdAt: 'desc' },
      });
      return certs || [];
    } catch {
      return [];
    }
  }

  async updateGCProfile(
    userId: string,
    data: {
      experienceYears?: number;
      location?: string;
      stateLabel?: string;
      lgaLabel?: string;
      specialtyCategory?: GCSpecialtyCategory;
      specialtyTags?: string[];
      professionalOnboardingCompleted?: boolean;
      professionalOnboardingSkipped?: boolean;
    },
  ) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const updateData: any = {};
    if (typeof data.experienceYears === 'number' && data.experienceYears >= 0) {
      updateData.experienceYears = data.experienceYears;
    }
    const hasStructuredLocation =
      typeof data.stateLabel === 'string' || typeof data.lgaLabel === 'string';
    if (hasStructuredLocation) {
      const stateLabel = typeof data.stateLabel === 'string' ? data.stateLabel.trim() : '';
      const rawLga = typeof data.lgaLabel === 'string' ? data.lgaLabel.trim() : '';
      if (!stateLabel || !NIGERIA_STATE_LGAS[stateLabel]) {
        throw new BadRequestException('Choose a valid Nigerian state.');
      }
      if (!rawLga) {
        throw new BadRequestException('Choose the area (LGA) where you work.');
      }
      const resolvedLga = resolvePopularAreaToLga(stateLabel, rawLga) || rawLga;
      if (!isValidStateLga(stateLabel, resolvedLga) && !isValidStateLga(stateLabel, rawLga)) {
        throw new BadRequestException('Choose a valid area for that state.');
      }
      const lgaLabel = isValidStateLga(stateLabel, resolvedLga) ? resolvedLga : rawLga;
      updateData.stateLabel = stateLabel;
      updateData.lgaLabel = lgaLabel;
      const composed = composeLocationLabel(rawLga, stateLabel);
      updateData.location =
        typeof data.location === 'string' && data.location.trim()
          ? data.location.trim()
          : composed;
    } else if (typeof data.location === 'string') {
      const location = data.location.trim();
      updateData.location = location || null;
      if (location) {
        const parsed = parseLocationToStateLga(location);
        if (parsed.stateLabel) updateData.stateLabel = parsed.stateLabel;
        if (parsed.lgaLabel) updateData.lgaLabel = parsed.lgaLabel;
      }
    }
    if (data.specialtyCategory || (data.specialtyTags && data.specialtyTags.length > 0)) {
      const specialtyCategory = data.specialtyCategory;
      if (!specialtyCategory || !GC_SPECIALTY_LABELS[specialtyCategory]) {
        throw new BadRequestException('Choose the kind of work you take on.');
      }
      const specialtyTags = this.normalizeSpecialtyTags(data.specialtyTags);
      if (specialtyTags.length === 0) {
        throw new BadRequestException('Choose at least one kind of job you can do.');
      }
      updateData.specialtyCategory = specialtyCategory;
      updateData.specialtyTags = specialtyTags;
      updateData.specialty = this.buildContractorSpecialtyDisplay({
        category: specialtyCategory,
        tags: specialtyTags,
        fallback: GC_SPECIALTY_LABELS[specialtyCategory],
      });
    }
    if (typeof data.professionalOnboardingCompleted === 'boolean') {
      updateData.professionalOnboardingCompleted = data.professionalOnboardingCompleted;
    }
    if (typeof data.professionalOnboardingSkipped === 'boolean') {
      updateData.professionalOnboardingSkipped = data.professionalOnboardingSkipped;
    }
    if (Object.keys(updateData).length === 0) {
      return this.getGCProfile(userId);
    }
    await this.prisma.contractor.update({
      where: { id: contractor.id },
      data: updateData,
    });
    return this.getGCProfile(userId);
  }

  async listCertifications(userId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const certs = await this.prisma.contractorCertification.findMany({
      where: { contractorId: contractor.id },
      orderBy: { createdAt: 'desc' },
    });
    return certs.map((c: any) => ({
      id: c.id,
      name: c.name,
      fileUrl: c.fileUrl,
      documentType: c.documentType ?? null,
      expiryYear: c.expiryYear,
      createdAt: c.createdAt,
    }));
  }

  async getGCVerificationStatus(userId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    if (contractor.type !== 'general_contractor') {
      throw new ForbiddenException('Only general contractors can manage verification documents');
    }
    return this.stripAdminIdentity(await this.getVerificationDocumentStatus(contractor.id));
  }

  async upsertGCVerificationDocument(userId: string, data: UpsertVerificationDocumentDto) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    if (contractor.type !== 'general_contractor') {
      throw new ForbiddenException('Only general contractors can manage verification documents');
    }

    const definition = GC_VERIFICATION_REQUIRED_DOCUMENTS.find(
      (doc) => doc.type === data.documentType,
    );
    if (!definition) {
      throw new BadRequestException('Invalid verification document type');
    }

    const fileUrl = data.fileUrl?.trim();
    if (!fileUrl) {
      throw new BadRequestException('fileUrl is required');
    }

    const created = await this.putVerificationDocument(
      contractor.id,
      data.documentType,
      { fileUrl, expiryYear: data.expiryYear, uploaderKind: 'contractor' },
      { kind: 'contractor', userId },
    );

    const status = await this.getVerificationDocumentStatus(contractor.id);
    return {
      uploadedDocument: {
        id: created.id,
        name: created.name,
        documentType: created.documentType,
        fileUrl: created.fileUrl,
        expiryYear: created.expiryYear,
      },
      ...status,
    };
  }

  async createCertification(
    userId: string,
    data: { name: string; fileUrl: string; expiryYear?: string },
  ) {
    const model = this.prisma.contractorCertification;
    if (!model?.create) {
      throw new BadRequestException(
        'Certifications are not available. Run: npx prisma generate && npx prisma migrate deploy',
      );
    }
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    if (!data?.name?.trim()) {
      throw new BadRequestException('Certification name is required');
    }
    if (!data?.fileUrl?.trim()) {
      throw new BadRequestException('File URL is required');
    }
    const created = await model.create({
      data: {
        contractorId: contractor.id,
        name: data.name.trim(),
        fileUrl: this.normalizeAssetUrl(data.fileUrl),
        expiryYear: data.expiryYear?.trim() || null,
      },
    });
    return {
      id: created.id,
      name: created.name,
      fileUrl: created.fileUrl,
      expiryYear: created.expiryYear,
      createdAt: created.createdAt,
    };
  }

  async deleteCertification(userId: string, certificationId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const cert = await this.prisma.contractorCertification.findFirst({
      where: { id: certificationId, contractorId: contractor.id },
    });
    if (!cert) {
      throw new NotFoundException('Certification not found');
    }
    if (cert.documentType) {
      await this.prisma.$transaction(async (tx: any) => {
        await this.archiveCertificationRows(tx, contractor.id, cert.documentType, 'deleted', 'contractor', userId);
      });
      return;
    }
    await this.prisma.contractorCertification.delete({
      where: { id: certificationId },
    });
  }

  async adminListGCs() {
    const contractors = await this.prisma.contractor.findMany({
      where: { type: 'general_contractor' },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            pictureUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return contractors.map((c: any) => ({
      id: c.id,
      userId: c.userId,
      name: c.name,
      specialty: this.buildContractorSpecialtyDisplay({
        category: c.specialtyCategory as GCSpecialtyCategory | null,
        fallback: c.specialty,
      }),
      specialtyCategory: c.specialtyCategory || null,
      specialtyTags: c.specialtyTags || [],
      location: c.location,
      experienceYears: c.experienceYears,
      rating: c.rating,
      reviews: c.reviews,
      reviewLink: this.buildContractorReviewLink(c.id),
      projects: c.projects,
      verified: c.user?.verified ?? c.verified,
      imageUrl: c.imageUrl,
      user: c.user,
      pictureUrl: c.user?.pictureUrl ?? c.imageUrl,
    }));
  }

  /** Admin: list GCs who have opened an account (Contractor record) but are not yet verified */
  async adminListUnverifiedGCs() {
    const contractors = await this.prisma.contractor.findMany({
      where: {
        type: 'general_contractor',
        user: { is: { role: 'general_contractor' } },
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            pictureUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const contractorIds = contractors.map((c: any) => c.id);
    const documentsByContractor = await this.getVerificationDocumentsByContractor(contractorIds);
    const adminIds = new Set<string>();
    for (const status of Object.values(documentsByContractor) as any[]) {
      for (const doc of status?.requiredDocuments || []) {
        if (doc.uploadedByAdmin?.id) adminIds.add(doc.uploadedByAdmin.id);
        if (doc.reviewedByAdmin?.id) adminIds.add(doc.reviewedByAdmin.id);
      }
    }
    const admins = adminIds.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...adminIds] } },
          select: { id: true, fullName: true, email: true },
        })
      : [];
    const adminNames = new Map(admins.map((admin: any) => [admin.id, admin.fullName || admin.email || null]));
    const historyRows = contractorIds.length && this.prisma.contractorCertificationHistory?.groupBy
      ? await this.prisma.contractorCertificationHistory.groupBy({
          by: ['contractorId', 'documentType'],
          where: { contractorId: { in: contractorIds } },
          _count: { _all: true },
        })
      : [];
    const historyCounts = new Map(
      historyRows.map((row: any) => [`${row.contractorId}:${row.documentType}`, row._count?._all || row._count || 0]),
    );
    for (const [contractorId, status] of Object.entries(documentsByContractor) as [string, any][]) {
      for (const doc of status?.requiredDocuments || []) {
        if (doc.uploadedByAdmin?.id) doc.uploadedByAdmin.name = adminNames.get(doc.uploadedByAdmin.id) || null;
        if (doc.reviewedByAdmin?.id) doc.reviewedByAdmin.name = adminNames.get(doc.reviewedByAdmin.id) || null;
        doc.historyCount = historyCounts.get(`${contractorId}:${doc.type}`) || 0;
      }
    }
    return contractors.map((c: any) => ({
      id: c.id,
      userId: c.userId,
      name: c.name,
      specialty: this.buildContractorSpecialtyDisplay({
        category: c.specialtyCategory as GCSpecialtyCategory | null,
        fallback: c.specialty,
      }),
      specialtyCategory: c.specialtyCategory || null,
      specialtyTags: c.specialtyTags || [],
      location: c.location,
      email: c.user?.email,
      user: c.user,
      verified: c.verified || c.user?.verified || false,
      createdAt: c.createdAt,
      documents: documentsByContractor[c.id]?.uploadedDocuments.map((doc) => doc.name) ?? [],
      verificationDocuments: documentsByContractor[c.id]?.requiredDocuments ?? [],
      missingRequiredDocuments: documentsByContractor[c.id]?.missingRequiredDocuments ?? [],
      uploadedRequiredDocumentCount: documentsByContractor[c.id]?.uploadedRequiredCount ?? 0,
      requiredDocumentCount: documentsByContractor[c.id]?.totalRequiredCount ?? 0,
      hasUploadedAllVerificationDocuments:
        documentsByContractor[c.id]?.hasUploadedAllRequiredDocuments ?? false,
    }));
  }

  private async getVerificationDocumentsByContractor(contractorIds: string[]) {
    if (contractorIds.length === 0) return {};
    try {
      const model = this.prisma.contractorCertification;
      if (!model?.findMany) return {};
      const certs = await model.findMany({
        where: { contractorId: { in: contractorIds } },
        select: {
          id: true,
          contractorId: true,
          name: true,
          fileUrl: true,
          expiryYear: true,
          documentType: true,
          createdAt: true,
          reviewStatus: true,
          uploaderKind: true,
          uploadedByAdminId: true,
          uploadSource: true,
          receivedOn: true,
          reviewedAt: true,
          reviewedByAdminId: true,
        },
        orderBy: { createdAt: 'desc' },
      });
      const answers = await this.prisma.contractorDocumentAnswer.findMany({
        where: { contractorId: { in: contractorIds } },
        select: { contractorId: true, documentType: true, answer: true },
      });
      const answersByContractor: Record<string, { documentType: string; answer: string }[]> = {};
      for (const answer of answers) {
        if (!answersByContractor[answer.contractorId]) answersByContractor[answer.contractorId] = [];
        answersByContractor[answer.contractorId].push(answer);
      }
      const grouped: Record<string, any[]> = {};
      for (const c of certs) {
        if (!grouped[c.contractorId]) grouped[c.contractorId] = [];
        grouped[c.contractorId].push(c);
      }
      const result: Record<string, any> = {};
      for (const contractorId of contractorIds) {
        result[contractorId] = this.buildVerificationStatus(
          grouped[contractorId] ?? [],
          answersByContractor[contractorId] ?? [],
        );
      }
      return result;
    } catch {
      return {};
    }
  }

  /** Admin: approve (verify) a GC */
  async adminVerifyGC(userId: string, options?: { force?: boolean }) {
    return this.adminSetGCVerification(userId, true, options);
  }

  /** Admin: set GC verification state with optional force override */
  async adminSetGCVerification(
    userId: string,
    verified: boolean,
    options?: {
      force?: boolean;
      specialtyCategory?: GCSpecialtyCategory;
      specialtyTags?: string[];
    },
  ) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    if (contractor.type !== 'general_contractor') {
      throw new BadRequestException('Only general contractors can be approved in this flow');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, verified: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const verification = await this.getVerificationDocumentStatus(contractor.id);
    const isForce = !!options?.force;
    const normalizedTags = this.normalizeSpecialtyTags(options?.specialtyTags || []);
    const specialtyCategory = options?.specialtyCategory;
    const shouldUpdateSpecialty = !!specialtyCategory || normalizedTags.length > 0;

    if (shouldUpdateSpecialty) {
      if (!specialtyCategory) {
        throw new BadRequestException('specialtyCategory is required when setting specialty tags');
      }
      if (normalizedTags.length === 0) {
        throw new BadRequestException('At least one specialty tag must be selected');
      }
    }

    const isVerificationTransition = verified && !user.verified;
    if (isVerificationTransition && !verification.hasUploadedAllRequiredDocuments && !isForce) {
      throw new BadRequestException(
        `This GC has not uploaded all required verification documents. Missing: ${verification.missingRequiredDocuments.join(', ')}`,
      );
    }

    await this.prisma.contractor.update({
      where: { id: contractor.id },
      data: {
        verified,
        ...(isVerificationTransition ? { verifiedAt: new Date() } : !verified ? { verifiedAt: null } : {}),
        ...(shouldUpdateSpecialty
          ? {
              specialtyCategory,
              specialtyTags: normalizedTags,
              specialty: this.buildContractorSpecialtyDisplay({
                category: specialtyCategory,
                fallback: GC_SPECIALTY_LABELS[specialtyCategory],
              }),
            }
          : {}),
      },
    });
    await this.prisma.user.update({
      where: { id: userId },
      data: { verified },
    });

    // Notify only on verification state transitions.
    if (!user.verified && verified) {
      const finalCategory =
        specialtyCategory || (contractor.specialtyCategory as GCSpecialtyCategory | null);
      const finalTags =
        normalizedTags.length > 0 ? normalizedTags : contractor.specialtyTags || [];
      const verifiedSpecialty = this.formatVerifiedSpecialtyForEmail({
        category: finalCategory,
        tags: finalTags,
        fallback: contractor.specialty || 'General Contractor',
      });

      await this.wsService.sendNotification(userId, {
        type: 'account_verified',
        title: 'Account Verified',
        message:
          'Your account has been verified. You can now upload plans and receive project requests.',
        data: {
          role: 'general_contractor',
          verified: true,
          specialty: verifiedSpecialty,
        },
      });
    } else if (user.verified && !verified) {
      await this.wsService.sendNotification(userId, {
        type: 'account_unverified',
        title: 'Account Unverified',
        message:
          'Your account has been unverified. You will be contacted by the admin on how to get verified again.',
        data: {
          role: 'general_contractor',
          verified: false,
        },
      });
    }

    return {
      success: true,
      verified,
      forced: verified ? isForce : false,
      specialtyCategory:
        specialtyCategory ||
        (contractor.specialtyCategory as GCSpecialtyCategory | null) ||
        null,
      specialtyTags:
        normalizedTags.length > 0
          ? normalizedTags
          : (contractor.specialtyTags || []),
      hasUploadedAllVerificationDocuments: verification.hasUploadedAllRequiredDocuments,
      missingRequiredDocuments: verification.missingRequiredDocuments,
    };
  }

  /**
   * Get contractor by userId (for GC). Throws if not found.
   */
  private async getContractorByUserIdOrThrow(userId: string) {
    const contractor = await this.prisma.contractor.findUnique({
      where: { userId },
    });
    if (!contractor) {
      throw new NotFoundException('Contractor profile not found. Please complete onboarding.');
    }
    return contractor;
  }

  private buildVerificationStatus(
    records: any[],
    answers: { documentType: string; answer: string }[] = [],
  ) {
    const byType = new Map<GCVerificationDocumentType, any>();
    for (const record of records) {
      if (record.documentType && !byType.has(record.documentType)) {
        byType.set(record.documentType as GCVerificationDocumentType, record);
      }
    }
    const answerByType = new Map(answers.map((row) => [row.documentType, row.answer]));

    const requiredDocuments = GC_VERIFICATION_REQUIRED_DOCUMENTS.map((required) => {
      const uploaded = byType.get(required.type);
      const answer = (answerByType.get(required.type) as ProofAnswerValue | undefined) || null;
      const reviewStatus = (uploaded?.reviewStatus as 'unchecked' | 'passed' | 'failed' | undefined) || 'unchecked';
      return {
        type: required.type,
        title: required.title,
        description: required.description,
        uploaded: !!uploaded,
        fileUrl: uploaded?.fileUrl ?? null,
        expiryYear: uploaded?.expiryYear ?? null,
        uploadedAt: uploaded?.createdAt ?? null,
        answer,
        reviewStatus: uploaded ? reviewStatus : (answer ? 'unchecked' : null),
        uploaderKind: uploaded?.uploaderKind ?? null,
        uploadSource: uploaded?.uploadSource ?? null,
        receivedOn: uploaded?.receivedOn ?? null,
        reviewedAt: uploaded?.reviewedAt ?? null,
        uploadedByAdmin: uploaded?.uploadedByAdminId ? { id: uploaded.uploadedByAdminId } : null,
        reviewedByAdmin: uploaded?.reviewedByAdminId ? { id: uploaded.reviewedByAdminId } : null,
        // legacy field: a file is not a sign anything was checked, and it is not a gate.
        status: deriveProofStatus({
          answer,
          hasFile: !!uploaded,
          reviewStatus: uploaded ? reviewStatus : null,
        }),
      };
    });

    const uploadedRequiredCount = requiredDocuments.filter((doc) => doc.uploaded).length;
    const missingRequiredDocuments = requiredDocuments
      .filter((doc) => !doc.uploaded)
      .map((doc) => doc.title);

    return {
      requiredDocuments,
      uploadedRequiredCount,
      totalRequiredCount: requiredDocuments.length,
      missingRequiredDocuments,
      // legacy; not a gate; not a sign anything was checked
      hasUploadedAllRequiredDocuments: missingRequiredDocuments.length === 0,
      uploadedDocuments: records.map((record) => ({
        id: record.id,
        name: record.name,
        documentType: record.documentType ?? null,
        fileUrl: record.fileUrl,
        expiryYear: record.expiryYear ?? null,
        createdAt: record.createdAt,
        uploaderKind: record.uploaderKind ?? null,
        uploadSource: record.uploadSource ?? null,
      })),
    };
  }

  private async getVerificationDocumentStatus(contractorId?: string | null) {
    if (!contractorId) {
      return this.buildVerificationStatus([]);
    }
    const model = this.prisma.contractorCertification;
    if (!model?.findMany) {
      return this.buildVerificationStatus([]);
    }
    const records = await model.findMany({
      where: { contractorId },
      orderBy: { createdAt: 'desc' },
    });
    const answerModel = (this.prisma as any).contractorDocumentAnswer;
    const answers = answerModel?.findMany
      ? await answerModel.findMany({ where: { contractorId } })
      : [];
    return this.buildVerificationStatus(records ?? [], answers ?? []);
  }

  private async upsertDocumentAnswer(contractorId: string, documentType: string, answer: ProofAnswerValue) {
    const model = (this.prisma as any).contractorDocumentAnswer;
    if (!model?.upsert) return;
    await model.upsert({
      where: { contractorId_documentType: { contractorId, documentType } },
      create: { contractorId, documentType, answer },
      update: { answer, answeredAt: new Date() },
    });
  }

  async answerVerificationDocument(userId: string, documentType: string, answer: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    if (contractor.type !== 'general_contractor') {
      throw new ForbiddenException('Only general contractors can manage verification documents');
    }
    const definition = GC_VERIFICATION_REQUIRED_DOCUMENTS.find((doc) => doc.type === documentType);
    if (!definition) throw new BadRequestException('Invalid verification document type');
    if (!['added', 'not_have', 'not_applicable'].includes(answer)) {
      throw new BadRequestException('Invalid proof answer');
    }
    await this.upsertDocumentAnswer(contractor.id, documentType, answer as ProofAnswerValue);
    return this.getVerificationDocumentStatus(contractor.id);
  }

  async reviewVerificationDocument(userId: string, documentType: string, status: string, adminId: string) {
    if (!['unchecked', 'passed', 'failed'].includes(status)) {
      throw new BadRequestException('Invalid review status');
    }
    const contractor = await this.prisma.contractor.findFirst({ where: { userId } });
    if (!contractor) throw new NotFoundException('Contractor not found');
    const record = await this.prisma.contractorCertification.findFirst({
      where: { contractorId: contractor.id, documentType },
      orderBy: { createdAt: 'desc' },
    });
    if (!record) throw new NotFoundException('No file of that type');
    await this.prisma.contractorCertification.update({
      where: { id: record.id },
      data: {
        reviewStatus: status as any,
        reviewedByAdminId: adminId,
        reviewedAt: new Date(),
      },
    });
    return this.getVerificationDocumentStatus(contractor.id);
  }

  async assertAdminCanAttach(userId: string, documentType: string) {
    const contractor = await this.prisma.contractor.findFirst({ where: { userId } });
    if (!contractor) throw new NotFoundException('Contractor not found');
    if (contractor.type !== 'general_contractor') {
      throw new BadRequestException('Only general contractors have verification document slots');
    }
    if (!GC_VERIFICATION_REQUIRED_DOCUMENTS.some((doc) => doc.type === documentType)) {
      throw new BadRequestException('Invalid verification document type');
    }
    return contractor;
  }

  async adminAttachVerificationDocument(
    userId: string,
    documentType: string,
    data: { fileUrl: string; uploadSource: string; uploadSourceNote?: string; receivedOn?: string; expiryYear?: string },
    adminId: string,
  ) {
    const contractor = await this.assertAdminCanAttach(userId, documentType);
    const uploadSource = String(data.uploadSource || '').trim();
    if (!uploadSource) throw new BadRequestException('Say where this file came from');
    if (uploadSource.length > 120) throw new BadRequestException('Say where this file came from in 120 characters or less');
    const uploadSourceNote = String(data.uploadSourceNote || '').trim();
    if (uploadSourceNote.length > 500) throw new BadRequestException('Keep the note to 500 characters');
    let receivedOn: string | undefined;
    if (String(data.receivedOn || '').trim()) {
      const parsed = new Date(String(data.receivedOn).trim());
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException('Enter the date we received it');
      if (parsed.getTime() > Date.now()) throw new BadRequestException('The date we received it cannot be in the future');
      receivedOn = parsed.toISOString();
    }
    const created = await this.putVerificationDocument(
      contractor.id,
      documentType,
      {
        fileUrl: data.fileUrl,
        expiryYear: data.expiryYear,
        uploaderKind: 'admin',
        uploadedByAdminId: adminId,
        uploadSource,
        uploadSourceNote: uploadSourceNote || undefined,
        receivedOn,
      },
      { kind: 'admin', userId: adminId },
    );
    const status = await this.getVerificationDocumentStatus(contractor.id);
    return {
      uploadedDocument: {
        id: created.id,
        name: created.name,
        documentType: created.documentType,
        fileUrl: created.fileUrl,
        expiryYear: created.expiryYear,
      },
      ...status,
    };
  }

  async adminVerificationDocumentHistory(userId: string, documentType: string) {
    const contractor = await this.prisma.contractor.findFirst({ where: { userId } });
    if (!contractor) throw new NotFoundException('Contractor not found');
    const rows = await this.prisma.contractorCertificationHistory.findMany({
      where: { contractorId: contractor.id, documentType },
      orderBy: { endedAt: 'desc' },
    });
    const adminIds = [...new Set(rows.flatMap((row: any) => [row.uploadedByAdminId, row.reviewedByAdminId].filter(Boolean)))];
    const admins = adminIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: adminIds } },
          select: { id: true, fullName: true, email: true },
        })
      : [];
    const names = new Map(admins.map((admin: any) => [admin.id, admin.fullName || admin.email || null]));
    return rows.map((row: any) => ({
      id: row.id,
      fileUrl: row.fileUrl,
      name: row.name,
      documentType: row.documentType,
      uploaderKind: row.uploaderKind,
      uploadSource: row.uploadSource,
      uploadSourceNote: row.uploadSourceNote,
      receivedOn: row.receivedOn,
      uploadedByAdmin: row.uploadedByAdminId ? { id: row.uploadedByAdminId, name: names.get(row.uploadedByAdminId) || null } : null,
      reviewStatus: row.reviewStatus,
      reviewedAt: row.reviewedAt,
      reviewedByAdmin: row.reviewedByAdminId ? { id: row.reviewedByAdminId, name: names.get(row.reviewedByAdminId) || null } : null,
      originalCreatedAt: row.originalCreatedAt,
      endedAt: row.endedAt,
      endedReason: row.endedReason,
      endedByKind: row.endedByKind,
    }));
  }

  private async archiveCertificationRows(
    tx: any,
    contractorId: string,
    documentType: string,
    endedReason: string,
    endedByKind: 'contractor' | 'admin',
    endedByUserId?: string,
  ) {
    const rows = await tx.contractorCertification.findMany({
      where: { contractorId, documentType },
    });
    for (const row of rows) {
      await tx.contractorCertificationHistory.create({
        data: {
          certificationId: row.id,
          contractorId: row.contractorId,
          documentType: row.documentType,
          name: row.name,
          fileUrl: row.fileUrl,
          expiryYear: row.expiryYear ?? null,
          reviewStatus: row.reviewStatus || 'unchecked',
          reviewedByAdminId: row.reviewedByAdminId ?? null,
          reviewedAt: row.reviewedAt ?? null,
          uploaderKind: row.uploaderKind || 'contractor',
          uploadedByAdminId: row.uploadedByAdminId ?? null,
          uploadSource: row.uploadSource ?? null,
          uploadSourceNote: row.uploadSourceNote ?? null,
          receivedOn: row.receivedOn ?? null,
          originalCreatedAt: row.createdAt,
          endedReason,
          endedByKind,
          endedByUserId: endedByUserId || null,
        },
      });
    }
    if (rows.length) {
      await tx.contractorCertification.deleteMany({
        where: { contractorId, documentType },
      });
    }
  }

  private async putVerificationDocument(
    contractorId: string,
    documentType: string,
    data: {
      fileUrl: string;
      expiryYear?: string | null;
      uploaderKind: 'contractor' | 'admin';
      uploadedByAdminId?: string;
      uploadSource?: string;
      uploadSourceNote?: string;
      receivedOn?: string;
    },
    actor: { kind: 'contractor' | 'admin'; userId: string },
  ) {
    const definition = GC_VERIFICATION_REQUIRED_DOCUMENTS.find((doc) => doc.type === documentType);
    if (!definition) throw new BadRequestException('Invalid verification document type');
    const created = await this.prisma.$transaction(async (tx: any) => {
      await this.archiveCertificationRows(tx, contractorId, documentType, 'replaced', actor.kind, actor.userId);
      return tx.contractorCertification.create({
        data: {
          contractorId,
          name: definition.title,
          documentType,
          fileUrl: this.normalizeAssetUrl(data.fileUrl),
          expiryYear: data.expiryYear?.trim() || null,
          uploaderKind: data.uploaderKind,
          uploadedByAdminId: data.uploadedByAdminId || null,
          uploadSource: data.uploadSource?.trim() || null,
          uploadSourceNote: data.uploadSourceNote?.trim() || null,
          receivedOn: data.receivedOn ? new Date(data.receivedOn) : null,
        },
      });
    });
    await this.upsertDocumentAnswer(contractorId, documentType, 'added');
    return created;
  }

  private stripAdminIdentity(status: any) {
    const hide = (doc: any) => {
      if (!doc || typeof doc !== 'object') return doc;
      const { uploadedByAdmin, reviewedByAdmin, historyCount, ...rest } = doc;
      return rest;
    };
    return {
      ...status,
      requiredDocuments: (status?.requiredDocuments || []).map(hide),
      uploadedDocuments: (status?.uploadedDocuments || []).map(hide),
    };
  }

  async listBankAccounts(userId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const accounts = await this.prisma.bankAccount.findMany({
      where: { contractorId: contractor.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return accounts.map((a) => ({
      id: a.id,
      bankName: a.bankName,
      accountOwnerName: a.accountOwnerName,
      isDefault: a.isDefault,
      maskedAccountNumber: `****${a.accountNumber.slice(-4)}`,
    }));
  }

  /** Admin-only: returns full account numbers for fund transfers */
  async adminListBankAccounts(userId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const accounts = await this.prisma.bankAccount.findMany({
      where: { contractorId: contractor.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return accounts.map((a) => ({
      id: a.id,
      bankName: a.bankName,
      accountNumber: a.accountNumber,
      accountOwnerName: a.accountOwnerName,
      isDefault: a.isDefault,
    }));
  }

  async getBankAccount(userId: string, accountId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const account = await this.prisma.bankAccount.findFirst({
      where: { id: accountId, contractorId: contractor.id },
    });
    if (!account) {
      throw new NotFoundException('Bank account not found');
    }
    return {
      id: account.id,
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      accountOwnerName: account.accountOwnerName,
      isDefault: account.isDefault,
      maskedAccountNumber: `****${account.accountNumber.slice(-4)}`,
    };
  }

  async updateBankAccount(userId: string, accountId: string, data: { bankName?: string; accountNumber?: string; accountOwnerName?: string }) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const account = await this.prisma.bankAccount.findFirst({
      where: { id: accountId, contractorId: contractor.id },
    });
    if (!account) {
      throw new NotFoundException('Bank account not found');
    }
    const updateData: any = {};
    if (typeof data.bankName === 'string' && data.bankName.trim()) updateData.bankName = data.bankName.trim();
    if (typeof data.accountNumber === 'string' && data.accountNumber.trim()) updateData.accountNumber = data.accountNumber.trim();
    if (typeof data.accountOwnerName === 'string' && data.accountOwnerName.trim()) updateData.accountOwnerName = data.accountOwnerName.trim();
    if (Object.keys(updateData).length === 0) {
      return this.getBankAccount(userId, accountId);
    }
    const updated = await this.prisma.bankAccount.update({
      where: { id: accountId },
      data: updateData,
    });
    return {
      id: updated.id,
      bankName: updated.bankName,
      accountOwnerName: updated.accountOwnerName,
      isDefault: updated.isDefault,
      maskedAccountNumber: `****${updated.accountNumber.slice(-4)}`,
    };
  }

  async createBankAccount(userId: string, data: { bankName: string; accountNumber: string; accountOwnerName: string; isDefault?: boolean }) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const count = await this.prisma.bankAccount.count({
      where: { contractorId: contractor.id },
    });
    if (count >= 2) {
      throw new BadRequestException('You can add up to 2 bank accounts. Remove one first to add another.');
    }
    const isDefault = data.isDefault ?? count === 0;
    if (isDefault) {
      await this.prisma.bankAccount.updateMany({
        where: { contractorId: contractor.id },
        data: { isDefault: false },
      });
    }
    const created = await this.prisma.bankAccount.create({
      data: {
        contractorId: contractor.id,
        bankName: data.bankName.trim(),
        accountNumber: data.accountNumber.trim(),
        accountOwnerName: data.accountOwnerName.trim(),
        isDefault,
      },
    });
    return {
      id: created.id,
      bankName: created.bankName,
      accountOwnerName: created.accountOwnerName,
      isDefault: created.isDefault,
      maskedAccountNumber: `****${created.accountNumber.slice(-4)}`,
    };
  }

  async deleteBankAccount(userId: string, accountId: string) {
    const contractor = await this.getContractorByUserIdOrThrow(userId);
    const account = await this.prisma.bankAccount.findFirst({
      where: { id: accountId, contractorId: contractor.id },
    });
    if (!account) {
      throw new NotFoundException('Bank account not found');
    }
    await this.prisma.bankAccount.delete({
      where: { id: accountId },
    });
    if (account.isDefault) {
      const remaining = await this.prisma.bankAccount.findFirst({
        where: { contractorId: contractor.id },
      });
      if (remaining) {
        await this.prisma.bankAccount.update({
          where: { id: remaining.id },
          data: { isDefault: true },
        });
      }
    }
    return { deleted: true };
  }

  /**
   * Earnings for a GC. Paid to you is payout lines only. project.spent is not used.
   */
  async getGCEarnings(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: { generalContractorId: userId },
      include: {
        homeowner: { select: { fullName: true } },
        stages: {
          orderBy: { order: 'asc' },
          include: {
            materials: true,
            teamMembers: true,
            contractorPayouts: { select: { amount: true, voidedAt: true } },
          },
        },
        payments: {
          where: { status: { in: ['completed', 'refunded'] } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    return projects.map((p: any) => {
      const money = summarizeJobMoney({
        budget: p.budget || 0,
        stages: p.stages || [],
        payments: p.payments || [],
      });
      const materialsTotal = (p.stages || []).reduce(
        (sum: number, s: any) =>
          sum +
          (s.materials || [])
            .filter((m: any) => m.status !== 'rejected')
            .reduce((mSum: number, m: any) => mSum + (m.totalPrice || 0), 0),
        0,
      );
      const teamTotal = (p.stages || []).reduce(
        (sum: number, s: any) =>
          sum +
          (s.teamMembers || [])
            .filter((t: any) => t.payStatus !== 'rejected')
            .reduce((tSum: number, t: any) => tSum + (t.dailyRate || 0) * teamDayCount(t.startDate, t.endDate), 0),
        0,
      );
      const completedStages = (p.stages || []).filter((s: any) => s.status === 'completed');
      const stageBreakdown = completedStages.map((s: any) => ({
        name: s.name,
        status: s.status,
      }));

      const fundedPrice = fundedContractorPrice({
        paymentModel: p.paymentModel,
        budget: money.fullJobPrice,
        stages: p.stages || [],
      });
      const profit = Math.max(0, Math.round((fundedPrice - money.paidToShops - money.paidToTeamMembers) * 100) / 100);
      const fundedLeft = Math.max(0, Math.round((fundedPrice - money.moneyMoved) * 100) / 100);

      return {
        id: p.id,
        name: p.name,
        status: p.status,
        paymentModel: p.paymentModel || null,
        profit,
        budget: money.fullJobPrice,
        earned: money.paidToYou,
        pending: fundedLeft,
        paidToYou: money.paidToYou,
        leftOnThisJob: fundedLeft,
        fullJobPrice: fundedPrice,
        paidToShops: money.paidToShops,
        paidToTeamMembers: money.paidToTeamMembers,
        progress: p.progress || 0,
        currentStage: p.currentStage,
        dueDate: p.dueDate,
        startDate: p.startDate,
        clientName: p.homeowner?.fullName || 'Unknown',
        materialsTotal,
        teamTotal,
        recordedCosts: materialsTotal + teamTotal,
        stageBreakdown,
        payments: (p.payments || []).map((pay: any) => ({
          id: pay.id,
          amount: pay.amount,
          method: pay.method,
          stageId: pay.stageId,
          createdAt: pay.createdAt,
        })),
      };
    });
  }
}


