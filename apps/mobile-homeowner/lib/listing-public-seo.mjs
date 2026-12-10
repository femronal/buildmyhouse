/**
 * Titles, descriptions, JSON-LD, and hub matching for public listings.
 * Used by the static export and by the profile pages so the raw HTML and
 * the hydrated page describe the same listing.
 */

export const SITEMAP_URL_LIMIT = 45000;
const DEFAULT_ORIGIN = 'https://buildmyhouse.app';

const STOP_TOKENS = new Set([
  'repair',
  'repairs',
  'service',
  'services',
  'nigeria',
  'the',
  'and',
  'for',
  'with',
  'from',
  'your',
  'our',
  'page',
  'guide',
  'contractor',
  'contractors',
  'general',
  'home',
  'house',
  'property',
  'installation',
  'install',
  'tracked',
  'safe',
  'quality',
]);

const TRADE_ALIASES = {
  plumbing: ['plumb'],
  electrical: ['electric'],
  electric: ['electric'],
  roof: ['roof'],
  roofing: ['roof'],
  drainage: ['drain'],
  drain: ['drain'],
  window: ['window', 'aluminium', 'aluminum', 'glaz'],
  aluminium: ['aluminium', 'aluminum', 'window'],
  aluminum: ['aluminium', 'aluminum', 'window'],
  pumping: ['pump'],
  pump: ['pump'],
  fan: ['fan'],
  bathroom: ['bathroom'],
  painting: ['paint'],
  paint: ['paint'],
  kitchen: ['kitchen'],
  renovation: ['renovat'],
  maintenance: ['maintenance'],
  solar: ['solar'],
  generator: ['generator'],
  carpenter: ['carpent'],
  carpentry: ['carpent'],
  welding: ['weld'],
  welder: ['weld'],
  architect: ['architect'],
  interior: ['interior'],
  tiling: ['til'],
  flooring: ['floor'],
  gutter: ['gutter'],
  borehole: ['borehole'],
  pest: ['pest'],
  hvac: ['hvac', 'air condition'],
};

const CITY_SLUGS = [
  'port-harcourt',
  'benin-city',
  'ado-ekiti',
  'birnin-kebbi',
  'cross-river',
  'akwa-ibom',
  'lagos',
  'abuja',
  'fct',
  'rivers',
  'ibadan',
  'oyo',
  'kano',
  'enugu',
  'owerri',
  'imo',
  'warri',
  'delta',
  'calabar',
  'uyo',
  'abeokuta',
  'ogun',
  'kaduna',
  'jos',
  'plateau',
  'onitsha',
  'anambra',
  'aba',
  'abia',
  'ilorin',
  'kwara',
  'maiduguri',
  'borno',
  'sokoto',
  'yola',
  'adamawa',
  'minna',
  'niger',
  'akure',
  'ondo',
  'osogbo',
  'osun',
  'bauchi',
  'gombe',
  'jalingo',
  'taraba',
  'lafia',
  'nasarawa',
  'makurdi',
  'benue',
  'asaba',
  'yenagoa',
  'bayelsa',
  'awka',
  'umuahia',
  'katsina',
  'kebbi',
  'yobe',
  'zamfara',
  'kogi',
  'ekiti',
  'ebonyi',
  'jigawa',
].sort((a, b) => b.split('-').length - a.split('-').length || b.length - a.length);

const CITY_PHRASES = {
  abuja: ['abuja', 'fct'],
  fct: ['abuja', 'fct'],
};

export function cleanText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasRoutePlaceholder(route) {
  return /\[[^\]/]+\]/.test(String(route || ''));
}

export function canonicalRouteWithoutPlaceholder(route) {
  const parts = String(route || '')
    .split('/')
    .filter((part) => part && !/^\[[^\]/]+\]$/.test(part));
  return parts.length ? `/${parts.join('/')}` : '/';
}

function uniqueStrings(values) {
  const seen = new Set();
  const next = [];
  for (const value of values || []) {
    const text = cleanText(value);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    next.push(text);
  }
  return next;
}

function placeLine(city, state) {
  const locality = cleanText(city);
  const region = cleanText(state);
  if (locality && region && locality.toLowerCase() !== region.toLowerCase()) {
    return `${locality}, ${region}`;
  }
  return locality || region || '';
}

