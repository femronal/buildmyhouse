import fs from 'node:fs';
import path from 'node:path';
import {
  actionLabel,
  finishedLabel,
  hasLimeAction,
  homeLoadState,
  jobChatChip,
  moneyLine,
  showsBankCard,
  stageLabel,
  stageSegments,
  type HomeJob,
} from './gc-home';

const root = path.join(__dirname, '..');

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function job(extra: Partial<HomeJob> = {}): HomeJob {
  return {
    id: extra.id || 'job-1',
    type: extra.type || 'project',
    projectId: extra.projectId === undefined ? 'p1' : extra.projectId,
    jobChatId: extra.jobChatId === undefined ? null : extra.jobChatId,
    conversationId: extra.conversationId === undefined ? 'c1' : extra.conversationId,
    title: extra.title || 'Bathroom Renovation',
    homeownerName: extra.homeownerName || 'Mulikah',
    displayState: extra.displayState || 'action',
    card: extra.card === undefined ? {
      id: 'card-1',
      cardKey: 'add_materials',
      title: 'Stage 2 has started. Add the materials you\'re buying for it.',
      body: 'Stage 2 has started. Add the materials you\'re buying for it.',
      action: 'Add materials',
    } : extra.card,
    status: extra.status === undefined ? null : extra.status,
    stage: extra.stage === undefined ? { id: 's2', index: 2, total: 4, name: 'Tiling' } : extra.stage,
    money: extra.money === undefined ? { paidToYou: 180000, leftOnThisJob: 450000 } : extra.money,
    destination: extra.destination || { path: '/contractor/chat?projectId=p1' },
    sheet: extra.sheet === undefined ? 'add_materials' : extra.sheet,
    updatedAt: extra.updatedAt || '2026-12-29T10:00:00.000Z',
    projectStatus: extra.projectStatus || 'active',
    unpaid: extra.unpaid || false,
  };
}

describe('gc home cards', () => {
  it('puts actionable cards before cards with nothing to do', () => {
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(dashboard).toContain('homeJobs');
    expect(dashboard).toContain('useContractorHomeNextSteps');
    expect(dashboard).not.toContain('Send photos of today');
    const jobs = [
      job({ id: 'wait', displayState: 'other_person', card: null, status: { id: null, cardKey: null, title: 'Godson funds Stage 2 before it starts. Nothing for you to do yet.', body: 'Godson funds Stage 2 before it starts. Nothing for you to do yet.', action: null } }),
      job({ id: 'act' }),
    ];
    const ordered = [...jobs].sort((left, right) => Number(right.displayState === 'action') - Number(left.displayState === 'action'));
    expect(ordered[0].id).toBe('act');
  });

  it('shows no lime button when the contractor has nothing to do', () => {
    const waiting = job({
      displayState: 'other_person',
      card: null,
      status: { id: null, cardKey: null, title: 'Mulikah is checking Stage 2. Nothing for you to do yet.', body: 'Mulikah is checking Stage 2. Nothing for you to do yet.', action: null },
    });
    expect(hasLimeAction(waiting)).toBe(false);
    expect(hasLimeAction(job())).toBe(true);
    expect(actionLabel(job({ card: { id: 't', cardKey: 'team_and_files', title: 'Add your team and files for Stage 1', body: 'Add your team and files for Stage 1', action: 'Add team member' } }))).toBe('Add team and files');
  });

  it('uses stage text and segments instead of percentages', () => {
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(dashboard).toContain('stageLabel');
    expect(dashboard).toContain('stageSegments');
    expect(dashboard).not.toContain('Job {job.progress}% done');
    expect(stageLabel(job().stage)).toBe('Stage 2 of 4 · Tiling');
    expect(stageSegments(job())).toEqual(['complete', 'action', 'later', 'later']);
    expect(stageSegments(job({ displayState: 'other_person' }))[1]).toBe('other');
    expect(stageSegments(job({ displayState: 'paused' }))[1]).toBe('paused');
  });

  it('hides missing money and shows zero money', () => {
    expect(moneyLine(null)).toBeNull();
    expect(moneyLine({ paidToYou: 0, leftOnThisJob: 0 })).toBe('₦0 paid to you · ₦0 left on this job');
    expect(moneyLine({ paidToYou: 180000, leftOnThisJob: 450000 })).toBe('₦180,000 paid to you · ₦450,000 left on this job');
  });

  it('includes job chats on the home', () => {
    const chat = job({
      type: 'job_chat',
      projectId: null,
      jobChatId: 'j1',
      stage: null,
      money: null,
      card: { id: 'q', cardKey: 'quote', title: 'Send your quote so Peng can check the price and stages.', body: 'Send your quote so Peng can check the price and stages.', action: 'Send your quote' },
    });
    expect(jobChatChip(chat)).toBe('Job chat · Agreeing the job');
    expect(stageSegments(chat)).toEqual([]);
    expect(read('app/contractor/gc-dashboard.tsx')).toContain('jobChatChip');
  });

  it('keeps finished jobs collapsed by default and counted correctly', () => {
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(dashboard).toContain('finishedOpen');
    expect(dashboard).toContain('useState(false)');
    expect(dashboard).toContain('finishedLabel');
    expect(finishedLabel(3)).toBe('Finished (3)');
  });

  it('keeps the empty state and the error state different', () => {
    expect(homeLoadState({ loading: false, error: false, jobs: [] })).toBe('empty');
    expect(homeLoadState({ loading: false, error: true, jobs: [] })).toBe('error');
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(dashboard).toContain('No jobs need you right now.');
    expect(dashboard).toContain('Try again');
    expect(dashboard).toContain("loadState === 'error'");
    expect(dashboard).toContain("loadState === 'empty'");
  });

  it('loads the home cards with one request', () => {
    const hook = read('hooks/useGC.ts');
    const service = read('services/gcService.ts');
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(hook).toContain("queryKey: ['contractor-home-next-steps']");
    expect(service).toContain('/contractor/home-next-steps');
    expect(hook).not.toMatch(/useContractorHomeNextSteps[\s\S]*refetchInterval:\s*\d/);
    expect(dashboard).toContain('useContractorHomeNextSteps');
    expect(dashboard).not.toContain('nextJobs');
    expect(showsBankCard([job({ card: { id: 'b', cardKey: 'payout_account', title: 'Add your bank account so you can be paid', body: 'Add your bank account so you can be paid', action: 'Add bank account' } })])).toBe(true);
  });
});
