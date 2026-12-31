export function digitsOnly(value?: string | null): string {
  return String(value || '').replace(/\D/g, '');
}

/** Store phones as E.164. Nigerian mobiles become +234 followed by 10 digits starting 7, 8 or 9. */
export function toE164(value?: string | null): string | null {
  const digits = digitsOnly(value);
  if (!digits) return null;
  let national = digits;
  if (national.startsWith('234')) national = national.slice(3);
  else if (national.startsWith('0')) national = national.slice(1);
  if (/^[789]\d{9}$/.test(national)) return `+234${national}`;
  if (digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

export function isNigerianMobile(value?: string | null): boolean {
  const e164 = toE164(value);
  return Boolean(e164 && /^\+234[789]\d{9}$/.test(e164));
}

export function termiiDestination(e164: string): string {
  return digitsOnly(e164);
}

export function maskPhone(value?: string | null): string | null {
  const e164 = toE164(value);
  if (!e164) return null;
  const digits = digitsOnly(e164);
  if (digits.length < 6) return '***';
  return `${digits.slice(0, 4)}****${digits.slice(-2)}`;
}

export function maskEmail(value?: string | null): string | null {
  const email = String(value || '').trim().toLowerCase();
  const at = email.indexOf('@');
  if (at < 1) return null;
  return `${email[0]}***${email.slice(at)}`;
}

export function isRealEmail(value?: string | null): boolean {
  const email = String(value || '').trim().toLowerCase();
  return Boolean(email.includes('@') && !email.endsWith('@participants.buildmyhouse.invalid'));
}

export function realEmail(value?: string | null): string | null {
  const email = String(value || '').trim().toLowerCase();
  return isRealEmail(email) ? email : null;
}
