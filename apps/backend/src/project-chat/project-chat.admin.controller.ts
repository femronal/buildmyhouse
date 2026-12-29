import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/rbac.guard';
import { ProjectChatService } from './project-chat.service';

@Controller('admin/talk')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class ProjectChatAdminController {
  constructor(private readonly chats: ProjectChatService) {}

  @Get()
  list() {
    return this.chats.listAdminThreads();
  }

  @Get('general/:personId')
  openGeneral(
    @Req() req: { user: { sub: string; role: string } },
    @Param('personId') personId: string,
  ) {
    return this.chats.openGeneralTalk(req.user.sub, req.user.role, personId);
  }

  @Post('general/:personId')
  replyGeneral(
    @Req() req: { user: { sub: string; role: string } },
    @Param('personId') personId: string,
    @Body() body: { content: string },
  ) {
    return this.chats.sendGeneralTalk(req.user.sub, req.user.role, body.content, personId);
  }

  @Get('contractors')
  searchContractors(
    @Req() req: { user: { sub: string; role: string } },
    @Query('q') q?: string,
  ) {
    return this.chats.searchContractors(req.user.role, q || '');
  }

  @Get(':projectId/group-options')
  groupOptions(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
  ) {
    return this.chats.groupOptions(req.user.sub, req.user.role, projectId);
  }

  @Get(':projectId/groups')
  groups(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
  ) {
    return this.chats.listProjectGroups(req.user.sub, req.user.role, projectId);
  }

  @Post(':projectId/groups')
  createGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Body() body: { name: string; contractorIds: string[] },
  ) {
    return this.chats.createGroup(req.user.sub, req.user.role, projectId, body);
  }

  @Get(':projectId/groups/:groupId')
  openGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('groupId') groupId: string,
  ) {
    return this.chats.openGroup(req.user.sub, req.user.role, projectId, groupId);
  }

  @Post(':projectId/groups/:groupId/remove')
  removeFromGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('groupId') groupId: string,
    @Body() body: { userId: string; reason?: string },
  ) {
    return this.chats.removeFromGroup(req.user.sub, req.user.role, projectId, groupId, body.userId, body.reason);
  }

  @Post(':projectId/groups/:groupId/readmit')
  readmitToGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('groupId') groupId: string,
    @Body() body: { userId: string; hideMessagesWhileOut?: boolean },
  ) {
    return this.chats.readmitToGroup(req.user.sub, req.user.role, projectId, groupId, body.userId, Boolean(body.hideMessagesWhileOut));
  }

  @Post(':projectId/groups/:groupId/close')
  closeGroup(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('groupId') groupId: string,
  ) {
    return this.chats.closeGroup(req.user.sub, req.user.role, projectId, groupId);
  }

  @Post(':projectId/contractors')
  add(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Body() body: { role: string; name: string; email: string },
  ) {
    return this.chats.addContractor(req.user.sub, req.user.role, projectId, body);
  }

  @Get(':projectId/:personId')
  open(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('personId') personId: string,
  ) {
    return this.chats.openAdminThread(req.user.sub, req.user.role, projectId, personId);
  }

  @Post(':projectId/:personId')
  reply(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Param('personId') personId: string,
    @Body() body: { content: string },
  ) {
    return this.chats.sendAdminThreadMessage(req.user.sub, req.user.role, projectId, body.content, personId);
  }
}
