import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { envInt } from '../verification-code/chat-code';
import { isNigerianMobile } from '../verification-code/phone';
import { ChannelSendResult } from './message-channel.provider';
import { TermiiProvider } from './termii.provider';

@Injectable()
export class MessagingChannelsService {
  private readonly logger = new Logger(MessagingChannelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly termii: TermiiProvider,
  ) {}

  phoneChannelsAvailable(): { whatsapp: boolean; sms: boolean } {
    if (String(process.env.CHAT_PHONE_CODES_DISABLED || '').toLowerCase() === 'true') {
      return { whatsapp: false, sms: false };
    }
    return { whatsapp: this.termii.whatsappReady(), sms: this.termii.smsReady() };
  }

  reminderWhatsAppReady(): boolean {
    if (String(process.env.CHAT_REMINDERS_DISABLED || '').toLowerCase() === 'true') return false;
    return this.termii.reminderReady();
  }

  async sendWhatsAppCode(phoneE164: string, code: string, opts?: { reminder?: boolean }): Promise<ChannelSendResult> {
    if (!isNigerianMobile(phoneE164)) return { ok: false, error: 'not_nigerian' };
    const reserved = await this.reserveWhatsAppRecipient(phoneE164, Boolean(opts?.reminder));
    if (!reserved.ok) return reserved;
    const result = opts?.reminder
      ? { ok: false, error: 'use_reminder_method' }
      : await this.termii.sendWhatsAppCode(phoneE164, code);
    if (!result.ok) {
      if (result.limitHit) this.logger.warn('whatsapp_limit');
      return result;
    }
    return result;
  }

  async sendWhatsAppReminder(phoneE164: string, data: Record<string, string>, kind: 'reply' | 'action' | 'combined' = 'reply'): Promise<ChannelSendResult> {
    if (!isNigerianMobile(phoneE164)) return { ok: false, error: 'not_nigerian' };
    const reserved = await this.reserveWhatsAppRecipient(phoneE164, true);
    if (!reserved.ok) return reserved;
    const result = await this.termii.sendWhatsAppReminder(phoneE164, data, kind);
    if (!result.ok && result.limitHit) this.logger.warn('whatsapp_limit');
    return result;
  }

  async sendSms(phoneE164: string, text: string): Promise<ChannelSendResult> {
    if (!isNigerianMobile(phoneE164)) return { ok: false, error: 'not_nigerian' };
    const daily = envInt('SMS_DAILY_PHONE_LIMIT', 300);
    const allowed = await this.bumpCounter('sms_phone_day', this.dayKey(), daily);
    if (!allowed) return { ok: false, error: 'sms_daily_limit' };
    return this.termii.sendSms(phoneE164, text);
  }

  async sendEmailCode(to: string, code: string): Promise<boolean> {
    return this.email.send({
      to,
      subject: 'Your BuildMyHouse code',
      text: `Your BuildMyHouse code is ${code}. It expires in 10 minutes. Don't share it.`,
      html: `<p>Your BuildMyHouse code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. Don't share it.</p>`,
    });
  }

  async sendReminderEmail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
    return this.email.send({ to, subject, text, html: html || `<p>${text}</p>` });
  }

  async fetchStatus(messageId: string): Promise<string | null> {
    return this.termii.fetchStatus ? this.termii.fetchStatus(messageId) : null;
  }

  async whatsappRecipientCount(): Promise<number> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return this.prisma.whatsAppRecipient.count({ where: { lastSentAt: { gte: since } } });
  }

  private async reserveWhatsAppRecipient(phoneE164: string, reminder: boolean): Promise<ChannelSendResult> {
    const limit = envInt('WHATSAPP_DAILY_RECIPIENT_LIMIT', 250);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existing = await this.prisma.whatsAppRecipient.findUnique({ where: { phoneE164 } });
    if (existing && existing.lastSentAt >= since) {
      await this.prisma.whatsAppRecipient.update({
        where: { phoneE164 },
        data: { lastSentAt: new Date() },
      });
      return { ok: true };
    }
    const used = await this.prisma.whatsAppRecipient.count({ where: { lastSentAt: { gte: since } } });
    const remaining = limit - used;
    if (reminder && remaining <= 25) return { ok: false, error: 'whatsapp_limit', limitHit: true };
    if (remaining <= 0) return { ok: false, error: 'whatsapp_limit', limitHit: true };
    try {
      await this.prisma.whatsAppRecipient.upsert({
        where: { phoneE164 },
        create: { phoneE164, lastSentAt: new Date() },
        update: { lastSentAt: new Date() },
      });
      const after = await this.prisma.whatsAppRecipient.count({ where: { lastSentAt: { gte: since } } });
      if (after > limit && !(existing && existing.lastSentAt >= since)) {
        return { ok: false, error: 'whatsapp_limit', limitHit: true };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'whatsapp_limit', limitHit: true };
    }
  }

  private async bumpCounter(kind: string, dayKey: string, limit: number): Promise<boolean> {
    const row = await this.prisma.channelUsageCounter.upsert({
      where: { kind_dayKey: { kind, dayKey } },
      create: { kind, dayKey, count: 1 },
      update: { count: { increment: 1 } },
    });
    return row.count <= limit;
  }

  private dayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }
}
