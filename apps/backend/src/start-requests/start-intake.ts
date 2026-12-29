export type StartPathId = 'repair' | 'upgrade' | 'build' | 'interiors';

export type StartAnswerLabels = Record<string, string>;

const JUNK_NOTES = new Set([
  'nothing',
  'none',
  'n/a',
  'na',
  'no',
  'nil',
  'nope',
  '-',
  '.',
  'nothing else',
  'no thanks',
  'nil.',
]);

export function isValidStartEmail(value: string): boolean {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

export function isJunkStartNote(note: string | null | undefined): boolean {
  const text = String(note || '')
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/g, '');
  return !text || JUNK_NOTES.has(text);
}

function label(labels: StartAnswerLabels, key: string): string {
  return String(labels[key] || '').trim();
}

export function startIntakeTitle(path: StartPathId, labels: StartAnswerLabels): string {
  if (path === 'repair') {
    const type = label(labels, 'type');
    return type ? `${type} repair` : 'Repair';
  }
  if (path === 'upgrade') return label(labels, 'what') ? `Upgrade: ${label(labels, 'what')}` : 'Upgrade or renovation';
  if (path === 'build') return label(labels, 'building') ? `Build: ${label(labels, 'building')}` : 'Full build';
  return label(labels, 'space') ? `Interior: ${label(labels, 'space')}` : 'Interior design';
}

export function startIntakeCity(labels: StartAnswerLabels): string {
  return label(labels, 'area') || label(labels, 'state') || 'Nigeria';
}

export function startIntakeState(labels: StartAnswerLabels): string {
  return label(labels, 'state');
}

export function startIntakeUrgency(path: StartPathId, labels: StartAnswerLabels): string {
  if (path === 'repair') {
    const urgency = label(labels, 'urgency').toLowerCase();
    if (urgency === 'today') return 'today';
    if (urgency.includes('week')) return 'soon';
    return 'soon';
  }
  const timing = label(labels, 'timing').toLowerCase();
  if (timing === 'asap') return 'today';
  return 'soon';
}

export function startIntakeCategory(path: StartPathId, labels: StartAnswerLabels): string {
  if (path === 'repair') return label(labels, 'type') || 'Repair';
  if (path === 'upgrade') return label(labels, 'what') || 'Upgrade';
  if (path === 'build') return label(labels, 'building') || 'Full build';
  return label(labels, 'space') || 'Interior design';
}

export function buildStartIntakeSummary(path: StartPathId, labels: StartAnswerLabels): string {
  const parts: string[] = [];
  const push = (value: string) => {
    if (value) parts.push(value);
  };

  if (path === 'repair') {
    push(label(labels, 'type'));
    push(label(labels, 'urgency'));
    push([label(labels, 'state'), label(labels, 'area')].filter(Boolean).join(', '));
    if (label(labels, 'access')) push(`Access: ${label(labels, 'access')}`);
    const visit = [label(labels, 'visit-day'), label(labels, 'visit-time')].filter(Boolean).join(', ');
    if (visit) push(`Visit: ${visit}`);
  } else if (path === 'upgrade') {
    push(label(labels, 'what'));
    if (label(labels, 'occupied')) push(`Lived in: ${label(labels, 'occupied')}`);
    push([label(labels, 'state'), label(labels, 'area')].filter(Boolean).join(', '));
    if (label(labels, 'budget')) push(`Budget: ${label(labels, 'budget')}`);
    if (label(labels, 'timing')) push(`Start: ${label(labels, 'timing')}`);
  } else if (path === 'build') {
    push(label(labels, 'building'));
    if (label(labels, 'land')) push(`Land: ${label(labels, 'land')}`);
    push([label(labels, 'state'), label(labels, 'area')].filter(Boolean).join(', '));
    if (label(labels, 'plans')) push(`Plans: ${label(labels, 'plans')}`);
    if (label(labels, 'budget')) push(`Budget: ${label(labels, 'budget')}`);
    if (label(labels, 'timing')) push(`Start: ${label(labels, 'timing')}`);
  } else {
    push(label(labels, 'space'));
    if (label(labels, 'need')) push(label(labels, 'need'));
    push([label(labels, 'state'), label(labels, 'area')].filter(Boolean).join(', '));
    if (label(labels, 'budget')) push(`Budget: ${label(labels, 'budget')}`);
    if (label(labels, 'timing')) push(`Start: ${label(labels, 'timing')}`);
  }

  return parts.join('. ') + (parts.length ? '.' : '');
}

export function buildStartIntakeMessage(path: StartPathId, labels: StartAnswerLabels, note?: string | null): string {
  const summary = buildStartIntakeSummary(path, labels);
  const written = String(note || '').trim();
  if (isJunkStartNote(written)) return summary;
  return summary ? `${written}\n\n${summary}` : written;
}

export function matchingCardCopy(name: string, askArea = false): { title: string; body: string; content: string } {
  const first = name.trim().split(/\s+/)[0] || 'there';
  const title = `Hi ${first}, we're matching you with a nearby artisan.`;
  const body = askArea
    ? "We'll message you in this chat.\nWhich area and state is the property in?"
    : "We'll message you in this chat.";
  return { title, body, content: `${title}\n${body}` };
}

export function photoNudgeCopy(): { title: string; action: string; content: string } {
  const title =
    'Why wait? Get pictures and videos of the property, so when the artisan joins they can review them and know what to do next.';
  const action = 'Tap + to add them';
  return { title, action, content: `${title}\n${action}` };
}

export function whatsappFallbackDue(createdAt: Date, hasArtisan: boolean, now = Date.now(), minutes = 10): boolean {
  if (hasArtisan) return false;
  return now - createdAt.getTime() >= minutes * 60 * 1000;
}

export const CONTRACTOR_EMAIL_CODE = 'CONTRACTOR_EMAIL';
export const CONTRACTOR_EMAIL_LINE =
  'This email is already used for a general contractor account. Use another email that is not linked to that contractor account.';
