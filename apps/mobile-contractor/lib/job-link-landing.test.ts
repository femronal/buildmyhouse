import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const banned = /\b(escrow|held|protected|safe|guarantee|verified)\b/i;

describe('artisan job link landing', () => {
  it('shows the landing page first and does not claim until the button is tapped', () => {
    const page = read('app/j/[token].tsx');
    const entry = read('components/job-chat/ArtisanJobEntry.tsx');
    expect(page).toContain('ArtisanJobEntry');
    expect(page).toContain('setStarted(true)');
    expect(page).toContain('!started');
    expect(page).toContain('/reopen');
    expect(entry).toContain('See the job');
    expect(entry).toContain('Not this time');
    expect(entry).toContain('More jobs await you');
    expect(entry).toContain("You don't chase anyone");
    expect(entry).toContain('Each stage is funded before it starts.');
    expect(entry).toContain('gc.buildmyhouse.app');
    expect(entry).not.toContain('Your name');
    expect(entry).not.toContain('We email you a 6-digit code');
    expect(entry).not.toContain('preview.line');
    expect(entry).not.toContain('verified');
  });

  it('leads to the code step after the landing button when a code is required', () => {
    const page = read('app/j/[token].tsx');
    expect(page).toContain('setNeedCode(true)');
    expect(page).toContain('VerificationCodeStep');
    expect(page.indexOf('<ArtisanJobEntry')).toBeLessThan(page.indexOf('<VerificationCodeStep'));
  });

  it('skips the landing page when a signed-in return finds an open chat', () => {
    const page = read('app/j/[token].tsx');
    expect(page).toContain('/resume');
    expect(page).toContain('setJobId(body.jobChatId)');
    expect(page).toContain('if (jobId && !needsAccept) return <JobChatRoom jobId={jobId} />');
  });

  it('opens the existing decline sheet from Not this time', () => {
    const page = read('app/j/[token].tsx');
    expect(page).toContain("onDecline={() => setDeclineOpen(true)}");
    expect(page).toContain("Why can't you take it?");
    expect(page).toContain('Decline job');
    expect(page).toContain('/decline');
  });

  it('keeps banned words off the artisan landing page', () => {
    expect(read('components/job-chat/ArtisanJobEntry.tsx')).not.toMatch(banned);
  });
});
