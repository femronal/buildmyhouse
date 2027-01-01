import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const banned = /\b(escrow|held|protected|safe|guarantee|verified)\b/i;

describe('homeowner job link landing', () => {
  it('shows the landing page first and does not claim until the button is tapped', () => {
    const page = read('app/j/[token].tsx');
    const entry = read('components/job-chat/HomeownerJobEntry.tsx');
    expect(page).toContain('HomeownerJobEntry');
    expect(page).toContain('setStarted(true)');
    expect(page).toContain('!started');
    expect(page).toContain('/reopen');
    expect(entry).toContain('Open my chat');
    expect(entry).toContain('You stay in control');
    expect(entry).toContain('You fund each stage before it starts. Approving a stage marks it complete.');
    expect(entry).toContain('buildmyhouse.app');
    expect(entry).not.toContain('Your name');
    expect(entry).not.toContain('We email you a 6-digit code');
    expect(entry).not.toContain('EXAMPLE_REVIEW');
    expect(entry).not.toContain('preview.line');
    expect(entry).not.toContain('verified');
  });

  it('leads to the code step after the landing button when a code is required', () => {
    const page = read('app/j/[token].tsx');
    expect(page).toContain('setNeedCode(true)');
    expect(page).toContain('VerificationCodeStep');
    expect(page.indexOf('<HomeownerJobEntry')).toBeLessThan(page.indexOf('<VerificationCodeStep'));
  });

  it('skips the landing page when a signed-in return finds an open chat', () => {
    const page = read('app/j/[token].tsx');
    expect(page).toContain('/resume');
    expect(page).toContain('setJobId(body.jobChatId)');
    expect(page).toContain('if (jobId && !needsAccept) return <DeferredJobChat jobId={jobId} />');
    expect(page).toContain('!started');
  });

  it('keeps banned words off the homeowner landing page', () => {
    expect(read('components/job-chat/HomeownerJobEntry.tsx')).not.toMatch(banned);
  });
});
