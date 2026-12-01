export type ClaimLinkKind = 'professional' | 'artisan' | 'vendor';

type ConfigReader = { get: (key: string) => string | undefined } | null | undefined;

export function claimUrl(kind: ClaimLinkKind, rawToken: string, config?: ConfigReader) {
  const base = String(config?.get('CONTRACTOR_APP_URL') || 'https://gc.buildmyhouse.app').replace(/\/$/, '');
  return `${base}/claim-listing/${encodeURIComponent(rawToken)}?kind=${kind}`;
}
