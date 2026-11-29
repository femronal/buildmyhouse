import {
  BadRequestException,
  Body,
  Catch,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Patch,
  Post,
  Request,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MulterError } from 'multer';
import { FILE_TOO_LARGE_MESSAGE, MAX_DOC_BYTES } from '../upload/upload-types';
import { ContractorsService } from './contractors.service';
import { GCDocumentAdminUploadService } from './gc-document-admin-upload.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/rbac.guard';
import { PermissionsGuard } from '../hr/permissions/permissions.guard';
import { RequirePermissions } from '../hr/permissions/require-permissions.decorator';
import { CreateConnectAccountLinkDto } from './dto/create-connect-account-link.dto';
import { CreateBankAccountDto } from './dto/create-bank-account.dto';
import { UpsertVerificationDocumentDto } from './dto/upsert-verification-document.dto';
import { SetGCVerificationDto } from './dto/set-gc-verification.dto';

@Catch()
class VerificationUploadExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const code = exception instanceof MulterError ? exception.code : (exception as { code?: string } | null)?.code;
    if (code === 'LIMIT_FILE_SIZE') {
      response.status(413).json({
        statusCode: 413,
        message: FILE_TOO_LARGE_MESSAGE,
        error: 'Payload Too Large',
      });
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      response.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }
    const message = exception instanceof Error ? exception.message : 'Upload failed';
    response.status(500).json({ statusCode: 500, message });
  }
}

@Controller('contractors')
export class ContractorsController {
  constructor(
    private readonly contractorsService: ContractorsService,
    private readonly gcDocumentAdminUploadService: GCDocumentAdminUploadService,
  ) {}

