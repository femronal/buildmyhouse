import answers from '@/lib/page-answers.json';

export type PageAnswerPlacement = 'under-h1' | 'before-trust' | 'before-field-notes';

export type PageAnswerLink = {
  href: string;
  label: string;
};

export type PageAnswerSection = {
  heading: string;
  lead: string;
  bullets?: string[];
  after?: string[];
  links?: PageAnswerLink[];
};

export type PageAnswerBlock = {
  placement: PageAnswerPlacement;
  sections: PageAnswerSection[];
};

const BLOCKS = answers as Record<string, PageAnswerBlock>;

export function pageAnswersFor(path?: string): PageAnswerBlock | undefined {
  if (!path) return undefined;
  const normalized = path.startsWith('/') ? path.replace(/\/+$/, '') || '/' : `/${path}`;
  return BLOCKS[normalized];
}

export function hasPageAnswers(path: string | undefined, placement: PageAnswerPlacement) {
  const block = pageAnswersFor(path);
  return Boolean(block && block.placement === placement && block.sections.length > 0);
}
