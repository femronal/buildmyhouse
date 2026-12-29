export const HOME_CHIPS = [
  'Plumbing',
  'Electrical',
  'Roof leak',
  'Painting',
  'AC or generator',
  'Renovation or build',
  'Something else',
] as const;

export function fillChip(current: string, chip: string) {
  const trimmed = current.trim();
  const chipOnly = HOME_CHIPS.some((item) => trimmed === item || trimmed === `${item}.`);
  if (!trimmed || chipOnly) return `${chip}. `;
  return current;
}

export function jobChatStatusLabel(status?: string | null) {
  const labels: Record<string, string> = {
    awaiting_participant: 'Waiting to start',
    negotiating: 'In chat',
    finding_replacement: 'Finding an artisan',
    awaiting_approval: 'Agreement ready',
    verification_pending: 'Checking ID and papers',
    funding_pending: 'Funding stage 1',
    project_active: 'Job started',
    closed: 'Closed',
    ended: 'Closed',
  };
  return labels[status || ''] || 'Waiting to start';
}

export function chatBackHref(from: string | undefined, fallback: string) {
  if (from === 'home') return '/(tabs)/home';
  if (from === 'chats') return '/(tabs)/chats';
  return fallback;
}

export function withChatFrom(href: string, from: 'home' | 'chats') {
  return href.includes('?') ? `${href}&from=${from}` : `${href}?from=${from}`;
}
