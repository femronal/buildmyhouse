import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { clientIp } from '../verification-code/client-ip';
import { CodeChannel } from '../verification-code/verification-code.service';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { JobChatService } from './job-chat.service';
import { NextStepService } from '../next-step/next-step.service';

@Controller('job-chats')
export class JobChatController {
  constructor(
    private readonly jobs: JobChatService,
    private readonly nextStep: NextStepService,
  ) {}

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

  @Post('invitations/:token/verification/options')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  verificationOptions(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.jobs.verificationOptions(token, body.deviceSecret);
  }

  @Post('invitations/:token/verification/send')
  @Throttle({ short: { limit: 8, ttl: 60000 } })
  sendVerification(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string; name?: string },
    @Req() req: { ip?: string },
  ) {
    return this.jobs.sendVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone, body.name);
  }

  @Get('invitations/:token/verification/status')
  verificationStatus(
    @Param('token') token: string,
    @Query('deviceSecret') deviceSecret: string,
    @Query('challengeId') challengeId: string,
  ) {
    return this.jobs.verificationStatus(token, deviceSecret, challengeId);
  }

  @Post('invitations/:token/verification/verify')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  @UseGuards(OptionalJwtAuthGuard)
  verifyInvitation(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string },
    @Req() req: { user?: { sub: string } },
  ) {
    return this.jobs.verifyAndEnter(token, body.deviceSecret, body.challengeId, body.code, req.user?.sub);
  }

  @Post('sign-in/:token/verification/options')
  signInOptions(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.jobs.signInVerificationOptions(token, body.deviceSecret);
  }

  @Post('sign-in/:token/verification/send')
  sendSignInVerification(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string; name?: string },
    @Req() req: { ip?: string },
  ) {
    return this.jobs.sendSignInVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone, body.name);
  }

  @Get('sign-in/:token/verification/status')
  signInStatus(
    @Param('token') token: string,
    @Query('deviceSecret') deviceSecret: string,
    @Query('challengeId') challengeId: string,
  ) {
    return this.jobs.signInVerificationStatus(token, deviceSecret, challengeId);
  }

  @Post('sign-in/:token/verification/verify')
  verifySignIn(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string },
  ) {
    return this.jobs.verifySignInAndEnter(token, body.deviceSecret, body.challengeId, body.code);
  }

  @Post('invitations/:token/claim')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  @UseGuards(OptionalJwtAuthGuard)
  claim(@Param('token') token: string, @Body() body: { deviceSecret: string }, @Req() req: { user?: { sub: string } }) {
    return this.jobs.claimInvitation(token, body.deviceSecret, req.user?.sub);
  }

  @Post('invitations/:token/reopen')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  reopen(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.jobs.reopenInvitation(token, body.deviceSecret);
  }

  @Post('invitations/:token/sign-in')
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  requestSignIn(@Param('token') token: string) {
    return this.jobs.requestSignIn(token);
  }

  @Post('invitations/:token/new-link')
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  askNewLink(@Param('token') token: string) {
    return this.jobs.askNewLink(token);
  }

  @Post('sign-in/:token')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  consumeSignIn(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.jobs.consumeSignIn(token, body.deviceSecret);
  }

  @Post('sign-in/:token/again')
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  resendSignIn(@Param('token') token: string) {
    return this.jobs.resendSignIn(token);
  }

  @Get('invitations/:token/resume')
  @UseGuards(JwtAuthGuard)
  resume(@Req() req: { user: { sub: string } }, @Param('token') token: string) {
    return this.jobs.resumeInvitation(req.user.sub, token);
  }

  @Post('invitations/:token/decline')
  @UseGuards(OptionalJwtAuthGuard)
  declineToken(@Param('token') token: string, @Body() body: { reason?: string; deviceSecret?: string }, @Req() req: { user?: { sub: string } }) {
    return this.jobs.declineToken(token, body.reason, body.deviceSecret, req.user?.sub);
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
  async open(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    const thread = await this.jobs.open(req.user.sub, id);
    if ((thread as { ended?: boolean }).ended) return thread;
    const next = await this.nextStep.forJob(req.user.sub, id).catch(() => ({ card: null }));
    return { ...thread, nextStep: next.card };
  }

  @Get(':id/next-step')
  @UseGuards(JwtAuthGuard)
  nextStepCard(@Req() req: { user: { sub: string } }, @Param('id') id: string) {
    return this.nextStep.forJob(req.user.sub, id);
  }

  @Post(':id/next-step/:cardId')
  @UseGuards(JwtAuthGuard)
  recordNextStep(
    @Req() req: { user: { sub: string } },
    @Param('cardId') cardId: string,
    @Body() body: { action: 'tapped' | 'dismissed' | 'tutorial' | 'done' | 'ignored' },
  ) {
    return this.nextStep.record(req.user.sub, cardId, body.action);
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
    @Body() body: { transcript?: string; audioBase64?: string; mimeType?: string; imageMessageId?: string; audioMessageId?: string },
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
