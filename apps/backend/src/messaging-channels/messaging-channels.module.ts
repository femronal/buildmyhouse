import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { MessagingChannelsService } from './messaging-channels.service';
import { TermiiProvider } from './termii.provider';

@Module({
  imports: [EmailModule],
  providers: [TermiiProvider, MessagingChannelsService],
  exports: [MessagingChannelsService, TermiiProvider],
})
export class MessagingChannelsModule {}
