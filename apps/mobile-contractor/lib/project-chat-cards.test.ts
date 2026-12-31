import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('contractor project chat cards', () => {
  it('uses the dark contractor chat and all six attach actions', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    expect(chat).toContain("const THEME = 'dark'");
    expect(chat).toContain('#0A1628');
    expect(chat).toContain('onLocation=');
    expect(chat).toContain('onMaterial=');
    expect(chat).toContain('onTeam=');
    expect(chat).toContain('onProjectFile=');
    expect(chat).toContain('cardFromChatMessage');
    expect(chat).toContain('You can add materials, team and files once the scope is approved.');
    expect(chat).toContain('Add a stage');
    expect(chat).not.toContain("backgroundColor: '#fff'");
  });

  it('hides Material, Team member and File until stages exist', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    expect(chat).toContain('onMaterial={stagesReady ?');
    expect(chat).toContain('onTeam={stagesReady ?');
    expect(chat).toContain('onProjectFile={stagesReady ?');
  });

  it('opens card Edit on the dashboard form and card notifications in the chat', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    const detail = read('app/contractor/stage-detail.tsx');
    const notes = read('app/contractor/gc-notifications.tsx');
    expect(chat).toContain('edit=1');
    expect(detail).toContain('StageItemModal');
    expect(detail).toContain('Edit material');
    expect(notes).toContain('messageId');
    expect(notes).toContain('/contractor/chat?projectId=');
  });

  it('shows the project name and Homeowner on every messages row', () => {
    const inbox = read('app/contractor/chat.tsx');
    expect(inbox).toContain('contractor.projectName');
    expect(inbox).toContain("'Homeowner'");
    expect(inbox).toContain('/contractor/chat?projectId=${contractor.projectId}');
  });

  it('returns from Talk to BuildMyHouse without stacking another chat', () => {
    const talk = read('app/contractor/talk-to-buildmyhouse.tsx');
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    const job = read('components/job-chat/JobChatRoom.tsx');
    expect(talk).toContain('leaveScreen');
    expect(talk).not.toContain('router.push(`/contractor/chat?projectId=${projectId}`');
    expect(chat).toContain('leaveScreen');
    expect(job).toContain('leaveScreen');
    expect(job).toContain("'/job-chats'");
  });

  it('opens the job chat when a joined contractor still needs inspection', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    const invite = read('app/p/[token].tsx');
    expect(chat).toContain('needsJobChat');
    expect(chat).toContain('carryHomeAction(ownChat.jobChatId');
    expect(chat).toContain('nextStep');
    expect(chat).toContain('add_materials');
    expect(chat).toContain('team_and_files');
    expect(chat).toContain('stage_ready');
    expect(read('components/job-chat/JobChatRoom.tsx')).toContain('theme="dark"');
    const room = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/JobChatRoom.tsx'), 'utf8');
    expect(room).toContain("theme = 'light'");
    expect(room).toContain('#0A1628');
    expect(room).toContain('thread.nextStep');
    expect(room).toContain('composerFocused ? null');
    expect(room).toContain('Check your quote');
    expect(room).toContain('bank_blocked');
    expect(invite).toContain('Open this link and enter the code we send you');
    expect(invite).toContain('VerificationCodeStep');
    expect(read('app/j/[token].tsx')).toContain('Opening your chat');
    expect(read('app/j/[token].tsx')).toContain('/reopen');
    expect(read('app/j/[token].tsx')).not.toContain('/claim');
    expect(read('app/s/[token].tsx')).toContain('/job-chats/sign-in/');
    expect(read('app/s/[token].tsx')).toContain('Email a new sign-in link');
  });

  it('shows group rows in Messages and opens that group', () => {
    const inbox = read('app/contractor/chat.tsx');
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    const group = read('components/project-chat/ContractorGroupChat.tsx');
    const notes = read('app/contractor/gc-notifications.tsx');
    expect(inbox).toContain("contractor.kind === 'group'");
    expect(inbox).toContain('groupId=${contractor.id}');
    expect(inbox).toContain('Group');
    expect(chat).toContain('ContractorSwitcher');
    expect(chat).toContain('groupId');
    expect(group).toContain('Material, team and file cards stay in your private chat with the homeowner.');
    expect(group).toContain("THEME = 'dark'");
    expect(notes).toContain('group_message');
    expect(notes).toContain('groupId=');
  });

  it('opens a home sheet once and never marks a stage ready from that link', () => {
    const chat = read('components/project-chat/ContractorProjectChat.tsx');
    expect(chat).toContain('handledHomeOpen');
    expect(chat).toContain("requestedOpen === 'add_materials'");
    expect(chat).toContain("requestedOpen === 'team_and_files'");
    expect(chat).toContain("requestedOpen === 'stage_ready'");
    expect(chat).toContain("requestedOpen === 'write_scope'");
    expect(chat).toContain('carryHomeAction');
    expect(chat).not.toMatch(/requestedOpen === 'stage_ready'[\s\S]{0,280}markStageReady/);
    const room = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/JobChatRoom.tsx'), 'utf8');
    expect(room).toContain('initialAction');
    expect(room).toContain("open === 'payout_account'");
    expect(room).toContain("open === 'photo_quote'");
    expect(room).toContain("open === 'money_gc'");
  });

  it('keeps banned waiting copy off the stage screens', () => {
    expect(read('app/contractor/stage-detail.tsx')).toContain('Sent for homeowner approval');
    expect(read('app/contractor/stage-detail.tsx')).not.toContain('Waiting for approval');
    expect(read('app/contractor/gc-project-detail.tsx')).toContain('Homeowner funds this stage before it starts');
    expect(read('app/contractor/gc-project-detail.tsx')).not.toContain('Waiting on homeowner to fund the stage');
  });
});
