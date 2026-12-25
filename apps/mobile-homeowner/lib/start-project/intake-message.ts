import {
  labeledAnswers,
  type AnswerMap,
  type PathId,
  type StartPath,
} from '@/lib/start-project/flow';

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

export function buildStartIntakeMessage(path: StartPath, answers: AnswerMap): string {
  const labels = labeledAnswers(path, answers);
  const summary = summaryFor(path.id, labels);
  const note = String(labels.note || '').trim();
  if (isJunkStartNote(note)) return summary;
  return summary ? `${note}\n\n${summary}` : note;
}

function summaryFor(pathId: PathId, labels: Record<string, string>): string {
  const parts: string[] = [];
  const push = (value?: string) => {
    if (value?.trim()) parts.push(value.trim());
  };
  if (pathId === 'repair') {
    push(labels.type);
    push(labels.urgency);
    push([labels.state, labels.area].filter(Boolean).join(', '));
    if (labels.access) push(`Access: ${labels.access}`);
    const visit = [labels['visit-day'], labels['visit-time']].filter(Boolean).join(', ');
    if (visit) push(`Visit: ${visit}`);
  } else if (pathId === 'upgrade') {
    push(labels.what);
    if (labels.occupied) push(`Lived in: ${labels.occupied}`);
    push([labels.state, labels.area].filter(Boolean).join(', '));
    if (labels.budget) push(`Budget: ${labels.budget}`);
    if (labels.timing) push(`Start: ${labels.timing}`);
  } else if (pathId === 'build') {
    push(labels.building);
    if (labels.land) push(`Land: ${labels.land}`);
    push([labels.state, labels.area].filter(Boolean).join(', '));
    if (labels.plans) push(`Plans: ${labels.plans}`);
    if (labels.budget) push(`Budget: ${labels.budget}`);
    if (labels.timing) push(`Start: ${labels.timing}`);
  } else {
    push(labels.space);
    push(labels.need);
    push([labels.state, labels.area].filter(Boolean).join(', '));
    if (labels.budget) push(`Budget: ${labels.budget}`);
    if (labels.timing) push(`Start: ${labels.timing}`);
  }
  return parts.join('. ') + (parts.length ? '.' : '');
}
