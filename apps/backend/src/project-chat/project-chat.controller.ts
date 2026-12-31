import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { clientIp } from '../verification-code/client-ip';
import { CodeChannel } from '../verification-code/verification-code.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ProjectChatService } from './project-chat.service';
import { NextStepService } from '../next-step/next-step.service';

@Controller()
export class ProjectChatController {
  constructor(
    private readonly chats: ProjectChatService,
    private readonly nextStep: NextStepService,
  ) {}

  @Get('project-invites/:token')
  preview(@Param('token') token: string) {
    return this.chats.previewInvite(token);
  }

  @Post('project-invites/:token/code')
  requestCode(@Param('token') token: string, @Body() body: { email: string; name?: string }) {
    return this.chats.requestInviteCode(token, body.email, body.name);
  }

  @Post('project-invites/:token/verify')
  verify(@Param('token') token: string, @Body() body: { email: string; code: string }) {
    return this.chats.verifyInviteCode(token, body.email, body.code);
  }

  @Post('project-invites/:token/verification/options')
  inviteOptions(@Param('token') token: string) {
    return this.chats.inviteVerificationOptions(token);
  }

  @Post('project-invites/:token/verification/send')
  sendInviteCode(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string },
    @Req() req: { ip?: string },
  ) {
    return this.chats.sendInviteVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone);
  }

  @Get('project-invites/:token/verification/status')
  inviteStatus(@Param('token') token: string, @Query('deviceSecret') deviceSecret: string, @Query('challengeId') challengeId: string) {
    return this.chats.inviteVerificationStatus(token, deviceSecret, challengeId);
  }

  @Post('project-invites/:token/verification/verify')
  verifyInvite(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string },
  ) {
    return this.chats.verifyInviteAndEnter(token, body.deviceSecret, body.challengeId, body.code);
  }

  @Post('project-invites/:token/reopen')
  reopenInvite(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.chats.reopenInvite(token, body.deviceSecret);
  }

  @Post('project-invites/:token/sign-in')
  requestSignIn(@Param('token') token: string) {
    return this.chats.requestInviteSignIn(token);
  }

  @Post('project-invites/sign-in/:token')
  consumeSignIn(@Param('token') token: string, @Body() body: { deviceSecret?: string }) {
    return this.chats.consumeInviteSignIn(token, body?.deviceSecret);
  }

  @Post('project-invites/sign-in/:token/verification/options')
  inviteSignInOptions(@Param('token') token: string) {
    return this.chats.inviteSignInVerificationOptions(token);
  }

  @Post('project-invites/sign-in/:token/verification/send')
  sendInviteSignIn(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string },
    @Req() req: { ip?: string },
  ) {
    return this.chats.sendInviteSignInVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone);
  }

  @Get('project-invites/sign-in/:token/verification/status')
  inviteSignInStatus(@Param('token') token: string, @Query('deviceSecret') deviceSecret: string, @Query('challengeId') challengeId: string) {
    return this.chats.inviteSignInVerificationStatus(token, deviceSecret, challengeId);
  }

  @Post('project-invites/sign-in/:token/verification/verify')
  verifyInviteSignIn(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string },
  ) {
    return this.chats.verifyInviteSignInAndEnter(token, body.deviceSecret, body.challengeId, body.code);
  }

  @Post('project-invites/sign-in/:token/again')
  resendSignIn(@Param('token') token: string) {
    return this.chats.resendInviteSignIn(token);
  }

  @Get('projects/:projectId/contractor-chats')
  @UseGuards(JwtAuthGuard)
  list(@Req() req: { user: { sub: string; role: string } }, @Param('projectId') projectId: string) {
    return this.chats.listContractorChats(req.user.sub, req.user.role, projectId);
  }

  @Get('projects/:projectId/groups/:groupId')
  @UseGuards(JwtAuthGuard)
  openGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('groupId') groupId: string,
  ) {
    return this.chats.openGroup(req.user.sub, req.user.role, projectId, groupId);
  }

  @Get('projects/:projectId/contractor-chats/open')
  @UseGuards(JwtAuthGuard)
  async open(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Query('contractorId') contractorId?: string,
  ) {
    const chat = await this.chats.openContractorChat(req.user.sub, req.user.role, projectId, contractorId);
    const conversationId = (chat as { conversationId?: string }).conversationId;
    const next = await this.nextStep.forProject(req.user.sub, req.user.role, projectId, conversationId).catch(() => ({ card: null }));
    return { ...chat, nextStep: next.card };
  }

  @Get('projects/:projectId/next-step')
  @UseGuards(JwtAuthGuard)
  nextStepCard(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Query('conversationId') conversationId?: string,
  ) {
    return this.nextStep.forProject(req.user.sub, req.user.role, projectId, conversationId);
  }

  @Post('projects/:projectId/next-step/:cardId')
  @UseGuards(JwtAuthGuard)
  recordNextStep(
    @Req() req: { user: { sub: string } },
    @Param('cardId') cardId: string,
    @Body() body: { action: 'tapped' | 'dismissed' | 'tutorial' | 'done' | 'ignored' },
  ) {
    return this.nextStep.record(req.user.sub, cardId, body.action);
  }

  @Get('projects/:projectId/scopes/:contractorId/dashboard')
  @UseGuards(JwtAuthGuard)
  dashboard(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('contractorId') contractorId: string,
  ) {
    return this.chats.scopeDashboard(req.user.sub, req.user.role, projectId, contractorId);
  }

  @Post('project-contractors/:contractorId/scope')
  @UseGuards(JwtAuthGuard)
  saveScope(
    @Req() req: { user: { sub: string; role: string } },
    @Param('contractorId') contractorId: string,
    @Body() body: any,
  ) {
    return this.chats.saveScope(req.user.sub, req.user.role, contractorId, body);
  }

  @Post('project-contractors/:contractorId/scope/generate')
  @UseGuards(JwtAuthGuard)
  generate(@Req() req: { user: { sub: string; role: string } }, @Param('contractorId') contractorId: string) {
    return this.chats.generateScope(req.user.sub, req.user.role, contractorId);
  }

  @Post('project-contractors/:contractorId/scope/suggest')
  @UseGuards(JwtAuthGuard)
  suggest(
    @Req() req: { user: { sub: string; role: string } },
    @Param('contractorId') contractorId: string,
    @Body() body: { transcript?: string; audioBase64?: string; mimeType?: string },
  ) {
    return this.chats.suggestScope(req.user.sub, req.user.role, contractorId, body || {});
  }

  @Post('project-contractors/:contractorId/scope/approve')
  @UseGuards(JwtAuthGuard)
  approve(@Req() req: { user: { sub: string } }, @Param('contractorId') contractorId: string) {
    return this.chats.approveScope(req.user.sub, contractorId);
  }

  @Post('project-contractors/:contractorId/scope/changes')
  @UseGuards(JwtAuthGuard)
  changes(@Req() req: { user: { sub: string } }, @Param('contractorId') contractorId: string) {
    return this.chats.requestScopeChanges(req.user.sub, contractorId);
  }

  @Get('talk/general')
  @UseGuards(JwtAuthGuard)
  generalTalk(@Req() req: { user: { sub: string; role: string } }) {
    return this.chats.openGeneralTalk(req.user.sub, req.user.role);
  }

  @Post('talk/general')
  @UseGuards(JwtAuthGuard)
  sendGeneralTalk(
    @Req() req: { user: { sub: string; role: string } },
    @Body() body: { content: string; type?: 'text' | 'image' | 'file' | 'video' },
  ) {
    return this.chats.sendGeneralTalk(req.user.sub, req.user.role, body.content, undefined, body.type || 'text');
  }

  @Post('talk/general/read')
  @UseGuards(JwtAuthGuard)
  readGeneralTalk(@Req() req: { user: { sub: string; role: string } }) {
    return this.chats.markGeneralTalkRead(req.user.sub, req.user.role);
  }

  @Get('projects/:projectId/talk')
  @UseGuards(JwtAuthGuard)
  talk(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Query('personId') personId?: string,
  ) {
    return this.chats.openAdminThread(req.user.sub, req.user.role, projectId, personId);
  }

  @Post('projects/:projectId/talk')
  @UseGuards(JwtAuthGuard)
  sendTalk(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Body() body: { content: string; personId?: string; type?: 'text' | 'image' | 'file' },
  ) {
    return this.chats.sendAdminThreadMessage(req.user.sub, req.user.role, projectId, body.content, body.personId, body.type || 'text');
  }

  @Post('projects/:projectId/talk/read')
  @UseGuards(JwtAuthGuard)
  readTalk(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
  ) {
    return this.chats.markProjectTalkRead(req.user.sub, req.user.role, projectId);
  }

  @Post('projects/:projectId/talk/add-contractor')
  @UseGuards(JwtAuthGuard)
  askAdd(
    @Req() req: { user: { sub: string } },
    @Param('projectId') projectId: string,
    @Body() body: { note?: string },
  ) {
    return this.chats.requestAddContractor(req.user.sub, projectId, body?.note);
  }

  @Get('projects/:projectId/stage-disputes')
  @UseGuards(JwtAuthGuard)
  disputes(@Req() req: { user: { sub: string; role: string } }, @Param('projectId') projectId: string) {
    return this.chats.listStageDisputesForPerson(req.user.sub, req.user.role, projectId);
  }
}
