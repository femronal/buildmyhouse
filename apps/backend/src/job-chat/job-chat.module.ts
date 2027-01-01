import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { AdminAccessModule } from '../admin-access/admin-access.module';
import { OpenAIModule } from '../openai/openai.module';
import { JobChatAdminController } from './job-chat.admin.controller';
import { JobChatController } from './job-chat.controller';
import { JobChatService } from './job-chat.service';
import { NextStepModule } from '../next-step/next-step.module';
import { VerificationCodeModule } from '../verification-code/verification-code.module';
import { ChatRemindersModule } from '../chat-reminders/chat-reminders.module';

@Module({
  imports: [AuthModule, EmailModule, WebSocketModule, AdminAccessModule, OpenAIModule, NextStepModule, VerificationCodeModule, ChatRemindersModule],
  controllers: [JobChatController, JobChatAdminController],
  providers: [JobChatService],
  exports: [JobChatService],
})
export class JobChatModule {}
