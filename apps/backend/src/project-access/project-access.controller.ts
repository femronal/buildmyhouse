import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ChatAdminService } from '../chat-reminders/chat-admin.service';
import { clientIp } from '../verification-code/client-ip';
import { CodeChannel } from '../verification-code/verification-code.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/rbac.guard';
import {
  CreateManagedProjectDto,
  RequestAccessCodeDto,
  VerifyAccessCodeDto,
} from './dto/project-access.dto';
import { ProjectAccessService } from './project-access.service';

@Controller('project-access')
export class ProjectAccessController {
  constructor(
    private readonly projectAccessService: ProjectAccessService,
    private readonly chatAdmin: ChatAdminService,
  ) {}

  @Get('templates')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  listTemplates() {
    return this.projectAccessService.listTemplates();
  }

  @Post('admin/managed-projects')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  createManagedProject(@Body() dto: CreateManagedProjectDto) {
    return this.projectAccessService.createManagedProject(dto);
  }

  @Get('admin/projects/:projectId/links')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  getProjectLinks(@Param('projectId') projectId: string) {
    return this.projectAccessService.getProjectAccessLinks(projectId);
  }

  @Get('admin/projects/:projectId/verification')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  accessVerification(@Param('projectId') projectId: string) {
    return this.chatAdmin.accessVerification(projectId);
  }

  @Post('admin/links/:linkId/verification/send')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  adminSendAccessCode(
    @Req() req: { user: { sub: string } },
    @Param('linkId') linkId: string,
    @Body() body: { channel: CodeChannel },
  ) {
    return this.chatAdmin.sendAccessCode(req.user.sub, linkId, body.channel);
  }

  @Post('admin/links/:linkId/verification/phone')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  setAccessPhone(
    @Req() req: { user: { sub: string } },
    @Param('linkId') linkId: string,
    @Body() body: { phone: string },
  ) {
    return this.chatAdmin.setAccessPhone(req.user.sub, linkId, body.phone);
  }

  @Post('admin/projects/:projectId/generate-links')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  generateProjectLinks(@Param('projectId') projectId: string) {
    return this.projectAccessService.generateProjectTrackingLinks(projectId);
  }

  @Post('admin/links/:linkId/resend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  resendLink(@Param('linkId') linkId: string) {
    return this.projectAccessService.resendProjectLink(linkId);
  }

  @Get('link/:token/preview')
  getPreview(@Param('token') token: string) {
    return this.projectAccessService.getAccessPreview(token);
  }

  @Post('link/:token/verification/options')
  accessOptions(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.projectAccessService.accessVerificationOptions(token, body.deviceSecret);
  }

  @Post('link/:token/verification/send')
  sendAccessCode(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string },
    @Req() req: { ip?: string },
  ) {
    return this.projectAccessService.sendAccessVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone);
  }

  @Get('link/:token/verification/status')
  accessStatus(@Param('token') token: string, @Query('deviceSecret') deviceSecret: string, @Query('challengeId') challengeId: string) {
    return this.projectAccessService.accessVerificationStatus(token, deviceSecret, challengeId);
  }

  @Post('link/:token/verification/verify')
  verifyAccess(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string; acceptTerms?: boolean },
  ) {
    return this.projectAccessService.verifyAccessAndEnter(token, body.deviceSecret, body.challengeId, body.code, body.acceptTerms);
  }

  @Post('link/:token/reopen')
  reopenAccess(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.projectAccessService.reopenAccess(token, body.deviceSecret);
  }

  @Post('link/:token/request-code')
  requestCode(@Param('token') token: string, @Body() dto: RequestAccessCodeDto) {
    return this.projectAccessService.requestAccessCode(token, dto.email);
  }

  @Post('link/:token/verify')
  verifyCode(@Param('token') token: string, @Body() dto: VerifyAccessCodeDto) {
    return this.projectAccessService.verifyAccessCode(
      token,
      dto.email,
      dto.code,
      dto.acceptTerms,
    );
  }

  @Post('link/:token/claim')
  @UseGuards(OptionalJwtAuthGuard)
  claimAccount(
    @Param('token') token: string,
    @Body()
    body: { email: string; password: string; fullName: string; phone?: string; deviceSecret?: string },
    @Req() req: { user?: { sid?: string } },
  ) {
    return this.projectAccessService.claimManagedAccount({
      accessToken: token,
      email: body.email,
      password: body.password,
      fullName: body.fullName,
      phone: body.phone,
      sessionId: req.user?.sid,
      deviceSecret: body.deviceSecret,
    });
  }
}
