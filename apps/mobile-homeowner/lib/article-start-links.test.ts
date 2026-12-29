import { articles } from '@/lib/articles';
import { resolveStartProjectHref, START_PROJECT_PATH } from '@/lib/start-project-href';
import { landVerificationInNigeriaGuideContent } from '@/lib/land-verification-in-nigeria-guide-content';
import { lagosBuildingPermitsAndStageInspectionsPageContent } from '@/lib/lagos-building-permits-and-stage-inspections-content';
import { diasporaRenovateNigeriaFromAbroadPageContent } from '@/lib/diaspora-renovate-nigeria-from-abroad-content';
import { contractorVettingNigeriaDiasporaPageContent } from '@/lib/contractor-vetting-nigeria-diaspora-content';

function collectHrefs(value: unknown, found: string[] = []): string[] {
  if (!value) return found;
  if (typeof value === 'string') {
    if (value.includes('/location') || value.includes('/projects/new')) found.push(value);
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectHrefs(item, found);
    return found;
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectHrefs(item, found);
  }
  return found;
}

describe('article and blog start links', () => {
  it('sends old start-project routes to the new start page', () => {
    expect(resolveStartProjectHref('/location?mode=explore')).toBe(START_PROJECT_PATH);
    expect(resolveStartProjectHref('/projects/new')).toBe(START_PROJECT_PATH);
    expect(resolveStartProjectHref('/projects/new?type=renovation')).toBe(START_PROJECT_PATH);
    expect(resolveStartProjectHref('/start/repair')).toBe('/start/repair');
  });

  it('keeps seeded articles off the old location page', () => {
    for (const article of articles) {
      expect(collectHrefs(article)).toEqual([]);
    }
    expect(articles.some((article) => collectHrefs(article.internalLinks).length === 0)).toBe(true);
    expect(
      articles
        .flatMap((article) => article.internalLinks)
        .some((link) => link.href === START_PROJECT_PATH),
    ).toBe(true);
  });

  it('keeps long-form guides off the old location page', () => {
    expect(landVerificationInNigeriaGuideContent.hero.primaryCta.href).toBe(START_PROJECT_PATH);
    expect(collectHrefs(lagosBuildingPermitsAndStageInspectionsPageContent)).toEqual([]);
    expect(collectHrefs(diasporaRenovateNigeriaFromAbroadPageContent)).toEqual([]);
    expect(collectHrefs(contractorVettingNigeriaDiasporaPageContent)).toEqual([]);
  });
});