export function listingDocumentTitle({ name, trade, city, state }) {
  const who = cleanText(name);
  const what = cleanText(trade);
  const where = cleanText(city) || cleanText(state);
  if (!who) return 'BuildMyHouse';
  if (what && where) return `${who} | ${what} in ${where} | BuildMyHouse`;
  if (what) return `${who} | ${what} | BuildMyHouse`;
  if (where) return `${who} | ${where} | BuildMyHouse`;
  return `${who} | BuildMyHouse`;
}

export function listingMetaDescription({ name, trade, city, state, services }) {
  const who = cleanText(name);
  const what = cleanText(trade);
  const place = placeLine(city, state);
  const offered = uniqueStrings(services).slice(0, 3);
  const head = [who, what, place].filter(Boolean).join(', ');
  if (!offered.length) return head || 'BuildMyHouse';
  const withServices = head ? `${head}. ${offered.join(', ')}` : offered.join(', ');
  if (withServices.length <= 320) return withServices;
  return head || offered[0];
}

export function listingSchemaType(segment, businessTypes) {
  if (segment === 'professionals') return 'ProfessionalService';
  if (segment === 'artisans') return 'HomeAndConstructionBusiness';
  const types = (businessTypes || []).map((item) => String(item || '').toLowerCase());
  if (types.includes('retailer') || types.includes('wholesaler') || types.includes('manufacturer')) {
    return 'Store';
  }
  return 'LocalBusiness';
}

function reviewBlock(bundle) {
  const count = Number(bundle?.summary?.count || 0);
  const average = Number(bundle?.summary?.average);
  const reviews = (bundle?.reviews || []).filter((review) => Number.isFinite(Number(review?.rating)));
  if (count < 1 || !Number.isFinite(average) || !reviews.length) return null;
  return {
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: average,
      reviewCount: count,
      bestRating: 5,
      worstRating: 1,
    },
    review: reviews.slice(0, 10).map((review) => {
      const node = {
        '@type': 'Review',
        reviewRating: {
          '@type': 'Rating',
          ratingValue: Number(review.rating),
          bestRating: 5,
          worstRating: 1,
        },
      };
      const author = cleanText(review.reviewerName);
      if (author) node.author = { '@type': 'Person', name: author };
      const published = cleanText(review.publishedAt);
      if (published) node.datePublished = published;
      const body = cleanText(review.comment);
      if (body) node.reviewBody = body;
      const title = cleanText(review.title);
      if (title && !/verified/i.test(title)) node.name = title;
      return node;
    }),
  };
}

export function listingHead(input) {
  const origin = cleanText(input.origin || DEFAULT_ORIGIN).replace(/\/+$/, '') || DEFAULT_ORIGIN;
  const slug = cleanText(input.slug);
  const canonicalPath = `/${input.segment}/${slug}`;
  const canonical = `${origin}${canonicalPath}`;
  const services = uniqueStrings(input.services);
  const title = listingDocumentTitle(input);
  const description = listingMetaDescription({ ...input, services });
  const trade = cleanText(input.trade);
  const city = cleanText(input.city);
  const state = cleanText(input.state);
  const name = cleanText(input.name);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': listingSchemaType(input.segment, input.businessTypes),
    name,
    url: canonical,
  };
  if (trade) jsonLd.description = trade;
  const knowsAbout = uniqueStrings([trade, ...services.slice(0, 3)]);
  if (knowsAbout.length) jsonLd.knowsAbout = knowsAbout;
  if (city || state) {
    jsonLd.address = { '@type': 'PostalAddress' };
    if (city) jsonLd.address.addressLocality = city;
    if (state) jsonLd.address.addressRegion = state;
  }
  const ratings = reviewBlock(input.reviews);
  if (ratings) {
    jsonLd.aggregateRating = ratings.aggregateRating;
    jsonLd.review = ratings.review;
  }
  return { title, description, canonical, canonicalPath, jsonLd };
}

function oxford(items) {
  if (items.length <= 1) return items[0] || '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function listingWhatWeShow(listing) {
  const trade = cleanText(listing?.trade);
  const place = placeLine(listing?.city, listing?.state);
  const services = uniqueStrings(listing?.services).slice(0, 4);
  const contacts = uniqueStrings(listing?.contacts).slice(0, 4);
  const details = uniqueStrings(listing?.details)
    .map((item) => item.slice(0, 280))
    .slice(0, 3);
  const labels = [];
  if (trade) labels.push('their trade');
  if (place) labels.push('area');
  if (services.length) labels.push('the services they listed');
  if (contacts.length) labels.push('the contact details they listed');
  if (!labels.length && !details.length) return '';
  const intro = labels.length ? `What we show: ${oxford(labels)}.` : '';
  const facts = [trade, place, services.join(', '), contacts.join(', ')].filter(Boolean);
  const factLine = facts.length ? `${facts.join(' · ')}.` : '';
  return [intro, factLine, details.join(' ')].filter(Boolean).join(' ');
}

