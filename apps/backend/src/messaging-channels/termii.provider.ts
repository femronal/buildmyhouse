import { Injectable, Logger } from '@nestjs/common';
import { termiiDestination } from '../verification-code/phone';
import { ChannelSendResult, MessageChannelProvider } from './message-channel.provider';
import { termiiUrl } from './termii-url';

const TIMEOUT_MS = 8000;

@Injectable()
export class TermiiProvider implements MessageChannelProvider {
  private readonly logger = new Logger(TermiiProvider.name);

  configured(): boolean {
    return Boolean(this.apiKey() && this.baseUrl());
  }

  whatsappReady(): boolean {
    if (!this.configured() || !this.deviceId()) return false;
    const mode = this.codeMode();
    if (mode === 'token') return true;
    return Boolean(this.authTemplateId());
  }

  smsReady(): boolean {
    return this.configured() && Boolean(this.senderId());
  }

  reminderReady(kind: 'reply' | 'action' | 'combined' = 'reply'): boolean {
    return this.configured() && Boolean(this.deviceId() && this.reminderTemplateId(kind));
  }

  async sendWhatsAppCode(phoneE164: string, code: string): Promise<ChannelSendResult> {
    if (!this.whatsappReady()) return { ok: false, error: 'whatsapp_unconfigured' };
    if (this.codeMode() === 'token') {
      return this.post('/api/sms/send', {
        api_key: this.apiKey(),
        to: termiiDestination(phoneE164),
        from: this.deviceId(),
        sms: code,
        type: 'plain',
        channel: 'whatsapp_otp',
      });
    }
    return this.post('/api/send/template', {
      api_key: this.apiKey(),
      phone_number: termiiDestination(phoneE164),
      device_id: this.deviceId(),
      template_id: this.authTemplateId(),
      data: { otp: code },
    });
  }

  async sendWhatsAppReminder(phoneE164: string, data: Record<string, string>, kind: 'reply' | 'action' | 'combined' = 'reply'): Promise<ChannelSendResult> {
    if (!this.reminderReady(kind)) return { ok: false, error: 'reminder_unconfigured' };
    return this.post('/api/send/template', {
      api_key: this.apiKey(),
      phone_number: termiiDestination(phoneE164),
      device_id: this.deviceId(),
      template_id: this.reminderTemplateId(kind),
      data,
    });
  }

  async sendSms(phoneE164: string, text: string): Promise<ChannelSendResult> {
    if (!this.smsReady()) return { ok: false, error: 'sms_unconfigured' };
    return this.post('/api/sms/send', {
      api_key: this.apiKey(),
      to: termiiDestination(phoneE164),
      from: this.senderId(),
      sms: text,
      type: 'plain',
      channel: 'dnd',
    });
  }

  async fetchStatus(messageId: string): Promise<string | null> {
    if (!this.configured() || !messageId) return null;
    const url = termiiUrl(this.baseUrl(), `/api/sms/inbox?api_key=${encodeURIComponent(this.apiKey())}&message_id=${encodeURIComponent(messageId)}`);
    try {
      const response = await this.fetchWithTimeout(url, { method: 'GET' });
      if (!response.ok) return null;
      const body = await response.json().catch(() => null) as { status?: string } | null;
      return body?.status ? String(body.status) : null;
    } catch {
      return null;
    }
  }

  private async post(path: string, payload: Record<string, unknown>): Promise<ChannelSendResult> {
    const url = termiiUrl(this.baseUrl(), path);
    try {
      const response = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({})) as Record<string, unknown>;
      const message = String(body.message || body.error || '');
      const limitHit = /daily limit|whatsapp.*limit|recipient/i.test(message) || response.status === 429;
      if (!response.ok || (body.code && String(body.code).toLowerCase() !== 'ok' && String(body.code) !== '200')) {
        if (limitHit) this.logger.warn('whatsapp_limit');
        return { ok: false, error: limitHit ? 'whatsapp_limit' : (message || `http_${response.status}`), limitHit };
      }
      const messageId = String(body.message_id_str || body.message_id || '');
      return { ok: true, messageId: messageId || undefined };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'AbortError';
      return { ok: false, error: timedOut ? 'timeout' : 'network' };
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private apiKey(): string {
    return String(process.env.TERMII_API_KEY || '').trim();
  }

  private baseUrl(): string {
    return String(process.env.TERMII_BASE_URL || '').trim();
  }

  private deviceId(): string {
    return String(process.env.TERMII_WHATSAPP_DEVICE_ID || '').trim();
  }

  private authTemplateId(): string {
    return String(process.env.TERMII_WHATSAPP_AUTH_TEMPLATE_ID || '').trim();
  }

  private reminderTemplateId(kind: 'reply' | 'action' | 'combined' = 'reply'): string {
    const named = kind === 'action'
      ? process.env.TERMII_WHATSAPP_ACTION_TEMPLATE_ID
      : kind === 'combined'
        ? process.env.TERMII_WHATSAPP_COMBINED_TEMPLATE_ID
        : process.env.TERMII_WHATSAPP_REPLY_TEMPLATE_ID;
    return String(named || process.env.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID || '').trim();
  }

  private senderId(): string {
    return String(process.env.TERMII_SMS_SENDER_ID || '').trim();
  }

  private codeMode(): string {
    return String(process.env.TERMII_WHATSAPP_CODE_MODE || 'template').trim().toLowerCase();
  }
}
