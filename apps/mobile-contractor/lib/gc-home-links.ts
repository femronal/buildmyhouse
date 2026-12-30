import { hasLimeAction, type HomeJob } from './gc-home';

export const HOME_OPEN_ACTIONS = [
  'add_materials',
  'team_and_files',
  'stage_ready',
  'write_scope',
  'payout_account',
  'photo_quote',
  'voice_quote',
  'unclear_photo',
  'inspection_done',
  'quote',
  'money_gc',
  'verification',
  'inspection_time',
] as const;

export type HomeOpenAction = (typeof HOME_OPEN_ACTIONS)[number];

export function knownOpenAction(value?: string | string[] | null): HomeOpenAction | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return HOME_OPEN_ACTIONS.includes(raw as HomeOpenAction) ? (raw as HomeOpenAction) : null;
}

export function firstParam(value?: string | string[] | null) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? String(raw) : '';
}

export function homeChatHref(job: HomeJob) {
  const path = job.destination?.path
    || (job.jobChatId ? `/job-chats/${job.jobChatId}` : job.projectId ? `/contractor/chat?projectId=${job.projectId}` : '/contractor/gc-dashboard');
  const [base, existing] = path.split('?');
  const params = new URLSearchParams(existing || '');
  params.set('from', 'home');
  const open = knownOpenAction(job.destination?.open || job.sheet);
  if (open && (hasLimeAction(job) || open === 'quote' || open === 'verification')) {
    params.set('open', open);
    if (job.destination?.cardId || job.card?.id) params.set('cardId', String(job.destination?.cardId || job.card?.id));
    const stageId = job.destination?.stageId || job.card?.stageId || job.stage?.id;
    if (stageId) params.set('stageId', String(stageId));
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function carryHomeAction(jobChatId: string, input: { open?: string | null; cardId?: string | null; stageId?: string | null; from?: string | null }) {
  const params = new URLSearchParams();
  if (input.from === 'home') params.set('from', 'home');
  const open = knownOpenAction(input.open);
  if (open) params.set('open', open);
  if (input.cardId) params.set('cardId', input.cardId);
  if (input.stageId) params.set('stageId', input.stageId);
  const query = params.toString();
  return query ? `/job-chats/${jobChatId}?${query}` : `/job-chats/${jobChatId}`;
}

export function projectActionStillValid(input: {
  open: HomeOpenAction;
  stagesReady: boolean;
  inProgressId?: string | null;
  requestedStageId?: string | null;
  needsScope?: boolean;
}) {
  if (input.open === 'write_scope') return Boolean(input.needsScope);
  if (!['add_materials', 'team_and_files', 'stage_ready'].includes(input.open)) return true;
  if (!input.stagesReady || !input.inProgressId) return false;
  if (input.requestedStageId && input.requestedStageId !== input.inProgressId) return false;
  return true;
}

export function jobActionStillValid(input: {
  open: HomeOpenAction;
  cardKey?: string | null;
  hasAgreement?: boolean;
  approvedByMe?: boolean;
}) {
  if (input.open === 'payout_account') return !input.cardKey || input.cardKey === 'payout_account';
  if (input.open === 'photo_quote') return !input.cardKey || input.cardKey === 'photo_quote';
  if (input.open === 'voice_quote') return !input.cardKey || input.cardKey === 'voice_quote';
  if (input.open === 'unclear_photo') return !input.cardKey || input.cardKey === 'unclear_photo';
  if (input.open === 'inspection_done' || input.open === 'quote') return true;
  if (input.open === 'money_gc') return !input.cardKey || input.cardKey === 'money_gc';
  if (input.open === 'verification') return true;
  return true;
}
