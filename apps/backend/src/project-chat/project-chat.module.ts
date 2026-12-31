import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { OpenAIModule } from '../openai/openai.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { JobChatModule } from '../job-chat/job-chat.module';
import { NextStepModule } from '../next-step/next-step.module';
import { VerificationCodeModule } from '../verification-code/verification-code.module';
import { ProjectChatAdminController } from './project-chat.admin.controller';
import { ProjectChatController } from './project-chat.controller';
import { ProjectChatService } from './project-chat.service';

@Module({
  imports: [AuthModule, EmailModule, OpenAIModule, WebSocketModule, JobChatModule, NextStepModule, VerificationCodeModule],
  controllers: [ProjectChatController, ProjectChatAdminController],
  providers: [ProjectChatService],
  exports: [ProjectChatService],
})
export class ProjectChatModule {}
