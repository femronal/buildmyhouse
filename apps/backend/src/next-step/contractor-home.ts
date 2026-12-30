import { fundedContractorPrice, summarizeJobMoney } from '../projects/job-money';

export type HomeDisplayState = 'action' | 'neutral' | 'other_person' | 'paused' | 'finished';

export type HomeStage = {
  id: string;
  index: number;
  total: number;
  name: string;
} | null;

export type HomeMoney = {
  paidToYou: number;
  leftOnThisJob: number;
} | null;

export type HomeDestination = {
  path: string;
  open?: string | null;
  cardId?: string | null;
  stageId?: string | null;
  quoteId?: string | null;
};

export type HomeCard = {
  id: string | null;
  cardKey: string | null;
  title: string;
  body: string;
  action: string | null;
  stageId?: string | null;
  payload?: Record<string, unknown> | null;
  money?: boolean;
  readOnly?: boolean;
};

export type ContractorHomeJob = {
  id: string;
  type: 'project' | 'job_chat';
  projectId: string | null;
  jobChatId: string | null;
  conversationId: string | null;
  title: string;
  homeownerName: string;
  displayState: HomeDisplayState;
  card: HomeCard | null;
  status: HomeCard | null;
  stage: HomeStage;
  money: HomeMoney;
  destination: HomeDestination;
  sheet: string | null;
  updatedAt: string;
  projectStatus?: string | null;
  unpaid?: boolean;
};

export function firstName(fullName?: string | null) {
  const first = String(fullName || '').trim().split(/\s+/)[0];
  return first || '';
}

export function homeownerLabel(fullName?: string | null) {
  return firstName(fullName) || 'the homeowner';
}

export function shortHomeownerName(fullName?: string | null) {
  const full = String(fullName || '').trim();
  if (!full) return 'Homeowner';
  const [first, last] = full.split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
}

export function projectMoney(project: {
  budget?: number | null;
  paymentModel?: string | null;
  stages?: Array<{
    status?: string | null;
    estimatedCost?: number | null;
    materials?: any[];
    teamMembers?: any[];
    contractorPayouts?: Array<{ amount?: number | null; voidedAt?: Date | string | null }>;
  }> | null;
  payments?: Array<{ amount?: number | null; status?: string | null }> | null;
}): HomeMoney {
  const money = summarizeJobMoney({
    budget: project.budget || 0,
    stages: project.stages || [],
    payments: project.payments || [],
  });
  const fundedPrice = fundedContractorPrice({
    paymentModel: project.paymentModel,
    budget: money.fullJobPrice,
    stages: project.stages || [],
  });
  const fundedLeft = Math.max(0, Math.round((fundedPrice - money.moneyMoved) * 100) / 100);
  return { paidToYou: money.paidToYou, leftOnThisJob: fundedLeft };
}

export function stageView(
  stages: Array<{ id: string; name?: string | null; status?: string | null; order?: number | null }>,
  current?: { id: string; name?: string | null; order?: number | null; status?: string | null } | null,
  upcoming?: { id: string; name?: string | null; order?: number | null } | null,
): HomeStage {
  const ordered = [...stages].sort((left, right) => Number(left.order || 0) - Number(right.order || 0));
  if (!ordered.length) return null;
  const pick = upcoming || current || ordered[0];
  const index = Math.max(1, ordered.findIndex((stage) => stage.id === pick.id) + 1);
  return {
    id: pick.id,
    index,
    total: ordered.length,
    name: String(pick.name || `Stage ${index}`),
  };
}

export function readOnlyStatus(input: {
  title: string;
  body: string;
  action?: string | null;
  cardKey?: string | null;
}): HomeCard {
  return {
    id: null,
    cardKey: input.cardKey || null,
    title: input.title,
    body: input.body,
    action: input.action || null,
    readOnly: true,
  };
}

export function sortHomeJobs(jobs: ContractorHomeJob[]) {
  const rank = (job: ContractorHomeJob) => {
    if (job.displayState === 'action' && job.card?.money) return 0;
    if (job.displayState === 'action') return 1;
    if (job.displayState === 'neutral') return 2;
    if (job.displayState === 'other_person') return 3;
    if (job.displayState === 'paused') return 4;
    return 5;
  };
  return [...jobs].sort((left, right) => {
    const byRank = rank(left) - rank(right);
    if (byRank) return byRank;
    return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();
  });
}

export function sheetForCard(cardKey?: string | null, action?: string | null) {
  if (!cardKey && !action) return null;
  if (cardKey === 'payout_account') return 'payout_account';
  if (cardKey === 'photo_quote') return 'photo_quote';
  if (cardKey === 'voice_quote') return 'voice_quote';
  if (cardKey === 'unclear_photo') return 'unclear_photo';
  if (cardKey === 'inspection_done') return 'inspection_done';
  if (cardKey === 'money_gc') return 'money_gc';
  if (cardKey === 'add_materials') return 'add_materials';
  if (cardKey === 'team_and_files') return 'team_and_files';
  if (cardKey === 'stage_ready') return 'stage_ready';
  if (cardKey === 'write_scope') return 'write_scope';
  if (action === 'Send your quote' || action === 'Open the quote') return 'quote';
  if (action === 'Complete verification') return 'verification';
  if (action === 'Accept time') return 'inspection_time';
  return cardKey || null;
}
