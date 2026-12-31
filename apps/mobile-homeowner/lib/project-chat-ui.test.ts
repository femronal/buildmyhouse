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

  it('shows homeowner item cards and opens View on the full item', () => {
    const chat = read('app/chat.tsx');
    const chrome = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/chat-chrome.tsx'), 'utf8');
    expect(chat).toContain('cardFromChatMessage');
    expect(chat).toContain('ItemCard');
    expect(chat).toContain('ItemDetailSheet');
    expect(chat).toContain('onView=');
    expect(chat).toContain('setViewCard(card)');
    expect(chat).toContain('ItemCard');
    expect(chat).toContain("nextStep.cardKey === 'stage_review'");
    expect(chrome).toContain('>View</Text>');
    expect(chrome).toContain('Open receipt');
    expect(chrome).toContain('Material added|Team member added|File added');
  });

  it('opens card notifications in the project chat at the card', () => {
    const notes = read('app/notifications.tsx');
    expect(notes).toContain('messageId');
    expect(notes).toContain('projectChatHref');
    expect(notes).toContain('stage_material');
  });

  it('shows group chips after contractor chips and opens a group from groupId', () => {
    const chat = read('app/chat.tsx');
    const group = read('components/project-chat/HomeownerGroupChat.tsx');
    const notes = read('app/notifications.tsx');
    expect(chat).toContain('groupId');
    expect(chat).toContain('listed?.groups');
    expect(chat).toContain('kind: \'group\'');
    expect(chat).toContain('projectGroupChatHref');
    expect(group).toContain('GroupChatRoom');
    expect(group).toContain('openGroup');
    expect(notes).toContain('group_message');
    expect(notes).toContain('projectGroupChatHref');
  });

  it('returns from Talk to BuildMyHouse without stacking another chat', () => {
    const talk = read('app/talk-to-buildmyhouse.tsx');
    const chat = read('app/chat.tsx');
    const job = read('components/job-chat/JobChatRoom.tsx');
    const list = read('app/job-chats.tsx');
    expect(talk).toContain('leaveScreen');
    expect(talk).not.toContain('router.push(projectChatHref');
    expect(chat).toContain('leaveScreen');
    expect(job).toContain("chatBackHref");
    expect(job).toContain("/(tabs)/chats");
    expect(list).toContain("leaveScreen(router, '/(tabs)/home')");
  });

  it('sends a midway contractor into the job chat until the project starts', () => {
    const chat = read('app/chat.tsx');
    expect(chat).toContain('needsJobChat');
    expect(chat).toContain('/job-chats/${selected.jobChatId}');
  });

  it('hides the floating WhatsApp bubble on Talk to BuildMyHouse', () => {
    expect(read('components/WhatsAppFloatingChat.tsx')).toContain('/talk-to-buildmyhouse');
    const contractor = fs.readFileSync(path.join(root, '../mobile-contractor/components/WhatsAppFloatingChat.tsx'), 'utf8');
    expect(contractor).toContain('talk-to-buildmyhouse');
  });

  it('starts a job from Home and keeps public start unchanged', () => {
    const home = read('app/(tabs)/home.tsx');
    const start = read('components/home/HomeJobStart.tsx');
    expect(home).toContain('HomeJobStart');
    expect(home).toContain('Your requests');
    expect(home).toContain('HomeBrowseCards');
    expect(home).not.toContain('/location?mode=explore');
    expect(start).toContain('/job-chats/home');
    expect(start).toContain('prepareImageForUpload');
    expect(start).toContain('OR PICK ONE');
    expect(read('components/start/StartProjectPage.tsx')).toContain('/job-chats/');
  });

  it('shows three tabs, a Chats inbox, and general Talk without a project', () => {
    const tabs = read('app/(tabs)/_layout.tsx');
    const chats = read('app/(tabs)/chats.tsx');
    const talk = read('app/talk-to-buildmyhouse.tsx');
    const profile = read('app/profile.tsx');
    const whatsapp = read('components/WhatsAppFloatingChat.tsx');
    expect(tabs).toContain('title: "Home"');
    expect(tabs).toContain('title: "Chats"');
    expect(tabs).toContain('title: "Finance"');
    expect(tabs).toContain('href: null');
    expect(tabs).toContain('#C6F432');
    expect(tabs).toContain('99+');
    expect(chats).toContain('/inbox');
    expect(chats).toContain('Help and questions');
    expect(talk).toContain('generalTalk');
    expect(talk).toContain('markGeneralTalkRead');
    expect(talk).toContain('General');
    expect(talk).toContain('flexGrow: 0, maxHeight: 56');
    expect(talk).toContain('height: 36');
    expect(chats).toContain("item.type !== 'talk'");
    expect(chats).toContain('projectTalk');
    expect(profile).toContain('Explore property');
    expect(profile).toContain('/(tabs)/chats');
    expect(whatsapp).toContain('useCurrentUser');
    expect(whatsapp).toContain('userLoading');
    const room = fs.readFileSync(path.join(root, '../../packages/shared-ui/src/job-chat/JobChatRoom.tsx'), 'utf8');
    expect(room).toContain('Boolean(thread.providerJoinedAt)');
    expect(room).toContain('BuildMyHouse · Job chat');
    expect(room).toContain('theme = \'light\'');
    expect(room).toContain('nextStep');
    expect(room).toContain('Check your quote');
    expect(room).toContain('Every number here comes from your photo or the chat');
    expect(read('components/job-chat/JobChatRoom.tsx')).toContain('theme="light"');
    expect(read('app/chat.tsx')).toContain('NextStepCard');
    expect(read('app/chat.tsx')).toContain('stage_review');
    expect(read('app/chat.tsx')).toContain('fund_next_stage');
  });

  it('opens a job chat link after a code on a new browser', () => {
    const invite = read('app/j/[token].tsx');
    const signIn = read('app/s/[token].tsx');
    expect(invite).toContain('Opening your chat');
    expect(invite).toContain('/reopen');
    expect(invite).toContain('VerificationCodeStep');
    expect(invite).not.toContain('/claim');
    expect(invite).toContain('Ask for a new link');
    expect(invite).not.toContain('continueWithCode');
    expect(signIn).toContain('/job-chats/sign-in/');
    expect(signIn).toContain('VerificationCodeStep');
    expect(signIn).toContain('This sign-in link is no longer valid');
    expect(signIn).toContain('Email a new sign-in link');
  });
});
