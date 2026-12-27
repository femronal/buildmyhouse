import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('project chat as the first screen', () => {
  it('opens a project on the chat from home, profile, and notifications', () => {
    expect(read('lib/project-open.ts')).toContain('/chat?projectId=');
    expect(read('app/(tabs)/home.tsx')).toContain('projectChatHref');
    expect(read('app/profile.tsx')).toContain('projectChatHref');
    expect(read('app/notifications.tsx')).toContain('projectChatHref');
    expect(read('app/(tabs)/home.tsx')).not.toContain('router.push(`/dashboard?projectId=${project.id || project.projectId}`)');
  });

  it('shows Talk to BuildMyHouse in the header, not as a row in the messages', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('TalkIconButton');
    expect(chat).toContain('talkToBuildMyHouseHref');
    expect(chat).not.toContain('Talk to BuildMyHouse</Text>');
    expect(chat).toContain('ChatHeader');
  });

  it('invites questions and keeps stage disputes reachable', () => {
    const talk = read('app/talk-to-buildmyhouse.tsx');
    expect(talk).toContain('Ask BuildMyHouse a question, get help with your project, or ask us to mediate.');
    expect(talk).toContain('Stage disputes');
    expect(talk).toContain('Add a contractor');
    expect(talk).not.toMatch(/complaints only/i);
    expect(talk).toContain('ChatComposer');
    expect(talk).toContain('ChatHeader');
  });

  it('lists contractors, unread dots, and the selected chat in the URL', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('contractorId');
    expect(chat).toContain('ContractorSwitcher');
    expect(chat).toContain('projectChatHref');
    const chrome = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/chat-chrome.tsx'), 'utf8');
    expect(chrome).toContain('if (chats.length < 2) return null');
    expect(chrome).toContain('height: 44');
    expect(chrome).toContain('unreadCount');
  });

  it('opens that scope dashboard from an icon and returns to the same chat', () => {
    const chat = read('app/chat.tsx');
    const dashboard = read('app/dashboard.tsx');
    const chrome = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/chat-chrome.tsx'), 'utf8');
    expect(chrome).toContain('Open project dashboard');
    expect(chat).toContain('DashboardIconButton');
    expect(chat).toContain('projectDashboardHref');
    expect(chat).not.toContain('>Dashboard</Text>');
    expect(dashboard).toContain('Back to chat');
    expect(dashboard).toContain('projectChatHref');
  });

  it('does not render a scope card until a scope is written', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('scopeHasContent');
    expect(chat).toContain("card.kind === 'scope'");
    expect(chat).toContain('written &&');
    expect(chat).not.toContain('>SCOPE</Text>');
  });

  it('keeps Material, Team member and File off the homeowner attach sheet', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('onLocation=');
    expect(chat).not.toContain('onMaterial=');
    expect(chat).not.toContain('onTeam=');
    expect(chat).not.toContain('onProjectFile=');
  });

  it('opens a homeowner card on the matching stage tab and item', () => {
    const chat = read('app/chat.tsx');
    const detail = read('app/stage-detail.tsx');
    expect(chat).toContain('/stage-detail?stageId=');
    expect(chat).toContain('itemId=');
    expect(chat).toContain('selected?.pictureUrl');
    expect(detail).toContain("nextTab === 'materials' || nextTab === 'team' || nextTab === 'files'");
    expect(detail).toContain('highlightId');
    expect(detail).toContain('stage-item-');
  });

  it('opens card notifications in the project chat at the card', () => {
    const notes = read('app/notifications.tsx');
    expect(notes).toContain('messageId');
    expect(notes).toContain('projectChatHref');
    expect(notes).toContain('stage_material');
  });

  it('hides the floating WhatsApp bubble on Talk to BuildMyHouse', () => {
    expect(read('components/WhatsAppFloatingChat.tsx')).toContain('/talk-to-buildmyhouse');
    const contractor = fs.readFileSync(path.join(root, '../mobile-contractor/components/WhatsAppFloatingChat.tsx'), 'utf8');
    expect(contractor).toContain('talk-to-buildmyhouse');
  });
});
