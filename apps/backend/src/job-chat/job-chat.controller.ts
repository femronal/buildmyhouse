import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JobChatService } from './job-chat.service';

@Controller('job-chats')
export class JobChatController {
  constructor(private readonly jobs: JobChatService) {}

  @Get('invitations/:token')
  preview(@Param('token') token: string) {
    return this.jobs.preview(token);
  }

  @Post('invitations/:token/code')
  requestCode(@Param('token') token: string, @Body() body: { email: string; name?: string }) {
    return this.jobs.requestCode(token, body.email, body.name);
  }

  @Post('invitations/:token/verify')
  verify(@Param('token') token: string, @Body() body: { email: string; code: string }) {
    return this.jobs.verifyCode(token, body.email, body.code);
  }

  @Post('invitations/:token/decline')
  declineToken(@Param('token') token: string, @Body() body: { reason?: string }) {
    return this.jobs.declineToken(token, body.reason);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  mine(@Req() req: { user: { sub: string } }) {
    return this.jobs.mine(req.user.sub);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  open(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.open(req.user.sub, id);
  }

  @Post(':id/messages')
  @UseGuards(JwtAuthGuard)
  send(
    @Req() req: { user: { sub: string; role?: string } },
    @Param('id') id: string,
    @Body() body: { content: string; type?: string },
  ) {
    return this.jobs.send(req.user.sub, id, body.content, body.type || 'text', req.user.role);
  }

  @Post(':id/accept')
  @UseGuards(JwtAuthGuard)
  accept(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.accept(req.user.sub, id);
  }

  @Post(':id/decline')
  @UseGuards(JwtAuthGuard)
  decline(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.jobs.decline(req.user.sub, id, body.reason);
  }

  @Post(':id/agreements')
  @UseGuards(JwtAuthGuard)
  saveAgreement(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: any) {
    return this.jobs.saveAgreement(req.user.sub, id, body);
  }

  @Post(':id/agreements/generate')
  @UseGuards(JwtAuthGuard)
  generate(@Req() req: { user: { sub: string; role?: string } }, @Param('id') id: string) {
    return this.jobs.generateAgreement(req.user.sub, id, req.user.role);
  }

  @Post(':id/inspection')
  @UseGuards(JwtAuthGuard)
  inspection(
    @Req() req: { user: { sub: string } },
    @Param('id') id: string,
    @Body() body: { choice: 'required' | 'skipped' | 'undecided'; fee?: number | null },
  ) {
    return this.jobs.setInspection(req.user.sub, id, body.choice, body.fee);
  }

  @Post(':id/agreements/:agreementId/approve')
  @UseGuards(JwtAuthGuard)
  approve(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Param('agreementId') agreementId: string) {
    return this.jobs.approve(req.user.sub, id, agreementId);
  }

  @Post(':id/funding/declare')
  @UseGuards(JwtAuthGuard)
  declare(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { amount: number }) {
    return this.jobs.declareFunding(req.user.sub, id, Number(body.amount));
  }
}
