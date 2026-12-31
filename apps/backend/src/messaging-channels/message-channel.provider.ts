export type ChannelSendResult = {
  ok: boolean;
  messageId?: string;
  error?: string;
  limitHit?: boolean;
};

export interface MessageChannelProvider {
  configured(): boolean;
  sendWhatsAppCode(phoneE164: string, code: string): Promise<ChannelSendResult>;
  sendWhatsAppReminder(phoneE164: string, data: Record<string, string>, kind?: 'reply' | 'action' | 'combined'): Promise<ChannelSendResult>;
  sendSms(phoneE164: string, text: string): Promise<ChannelSendResult>;
  fetchStatus?(messageId: string): Promise<string | null>;
}
