import { Module } from '@nestjs/common';
import { MessagingChannelsModule } from '../messaging-channels/messaging-channels.module';
import { TermiiWebhookController } from './termii-webhook.controller';
import { VerificationCodeScheduler } from './verification-code.scheduler';
import { VerificationCodeService } from './verification-code.service';

@Module({
  imports: [MessagingChannelsModule],
  controllers: [TermiiWebhookController],
  providers: [VerificationCodeService, VerificationCodeScheduler],
  exports: [VerificationCodeService],
})
export class VerificationCodeModule {}
