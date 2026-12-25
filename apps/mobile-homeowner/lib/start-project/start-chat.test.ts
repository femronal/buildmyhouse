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
});
