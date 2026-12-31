import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { VerificationCodeService } from './verification-code.service';

@Injectable()
export class VerificationCodeScheduler {
  private readonly logger = new Logger(VerificationCodeScheduler.name);

  constructor(private readonly codes: VerificationCodeService) {}

  @Cron('*/15 * * * * *')
  async sweep() {
    try {
      await this.codes.sweepFallbacks();
    } catch (error) {
      this.logger.warn(`SMS fallback sweep failed: ${error instanceof Error ? error.message : 'error'}`);
    }
  }
}
