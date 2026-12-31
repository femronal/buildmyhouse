/** Build a Termii URL. Accepts a base with or without a trailing /api. Never produces /api/api. */
export function termiiUrl(base: string, path: string): string {
  const trimmed = String(base || '').trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('TERMII_BASE_URL is missing');
  const parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  if (parsed.protocol !== 'https:') throw new Error('TERMII_BASE_URL must use HTTPS');
  let root = parsed.origin + parsed.pathname.replace(/\/+$/, '');
  if (root.endsWith('/api')) root = root.slice(0, -4);
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${root}${suffix}`;
}
