import copy from '@/lib/seo-copy-overrides.json';

export type ArticleSignupCta = {
  placement: 'intro' | 'end';
  href: string;
  prompt?: string;
  label: string;
};

export type SeoCopyOverride = {
  title: string;
  description: string;
  ctas?: ArticleSignupCta[];
};

const WINDOW_REPAIR_PATH = '/services/window-repair-nigeria';

const OVERRIDES = copy as Record<string, SeoCopyOverride>;

export function seoCopyForPath(path?: string): SeoCopyOverride | undefined {
  if (!path) return undefined;
  const normalized = path.startsWith('/') ? path.replace(/\/+$/, '') || '/' : `/${path}`;
  return OVERRIDES[normalized];
}

export function articleSignupCtas(slug?: string, placement?: ArticleSignupCta['placement']): ArticleSignupCta[] {
  if (!slug) return [];
  const ctas = seoCopyForPath(`/articles/${slug}`)?.ctas ?? [];
  return placement ? ctas.filter((cta) => cta.placement === placement) : ctas;
}

/** Document title and meta description win over CMS title/excerpt for these paths. */
export function applyServiceSeoCopy<T extends { canonicalPath: string; metaTitle: string; summary: string }>(
  content: T,
): T {
  const override = seoCopyForPath(content.canonicalPath);
  if (!override) return content;
  return {
    ...content,
    metaTitle: override.title,
    summary: override.description,
  };
}

export function heroKickerForPage(content: { canonicalPath: string; headline: string; locationLabel: string }) {
  const base = `${content.headline} · ${content.locationLabel}`;
  if (content.canonicalPath === WINDOW_REPAIR_PATH) return base;
  return `Verified ${base}`;
}

export function heroLeadForPage(content: { canonicalPath: string; heroLead: string }) {
  if (content.canonicalPath !== WINDOW_REPAIR_PATH) return content.heroLead;
  return content.heroLead
    .replace(/\bverified\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function heroSecondaryLabel(content: { canonicalPath: string; secondaryCta: { label: string } }) {
  if (content.canonicalPath !== WINDOW_REPAIR_PATH) return content.secondaryCta.label;
  return content.secondaryCta.label.replace(/\bverified\b/gi, '').replace(/\s{2,}/g, ' ').trim();
}

export function heroAssuranceForPage(content: { canonicalPath: string }) {
  if (content.canonicalPath === WINDOW_REPAIR_PATH) {
    return 'Describe the fault once, match a worker, and approve each stage with photo evidence before you pay.';
  }
  return 'Describe the fault once, match a verified worker, and approve each stage with photo evidence before you pay.';
}
