import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ProjectChatService } from './project-chat.service';

@Controller()
export class ProjectChatController {
  constructor(private readonly chats: ProjectChatService) {}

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
  open(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Query('contractorId') contractorId?: string,
  ) {
    return this.chats.openContractorChat(req.user.sub, req.user.role, projectId, contractorId);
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
