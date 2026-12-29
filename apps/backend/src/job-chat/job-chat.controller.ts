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

  @Get('invitations/:token/resume')
  @UseGuards(JwtAuthGuard)
  resume(@Req() req: { user: { sub: string } }, @Param('token') token: string) {
    return this.jobs.resumeInvitation(req.user.sub, token);
  }

  @Post('invitations/:token/decline')
  declineToken(@Param('token') token: string, @Body() body: { reason?: string }) {
    return this.jobs.declineToken(token, body.reason);
  }

  @Get('availability')
  @UseGuards(JwtAuthGuard)
  readAvailability(@Req() req: { user: { sub: string } }) {
    return this.jobs.getAvailability(req.user.sub);
  }

  @Post('availability')
  @UseGuards(JwtAuthGuard)
  availability(@Req() req: { user: { sub: string } }, @Body() body: { status: string }) {
    return this.jobs.setAvailability(req.user.sub, body.status);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  mine(@Req() req: { user: { sub: string } }) {
    return this.jobs.mine(req.user.sub);
  }

  @Post('home')
  @UseGuards(JwtAuthGuard)
  startFromHome(
    @Req() req: { user: { sub: string; role?: string } },
    @Body() body: { text?: string; category?: string; photoUrl?: string; clientRequestId?: string; userId?: string },
  ) {
    return this.jobs.createFromHome(req.user.sub, req.user.role, {
      text: body.text,
      category: body.category,
      photoUrl: body.photoUrl,
      clientRequestId: body.clientRequestId,
    });
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  open(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.open(req.user.sub, id);
  }

  @Post(':id/messages/read')
  @UseGuards(JwtAuthGuard)
  markRead(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.markRead(req.user.sub, id);
  }

  @Post(':id/messages')
  @UseGuards(JwtAuthGuard)
  send(
    @Req() req: { user: { sub: string; role?: string } },
    @Param('id') id: string,
    @Body() body: { content: string; type?: string; payload?: Record<string, unknown>; clientMessageId?: string },
  ) {
    const payload = { ...(body.payload || {}), ...(body.clientMessageId ? { clientMessageId: body.clientMessageId } : {}) };
    return this.jobs.send(req.user.sub, id, body.content, body.type || 'text', req.user.role, Object.keys(payload).length ? payload : undefined);
  }

  @Post(':id/replacement')
  @UseGuards(JwtAuthGuard)
  replacement(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.jobs.requestReplacement(req.user.sub, id);
  }

  @Post(':id/inspection/book')
  @UseGuards(JwtAuthGuard)
  bookInspection(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { day: string; window: string; address?: string; latitude?: number | null; longitude?: number | null; landmark?: string; fee?: number | null }) {
    return this.jobs.proposeInspection(req.user.sub, id, body);
  }

  @Post(':id/inspection/respond')
  @UseGuards(JwtAuthGuard)
  respondInspection(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { action: 'accept' | 'propose' }) {
    return this.jobs.respondInspection(req.user.sub, id, body.action);
  }

  @Post(':id/travel')
  @UseGuards(JwtAuthGuard)
  travel(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { step: 'en_route' | 'arrived' }) {
    return this.jobs.travel(req.user.sub, id, body.step);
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

  @Post(':id/agreements/suggest')
  @UseGuards(JwtAuthGuard)
  suggest(
    @Req() req: { user: { sub: string } },
    @Param('id') id: string,
    @Body() body: { transcript?: string; audioBase64?: string; mimeType?: string },
  ) {
    return this.jobs.suggestQuote(req.user.sub, id, body || {});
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

  @Post(':id/agreements/:agreementId/withdraw')
  @UseGuards(JwtAuthGuard)
  withdraw(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Param('agreementId') agreementId: string) {
    return this.jobs.withdrawAgreement(req.user.sub, id, agreementId);
  }

  @Post(':id/agreements/:agreementId/approve')
  @UseGuards(JwtAuthGuard)
  approve(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Param('agreementId') agreementId: string) {
    return this.jobs.approve(req.user.sub, id, agreementId);
  }

  @Post(':id/agreements/:agreementId/changes')
  @UseGuards(JwtAuthGuard)
  changes(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Param('agreementId') agreementId: string) {
    return this.jobs.requestChanges(req.user.sub, id, agreementId);
  }

  @Post(':id/funding/declare')
  @UseGuards(JwtAuthGuard)
  declare(@Req() req: { user: { sub: string } }, @Param('id') id: string, @Body() body: { amount: number }) {
    return this.jobs.declareFunding(req.user.sub, id, Number(body.amount));
  }
}
