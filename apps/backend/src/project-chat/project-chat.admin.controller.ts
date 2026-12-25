import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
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

  @Post(':projectId/contractors')
  add(
    @Req() req: { user: { sub: string; role: string } },
    @Param('projectId') projectId: string,
    @Body() body: { role: string; name: string; email: string },
  ) {
    return this.chats.addContractor(req.user.sub, req.user.role, projectId, body);
  }
}
