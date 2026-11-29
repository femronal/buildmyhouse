import { Module } from '@nestjs/common';
import { ContractorsController } from './contractors.controller';
import { ContractorsService } from './contractors.service';
import { ContractorMatcherService } from './contractor-matcher.service';
import { PlanRequestLateScheduler } from './plan-request-late.scheduler';
import { EmailModule } from '../email/email.module';
import { AuthModule } from '../auth/auth.module';
import { AdminAccessModule } from '../admin-access/admin-access.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { PaymentsModule } from '../payments/payments.module';
import { OpenAIModule } from '../openai/openai.module';
import { FundingModule } from '../funding/funding.module';
import { UploadModule } from '../upload/upload.module';
import { GCDocumentAdminUploadService } from './gc-document-admin-upload.service';

@Module({
  imports: [AuthModule, AdminAccessModule, WebSocketModule, PaymentsModule, OpenAIModule, EmailModule, FundingModule, UploadModule],
  controllers: [ContractorsController],
  providers: [ContractorsService, ContractorMatcherService, PlanRequestLateScheduler, GCDocumentAdminUploadService],
  exports: [ContractorsService],
})
export class ContractorsModule {}


