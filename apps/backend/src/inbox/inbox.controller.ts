import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InboxService } from './inbox.service';

@Controller('inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  list(@Req() req: { user: { sub: string; role: string } }) {
    return this.inbox.list(req.user.sub, req.user.role);
  }
}
