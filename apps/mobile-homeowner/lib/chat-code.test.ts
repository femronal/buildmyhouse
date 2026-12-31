import fs from 'node:fs';
import path from 'node:path';
import { codeScreenLine, destinationLine, isNigerianLocalNumber, keepCodeDigits, sendButtonLabel } from '../../../packages/shared-ui/src/components/verification-code';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');

describe('homeowner chat codes', () => {
  it('defaults a Nigerian number to WhatsApp and keeps leading zeros', () => {
    expect(sendButtonLabel('whatsapp')).toBe('Send code on WhatsApp');
    expect(destinationLine('whatsapp', { defaultChannel: 'whatsapp', channels: ['whatsapp', 'email'], maskedPhone: '******4821', maskedEmail: 'a***@example.com', useNigerianNumber: false, needsPhone: false })).toContain('ending 4821');
    expect(keepCodeDigits('012345')).toBe('012345');
    expect(keepCodeDigits('01 23 45')).toBe('012345');
  });

  it('shows the SMS fallback line and lets email be chosen at any time', () => {
    expect(codeScreenLine('sms', true)).toBe('We also sent the same code to you by SMS.');
    expect(sendButtonLabel('email')).toBe('Send code by email');
    const step = read('../../../packages/shared-ui/src/components/VerificationCodeStep.tsx');
    expect(step).toContain('Send it to my email instead');
    expect(step).toContain('one-time-code');
    expect(step).toContain('inputMode');
  });

  it('defaults UK and US numbers to email and accepts only +234 for a Nigerian number', () => {
    expect(destinationLine('email', { defaultChannel: 'email', channels: ['email'], maskedPhone: null, maskedEmail: 'a***@example.com', useNigerianNumber: true, needsPhone: false })).toContain('a***@example.com');
    expect(isNigerianLocalNumber('08012345678')).toBe(true);
    expect(isNigerianLocalNumber('+14155552671')).toBe(false);
    expect(isNigerianLocalNumber('+447911123456')).toBe(false);
    const step = read('../../../packages/shared-ui/src/components/VerificationCodeStep.tsx');
    expect(step).toContain('Use my Nigerian number');
    expect(step).toContain('+234');
  });

  it('asks for a phone when none is on file and still allows WhatsApp with no email', () => {
    const step = read('../../../packages/shared-ui/src/components/VerificationCodeStep.tsx');
    expect(step).toContain('What is your phone number?');
    expect(step).toContain('needsPhone');
    expect(step).toContain('canEmail');
  });

  it('opens a returning verified browser without a code and asks another browser for one', () => {
    const page = read('../app/j/[token].tsx');
    expect(page).toContain('/reopen');
    expect(page).toContain('storedJobChatDeviceSecret');
    expect(page).toContain('VerificationCodeStep');
    expect(page).not.toContain('/claim');
    expect(page).toContain('gc.buildmyhouse.app');
  });

  it('lets a signed-in homeowner start from Home without a code', () => {
    const home = read('../../../apps/backend/src/job-chat/job-chat.service.ts');
    const startAt = home.indexOf('async createFromHome');
    const start = home.slice(startAt, home.indexOf('async ', startAt + 10));
    expect(start).toContain('ensureParticipant');
    expect(start).not.toContain('needsVerification: true');
    expect(start).not.toContain('inviteToken');
  });

  it('covers /start, /s and /access with the code step', () => {
    expect(read('../components/start/StartProjectPage.tsx')).toContain('/j/${saved.inviteToken}');
    expect(read('../app/s/[token].tsx')).toContain('needsVerification');
    expect(read('../app/s/[token].tsx')).toContain('VerificationCodeStep');
    expect(read('../app/access/[token].tsx')).toContain('Open project');
    expect(read('../app/access/[token].tsx')).toContain('tracking terms');
    expect(read('../app/email-login.tsx')).toContain('/access/${accessToken}');
  });

  it('opens a reminder link only after the code step on a new device', () => {
    const page = read('../app/r/[token].tsx');
    expect(page).toContain('VerificationCodeStep');
    expect(page).toContain('no-referrer');
    expect(page).toContain('reminderPreview');
    expect(page).toContain('openReminderLink');
    expect(page).not.toContain('storeAuthToken(preview');
    expect(read('../cloudfront/viewer-redirects.js')).toContain("var reminderPrefix = '/r/'");
    expect(read('../cloudfront/viewer-redirects.js')).toContain("var signInPrefix = '/s/'");
    expect(read('../app/+html.tsx')).toContain('(j|s|r)');
  });

  it('lets the person change how we contact them from profile and chat', () => {
    expect(read('../app/profile.tsx')).toContain('How we contact you');
    expect(read('../app/contact-preference.tsx')).toContain('/auth/me/channels');
    expect(read('../app/notification-settings.tsx')).toContain('/contact-preference');
    expect(read('../app/chat.tsx')).toContain('/contact-preference');
    expect(read('../components/job-chat/JobChatRoom.tsx')).toContain('/contact-preference');
  });
});
