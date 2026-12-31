import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { clientIp } from '../verification-code/client-ip';
import { CodeChannel } from '../verification-code/verification-code.service';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRemindersService } from './chat-reminders.service';

@Controller()
export class ChatRemindersController {
  constructor(
    private readonly presence: ChatPresenceService,
    private readonly reminders: ChatRemindersService,
  ) {}

  @Post('chat-presence')
  @UseGuards(JwtAuthGuard)
  heartbeat(
    @Req() req: { user: { sub: string; role?: string } },
    @Body() body: { conversationId: string; tabId: string; visible: boolean },
  ) {
    return this.presence.heartbeat({
      userId: req.user.sub,
      role: req.user.role,
      conversationId: body.conversationId,
      tabId: body.tabId,
      visible: Boolean(body.visible),
    });
  }

  @Get('reminder-links/:token')
  preview(@Param('token') token: string) {
    return this.reminders.preview(token);
  }

  @Post('reminder-links/:token/open')
  @UseGuards(OptionalJwtAuthGuard)
  open(
    @Param('token') token: string,
    @Body() body: { deviceSecret?: string },
    @Req() req: { user?: { sub: string } },
  ) {
    return this.reminders.openForSession(token, req.user?.sub, body.deviceSecret);
  }

  @Post('reminder-links/:token/reopen')
  reopen(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.reminders.reopen(token, body.deviceSecret);
  }

  @Post('reminder-links/:token/verification/options')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  options(@Param('token') token: string, @Body() body: { deviceSecret: string }) {
    return this.reminders.verificationOptions(token, body.deviceSecret);
  }

  @Post('reminder-links/:token/verification/send')
  @Throttle({ short: { limit: 8, ttl: 60000 } })
  send(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; channel: CodeChannel; phone?: string; name?: string },
    @Req() req: { ip?: string },
  ) {
    return this.reminders.sendVerification(token, body.deviceSecret, body.channel, clientIp(req), body.phone);
  }

  @Get('reminder-links/:token/verification/status')
  status(
    @Param('token') token: string,
    @Query('deviceSecret') deviceSecret: string,
    @Query('challengeId') challengeId: string,
  ) {
    return this.reminders.verificationStatus(token, deviceSecret, challengeId);
  }

  @Post('reminder-links/:token/verification/verify')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  verify(
    @Param('token') token: string,
    @Body() body: { deviceSecret: string; challengeId: string; code: string },
  ) {
    return this.reminders.verifyAndEnter(token, body.deviceSecret, body.challengeId, body.code);
  }
}
