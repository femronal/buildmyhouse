import copy from '@/lib/seo-copy-overrides.json';
import { isListedNotVerifiedPage, stripInaccurateVerifiedClaims } from '@/lib/listed-not-verified';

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
  if (isListedNotVerifiedPage(content.canonicalPath)) return base;
  return `Verified ${base}`;
}

export function heroLeadForPage(content: { canonicalPath: string; heroLead: string }) {
  if (!isListedNotVerifiedPage(content.canonicalPath)) return content.heroLead;
  return stripInaccurateVerifiedClaims(content.heroLead);
}

export function heroSecondaryLabel(content: { canonicalPath: string; secondaryCta: { label: string } }) {
  if (!isListedNotVerifiedPage(content.canonicalPath)) return content.secondaryCta.label;
  return stripInaccurateVerifiedClaims(content.secondaryCta.label);
}

export function heroAssuranceForPage(content: { canonicalPath: string }) {
  if (isListedNotVerifiedPage(content.canonicalPath)) {
    return 'Describe the fault once, match a worker, and approve each stage with photo evidence before you pay.';
  }
  return 'Describe the fault once, match a verified worker, and approve each stage with photo evidence before you pay.';
}