export function listingReviewAnswer(listing, reviewBundle) {
  const name = cleanText(listing?.name) || 'this business';
  const shown = listingWhatWeShow(listing);
  const closing =
    'Before you pay anyone, get the scope in writing, agree the stages, and pay for a stage only after you have seen it finished.';
  if (reviewBundle?.unknown) {
    return {
      heading: `Does ${name} have reviews?`,
      paragraphs: [shown, closing].filter(Boolean),
      reviews: [],
    };
  }
  const reviews = (reviewBundle?.reviews || []).filter(
    (review) => cleanText(review?.comment) || Number.isFinite(Number(review?.rating)),
  );
  const count = Number(reviewBundle?.summary?.count || 0);
  const hasReviews = count >= 1;
  if (!hasReviews) {
    return {
      heading: `Does ${name} have reviews?`,
      paragraphs: [
        `BuildMyHouse has no customer reviews of ${name} yet. This is a listing, not a verification.`,
        shown,
        closing,
      ].filter(Boolean),
      reviews: [],
    };
  }
  return {
    heading: `Does ${name} have reviews?`,
    paragraphs: [
      `BuildMyHouse has ${count} published customer ${count === 1 ? 'review' : 'reviews'} of ${name}.`,
      shown,
    ].filter(Boolean),
    reviews: reviews.slice(0, 10).map((review) => ({
      rating: Number(review.rating),
      comment: cleanText(review.comment),
      reviewerName: cleanText(review.reviewerName),
    })),
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderListingStaticArticle(listing, reviewBundle) {
  const answer = listingReviewAnswer(listing, reviewBundle);
  const name = cleanText(listing?.name);
  const trade = cleanText(listing?.trade);
  const place = placeLine(listing?.city, listing?.state);
  const services = uniqueStrings(listing?.services).slice(0, 8);
  const details = uniqueStrings(listing?.details)
    .map((item) => item.slice(0, 280))
    .slice(0, 3);
  const parts = ['<article data-bmh-listing-static="1" style="max-width:720px;margin:24px auto;padding:0 16px;color:#171717">'];
  if (name) parts.push(`<h1 style="font-size:32px;line-height:1.2;margin:0 0 8px">${escapeHtml(name)}</h1>`);
  if (trade) parts.push(`<p style="margin:0 0 4px">${escapeHtml(trade)}</p>`);
  if (place) parts.push(`<p style="margin:0 0 12px">${escapeHtml(place)}</p>`);
  if (services.length) {
    parts.push(`<ul>${services.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`);
  }
  for (const detail of details) parts.push(`<p>${escapeHtml(detail)}</p>`);
  parts.push(`<h2 style="font-size:22px;line-height:1.3;margin:20px 0 8px">${escapeHtml(answer.heading)}</h2>`);
  for (const paragraph of answer.paragraphs) {
    parts.push(`<p style="margin:0 0 12px;line-height:1.5">${escapeHtml(paragraph)}</p>`);
  }
  if (answer.reviews.length) {
    parts.push('<ul>');
    for (const review of answer.reviews) {
      const who = review.reviewerName ? `${review.reviewerName}: ` : '';
      const stars = Number.isFinite(review.rating) ? `${review.rating} of 5. ` : '';
      parts.push(`<li>${escapeHtml(`${stars}${who}${review.comment}`.trim())}</li>`);
    }
    parts.push('</ul>');
  }
  parts.push('</article>');
  return parts.join('');
}

export function stripDirectoryLoadingShell(html) {
  const parts = String(html).split(/(<script\b[^>]*>[\s\S]*?<\/script>)/gi);
  return parts
    .map((part) => {
      if (/^<script\b/i.test(part)) return part;
      return part
        .replace(/Loading artisan…/g, '')
        .replace(/Loading profile…/g, '')
        .replace(/Loading vendor…/g, '');
    })
    .join('');
}

export function injectListingStaticArticle(html, articleHtml) {
  if (String(html).includes('data-bmh-listing-static="1"')) return String(html);
  const match = String(html).match(/<body[^>]*>/i);
  if (!match) return `${html}${articleHtml}`;
  const index = match.index + match[0].length;
  return `${html.slice(0, index)}${articleHtml}${html.slice(index)}`;
}

function pushNamed(bits, value) {
  if (!value) return;
  if (typeof value === 'string') {
    bits.push(value);
    return;
  }
  if (typeof value === 'object') {
    if (value.key) bits.push(value.key);
    if (value.label) bits.push(value.label);
  }
}

export function listingTradeText(listing) {
  const bits = [];
  pushNamed(bits, listing?.trade);
  pushNamed(bits, listing?.profession);
  pushNamed(bits, listing?.primaryCategoryLabel);
  pushNamed(bits, listing?.primaryCategory);
  for (const item of listing?.services || []) pushNamed(bits, item);
  for (const item of listing?.specialties || []) pushNamed(bits, item);
  for (const item of listing?.categories || []) pushNamed(bits, item);
  return bits.filter(Boolean).join(' ');
}

function normTokens(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function hasPhrase(value, phrase) {
  const tokens = normTokens(value);
  const want = normTokens(phrase);
  if (!want.length || tokens.length < want.length) return false;
  for (let index = 0; index <= tokens.length - want.length; index += 1) {
    if (want.every((part, offset) => tokens[index + offset] === part)) return true;
  }
  return false;
}

function phrasesForCity(slug) {
  return CITY_PHRASES[slug] || [slug.replace(/-/g, ' ')];
}

function pullCities(tokens) {
  const rest = tokens.slice();
  const cities = [];
  for (const slug of CITY_SLUGS) {
    const parts = slug.split('-');
    for (let index = 0; index <= rest.length - parts.length; index += 1) {
      if (!parts.every((part, offset) => rest[index + offset] === part)) continue;
      cities.push(slug);
      rest.splice(index, parts.length);
      break;
    }
  }
  return { cities, rest };
}

function tradeNeedles(route, tokens) {
  const needles = [];
  for (const token of tokens) {
    if (STOP_TOKENS.has(token)) continue;
    if (TRADE_ALIASES[token]) needles.push(...TRADE_ALIASES[token]);
    else if (token.length >= 4) needles.push(token);
    else if (token === 'fan') needles.push('fan');
  }
  if (String(route).includes('general-contractor')) needles.push('general contractor', 'builder');
  if (String(route).includes('property-maintenance') || String(route).includes('home-maintenance')) {
    needles.push('maintenance');
  }
  return [...new Set(needles)];
}

export function hubMatchForPath(route) {
  const path = String(route || '');
  if (!path.startsWith('/services/') && !path.startsWith('/contractors/')) return null;
  if (hasRoutePlaceholder(path)) return null;
  const tokens = path
    .split('/')
    .filter(Boolean)
    .slice(1)
    .flatMap((part) => part.split('-'))
    .filter(Boolean);
  const { cities, rest } = pullCities(tokens);
  const trades = tradeNeedles(path, rest);
  if (!cities.length && !trades.length) return null;
  return { cities, trades };
}

export function listingMatchesHub(listing, hub) {
  if (!hub || (!hub.cities?.length && !hub.trades?.length)) return false;
  if (hub.cities?.length) {
    const matched = hub.cities.some((slug) =>
      phrasesForCity(slug).some(
        (phrase) => hasPhrase(listing?.city, phrase) || hasPhrase(listing?.state, phrase),
      ),
    );
    if (!matched) return false;
  }
  if (hub.trades?.length) {
    const hay = String(listing?.tradeText || '').toLowerCase();
    if (!hub.trades.some((needle) => hay.includes(String(needle).toLowerCase()))) return false;
  }
  return true;
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function chunkList(items, size = SITEMAP_URL_LIMIT) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

export function sitemapFileNames(segment, count) {
  const chunks = Math.max(1, Math.ceil(count / SITEMAP_URL_LIMIT));
  if (chunks === 1) return [`sitemap-${segment}.xml`];
  return Array.from({ length: chunks }, (_, index) => `sitemap-${segment}-${index + 1}.xml`);
}

export function buildUrlSet(entries) {
  const body = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${xmlEscape(entry.loc)}</loc>${lastmod}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildSitemapIndex(locs) {
  const body = locs
    .map((loc) => `  <sitemap>\n    <loc>${xmlEscape(loc)}</loc>\n  </sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export function isoTimestamp(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
