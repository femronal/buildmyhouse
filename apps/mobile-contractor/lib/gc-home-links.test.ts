import fs from 'node:fs';
import path from 'node:path';
import {
  carryHomeAction,
  homeChatHref,
  jobActionStillValid,
  knownOpenAction,
  projectActionStillValid,
} from './gc-home-links';
import type { HomeJob } from './gc-home';

const root = path.join(__dirname, '..');

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function job(extra: Partial<HomeJob> = {}): HomeJob {
  return {
    id: 'job-1',
    type: extra.type || 'project',
    projectId: extra.projectId === undefined ? 'p1' : extra.projectId,
    jobChatId: extra.jobChatId === undefined ? null : extra.jobChatId,
    conversationId: 'c1',
    title: 'Bathroom Renovation',
    homeownerName: 'Mulikah',
    displayState: extra.displayState || 'action',
    card: extra.card === undefined ? {
      id: 'card-1',
      cardKey: extra.sheet || 'add_materials',
      title: 'Add materials',
      body: 'Add materials',
      action: 'Add materials',
      stageId: 's2',
    } : extra.card,
    status: extra.status || null,
    stage: extra.stage === undefined ? { id: 's2', index: 2, total: 4, name: 'Tiling' } : extra.stage,
    money: null,
    destination: extra.destination || {
      path: extra.type === 'job_chat' ? '/job-chats/j1' : '/contractor/chat?projectId=p1',
      open: extra.sheet || 'add_materials',
      cardId: 'card-1',
      stageId: 's2',
    },
    sheet: extra.sheet || 'add_materials',
    updatedAt: '2026-12-29T10:00:00.000Z',
  };
}

describe('gc home links', () => {
  it('opens add materials, team and files, proof, bank, and quote from known actions', () => {
    expect(homeChatHref(job())).toContain('open=add_materials');
    expect(homeChatHref(job({ sheet: 'team_and_files', card: { id: 'card-2', cardKey: 'team_and_files', title: 'Add team', body: 'Add team', action: 'Add team and files', stageId: 's1' } }))).toContain('open=team_and_files');
    expect(homeChatHref(job({ sheet: 'stage_ready', card: { id: 'card-3', cardKey: 'stage_ready', title: 'Add proof', body: 'Add proof', action: 'Add proof photos and video', stageId: 's3' } }))).toContain('open=stage_ready');
    expect(homeChatHref(job({
      type: 'job_chat',
      projectId: null,
      jobChatId: 'j1',
      sheet: 'payout_account',
      card: { id: 'card-4', cardKey: 'payout_account', title: 'Add bank', body: 'Add bank', action: 'Add bank account' },
      destination: { path: '/job-chats/j1', open: 'payout_account', cardId: 'card-4' },
    }))).toContain('/job-chats/j1?');
    expect(homeChatHref(job({
      type: 'job_chat',
      projectId: null,
      jobChatId: 'j1',
      sheet: 'quote',
      card: { id: null, cardKey: 'quote', title: 'Send your quote', body: 'Send your quote', action: 'Send your quote' },
      destination: { path: '/job-chats/j1', open: 'quote' },
    }))).toContain('open=quote');
    expect(knownOpenAction('mark_ready_now')).toBeNull();
  });

  it('opens a home sheet only once and never marks a stage ready from the link', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    expect(chat).toContain('handledHomeOpen');
    expect(chat).toContain("requestedOpen === 'stage_ready'");
    expect(chat).toContain('setItemKind(\'file\')');
    expect(chat).not.toMatch(/open === 'stage_ready'[\s\S]{0,220}markStageReady/);
    expect(chat).toContain("fromHome ? '/contractor/gc-dashboard'");
  });

  it('does not open a stale or unauthorised stage sheet', () => {
    expect(projectActionStillValid({ open: 'add_materials', stagesReady: true, inProgressId: 's2', requestedStageId: 's2' })).toBe(true);
    expect(projectActionStillValid({ open: 'add_materials', stagesReady: true, inProgressId: 's2', requestedStageId: 'old' })).toBe(false);
    expect(projectActionStillValid({ open: 'team_and_files', stagesReady: false, inProgressId: 's2' })).toBe(false);
    expect(read('components/project-chat/ContractorProjectChat.tsx')).toContain('projectActionStillValid');
    expect(read('components/project-chat/ContractorProjectChat.tsx')).toContain('You can add items only to the stage in progress.');
  });

  it('closes the sheet in the chat and returns home with refreshed cards', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    const dashboard = read('app/contractor/gc-dashboard.tsx');
    expect(chat).toContain('setItemKind(null)');
    expect(chat).toContain("['contractor-home-next-steps']");
    expect(dashboard).toContain('homeChatHref');
    expect(dashboard).toContain('refetchHome');
    expect(jobActionStillValid({ open: 'payout_account', cardKey: 'payout_account' })).toBe(true);
  });

  it('carries a home action through a job chat redirect and leaves shared chat unchanged without it', () => {
    expect(carryHomeAction('j9', { open: 'quote', cardId: 'c1', from: 'home' })).toBe('/job-chats/j9?from=home&open=quote&cardId=c1');
    const shared = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/JobChatRoom.tsx'), 'utf8');
    const gc = read('components/job-chat/JobChatRoom.tsx');
    const homeowner = fs.readFileSync(path.join(root, '../mobile-homeowner/components/job-chat/JobChatRoom.tsx'), 'utf8');
    expect(shared).toContain('initialAction');
    expect(gc).toContain('initialAction');
    expect(homeowner).not.toContain('initialAction');
    expect(shared).toContain("theme = 'light'");
  });
});
