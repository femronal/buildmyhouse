/**
 * Same values as packages/shared-utils/src/public-phone.ts.
 * The production backend image runs compiled backend code and does not ship
 * the shared-utils TypeScript source, so this copy is compiled into the API.
 */
export const BMH_PUBLIC_PHONE = {
  display: '+234 706 993 8300',
  e164: '+2347069938300',
  waMe: '2347069938300',
} as const;

const OLD_PUBLIC_PHONE_DIGITS = ['813', '903', '6559'].join('[\\s.-]*');
const OLD_PUBLIC_PHONE = new RegExp(`(?:\\+?234|0)[\\s.-]*${OLD_PUBLIC_PHONE_DIGITS}`, 'g');
const OLD_PUBLIC_PHONE_LABEL = new RegExp(`Phone:\\s*(?:\\+?234|0)[\\s.-]*${OLD_PUBLIC_PHONE_DIGITS}`, 'gi');

export function rewritePublicPhoneText(value: string): string {
  return value
    .replace(OLD_PUBLIC_PHONE_LABEL, `Chat with us on WhatsApp: ${BMH_PUBLIC_PHONE.display}`)
    .replace(OLD_PUBLIC_PHONE, BMH_PUBLIC_PHONE.e164);
}

export function rewritePublicPhoneValue<T>(value: T): T {
  if (typeof value === 'string') return rewritePublicPhoneText(value) as T;
  if (Array.isArray(value)) return value.map((item) => rewritePublicPhoneValue(item)) as T;
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      next[key] = rewritePublicPhoneValue(child);
    }
    return next as T;
  }
  return value;
}
