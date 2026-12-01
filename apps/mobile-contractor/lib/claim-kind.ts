export type ClaimKind = 'professional' | 'artisan' | 'vendor';

export function parseClaimKind(raw?: string | null): ClaimKind {
  if (raw === 'professional' || raw === 'artisan' || raw === 'vendor') return raw;
  return 'artisan';
}

export function claimEndpoints(kind: ClaimKind, token: string) {
  const encoded = encodeURIComponent(token);
  if (kind === 'professional') return `/professionals/claim/${encoded}`;
  if (kind === 'vendor') return `/vendors/claim/${encoded}`;
  return `/artisans/claim/${encoded}`;
}
