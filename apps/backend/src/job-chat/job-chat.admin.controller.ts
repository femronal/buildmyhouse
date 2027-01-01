import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/rbac.guard';
import { PermissionsGuard } from '../hr/permissions/permissions.guard';
import { RequirePermissions } from '../hr/permissions/require-permissions.decorator';
import { JobChatService } from './job-chat.service';
import { NextStepService } from '../next-step/next-step.service';
import { ChatAdminService } from '../chat-reminders/chat-admin.service';
import { CodeChannel } from '../verification-code/verification-code.service';

@Controller('admin/job-chats')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('admin')
export class JobChatAdminController {
  constructor(
    private readonly jobs: JobChatService,
    private readonly nextStep: NextStepService,
    private readonly chatAdmin: ChatAdminService,
  ) {}

  @Get()
  @RequirePermissions('projects.view')
  list(@Query('filter') filter?: string) {
    return this.jobs.list(filter);
  }

  @Get('summary')
  @RequirePermissions('projects.view')
  summary() {
    return this.jobs.summary();
  }

  @Get('artisans')
  @RequirePermissions('projects.view')
  artisans(@Query('q') q?: string) {
    return this.jobs.searchArtisans(q || '');
  }

  @Post()
  @RequirePermissions('projects.edit')
  create(@Req() req: { user: { sub: string } }, @Body() body: any) {
    return this.jobs.create(req.user.sub, body);
  }

  @Get(':id')
  @RequirePermissions('projects.view')
  async detail(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    const detail = await this.jobs.adminDetail(id, req.user.sub);
    const cards = await this.nextStep.adminForJob(id).catch(() => ({ cards: [], jobChat: [], projectChat: [], pushesToday: 0 }));
    return { ...detail, nextStepCards: cards };
  }

  @Get(':id/next-step-cards')
  @RequirePermissions('projects.view')
  nextStepCards(@Param('id') id: string) {
    return this.nextStep.adminForJob(id);
  }

  @Get('project-cards/:projectId')
  @RequirePermissions('projects.view')
  projectCards(@Param('projectId') projectId: string) {
    return this.nextStep.adminForProject(projectId);
  }

  @Post(':id/replace')
  @RequirePermissions('projects.edit')
  replace(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { providerUserId?: string; providerName?: string; providerEmail?: string; providerPhone?: string; reason?: string }) {
    return this.jobs.replace(req.user.sub, id, body);
  }

  @Post(':id/notes')
  @RequirePermissions('projects.edit')
  note(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { content: string }) {
    return this.jobs.note(req.user.sub, id, body.content);
  }

  @Post(':id/funding/confirm')
  @RequirePermissions('projects.edit')
  confirm(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.confirmFunding(req.user.sub, id);
  }

  @Post(':id/agreements/generate')
  @RequirePermissions('projects.edit')
  generate(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.generateAgreement(req.user.sub, id, 'admin');
  }

  @Post('flags/:flagId/dismiss')
  @RequirePermissions('projects.edit')
  dismiss(@Param('flagId') flagId: string) {
    return this.jobs.dismissFlag(flagId);
  }

  @Post(':id/remind')
  @RequirePermissions('projects.edit')
  remind(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.remind(req.user.sub, id);
  }

  @Get(':id/verification')
  @RequirePermissions('projects.view')
  verificationStatus(@Param('id') id: string) {
    return this.chatAdmin.jobVerification(id);
  }

  @Post(':id/verification/send')
  @RequirePermissions('projects.edit')
  sendCode(
    @Req() req: { user: { sub: string } },
    @Param('id') id: string,
    @Body() body: { invitationId?: string; userId?: string; channel: CodeChannel },
  ) {
    return this.chatAdmin.sendJobCode(req.user.sub, id, body);
  }

  @Post(':id/verification/phone')
  @RequirePermissions('projects.edit')
  setPhone(
    @Req() req: { user: { sub: string } },
    @Param('id') id: string,
    @Body() body: { invitationId?: string; userId?: string; phone: string; backup?: boolean },
  ) {
    return this.chatAdmin.setJobPhone(req.user.sub, id, body);
  }

  @Get(':id/reminders')
  @RequirePermissions('projects.view')
  reminders(@Param('id') id: string) {
    return this.chatAdmin.jobReminders(id);
  }

  @Patch(':id/reminders/pause')
  @RequirePermissions('projects.edit')
  pause(
    @Req() req: { user: { sub: string } },
    @Body() body: { userId: string; paused: boolean },
  ) {
    return this.chatAdmin.pausePerson(req.user.sub, body.userId, Boolean(body.paused));
  }

  @Post(':id/verification')
  @RequirePermissions('projects.edit')
  verification(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.requestVerification(req.user.sub, id);
  }

  @Post(':id/close')
  @RequirePermissions('projects.edit')
  close(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.close(req.user.sub, id);
  }

  @Post(':id/resend')
  @RequirePermissions('projects.edit')
  resend(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { role: 'homeowner' | 'provider' }) {
    return this.jobs.resend(id, body.role, req.user.sub);
  }

  @Post('invitations/:invitationId/revoke')
  @RequirePermissions('projects.edit')
  revoke(@Param('invitationId') invitationId: string) {
    return this.jobs.revoke(invitationId);
  }
}
