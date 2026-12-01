import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { BUSINESS_SIGNUP_SOURCES, businessSignalsFor, realHomeownerWhere } from './homeowner-audience';

@Injectable()
export class UsersService {
  private prisma = new PrismaClient();
  constructor(private readonly notificationsService: NotificationsService) {}

  async findAll(params: {
    page?: number;
    limit?: number;
    search?: string;
    role?: string;
    status?: string;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    const extra: Record<string, unknown> = {};

    if (params.status && params.status !== 'all') {
      if (params.status === 'active') extra.verified = true;
      else if (params.status === 'pending') extra.verified = false;
    }

    if (params.search?.trim()) {
      const search = params.search.trim().toLowerCase();
      extra.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const homeownerBaseWhere =
      params.role === 'homeowner' || !params.role ? await realHomeownerWhere(this.prisma) : null;

    if (params.role === 'homeowner' && homeownerBaseWhere) {
      where.AND = [homeownerBaseWhere, extra];
    } else {
      if (params.role) where.role = params.role;
      Object.assign(where, extra);
    }

    const [users, total, activeCount, pendingCount] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          verified: true,
          signupSource: true,
          signupListingName: true,
          updatedAt: true,
          _count: {
            select: { homeownerProjects: true },
          },
          homeownerProjects: {
            take: 1,
            orderBy: { updatedAt: 'desc' },
            select: {
              address: true,
              city: true,
              state: true,
              country: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
        params.role === 'homeowner' || !params.role
        ? this.prisma.user.count({ where: { AND: [homeownerBaseWhere, { verified: true }] } })
        : 0,
      params.role === 'homeowner' || !params.role
        ? this.prisma.user.count({ where: { AND: [homeownerBaseWhere, { verified: false }] } })
        : 0,
    ]);

    const suspendedCount = 0;

    const data = users.map((u) => {
      const project = u.homeownerProjects?.[0];
      const location =
        project?.city && project?.country
          ? `${project.city}, ${project.country}`
          : project?.address || project?.state || null;

      return {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        verified: u.verified,
        signupSource: u.signupSource,
        signupListingName: u.signupListingName,
        projects: u._count.homeownerProjects,
        lastActive: this.formatRelativeTime(u.updatedAt),
        location,
        status: u.verified ? 'active' : 'pending',
      };
    });

    return {
      data,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      summary:
        params.role === 'homeowner' || !params.role
          ? {
              total: activeCount + pendingCount + suspendedCount,
              active: activeCount,
              pending: pendingCount,
              suspended: suspendedCount,
            }
          : undefined,
    };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        pictureUrl: true,
        role: true,
        verified: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { homeownerProjects: true } },
        homeownerProjects: {
          take: 1,
          orderBy: { updatedAt: 'desc' },
          select: {
            address: true,
            city: true,
            state: true,
            country: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const project = user.homeownerProjects?.[0];
    const addressParts = project?.address?.split(',').map((p) => p.trim()).filter(Boolean) ?? [];
    const city = project?.city ?? (addressParts.length >= 2 ? addressParts[addressParts.length - 2] : null);
    const country = project?.country ?? (addressParts.length >= 1 ? addressParts[addressParts.length - 1] : null);

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      pictureUrl: user.pictureUrl,
      role: user.role,
      verified: user.verified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      projects: user._count.homeownerProjects,
      lastActive: this.formatRelativeTime(user.updatedAt),
      address: project?.address ?? null,
      city,
      state: project?.state ?? null,
      country,
      status: user.verified ? 'active' : 'pending',
    };
  }

  async setVerification(id: string, verified: boolean) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, fullName: true, verified: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.user.update({
      where: { id },
      data: { verified },
    });

    // Keep contractor-profile verification status aligned for GC accounts.
    if (user.role === 'general_contractor') {
      await this.prisma.contractor.updateMany({
        where: { userId: id },
        data: {
          verified,
          ...(!verified ? { verifiedAt: null } : !user.verified ? { verifiedAt: new Date() } : {}),
        },
      });
    }

    // Notify only on verification state transitions.
    if (!user.verified && verified) {
      const isGC = user.role === 'general_contractor';
      await this.notificationsService.createForUser(id, {
        type: 'account_verified',
        title: 'Account Verified',
        message: isGC
          ? 'Your account has been verified. You can now upload plans and receive project requests.'
          : 'Your account has been verified.',
        data: {
          role: user.role,
          verified: true,
        },
      });
    } else if (user.verified && !verified) {
      await this.notificationsService.createForUser(id, {
        type: 'account_unverified',
        title: 'Account Unverified',
        message:
          'Your account has been unverified. You will be contacted by the admin on how to get verified again.',
        data: {
          role: user.role,
          verified: false,
        },
      });
    }

    return this.findOne(id);
  }

  private formatRelativeTime(date: Date): string {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins} min${diffMins !== 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
    return date.toLocaleDateString();
  }

  async listBusinessReview() {
    const users = await this.prisma.user.findMany({
      where: { role: 'homeowner', businessReviewAction: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        createdAt: true,
        role: true,
        signupSource: true,
        _count: { select: { homeownerProjects: true } },
      },
    });
    const signals = await businessSignalsFor(this.prisma, users);
    return users
      .filter((user) => {
        const rows = signals.get(user.id) || [];
        return rows.length > 0 || BUSINESS_SIGNUP_SOURCES.includes(user.signupSource as (typeof BUSINESS_SIGNUP_SOURCES)[number]);
      })
      .map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        createdAt: user.createdAt,
        role: user.role,
        signupSource: user.signupSource,
        projectCount: user._count.homeownerProjects,
        signals: signals.get(user.id) || [],
      }));
  }

  async homeownerFollowUpList() {
    const where = await realHomeownerWhere(this.prisma);
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const users = await this.prisma.user.findMany({
      where: { AND: [where, { createdAt: { gte: since } }] },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        createdAt: true,
        _count: { select: { homeownerProjects: true } },
      },
    });
    return users.map((user) => ({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      createdAt: user.createdAt,
      projectCount: user._count.homeownerProjects,
    }));
  }

  async applyBusinessReview(
    id: string,
    adminId: string,
    body: { action: string; note?: string; force?: boolean },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { _count: { select: { homeownerProjects: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    const signals = (await businessSignalsFor(this.prisma, [user])).get(user.id) || [];
    const listingMatched =
      user.signupSource === 'listing_claim' || signals.some((signal) => !signal.weak && signal.listingId);
    const review = {
      businessReviewNote: body.note?.trim() || null,
      businessReviewedAt: new Date(),
      businessReviewedByAdminId: adminId,
    };
    const moves = body.action === 'move_to_contractor_app' || body.action === 'move_to_vendor';
    if (moves && user._count.homeownerProjects > 0) {
      if (!body.force || !body.note?.trim()) {
        throw new BadRequestException('This account has a homeowner project. Add a note and confirm to move it.');
      }
    }

    if (body.action === 'move_to_contractor_app') {
      await this.prisma.user.update({
        where: { id },
        data: {
          role: 'general_contractor',
          profileSetupCompleted: true,
          signupSource: listingMatched ? 'listing_claim' : 'business_account',
          businessReviewAction: 'moved_to_contractor',
          ...review,
        },
      });
      const existing = await this.prisma.contractor.findUnique({ where: { userId: id } });
      if (!existing) {
        await this.prisma.contractor.create({
          data: {
            userId: id,
            name: user.fullName?.trim() || 'General Contractor',
            specialty: 'General Contractor',
            specialtyCategory: 'general_contractor',
            specialtyTags: ['General Contractor'],
            type: 'general_contractor',
            platformKind: 'general_contractor',
            hiringFee: 0,
            rating: 0,
            reviews: 0,
            projects: 0,
            verified: false,
          },
        });
      }
    } else if (body.action === 'move_to_vendor') {
      await this.prisma.user.update({
        where: { id },
        data: {
          role: 'vendor',
          signupSource: listingMatched ? 'listing_claim' : 'business_account',
          businessReviewAction: 'moved_to_vendor',
          ...review,
        },
      });
    } else if (body.action === 'mark_business_keep_role') {
      await this.prisma.user.update({
        where: { id },
        data: {
          signupSource: 'business_account',
          businessReviewAction: 'marked_business',
          ...review,
        },
      });
    } else if (body.action === 'confirm_homeowner') {
      await this.prisma.user.update({
        where: { id },
        data: {
          businessReviewAction: 'confirmed_homeowner',
          ...review,
        },
      });
    } else {
      throw new BadRequestException('Choose what to do with this account.');
    }

    return this.prisma.user.findUnique({
      where: { id },
      include: { contractorProfile: true },
    });
  }
}
