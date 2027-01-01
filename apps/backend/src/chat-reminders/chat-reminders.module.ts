import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAccessModule } from '../admin-access/admin-access.module';
import { MessagingChannelsModule } from '../messaging-channels/messaging-channels.module';
import { VerificationCodeModule } from '../verification-code/verification-code.module';
import { ChatAdminController } from './chat-admin.controller';
import { ChatAdminService } from './chat-admin.service';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRemindersController } from './chat-reminders.controller';
import { ChatRemindersScheduler } from './chat-reminders.scheduler';
import { ChatRemindersService } from './chat-reminders.service';

@Global()
@Module({
  imports: [AuthModule, AdminAccessModule, MessagingChannelsModule, VerificationCodeModule],
  controllers: [ChatRemindersController, ChatAdminController],
  providers: [ChatPresenceService, ChatRemindersService, ChatRemindersScheduler, ChatAdminService],
  exports: [ChatPresenceService, ChatRemindersService, ChatAdminService],
})
export class ChatRemindersModule {}
