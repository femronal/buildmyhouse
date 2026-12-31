import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MessagingChannelsModule } from '../messaging-channels/messaging-channels.module';
import { VerificationCodeModule } from '../verification-code/verification-code.module';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRemindersController } from './chat-reminders.controller';
import { ChatRemindersScheduler } from './chat-reminders.scheduler';
import { ChatRemindersService } from './chat-reminders.service';

@Global()
@Module({
  imports: [AuthModule, MessagingChannelsModule, VerificationCodeModule],
  controllers: [ChatRemindersController],
  providers: [ChatPresenceService, ChatRemindersService, ChatRemindersScheduler],
  exports: [ChatPresenceService, ChatRemindersService],
})
export class ChatRemindersModule {}
