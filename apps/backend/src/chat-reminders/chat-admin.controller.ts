import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/rbac.guard';
import { PermissionsGuard } from '../hr/permissions/permissions.guard';
import { RequirePermissions } from '../hr/permissions/require-permissions.decorator';
import { ChatAdminService } from './chat-admin.service';

@Controller('admin/projects')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('admin')
export class ChatAdminController {
  constructor(private readonly chatAdmin: ChatAdminService) {}

  @Get(':projectId/reminders')
  @RequirePermissions('projects.view')
  reminders(@Param('projectId') projectId: string, @Query('conversationId') conversationId?: string) {
    return this.chatAdmin.projectReminders(projectId, conversationId);
  }

  @Patch(':projectId/reminders/pause')
  @RequirePermissions('projects.edit')
  pause(
    @Req() req: { user: { sub: string } },
    @Body() body: { userId: string; paused: boolean },
  ) {
    return this.chatAdmin.pausePerson(req.user.sub, body.userId, Boolean(body.paused));
  }
}
