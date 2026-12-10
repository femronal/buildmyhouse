import { applyListedNotVerifiedCopy, stripInaccurateVerifiedClaims } from '@/lib/listed-not-verified';
import { getServiceExperienceContent } from '@/lib/service-experience-content';
import type { ServiceExperienceContent } from '@/lib/service-experience-content';
import {
  applyServiceSeoCopy,
  articleSignupCtas,
  heroAssuranceForPage,
  heroKickerForPage,
  heroLeadForPage,
  heroSecondaryLabel,
  seoCopyForPath,
} from '@/lib/seo-copy-overrides';

const PATHS = [
  '/articles/why-nigeria-has-no-constant-electricity-mini-grids',
  '/articles/pumping-machine-repair-maintenance-nigeria-cost-common-faults-technician',
  '/services/fan-repair-nigeria',
  '/services/window-repair-nigeria',
  '/services/lagos/plumbing-repair',
];

function verifiedClaims(page: ServiceExperienceContent) {
  const found: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      if (/\bverified\b/i.test(value)) found.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === 'object') {
      Object.entries(value as Record<string, unknown>).forEach(([key, child]) => {
        if (key === 'images' || key === 'href' || key === 'canonicalPath') return;
        walk(child);
      });
    }
  };
  walk(page);
  return found;
}

describe('seo copy overrides', () => {
  it('keeps the five query-matched titles and descriptions within length caps', () => {
    for (const path of PATHS) {
      const copy = seoCopyForPath(path);
      expect(copy?.title.length).toBeLessThanOrEqual(60);
      expect(copy?.description.length).toBeLessThanOrEqual(155);
      expect(copy?.title.toLowerCase()).not.toContain('verified');
      expect(copy?.description.toLowerCase()).not.toContain('verified');
    }
  });

  it('adds crawlable start links on the two articles', () => {
    expect(
      articleSignupCtas('why-nigeria-has-no-constant-electricity-mini-grids').map((cta) => cta.href),
    ).toEqual(['/start/upgrade', '/start/upgrade']);
    expect(
      articleSignupCtas(
        'pumping-machine-repair-maintenance-nigeria-cost-common-faults-technician',
        'end',
      )[0],
    ).toMatchObject({ href: '/start/repair', label: 'Start a tracked repair' });
  });

  it('sets service head copy and keeps the repair start link', () => {
    for (const path of [
      '/services/fan-repair-nigeria',
      '/services/window-repair-nigeria',
      '/services/lagos/plumbing-repair',
    ]) {
      const page = getServiceExperienceContent(path);
      const copy = seoCopyForPath(path);
      expect(page?.metaTitle).toBe(copy?.title);
      expect(page?.summary).toBe(copy?.description);
      expect(page?.primaryCta.href).toBe('/start/repair');
    }
  });

  it('removes the verified claim from the window hero without changing the start link', () => {
    const page = getServiceExperienceContent('/services/window-repair-nigeria');
    expect(page).not.toBeNull();
    if (!page) return;
    expect(heroLeadForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
    expect(heroKickerForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
    expect(heroSecondaryLabel(page).toLowerCase()).not.toMatch(/\bverified\b/);
    expect(heroAssuranceForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
    expect(page.primaryCta.href).toBe('/start/repair');
    const leftovers = verifiedClaims(page).filter((line) => !/verified on site/i.test(line));
    expect(leftovers).toEqual([]);
  });

  it('removes verified claims and duplicated repair words from fan and Lagos plumbing pages', () => {
    for (const path of ['/services/fan-repair-nigeria', '/services/lagos/plumbing-repair']) {
      const page = getServiceExperienceContent(path);
      expect(page).not.toBeNull();
      if (!page) continue;
      expect(heroLeadForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
      expect(heroKickerForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
      expect(heroSecondaryLabel(page).toLowerCase()).not.toMatch(/\bverified\b/);
      expect(heroAssuranceForPage(page).toLowerCase()).not.toMatch(/\bverified\b/);
      expect(verifiedClaims(page)).toEqual([]);
      expect(JSON.stringify(page).toLowerCase()).not.toContain('repair repair');
      expect(JSON.stringify(page)).not.toContain('Repair repairs');
      expect(page.primaryCta.href).toBe('/start/repair');
    }
    const fan = getServiceExperienceContent('/services/fan-repair-nigeria');
    expect(fan?.archiveTitle.toLowerCase()).toBe('evidence collected before your fan repair is signed off.');
    expect(fan?.fieldNotesHeading.toLowerCase()).toBe('five rules for fan repairs you can actually trust.');
    expect(fan?.pillarsHeadline.startsWith('Fan repairs')).toBe(true);
  });

  it('cleans verified claims on a CMS plumbing payload without changing links', () => {
    const page = applyListedNotVerifiedCopy({
      canonicalPath: '/services/lagos/plumbing-repair',
      heroLead:
        'Plumbing repairs in Lagos, Nigeria with verified workers, staged updates, and evidence before you approve payment.',
      pillars: [
        { title: 'Verified workers', body: 'Release funds after verified progress — not on verbal promises alone.' },
      ],
      engageCards: [
        { title: 'Verified Project', features: ['Verified worker matching', 'Payment tied to verified progress'] },
      ],
      secondaryCta: { label: 'Browse Verified Plans', href: '/location?mode=explore' },
      processSteps: [
        { body: 'Choose from verified plans and workers suited to your scope.' },
        { body: 'Release payment only after verified stage completion.' },
      ],
      faqs: [
        { answer: 'You can assign a verified plumber and approve each stage.' },
        { answer: 'Evidence is required so you can verify work before releasing major payments.' },
      ],
      reviews: [{ quote: 'Verified workers and stage tracking made a stressful repair feel controlled.' }],
    });
    expect(JSON.stringify(page)).not.toMatch(/\bverified\b/i);
    expect(page.faqs[1].answer).toContain('verify work');
    expect(page.secondaryCta.href).toBe('/location?mode=explore');
    expect(page.pillars[0].title).toBe('Listed workers');
    expect(page.engageCards[0].title).toBe('Tracked project');
  });

  it('strips verification claims without rewriting unverified or an on-site check', () => {
    expect(stripInaccurateVerifiedClaims('These are unverified workers.')).toBe('These are unverified workers.');
    expect(stripInaccurateVerifiedClaims('Find a verified contractor for window repairs.')).toBe(
      'Find a contractor for window repairs.',
    );
    expect(stripInaccurateVerifiedClaims('Sliding, locking, and sealing should be verified on site.')).toBe(
      'Sliding, locking, and sealing should be verified on site.',
    );
  });

  it('replaces a CMS service title without touching the call to action', () => {
    const page = applyServiceSeoCopy({
      canonicalPath: '/services/lagos/plumbing-repair',
      metaTitle: 'Plumbing in Lagos | Verified & Tracked | BuildMyHouse',
      summary: 'Find verified plumbing support in Lagos.',
      primaryCta: { href: '/start/repair', label: 'Start a Tracked Repair' },
    });
    expect(page.metaTitle).toBe('Plumber in Lagos: Leaks, Blocked Drains & Pipe Repair');
    expect(page.summary.toLowerCase()).not.toContain('verified');
    expect(page.primaryCta.href).toBe('/start/repair');
  });
});
