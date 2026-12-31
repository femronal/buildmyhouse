import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ChatRemindersService } from './chat-reminders.service';

@Injectable()
export class ChatRemindersScheduler {
  private readonly logger = new Logger(ChatRemindersScheduler.name);

  constructor(private readonly reminders: ChatRemindersService) {}

  @Cron('* * * * *')
  async tick() {
    try {
      await this.reminders.tick();
    } catch (error) {
      this.logger.error(`reminder tick failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }
}
