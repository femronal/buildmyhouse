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

  it('shows Talk to BuildMyHouse on the project chat', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('Talk to BuildMyHouse');
    expect(chat).toContain('talkToBuildMyHouseHref');
  });

  it('invites questions and keeps stage disputes reachable', () => {
    const talk = read('app/talk-to-buildmyhouse.tsx');
    expect(talk).toContain('Ask BuildMyHouse a question, get help with your project, or ask us to mediate.');
    expect(talk).toContain('Stage disputes');
    expect(talk).toContain('Add a contractor');
    expect(talk).not.toMatch(/complaints only/i);
  });

  it('lists contractors, unread dots, and the selected chat in the URL', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('contractorId');
    expect(chat).toContain('unreadCount');
    expect(chat).toContain('projectChatHref');
  });

  it('opens that scope dashboard and returns to the same chat', () => {
    const chat = read('app/chat.tsx');
    const dashboard = read('app/dashboard.tsx');
    expect(chat).toContain('Dashboard');
    expect(chat).toContain('projectDashboardHref');
    expect(dashboard).toContain('Back to chat');
    expect(dashboard).toContain('projectChatHref');
  });
});
