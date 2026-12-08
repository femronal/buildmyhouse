import { getServiceExperienceContent } from '@/lib/service-experience-content';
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
