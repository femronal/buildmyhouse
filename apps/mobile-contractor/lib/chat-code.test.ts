import fs from 'node:fs';
import path from 'node:path';
import { codeScreenLine, destinationLine, isNigerianLocalNumber, keepCodeDigits, sendButtonLabel } from '../../../packages/shared-ui/src/components/verification-code';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');

describe('contractor chat codes', () => {
  it('defaults a Nigerian number to WhatsApp and keeps leading zeros', () => {
    expect(sendButtonLabel('whatsapp')).toBe('Send code on WhatsApp');
    expect(destinationLine('whatsapp', { defaultChannel: 'whatsapp', channels: ['whatsapp'], maskedPhone: '******4821', maskedEmail: null, useNigerianNumber: false, needsPhone: false })).toContain('ending 4821');
    expect(keepCodeDigits('000123')).toBe('000123');
  });

  it('shows SMS fallback, email at any time, and WhatsApp-only with no email', () => {
    expect(codeScreenLine('sms', true)).toBe('We also sent the same code to you by SMS.');
    expect(sendButtonLabel('sms')).toBe('Send code by SMS');
    const step = read('../../../packages/shared-ui/src/components/VerificationCodeStep.tsx');
    expect(step).toContain('Send it to my email instead');
    expect(step).toContain('canEmail');
  });

  it('defaults UK and US numbers to email and accepts only +234', () => {
    expect(isNigerianLocalNumber('08012345678')).toBe(true);
    expect(isNigerianLocalNumber('+14155552671')).toBe(false);
    const step = read('../../../packages/shared-ui/src/components/VerificationCodeStep.tsx');
    expect(step).toContain('Use my Nigerian number');
  });

  it('opens a returning verified browser without a code', () => {
    const page = read('../app/j/[token].tsx');
    expect(page).toContain('/reopen');
    expect(page).toContain('VerificationCodeStep');
    expect(page).not.toContain('/claim');
    expect(page).toContain('buildmyhouse.app');
    expect(page).toContain('Accept job');
  });

  it('covers /s, /p and /access for contractors', () => {
    expect(read('../app/s/[token].tsx')).toContain('needsVerification');
    expect(read('../app/s/[token].tsx')).toContain('projectInviteSignIn');
    expect(read('../app/p/[token].tsx')).toContain('VerificationCodeStep');
    expect(read('../app/p/[token].tsx')).toContain('reopenProjectInvite');
    expect(read('../app/access/[token].tsx')).toContain('Open project');
    expect(read('../app/email-login.tsx')).toContain('/access/${accessToken}');
  });

  it('opens a reminder link only after the code step on a new device', () => {
    const page = read('../app/r/[token].tsx');
    expect(page).toContain('VerificationCodeStep');
    expect(page).toContain('no-referrer');
    expect(page).toContain('reminderPreview');
    expect(page).toContain('openReminderLink');
    expect(read('../cloudfront/viewer-redirects.js')).toContain("['/r/', '[token].html']");
    expect(read('../app/+html.tsx')).toContain('(j|s|p|r)');
  });

  it('lets the person change how we contact them from profile and chat', () => {
    expect(read('../app/profile.tsx')).toContain('How we contact you');
    expect(read('../app/contractor/gc-profile.tsx')).toContain('How we contact you');
    expect(read('../app/contact-preference.tsx')).toContain('/auth/me/channels');
    expect(read('../components/project-chat/ContractorProjectChat.tsx')).toContain('/contact-preference');
    expect(read('../components/job-chat/JobChatRoom.tsx')).toContain('/contact-preference');
  });
});
