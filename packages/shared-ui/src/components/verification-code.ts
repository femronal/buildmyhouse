export type CodeChannel = 'whatsapp' | 'sms' | 'email';

export type VerificationOptions = {
  defaultChannel: CodeChannel | null;
  channels: CodeChannel[];
  maskedPhone: string | null;
  maskedEmail: string | null;
  useNigerianNumber: boolean;
  needsPhone: boolean;
  alreadyVerified?: boolean;
  name?: string | null;
};

export function digitsOnly(value: string): string {
  return String(value || '').replace(/\D/g, '');
}

export function keepCodeDigits(value: string): string {
  return digitsOnly(value).slice(0, 6);
}

export function phoneEnding(masked?: string | null): string {
  const raw = String(masked || '');
  const tail = digitsOnly(raw.split('*').pop() || '');
  if (tail.length >= 4) return tail.slice(-4);
  const digits = digitsOnly(raw);
  return digits.slice(-4) || 'your phone';
}

export function isNigerianLocalNumber(value: string): boolean {
  const digits = digitsOnly(value);
  const national = digits.startsWith('234') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^[789]\d{9}$/.test(national);
}

export function sendButtonLabel(channel: CodeChannel | null): string {
  if (channel === 'sms') return 'Send code by SMS';
  if (channel === 'email') return 'Send code by email';
  return 'Send code on WhatsApp';
}

export function destinationLine(channel: CodeChannel | null, options: VerificationOptions): string {
  if (channel === 'email') return `We'll send a code to your email ${options.maskedEmail || ''}`.trim();
  const ending = phoneEnding(options.maskedPhone);
  if (channel === 'sms') return `We'll send a code by SMS to your phone ending ${ending}`;
  return `We'll send a code on WhatsApp to your phone ending ${ending}`;
}

export function codeScreenLine(channel: CodeChannel | null, smsFallback: boolean): string {
  if (smsFallback) return 'We also sent the same code to you by SMS.';
  if (channel === 'email') return 'Enter the 6-digit code we sent to your email';
  if (channel === 'sms') return 'Enter the 6-digit code we sent by SMS';
  return 'Enter the 6-digit code we sent to your WhatsApp';
}