  @Get('public/:contractorId')
  async getPublicContractorSummary(@Param('contractorId') contractorId: string) {
    return this.contractorsService.getPublicContractorSummary(contractorId);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getGCProfile(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.getGCProfile(userId);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async updateGCProfile(
    @Request() req: any,
    @Body()
    body: {
      experienceYears?: number;
      location?: string;
      stateLabel?: string;
      lgaLabel?: string;
      specialtyCategory?: 'repairer' | 'upgrader' | 'renovator' | 'general_contractor';
      specialtyTags?: string[];
      professionalOnboardingCompleted?: boolean;
      professionalOnboardingSkipped?: boolean;
    },
  ) {
    const userId = req.user.sub;
    return this.contractorsService.updateGCProfile(userId, body);
  }

  @Get('certifications')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async listCertifications(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.listCertifications(userId);
  }

  @Get('verification-documents')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getVerificationDocuments(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.getGCVerificationStatus(userId);
  }

  @Post('verification-documents')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async upsertVerificationDocument(
    @Request() req: any,
    @Body() body: UpsertVerificationDocumentDto,
  ) {
    const userId = req.user.sub;
    return this.contractorsService.upsertGCVerificationDocument(userId, body);
  }

  @Post('verification-documents/answer')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async answerVerificationDocument(
    @Request() req: any,
    @Body() body: { documentType: string; answer: string },
  ) {
    return this.contractorsService.answerVerificationDocument(req.user.sub, body.documentType, body.answer);
  }

  @Post('certifications')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async createCertification(
    @Request() req: any,
    @Body() body: { name: string; fileUrl: string; expiryYear?: string },
  ) {
    const userId = req.user.sub;
    return this.contractorsService.createCertification(userId, body);
  }

  @Delete('certifications/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async deleteCertification(@Request() req: any, @Param('id') id: string) {
    const userId = req.user.sub;
    await this.contractorsService.deleteCertification(userId, id);
  }

  @Get('bank-accounts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async listBankAccounts(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.listBankAccounts(userId);
  }

  @Get('bank-accounts/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getBankAccount(@Request() req: any, @Param('id') id: string) {
    const userId = req.user.sub;
    return this.contractorsService.getBankAccount(userId, id);
  }

  @Post('bank-accounts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async createBankAccount(@Request() req: any, @Body() body: CreateBankAccountDto) {
    const userId = req.user.sub;
    return this.contractorsService.createBankAccount(userId, body);
  }

  @Patch('bank-accounts/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async updateBankAccount(@Request() req: any, @Param('id') id: string, @Body() body: { bankName?: string; accountNumber?: string; accountOwnerName?: string }) {
    const userId = req.user.sub;
    return this.contractorsService.updateBankAccount(userId, id, body);
  }

  @Delete('bank-accounts/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async deleteBankAccount(@Request() req: any, @Param('id') id: string) {
    const userId = req.user.sub;
    return this.contractorsService.deleteBankAccount(userId, id);
  }

  @Get('recommend/:projectId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('homeowner')
  async recommendGCs(@Param('projectId') projectId: string) {
    return this.contractorsService.recommendGCs(projectId, 3);
  }

  @Post('requests/send')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('homeowner', 'general_contractor')
  async sendRequests(
    @Body() body: { 
      projectId: string; 
      contractorIds: string[];
      stageId?: string;
      workDetails?: string;
      estimatedBudget?: number;
      estimatedDuration?: string;
    },
    @Request() req: any,
  ) {
    const senderId = req.user.sub; // Get the authenticated user (GC) who is sending
    return this.contractorsService.sendProjectRequests(
      body.projectId,
      body.contractorIds,
      body.stageId,
      body.workDetails,
      body.estimatedBudget,
      body.estimatedDuration,
      senderId, // Pass the GC's ID
    );
  }

  @Get('requests/project/:projectId/accepted')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'admin')
  async getAcceptedSubcontractors(@Param('projectId') projectId: string) {
    return this.contractorsService.getAcceptedSubcontractors(projectId);
  }

  @Get('projects/accepted')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('subcontractor')
  async getAcceptedProjects(@Request() req: any) {
    const subcontractorId = req.user.sub;
    return this.contractorsService.getAcceptedProjectsForSubcontractor(subcontractorId);
  }

  @Get('requests/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'subcontractor')
  async getPendingRequests(@Request() req: any) {
    const contractorId = req.user.sub;
    return this.contractorsService.getPendingRequests(contractorId);
  }

  @Get('requests/sent')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getSentRequests(@Request() req: any) {
    const gcId = req.user.sub;
    return this.contractorsService.getSentRequests(gcId);
  }

  @Get('requests/accepted')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'subcontractor')
  async getAcceptedContractors(@Request() req: any) {
    const userId = req.user.sub;
    const userRole = req.user.role;
    
    if (userRole === 'general_contractor') {
      return this.contractorsService.getAcceptedContractorsForGC(userId);
    } else {
      // For subcontractors, get the GCs they've accepted requests from
      return this.contractorsService.getAcceptedGCsForSubcontractor(userId);
    }
  }

  @Patch('requests/:requestId/step')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'homeowner', 'admin')
  async updatePlanRequestStep(
    @Param('requestId') requestId: string,
    @Request() req: any,
    @Body() body: any,
  ) {
    return this.contractorsService.updatePlanRequestStep(
      requestId,
      { userId: req.user.sub, role: req.user.role },
      body || {},
    );
  }

  @Post('requests/:requestId/accept')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'subcontractor')
  async acceptRequest(
    @Param('requestId') requestId: string,
    @Request() req: any,
    @Body()
    body: {
      estimatedBudget?: number;
      estimatedDuration?: string;
      gcNotes?: string;
    },
  ) {
    const contractorId = req.user.sub;
    return this.contractorsService.acceptRequest(
      requestId,
      contractorId,
      body.estimatedBudget,
      body.estimatedDuration,
      body.gcNotes,
    );
  }

  @Post('requests/:requestId/agree-quote')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async agreeQuote(
    @Param('requestId') requestId: string,
    @Request() req: any,
    @Body()
    body: {
      estimatedBudget?: number;
      estimatedDuration?: string;
      gcNotes?: string;
    },
  ) {
    return this.contractorsService.agreeQuote(
      requestId,
      req.user.sub,
      body.estimatedBudget,
      body.estimatedDuration,
      body.gcNotes,
    );
  }

  @Post('requests/:requestId/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor', 'subcontractor')
  async rejectRequest(
    @Param('requestId') requestId: string,
    @Request() req: any,
    @Body() body: { reason?: string },
  ) {
    const contractorId = req.user.sub;
    return this.contractorsService.rejectRequest(
      requestId,
      contractorId,
      body.reason,
    );
  }

  @Delete('requests/:requestId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async deleteRequest(
    @Param('requestId') requestId: string,
    @Request() req: any,
  ) {
    const gcId = req.user.sub;
    return this.contractorsService.deleteRequest(requestId, gcId);
  }

