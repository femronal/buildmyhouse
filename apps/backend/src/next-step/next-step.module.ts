import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { NextStepService } from './next-step.service';

@Module({
  imports: [AuthModule, WebSocketModule],
  providers: [NextStepService],
  exports: [NextStepService],
})
export class NextStepModule {}
