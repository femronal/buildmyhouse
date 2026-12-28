import { pageAnswersFor } from '@/lib/page-answers';

describe('answer-first sections', () => {
  it('puts the electricity answers first and skips the unsourced generation figure', () => {
    const block = pageAnswersFor('/articles/why-nigeria-has-no-constant-electricity-mini-grids');
    expect(block?.placement).toBe('under-h1');
    expect(block?.sections.map((section) => section.heading)).toEqual([
      "Why doesn't Nigeria have constant electricity?",
      'Does Nigeria have 24/7 electricity?',
    ]);
    expect(block?.sections[0].lead.startsWith('Because the power fails')).toBe(true);
    expect(block?.sections[1].lead.startsWith('Not reliably from the national grid')).toBe(true);
    expect(JSON.stringify(block).toLowerCase()).not.toContain('how much electricity does nigeria generate');
    expect(JSON.stringify(block)).not.toMatch(/₦|naira|\bngn\b/i);
  });

  it('uses the approved calculator and payment-schedule answers without invented prices', () => {
    const cost = pageAnswersFor('/tools/nigeria-building-cost-planner');
    expect(cost?.sections[0].heading).toBe('How much does it cost to build a house in Nigeria?');
    expect(cost?.sections[0].lead.startsWith('There is no honest single figure')).toBe(true);
    expect(cost?.sections[0].after?.join(' ')).toContain('cost calculator');
    expect(JSON.stringify(cost)).not.toMatch(/₦|\bngn\b|\d{3,}/i);

    const schedule = pageAnswersFor('/tools/milestone-payment-schedule');
    expect(schedule?.placement).toBe('under-h1');
    expect(schedule?.sections[0].heading).toBe('What is a payment schedule for new construction?');
    expect(schedule?.sections[0].lead.startsWith('It is a list of stages')).toBe(true);
    expect(schedule?.sections[0].after?.join(' ')).toContain('Proceed because the stage is complete');
  });

  it('places the fan and window answers where the audit asked', () => {
    expect(pageAnswersFor('/services/fan-repair-nigeria')?.placement).toBe('before-trust');
    expect(pageAnswersFor('/services/fan-repair-nigeria')?.sections[0].lead).toContain('can usually be repaired');
    expect(pageAnswersFor('/services/window-repair-nigeria')?.placement).toBe('before-trust');
    expect(pageAnswersFor('/services/window-repair-nigeria')?.sections[0].lead).toContain('can be repaired');
    expect(pageAnswersFor('/services/window-repair-nigeria')?.sections[0].links).toEqual([
      { href: '/start/repair', label: 'Start a Tracked Repair' },
      {
        href: '/articles/aluminium-window-repair-egbeda-lagos-buildmyhouse-case-study',
        label: 'How BuildMyHouse Repaired a Leaking Aluminium Window in Lagos Without Replacing It',
      },
    ]);
    expect(pageAnswersFor('/articles/fuel-dispenser-installation-commissioning-nigeria')).toBeUndefined();
  });
});
