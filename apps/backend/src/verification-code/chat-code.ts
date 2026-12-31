/** Part B turns this on so every new browser needs a correct code. */
export const CHAT_CODE_ENFORCED = true;

export const CODE_TTL_MS = 10 * 60 * 1000;
export const DEVICE_CODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const SMS_FALLBACK_MS = 45 * 1000;
export const MAX_WRONG_PER_CHALLENGE = 5;
export const MAX_WRONG_PER_LINK_DAY = 15;
export const CODE_LENGTH = 6;

export function phoneCodesDisabled(): boolean {
  return String(process.env.CHAT_PHONE_CODES_DISABLED || '').toLowerCase() === 'true';
}

export function remindersDisabled(): boolean {
  return String(process.env.CHAT_REMINDERS_DISABLED || '').toLowerCase() === 'true';
}

export function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export function deviceSessionStillOpen(
  session: { revokedAt: Date | null; userId: string; codeVerifiedAt?: Date | null; codeExpiresAt?: Date | null } | null,
  userId: string,
): boolean {
  if (!session || session.revokedAt || session.userId !== userId) return false;
  if (!CHAT_CODE_ENFORCED) return true;
  return Boolean(session.codeVerifiedAt && session.codeExpiresAt && session.codeExpiresAt > new Date());
}
