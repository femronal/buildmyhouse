import { applyPaymentFundingCopy, PAYMENT_FUNDING_FAQ_ANSWER } from '@/lib/payment-funding-copy';
import { getServiceExperienceContent } from '@/lib/service-experience-content';
import { mapCmsServicePageToExperience } from '@/lib/cms-service-pages';

describe('payment funding copy', () => {
  it('rewrites the shared pay-after-evidence lines on the window repair page', () => {
    const page = getServiceExperienceContent('/services/window-repair-nigeria');
    expect(page).not.toBeNull();
    if (!page) return;
    expect(page.processSteps.some((step) => /pay after evidence/i.test(step.title))).toBe(false);
    expect(page.processSteps.some((step) => /release payment only after/i.test(step.body))).toBe(false);
    expect(page.processSteps.at(-1)?.title).toBe('Choose how to fund');
    expect(page.faqs.find((faq) => faq.question === 'Do I pay everything upfront?')?.answer).toBe(
      PAYMENT_FUNDING_FAQ_ANSWER,
    );
    expect(page.heroLead).toBe(
      "Window stuck, leaking or won't lock? Repair aluminium and sliding windows near you.",
    );
  });

  it('rewrites stored CMS template lines without changing other FAQs', () => {
    const rewritten = applyPaymentFundingCopy({
      processSteps: [
        { label: 'Approve', title: 'Pay after evidence', body: 'Release payment only after the stage is complete.' },
      ],
      faqs: [
        { question: 'Do I pay everything upfront?', answer: 'No. Payment follows approved stages with evidence at each checkpoint.' },
        { question: 'Can I manage the work from abroad?', answer: 'Yes.' },
      ],
    });
    expect(rewritten.processSteps?.[0]).toMatchObject({
      title: 'Choose how to fund',
      body: 'Fund the whole project at once, or pay each stage before that stage starts.',
    });
    expect(rewritten.faqs?.[0].answer).toBe(PAYMENT_FUNDING_FAQ_ANSWER);
    expect(rewritten.faqs?.[1].answer).toBe('Yes.');
  });

  it('maps a CMS payload through the same funding rewrite', () => {
    const mapped = applyPaymentFundingCopy(
      mapCmsServicePageToExperience({
        id: '1',
        slug: 'plumbing-repair-nigeria',
        region: 'nigeria',
        templateKind: 'plumbing-repair',
        metaTitle: 'Plumbing',
        summary: 'Plumbing repair',
        canonicalPath: '/services/plumbing-repair-nigeria',
        isPublished: true,
        updatedAt: '2026-12-01T00:00:00.000Z',
        payload: {
          locationLabel: 'Nigeria',
          headline: 'Plumbing',
          heroLead: 'Plumbing repair',
          heroMeta: 'Scoped work',
          trustWords: [],
          pillarsHeadline: 'Plumbing',
          archiveTitle: 'Archive',
          fieldNotesHeading: 'Notes',
          workTitle: 'Work',
          workBody: 'Body',
          engageIntro: 'Intro',
          contactPrompt: 'Prompt',
          engageCards: [],
          pillars: [],
          stats: [],
          processSteps: [
            {
              label: 'Approve',
              title: 'Pay after evidence',
              body: 'Release payment only after verified stage completion.',
            },
          ],
          fieldNotes: [],
          reviews: [],
          faqs: [
            {
              question: 'Do I pay everything upfront?',
              answer: 'No. Payment follows approved stages with evidence at each checkpoint.',
            },
          ],
          articleLinks: [],
          images: {
            heroMain: '',
            heroAccent: '',
            strip: '',
            parallaxA: '',
            parallaxB: '',
            workMask: '',
            archive: [],
          },
          primaryCta: { label: 'Start a Tracked Repair', href: '/start/repair' },
          secondaryCta: { label: 'Browse plans', href: '/location?mode=explore' },
        },
      }),
    );
    expect(mapped.processSteps[0].title).toBe('Choose how to fund');
    expect(mapped.faqs[0].answer).toBe(PAYMENT_FUNDING_FAQ_ANSWER);
  });
});
