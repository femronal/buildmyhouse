import { Controller, Headers, Post, Req } from '@nestjs/common';
import { VerificationCodeService } from './verification-code.service';

@Controller('webhooks')
export class TermiiWebhookController {
  constructor(private readonly codes: VerificationCodeService) {}

  @Post('termii')
  handle(@Req() req: { rawBody?: string; body?: unknown }, @Headers('x-termii-signature') signature?: string) {
    const raw = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    return this.codes.handleWebhook(raw, signature);
  }
}
