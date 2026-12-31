import fs from 'node:fs';
import path from 'node:path';

describe('start my job chat', () => {
  const page = fs.readFileSync(
    path.join(__dirname, '../../components/start/StartProjectPage.tsx'),
    'utf8',
  );

  it('opens a job chat from the review button and does not open WhatsApp', () => {
    expect(page).toContain('Start my job chat');
    expect(page).toContain('saveStartRequest');
    expect(page).toContain('/job-chats/');
    expect(page).not.toContain('Opening WhatsApp');
    expect(page).not.toContain('Send this brief');
    expect(page).not.toContain('Send your request to WhatsApp');
    const review = page.slice(page.indexOf('function Review'), page.indexOf('function Sent'));
    expect(review).not.toContain('WhatsappLogo');
    expect(review).not.toContain('startWhatsAppUrl');
    expect(review).not.toContain('window.open');
  });

  it('tells the note step that photos and videos go in the job chat', () => {
    const flow = fs.readFileSync(path.join(__dirname, 'flow.ts'), 'utf8');
    expect(flow).toContain('You can add photos and videos in the job chat next.');
    expect(flow).not.toContain('You can send photos on WhatsApp.');
  });

  it('asks for a required email on the reach-you step', () => {
    const contact = page.slice(page.indexOf('function Contact'), page.indexOf('function Continue'));
    expect(contact).toContain('Email address');
    expect(contact).toContain('isValidStartEmail');
    expect(contact).toContain('WhatsApp number');
  });

  it('shows a branded modal when the email already belongs to a contractor', () => {
    const review = page.slice(page.indexOf('function Review'), page.indexOf('function Sent'));
    expect(review).toContain('CONTRACTOR_EMAIL_CODE');
    expect(review).toContain('This email is already a contractor account');
    expect(review).toContain('Use another email');
    expect(review).toContain("stepHref(path.id, 'contact', true)");
  });

  it('opens the job chat before clearing the start draft', () => {
    const review = page.slice(page.indexOf('function Review'), page.indexOf('function Sent'));
    const openAt = review.indexOf('beginStartChatOpen()');
    const chatAt = review.indexOf('router.replace(`/job-chats/${saved.jobChatId}`');
    const clearAt = review.indexOf('clearStartDraft()');
    expect(openAt).toBeGreaterThan(-1);
    expect(chatAt).toBeGreaterThan(openAt);
    expect(clearAt).toBeGreaterThan(chatAt);
    expect(page).toContain('isOpeningStartChat()');
    expect(review).not.toContain('clearStartIdentity()');
  });

  it('asks an existing homeowner to check email instead of opening a code screen', () => {
    const review = page.slice(page.indexOf('function Review'), page.indexOf('function Sent'));
    expect(review).toContain('Check your email');
    expect(review).toContain('Tap Open my chat in the email we sent you.');
    expect(review).toContain('saved.checkEmail');
    expect(review).not.toContain('6-digit');
  });

  it('sends a new homeowner to the invite code screen and keeps the draft', () => {
    const review = page.slice(page.indexOf('function Review'), page.indexOf('function Sent'));
    const inviteAt = review.indexOf('saved.needsVerification && saved.inviteToken');
    const emailAt = review.indexOf('saved.checkEmail || saved.needsVerification');
    expect(inviteAt).toBeGreaterThan(-1);
    expect(emailAt).toBeGreaterThan(inviteAt);
    expect(review).toContain('/j/${saved.inviteToken}');
    expect(review).toContain('bmh.startInvite');
    expect(review.slice(inviteAt, emailAt)).not.toContain('clearStartDraft()');
  });
});
