import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { ContractorHomeController } from './contractor-home.controller';
import { NextStepService } from './next-step.service';

@Module({
  imports: [AuthModule, WebSocketModule],
  controllers: [ContractorHomeController],
  providers: [NextStepService],
  exports: [NextStepService],
})
export class NextStepModule {}
