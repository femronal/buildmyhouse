export type HomeMoney = {
  paidToYou: number;
  leftOnThisJob: number;
} | null;

export type HomeStage = {
  id: string;
  index: number;
  total: number;
  name: string;
} | null;

export type HomeCard = {
  id: string | null;
  cardKey: string | null;
  title: string;
  body: string;
  action: string | null;
  stageId?: string | null;
  money?: boolean;
  readOnly?: boolean;
};

export type HomeJob = {
  id: string;
  type: 'project' | 'job_chat';
  projectId: string | null;
  jobChatId: string | null;
  conversationId: string | null;
  title: string;
  homeownerName: string;
  displayState: 'action' | 'neutral' | 'other_person' | 'paused' | 'finished';
  card: HomeCard | null;
  status: HomeCard | null;
  stage: HomeStage;
  money: HomeMoney;
  destination: {
    path: string;
    open?: string | null;
    cardId?: string | null;
    stageId?: string | null;
    quoteId?: string | null;
  };
  sheet: string | null;
  updatedAt: string;
  projectStatus?: string | null;
  unpaid?: boolean;
};

export type HomePayload = {
  jobs: HomeJob[];
  finished: HomeJob[];
};

export type StageSegment = 'complete' | 'action' | 'other' | 'paused' | 'later';

export function shownStep(job: HomeJob) {
  return job.card || job.status;
}

export function hasLimeAction(job: HomeJob) {
  const step = shownStep(job);
  if (job.displayState !== 'action' || !step?.action) return false;
  return step.action !== 'See job' && step.action !== 'See why';
}

export function actionLabel(job: HomeJob) {
  const step = shownStep(job);
  if (!step?.action) return null;
  if (step.cardKey === 'team_and_files' || step.action === 'Add team member') return 'Add team and files';
  return step.action;
}

export function stepText(job: HomeJob) {
  const step = shownStep(job);
  return step?.body || step?.title || '';
}

export function moneyLine(money: HomeMoney) {
  if (!money) return null;
  const paid = Number(money.paidToYou);
  const left = Number(money.leftOnThisJob);
  if (!Number.isFinite(paid) || !Number.isFinite(left)) return null;
  return `₦${paid.toLocaleString('en-US')} paid to you · ₦${left.toLocaleString('en-US')} left on this job`;
}

export function stageLabel(stage: HomeStage) {
  if (!stage) return null;
  return `Stage ${stage.index} of ${stage.total} · ${stage.name}`;
}

export function jobChatChip(job: HomeJob) {
  const text = `${shownStep(job)?.title || ''} ${shownStep(job)?.body || ''} ${shownStep(job)?.action || ''}`;
  if (/bank account|funds Stage 1|confirming the payment|details check/i.test(text)) return 'Job chat · Quote agreed';
  if (/checking your quote/i.test(text)) return 'Job chat · Quote sent';
  return 'Job chat · Agreeing the job';
}

export function stageSegments(job: HomeJob): StageSegment[] {
  if (!job.stage || job.type === 'job_chat') return [];
  const current = job.stage.index;
  return Array.from({ length: job.stage.total }, (_, index) => {
    const number = index + 1;
    if (number < current) return 'complete';
    if (number > current) return 'later';
    if (job.displayState === 'paused') return 'paused';
    if (job.displayState === 'action') return 'action';
    return 'other';
  });
}

export function finishedLabel(count: number) {
  return `Finished (${count})`;
}

export function showsBankCard(jobs: HomeJob[]) {
  return jobs.some((job) => job.card?.cardKey === 'payout_account' || job.card?.action === 'Add bank account');
}

export function homeLoadState(input: { loading: boolean; error: boolean; jobs: HomeJob[] }) {
  if (input.error) return 'error';
  if (input.loading) return 'loading';
  if (!input.jobs.length) return 'empty';
  return 'ready';
}

export function quietLink(job: HomeJob) {
  if (job.displayState === 'paused') return 'See why';
  if (hasLimeAction(job)) return null;
  return 'See job';
}

export const HOME_NEXT_STEPS_PATH = '/contractor/home-next-steps';
export const HOME_NEXT_STEPS_KEY = ['contractor-home-next-steps'];