  /**
   * Stripe Connect (GC onboarding)
   */
  @Post('connect/account')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async createConnectAccount(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.createOrGetConnectAccountForGC(userId);
  }

  @Post('connect/account-link')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async createConnectAccountLink(
    @Request() req: any,
    @Body() body: CreateConnectAccountLinkDto,
  ) {
    const userId = req.user.sub;
    return this.contractorsService.createConnectAccountLinkForGC(userId, {
      returnUrl: body.returnUrl,
      refreshUrl: body.refreshUrl,
    });
  }

  @Get('connect/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getConnectStatus(@Request() req: any) {
    const userId = req.user.sub;
    return this.contractorsService.getConnectStatusForGC(userId);
  }

  /**
   * Stripe Connect (admin helpers)
   * Admin can generate onboarding links / view status for a GC.
   */
  @Post('admin/:userId/connect/account')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminCreateConnectAccount(@Param('userId') userId: string) {
    return this.contractorsService.createOrGetConnectAccountForGC(userId);
  }

  @Post('admin/:userId/connect/account-link')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminCreateConnectAccountLink(
    @Param('userId') userId: string,
    @Body() body: CreateConnectAccountLinkDto,
  ) {
    return this.contractorsService.createConnectAccountLinkForGC(userId, {
      returnUrl: body.returnUrl,
      refreshUrl: body.refreshUrl,
    });
  }

  @Get('admin/:userId/connect/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminGetConnectStatus(@Param('userId') userId: string) {
    return this.contractorsService.getConnectStatusForGC(userId);
  }

  @Get('admin/list')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminListGCs(@Request() req: any) {
    return this.contractorsService.adminListGCs();
  }

  @Get('admin/unverified-gcs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminListUnverifiedGCs() {
    return this.contractorsService.adminListUnverifiedGCs();
  }

  @Post('admin/:userId/verify')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('contractors.verify')
  async adminVerifyGC(
    @Param('userId') userId: string,
    @Body() body?: { force?: boolean },
  ) {
    return this.contractorsService.adminVerifyGC(userId, { force: !!body?.force });
  }

  @Patch('admin/:userId/verification-documents/:documentType/review')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('contractors.verify')
  async reviewVerificationDocument(
    @Request() req: any,
    @Param('userId') userId: string,
    @Param('documentType') documentType: string,
    @Body() body: { status: string },
  ) {
    return this.contractorsService.reviewVerificationDocument(
      userId,
      documentType,
      body.status,
      req.user.sub,
    );
  }

  @Get('admin/:userId/verification-documents/:documentType/history')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('contractors.verify')
  async verificationDocumentHistory(
    @Param('userId') userId: string,
    @Param('documentType') documentType: string,
  ) {
    return this.contractorsService.adminVerificationDocumentHistory(userId, documentType);
  }

  @Post('admin/:userId/verification-documents/:documentType/upload')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('contractors.verify')
  @UseFilters(VerificationUploadExceptionFilter)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOC_BYTES } }))
  async adminUploadVerificationDocument(
    @Request() req: any,
    @Param('userId') userId: string,
    @Param('documentType') documentType: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { uploadSource?: string; uploadSourceNote?: string; receivedOn?: string; expiryYear?: string },
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.gcDocumentAdminUploadService.upload(userId, documentType, file, body, req.user.sub);
  }

  @Patch('admin/:userId/verification')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('contractors.verify')
  async adminSetGCVerification(
    @Param('userId') userId: string,
    @Body() body: SetGCVerificationDto,
  ) {
    return this.contractorsService.adminSetGCVerification(userId, body.verified, {
      force: !!body.force,
      specialtyCategory: body.specialtyCategory,
      specialtyTags: body.specialtyTags,
    });
  }

  @Get('admin/:userId/profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminGetGCProfile(@Param('userId') userId: string) {
    return this.contractorsService.getGCProfile(userId);
  }

  @Get('admin/:userId/bank-accounts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminGetBankAccounts(@Param('userId') userId: string) {
    return this.contractorsService.adminListBankAccounts(userId);
  }

  @Get('earnings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('general_contractor')
  async getEarnings(@Request() req: any) {
    const userId = req.user?.sub;
    return this.contractorsService.getGCEarnings(userId);
  }
}


