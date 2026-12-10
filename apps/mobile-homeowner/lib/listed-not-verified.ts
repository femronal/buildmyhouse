const HONEST_SERVICE_PATHS = new Set([
  '/services/fan-repair-nigeria',
  '/services/window-repair-nigeria',
  '/services/lagos/plumbing-repair',
]);

export function isListedNotVerifiedPage(path?: string) {
  return Boolean(path && HONEST_SERVICE_PATHS.has(path));
}

function preserveCase(match: string, replacement: string) {
  const first = match.charAt(0);
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function replacePhrase(text: string, pattern: RegExp, replacement: string) {
  return text.replace(pattern, (match) => preserveCase(match, replacement));
}

/** Drop claims that a listing, worker, or plan is verified. Keep the verb "verify". */
export function stripInaccurateVerifiedClaims(text: string) {
  let next = text.replace(
    'Verified workers and stage tracking made a stressful repair feel controlled.',
    'Stage tracking made a stressful repair feel controlled.',
  );
  const phrases: Array<[RegExp, string]> = [
    [/\bverified worker matching\b/gi, 'worker matching'],
    [/\bverified stage completion\b/gi, 'the stage is complete'],
    [/\bverified property work\b/gi, 'property work'],
    [/\bverified project\b/gi, 'tracked project'],
    [/\bverified plans\b/gi, 'plans'],
    [/\bverified progress\b/gi, 'visible progress'],
    [/\bverified artisans\b/gi, 'artisans'],
    [/\bverified plumbers\b/gi, 'plumbers'],
    [/\bverified installers\b/gi, 'installers'],
    [/\bverified technicians\b/gi, 'technicians'],
    [/\bverified electricians\b/gi, 'electricians'],
    [/\bverified roofers\b/gi, 'roofers'],
    [/\bverified specialists\b/gi, 'specialists'],
    [/\bverified contractors\b/gi, 'contractors'],
    [/\bverified contractor\b/gi, 'contractor'],
    [/\bverified workers\b/gi, 'listed workers'],
    [/\bverified worker\b/gi, 'listed worker'],
    [/\bverified artisan\b/gi, 'artisan'],
    [/\bverified plumber\b/gi, 'plumber'],
    [/\bverified installer\b/gi, 'installer'],
    [/\bverified technician\b/gi, 'technician'],
    [/\bverified listings\b/gi, 'listings'],
  ];
  for (const [pattern, replacement] of phrases) {
    next = replacePhrase(next, pattern, replacement);
  }
  // Any leftover "verified" is a claim. "verified on site" is an inspection, and
  // "unverified" is a different word, so both stay.
  next = next.replace(/\bverified\b(?!\s+on\s+site\b)/gi, '');
  return next.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}

/** "fan repair repair" and "Fan Repair repairs" come from appending repair to a headline that already says it. */
export function fixDuplicatedRepairWords(text: string) {
  return text
    .replace(/\b([A-Za-z]+)\s+repair\s+repair\b/gi, '$1 repair')
    .replace(/\b([A-Za-z]+)\s+Repair\s+repairs\b/g, '$1 repairs')
    .replace(/\brepair\s+repairs\b/gi, 'repairs')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const SKIP_KEYS = new Set(['canonicalPath', 'images']);

function mapCopy<T>(value: T, fn: (text: string) => string, key?: string): T {
  if (typeof value === 'string') {
    if (key === 'href' || (key && (key.endsWith('Url') || key.endsWith('Image')))) return value;
    return fn(value) as T;
  }
  if (Array.isArray(value)) return value.map((item) => mapCopy(item, fn)) as T;
  if (value && typeof value === 'object') {
    const next: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_KEYS.has(childKey)) {
        next[childKey] = child;
        continue;
      }
      next[childKey] = mapCopy(child, fn, childKey);
    }
    return next as T;
  }
  return value;
}

export function applyListedNotVerifiedCopy<T extends { canonicalPath: string }>(content: T): T {
  if (!isListedNotVerifiedPage(content.canonicalPath)) return content;
  return mapCopy(content, (text) => {
    const honest = stripInaccurateVerifiedClaims(text);
    return content.canonicalPath === '/services/fan-repair-nigeria' ? fixDuplicatedRepairWords(honest) : honest;
  });
}

export function serviceTrustIntro(path?: string) {
  if (isListedNotVerifiedPage(path)) {
    return 'Listed workers, tracked repairs, and evidence before payment — the BuildMyHouse workflow in four moves.';
  }
  return 'Verified workers, tracked repairs, and evidence before payment — the BuildMyHouse workflow in four moves.';
}

export function serviceStartLine(path?: string) {
  if (isListedNotVerifiedPage(path)) {
    return 'Describe the fault, match a worker, and approve each stage with photo evidence.';
  }
  return 'Describe the fault, match verified workers, and approve each stage with photo evidence.';
}

export function serviceMatchLine(path?: string) {
  if (isListedNotVerifiedPage(path)) return 'Match a worker and track each stage';
  return 'Match verified workers and track each stage';
}

export function serviceFooterLine(path: string | undefined, locationLabel: string) {
  if (isListedNotVerifiedPage(path)) {
    return `Property work in ${locationLabel}. Describe the fault once, approve each stage with photos, then pay.`;
  }
  return `Verified property work in ${locationLabel}. Describe the fault once, approve each stage with photos, then pay.`;
}

export function serviceFooterLabel(path: string | undefined, locationLabel: string) {
  if (isListedNotVerifiedPage(path)) return `Property work / ${locationLabel}`;
  return `Verified property work / ${locationLabel}`;
}
