import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { ProjectAccessController } from './project-access.controller';
import { ProjectAccessService } from './project-access.service';
import { VerificationCodeModule } from '../verification-code/verification-code.module';
import { ChatRemindersModule } from '../chat-reminders/chat-reminders.module';

@Module({
  imports: [AuthModule, EmailModule, VerificationCodeModule, ChatRemindersModule],
  controllers: [ProjectAccessController],
  providers: [ProjectAccessService],
  exports: [ProjectAccessService],
})
export class ProjectAccessModule {}
