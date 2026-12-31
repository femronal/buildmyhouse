import fs from 'node:fs';
import path from 'node:path';
import { canonicalRouteWithoutPlaceholder, hasRoutePlaceholder } from './lib/listing-public-seo.mjs';

const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || 'https://buildmyhouse.app').replace(/\/+$/, '');
const distDir = path.resolve(process.cwd(), 'dist');

/** Legacy paths that must not compete in Search; point crawlers to canonical URLs. */
const REDIRECTS = {
  '/login': '/',
  '/explore': '/property-projects-nigeria',
  '/rent': '/build-opportunities-nigeria',
  '/diaspora/us/build-in-nigeria': '/diaspora/build-in-nigeria-from-usa-canada',
  '/diaspora/uk/build-in-nigeria': '/diaspora/build-in-nigeria-from-uk',
  // Old year slug still appears in GSC discovery; keep a permanent redirect.
  '/articles/cost-to-build-house-in-nigeria-2024': '/articles/cost-to-build-house-in-nigeria-2026',
  // Earlier Amala Joint campaign destinations before the dedicated blog article existed.
  '/from-kitchen-to-building-site':
    '/blog/what-tracking-your-food-taught-me-about-building-in-nigeria',
  '/story': '/blog/what-tracking-your-food-taught-me-about-building-in-nigeria',
  '/book-repair': '/start/repair',
  '/start-repair': '/start/repair',
  // Retired gutter articles. The live gutter service page is in the sitemap.
  '/articles/understanding-gutter-maintenance': '/services/gutter-maintenance-nigeria',
  '/articles/benefits-of-regular-gutter-cleaning': '/services/gutter-maintenance-nigeria',
  // No flooring service URL is published. /services is 404.
  // /renovation/nigeria is the live page with a Tiling and flooring section.
  '/services/german-flooring-installation-nigeria': '/renovation/nigeria',
  // Partner applications live on the partner host. CloudFront returns the 301.
  // This file is the fallback if a request reaches S3.
  '/partners': 'https://partner.buildmyhouse.app',
};

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.buildmyhouse.app/api').replace(
  /\/+$/,
  '',
);

const PRIVATE_ROUTE_PREFIXES = [
  '/dashboard',
  '/timeline',
  '/stage-detail',
  '/chat',
  '/profile',
  '/notifications',
  '/pending-projects',
  '/billing-payments',
  '/notification-settings',
  '/personal-information',
  '/app-settings',
  '/house-summary',
  '/upload-plan',
  '/email-login',
  '/signup',
  '/reset-password',
  '/google-callback',
  '/choose-project-type',
  '/location',
  '/onboarding-intro',
  '/vendors/manage',
  '/vendors/claim',
  '/professionals/manage',
  '/professionals/claim',
  '/home',
  '/finance',
];

const SEO_PAGES = {
  '/': {
    title: 'House Renovation in Nigeria, Managed from Abroad | BuildMyHouse',
    description:
      'Renovate your house in Nigeria from abroad. See photo and video evidence of every stage before you approve payment, with scope and progress in one place.',
  },
  '/for-contractors': {
    title: 'For Contractors | BuildMyHouse',
    description:
      'Join BuildMyHouse as a verified artisan, repairer, renovator, interior specialist, or general contractor.',
  },
  '/privacy-security': {
    title: 'Privacy Notice | BuildMyHouse',
    description:
      'How BuildMyHouse collects, uses, and protects your personal data when you manage property projects in Nigeria.',
  },
  '/terms-conditions': {
    title: 'Terms & Conditions | BuildMyHouse',
    description:
      'BuildMyHouse Terms of Service and platform policies for homeowners, contractors, and all platform users.',
  },
  '/services/plumbing-repair-nigeria': {
    title: 'Plumber in Lagos, Nigeria | Verified & Tracked Repairs | BuildMyHouse',
    description:
      'Find verified plumbing repair support in Lagos, Nigeria with clearer scope, stage tracking, and homeowner approval checkpoints.',
  },
  '/services/electrical-repair-nigeria': {
    title: 'Electrician in Lagos, Nigeria | Safe, Verified & Tracked | BuildMyHouse',
    description:
      'Get verified electrical repair support in Lagos, Nigeria with documented updates and a safer approval flow.',
  },
  '/services/roof-leak-repair-nigeria': {
    title: 'Leaking Roof Repair in Lagos, Nigeria | Verified Roofers | BuildMyHouse',
    description:
      'Handle roof leak diagnosis, materials, and repairs in Lagos, Nigeria with staged updates and evidence.',
  },
  '/services/drainage-repair-nigeria': {
    title: 'Blocked Drain Repair in Lagos, Nigeria | Verified | BuildMyHouse',
    description:
      'Coordinate drainage fixes in Lagos, Nigeria with clearer scope and progress visibility.',
  },
  '/services/window-repair-nigeria': {
    title: 'Window Repair Near You in Nigeria: Aluminium & Sliding',
    description:
      "Window stuck, leaking or won't lock? Get aluminium window repair near you in Nigeria, see the scope and price first, and approve the work when it's done.",
  },
  '/services/pumping-machine-repair-nigeria': {
    title: 'Water Pump Repair in Lagos, Nigeria | Verified Technicians | BuildMyHouse',
    description:
      'Find verified pumping machine repair support in Lagos, Nigeria with clearer scope and progress updates.',
  },
  '/services/fan-repair-nigeria': {
    title: 'Fan Repair Near You in Nigeria: Standing & Ceiling Fans',
    description:
      "Fan humming, wobbling or not spinning? Book a standing or ceiling fan repair, see the quote before work starts, and approve it when it's done.",
  },
  '/services/rechargeable-fan-repair-nigeria': {
    title: 'Rechargeable Fan Repair in Lagos, Nigeria | Verified Artisans | BuildMyHouse',
    description:
      'Fix rechargeable and inverter fans in Lagos, Nigeria with verified artisans and documented work.',
  },
  '/services/bathroom-repair-nigeria': {
    title: 'Bathroom Repair in Lagos, Nigeria | Tracked & Verified | BuildMyHouse',
    description:
      'Track bathroom repairs and upgrades in Lagos, Nigeria with stage-based coordination.',
  },
  '/services/painting-services-nigeria': {
    title: 'House Painters in Lagos, Nigeria | Quality-Checked Work | BuildMyHouse',
    description:
      'Coordinate painting jobs in Lagos, Nigeria with better scope definition and quality checkpoints.',
  },
  '/services/kitchen-renovation-nigeria': {
    title: 'Kitchen Renovation in Lagos, Nigeria | Tracked Stages | BuildMyHouse',
    description:
      'Plan kitchen upgrades and installation work in Lagos, Nigeria with structured stage visibility.',
  },
  '/services/home-renovation-nigeria': {
    title: 'Home Renovation in Lagos, Nigeria | Verified Contractors | BuildMyHouse',
    description:
      'Manage renovation projects in Lagos, Nigeria with documented scope, updates, and approvals.',
  },
  '/services/general-contractors-nigeria': {
    title: 'Verified General Contractors in Lagos, Nigeria | BuildMyHouse',
    description:
      'Find verified general contractor support in Lagos, Nigeria and execute with better workflow control.',
  },
  '/pricing/repairs': {
    title: 'Repair Pricing Guide Lagos | BuildMyHouse',
    description:
      'Directional repair pricing in Lagos (NGN). Clients pay the contractor\'s approved quote in staged milestones with evidence.',
  },
  '/services/lagos/plumbing-repair': {
    title: 'Plumber in Lagos: Leaks, Blocked Drains & Pipe Repair',
    description:
      "Leak still dripping after the last plumber? Book plumbing repair in Lagos, see the quote before work starts, and approve it only when it's fixed.",
  },
  '/services/lagos/electrical-repair': {
    title: 'Electrician in Lagos | Faults, Rewiring & Safe Tracked Repairs | BuildMyHouse',
    description:
      'Resolve tripping breakers, faulty wiring, and power faults in Lagos with verified electricians and documented repair stages.',
  },
  '/services/lagos/roof-leak-repair': {
    title: 'Leaking Roof Repair in Lagos | Diagnosis & Tracked Fixes | BuildMyHouse',
    description:
      'Stop roof leaks in Lagos with staged diagnosis, material approval, and verified roofers — with evidence before payment.',
  },
  '/services/lagos/drainage-repair': {
    title: 'Blocked Drain & Flooding Repair in Lagos | Verified Specialists | BuildMyHouse',
    description:
      'Fix blocked drains and flooding risks in Lagos with verified specialists, clearer scope, and stage-by-stage visibility.',
  },
  '/services/lagos/painting-services': {
    title: 'House Painters in Lagos | Interior & Exterior with Quality Checks | BuildMyHouse',
    description:
      'Coordinate interior and exterior painting in Lagos with defined scope, surface prep stages, and evidence before payment.',
  },
  '/services/lagos/property-maintenance': {
    title: 'Home Maintenance in Lagos | Tracked Repairs & Evidence Before Payment | BuildMyHouse',
    description:
      'Keep Lagos properties maintained with verified workers, recurring repair tracking, and evidence-based approvals.',
  },
  '/contractors/lagos': {
    title: 'Verified Contractors in Lagos | BuildMyHouse Directory',
    description:
      'Browse verified contractors in Lagos for plumbing, electrical, roof leak repairs, and property maintenance.',
  },
  '/vendors': {
    title: 'Building Material Vendors in Nigeria | BuildMyHouse',
    description:
      'Discover listed building-material suppliers by category, location, brands, and BuildMyHouse verification status.',
  },
  '/vendors/apply': {
    title: 'List your building-material business on BuildMyHouse',
    description:
      'Tell BuildMyHouse what you sell, prove who you are, and become easier for serious buyers to find. Submission does not guarantee approval.',
  },
  '/professionals': {
    title: 'Construction Professionals in Nigeria | BuildMyHouse',
    description:
      'Find architects, engineers, quantity surveyors, land surveyors, property lawyers and other construction professionals in Nigeria. See services, locations and BuildMyHouse credential checks.',
  },
  '/professionals/apply': {
    title: 'List your professional practice on BuildMyHouse',
    description:
      'Apply to appear in the BuildMyHouse construction professionals directory. Submission is not approval or verification.',
  },
  '/contractors/lagos/plumbing-repair': {
    title: 'Plumbing Repair Contractors in Lagos | BuildMyHouse',
    description: 'Browse verified plumbers serving Lagos with ratings and review counts on BuildMyHouse.',
  },
  '/contractors/lagos/electrical-repair': {
    title: 'Electrical Repair Contractors in Lagos | BuildMyHouse',
    description: 'Browse verified electricians in Lagos for faults, rewiring, and safe staged repairs.',
  },
  '/contractors/lagos/roof-leak-repair': {
    title: 'Roof Leak Repair Contractors in Lagos | BuildMyHouse',
    description:
      'Roof leak repair contractors listed in Lagos for leak diagnosis, materials, and tracked fixes. A listing is not a verification.',
  },
  '/property-projects-nigeria': {
    title: 'Property Projects in Nigeria | Repairs, Renovation & Builds | BuildMyHouse',
    description:
      'Pick your project in Nigeria — browse verified repair, upgrade, renovation, and full build scopes in Lagos and nationwide. Start property work with clearer scope and verified professionals.',
  },
  '/build-opportunities-nigeria': {
    title: 'Build Opportunities in Nigeria | Land, Homes & Investment Properties | BuildMyHouse',
    description:
      'Find your next build in Nigeria. Browse verified rentals, houses for sale, land, and redevelopment opportunities in Lagos, Ogun, and across Nigeria.',
  },
  '/articles': {
    title: 'BuildMyHouse Technologies Articles | Construction, Renovation, Diaspora Guides',
    description:
      'Practical BuildMyHouse articles for homeowners in Nigeria and diaspora clients planning construction, renovation, or interior projects.',
  },
  '/articles/cost-to-build-house-in-nigeria-2026': {
    title: 'Cost to Build a House in Nigeria (2026 Guide) | BuildMyHouse',
    description:
      'A practical 2026 guide to building costs in Nigeria, with budget ranges, hidden expenses, and a safer execution workflow for local and diaspora homeowners.',
  },
  '/articles/renovation-checklist-for-homeowners-nigeria': {
    title: 'Renovation Checklist for Homeowners in Nigeria | BuildMyHouse',
    description:
      'A practical renovation checklist for homeowners in Nigeria covering scope, budgeting, contractor selection, stages, and payment discipline.',
  },
  '/articles/diaspora-guide-build-in-nigeria-from-abroad': {
    title: 'Diaspora Guide: Build in Nigeria from Abroad | BuildMyHouse',
    description:
      'A practical diaspora guide to building in Nigeria from abroad with clearer stages, contractor accountability, and remote visibility.',
  },
  '/articles/aluminium-window-repair-egbeda-lagos-buildmyhouse-case-study': {
    title:
      'How BuildMyHouse Repaired a Leaking Aluminium Window in Lagos Without Replacing It',
    description:
      'Real aluminium window repair in Egbeda, Lagos: BuildMyHouse inspected first, reduced replacement to sealing and securing, documented materials, used staged payment, and confirmed completion with the homeowner.',
    ogType: 'article',
  },
  '/blog': {
    title: 'BuildMyHouse Blog | Founder Stories & Property Guides',
    description:
      'Founder stories and practical guides on tracking repairs, renovations and construction projects in Nigeria from home or abroad.',
  },
  '/blog/what-tracking-your-food-taught-me-about-building-in-nigeria': {
    title: 'Why I Built BuildMyHouse | Femi Okunola Founder Story',
    description:
      'Okunola Femi shares why he built BuildMyHouse: from a cold night in Istanbul to Amala Joint, and a system for Nigerians abroad to manage property work in Nigeria with evidence, stages and control.',
    ogType: 'article',
  },
  '/construction/nigeria': {
    title: 'BuildMyHouse Nigeria | Construction Services in Nigeria for Diaspora Homeowners',
    description:
      'BuildMyHouse Nigeria is a property project management platform for homeowners and diaspora users planning house construction in Nigeria, renovation, repairs, and interior upgrades with stage tracking and milestone payment discipline.',
  },
  '/construction/lagos': {
    title: 'House Construction in Lagos | BuildMyHouse',
    description:
      'Build in Lagos with clearer scope, verified contractor workflows, stage tracking, and payment discipline through BuildMyHouse.',
  },
  '/renovation/nigeria': {
    title: 'House Renovation in Nigeria, Stage by Stage | BuildMyHouse',
    description:
      'Planning a house renovation in Nigeria while living abroad? Agree the scope, follow each stage with photo and video evidence, and approve before payment moves.',
  },
  '/interior-design/nigeria': {
    title: 'Interior Design in Lagos, Nigeria | BuildMyHouse',
    description:
      'Manage interior design and furnishing projects in Lagos, Nigeria remotely with verified designers, staged approvals, and payment discipline.',
  },
  '/diaspora/build-in-nigeria-from-uk': {
    title: 'Build in Lagos, Nigeria from the UK | Manage Your Project Remotely | BuildMyHouse',
    description:
      'A practical guide for UK-based Nigerians who want to build in Lagos, Nigeria with more control. Plan your project, verify contractors, track stages, manage payments, and reduce remote-building risk with BuildMyHouse.',
  },
  '/diaspora/build-in-nigeria-from-usa-canada': {
    title: 'Build in Lagos, Nigeria from the USA or Canada | BuildMyHouse',
    description:
      'Build in Lagos, Nigeria from USA or Canada with clearer scope, verified contractor workflows, construction project tracking in Lagos, and milestone payment discipline through BuildMyHouse.',
  },
  '/diaspora/build-in-nigeria-from-abroad': {
    title: 'How to Build a House in Nigeria From Abroad in 2026 | BuildMyHouse',
    description:
      'A step-by-step guide to building a house in Nigeria from abroad. Learn land verification, soil tests, drawings, BOQ, permits, contractor selection, construction stages, payments and remote monitoring.',
  },
  '/diaspora/renovate-in-nigeria-from-abroad': {
    title: 'Renovate in Nigeria from Abroad | BuildMyHouse',
    description:
      'Plan and manage renovation projects in Nigeria from abroad with clearer scope, contractor accountability, and remote visibility.',
  },
  '/diaspora/uk/renovate-parents-house': {
    title: "Renovate Your Parents' House in Nigeria from the UK | BuildMyHouse",
    description:
      "A practical guide for UK-based Nigerians who want to renovate their parents' house in Nigeria with more control, clearer stage tracking, and better payment discipline.",
  },
  '/demo/project-monitoring': {
    title: 'Remote Project Monitoring Demo | BuildMyHouse',
    description:
      'Preview how BuildMyHouse helps diaspora homeowners watch stage progress, receive notifications, and stay in control of payment flow.',
  },
  '/articles/buying-property-lagos-from-abroad-due-diligence': {
    title: 'Buying Property in Lagos From Abroad: Due Diligence Guide | BuildMyHouse',
    description:
      'Buying a house or unfinished building in Lagos from abroad? Learn how to verify ownership, approvals, structural condition, drainage and hidden risks before you commit.',
  },
  '/articles/developer-joint-venture-unfinished-building-nigeria': {
    title: 'How to Develop Your Land or Unfinished Building With a Developer in Nigeria | BuildMyHouse',
    description:
      'Have land or an unfinished building but not enough money to complete it? Understand developer partnerships, Joint Ventures, Build–Operate–Transfer, financing and how to protect your property before signing a deal.',
  },
  '/land-verification-in-nigeria-guide': {
    title: 'Land Verification in Nigeria Guide | BuildMyHouse',
    description:
      'Practical steps to verify land in Nigeria before you buy or build — documents, checks, and how to reduce remote purchase risk.',
  },
  '/building-permit-in-lagos-nigeria-guide': {
    title: 'Building Permit in Lagos, Nigeria Guide | BuildMyHouse',
    description:
      'Understand Lagos building permits, inspections, and when repairs vs renovations need approval — for local and diaspora homeowners.',
  },
  '/how-to-choose-a-general-contractor-in-nigeria': {
    title: 'How to Choose a General Contractor in Nigeria | BuildMyHouse',
    description:
      'A practical checklist for hiring a verified general contractor in Nigeria with clearer scope, stages, and payment discipline.',
  },
};

const PROJECT_MONITORING_VIDEO = {
  title: 'See How Project Monitoring Works',
  description:
    'Watch this quick walkthrough to understand how project tracking and updates look on BuildMyHouse.',
  youtubeUrl: 'https://youtu.be/LuIZYt1DNzw?si=n3b9RvIPkMyY10NS',
  youtubeEmbedUrl: 'https://www.youtube.com/embed/LuIZYt1DNzw',
  youtubeUploadDate: '2026-05-26',
  videoId: 'LuIZYt1DNzw',
  watchPagePath: '/demo/project-monitoring',
};

function buildProjectMonitoringVideoJsonLd() {
  const canonicalUrl = `${WEB_URL}${PROJECT_MONITORING_VIDEO.watchPagePath}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'VideoObject',
        '@id': `${canonicalUrl}#project-monitoring-video`,
        name: PROJECT_MONITORING_VIDEO.title,
        description: PROJECT_MONITORING_VIDEO.description,
        embedUrl: PROJECT_MONITORING_VIDEO.youtubeEmbedUrl,
        contentUrl: PROJECT_MONITORING_VIDEO.youtubeUrl,
        uploadDate: PROJECT_MONITORING_VIDEO.youtubeUploadDate,
        thumbnailUrl: `https://img.youtube.com/vi/${PROJECT_MONITORING_VIDEO.videoId}/hqdefault.jpg`,
        mainEntityOfPage: canonicalUrl,
        publisher: {
          '@type': 'Organization',
          '@id': `${WEB_URL}/#organization`,
          name: 'BuildMyHouse Technologies',
        },
      },
    ],
  };
}

const HOME_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${WEB_URL}/#organization`,
      name: 'BuildMyHouse',
      url: WEB_URL,
      logo: `${WEB_URL}/favicon.png`,
    },
    {
      '@type': 'WebSite',
      '@id': `${WEB_URL}/#website`,
      name: 'BuildMyHouse',
      url: WEB_URL,
    },
    {
      '@type': 'Service',
      '@id': `${WEB_URL}/#service`,
      name: 'BuildMyHouse property workflow platform',
      serviceType: 'Property repair and project coordination in Lagos, Nigeria',
      provider: { '@id': `${WEB_URL}/#organization` },
      areaServed: {
        '@type': 'City',
        name: 'Lagos',
        containedInPlace: { '@type': 'Country', name: 'Nigeria' },
      },
    },
    {
      '@type': 'FAQPage',
      '@id': `${WEB_URL}/#faq`,
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What is BuildMyHouse?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'BuildMyHouse is a trust-and-workflow platform for property work in Lagos, Nigeria.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I use BuildMyHouse if I live abroad?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. BuildMyHouse supports diaspora users who need structured remote project visibility.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I find repairers on BuildMyHouse?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. You can start with repairs like plumbing, electrical faults, roof leaks, and more.',
          },
        },
      ],
    },
  ],
};

function routeFromHtmlFile(filePath) {
  const rel = path.relative(distDir, filePath).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  return `/${rel.replace(/index\.html$/, '').replace(/\.html$/, '').replace(/\/$/, '')}`;
}

function isPrivateRoute(route) {
  return PRIVATE_ROUTE_PREFIXES.some((prefix) => route === prefix || route.startsWith(`${prefix}/`));
}

/** Coming-soon tools rendered by PropertyToolDetailPage. Batch tool landers stay indexable. */
function loadNoindexToolRoutes() {
  const catalog = fs.readFileSync(path.resolve(process.cwd(), 'lib/property-tools-catalog.ts'), 'utf8');
  const batchSlugs = new Set();
  for (const fileName of ['batch-1-pages.ts', 'batch-2-pages.ts']) {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'lib/tools', fileName), 'utf8');
    for (const match of source.matchAll(/^  '([^']+)': \{/gm)) {
      batchSlugs.add(match[1]);
    }
  }
  const routes = [];
  for (const chunk of catalog.split(/\n  \{/)) {
    const slug = chunk.match(/slug:\s*'([^']+)'/)?.[1];
    const status = chunk.match(/status:\s*'([^']+)'/)?.[1];
    const href = chunk.match(/href:\s*'([^']+)'/)?.[1];
    if (!slug || !status || !href || status === 'live' || batchSlugs.has(slug)) continue;
    if (href.startsWith('/tools/')) routes.push(href.split('?')[0]);
  }
  return routes;
}

const NOINDEX_FOLLOW_ROUTES = new Set(loadNoindexToolRoutes());

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Query-string variants of these listings are not separate routes. CloudFront
 * rewrites any query on the bare path to <route>/query.html. That file carries
 * noindex,follow and a canonical to the bare URL. The unfiltered HTML stays
 * indexable. /contractors/lagos is filtered by path, so it is not included.
 */
const FILTERED_DIRECTORY_ROUTES = ['/professionals', '/vendors', '/artisans'];

function writeFilteredDirectoryHtml(route) {
  const sources = candidateHtmlPaths(route);
  if (!sources.length) {
    console.warn(`[seo] No HTML to copy for filtered directory ${route}`);
    return false;
  }
  const canonicalUrl = `${WEB_URL}${route}`;
  let html = fs.readFileSync(sources[0], 'utf8');
  html = html.replace(/<meta\s+[^>]*name=["']robots["'][^>]*>/gi, '');
  html = html.replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>/gi, '');
  html = upsertMeta(html, 'name', 'robots', 'noindex,follow');
  html = upsertLink(html, 'canonical', canonicalUrl);
  html = upsertMeta(html, 'property', 'og:url', canonicalUrl);
  const outPath = path.join(distDir, route.slice(1), 'query.html');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');
  return true;
}

function writeRedirectHtml(route, targetRoute) {
  const absolute = /^https?:\/\//i.test(targetRoute);
  const targetUrl = absolute ? targetRoute : `${WEB_URL}${targetRoute}`;
  const continueLabel = absolute ? targetUrl : targetRoute;
  const script = absolute
    ? `\n  <script>location.replace(${JSON.stringify(targetUrl)});</script>`
    : '';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Redirecting…</title>
  <meta name="robots" content="noindex,follow" />
  <link rel="canonical" href="${targetUrl}" />
  <meta http-equiv="refresh" content="0; url=${targetUrl}" />${script}
</head>
<body>
  <p><a href="${targetUrl}">Continue to ${escapeHtml(continueLabel)}</a></p>
</body>
</html>
`;
  const filePath =
    route === '/'
      ? path.join(distDir, 'index.html')
      : path.join(distDir, `${route.slice(1)}.html`);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, html, 'utf8');
}

function upsertMeta(html, attr, key, value) {
  const pattern =
    attr === 'name'
      ? new RegExp(`<meta\\s+name="${key}"\\s+content="[^"]*"\\s*/?>`, 'i')
      : new RegExp(`<meta\\s+property="${key}"\\s+content="[^"]*"\\s*/?>`, 'i');
  const tag =
    attr === 'name'
      ? `<meta name="${key}" content="${escapeHtml(value)}" />`
      : `<meta property="${key}" content="${escapeHtml(value)}" />`;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `  ${tag}\n</head>`);
}

function upsertLink(html, rel, href, extraAttrs = '') {
  const tag = `<link rel="${rel}" href="${escapeHtml(href)}"${extraAttrs ? ` ${extraAttrs}` : ''} />`;
  if (rel === 'canonical') {
    const without = html.replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>/gi, '');
    return without.replace('</head>', `  ${tag}\n</head>`);
  }
  const pattern = new RegExp(`<link\\s+[^>]*rel=["']${rel}["'][^>]*>`, 'i');
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `  ${tag}\n</head>`);
}

function upsertTitle(html, title) {
  const withoutTitles = html.replace(/<title[^>]*>[\s\S]*?<\/title>/gi, '');
  return withoutTitles.replace('</head>', `  <title>${escapeHtml(title)}</title>\n</head>`);
}

function upsertJsonLd(html, id, payload) {
  const scriptPattern = new RegExp(
    `<script\\s+type="application/ld\\+json"\\s+id="${id}">[\\s\\S]*?<\\/script>`,
    'i',
  );
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  const scriptTag = `<script type="application/ld+json" id="${id}">${json}</script>`;
  if (scriptPattern.test(html)) {
    return html.replace(scriptPattern, scriptTag);
  }
  return html.replace('</head>', `  ${scriptTag}\n</head>`);
}

const MARKDOWN_ALTERNATES = {
  '/': '/index.md',
  '/pricing/repairs': '/pricing/repairs.md',
  '/start': '/start.md',
  '/start/repair': '/start/repair.md',
  '/start/upgrade': '/start/upgrade.md',
  '/start/build': '/start/build.md',
  '/start/interiors': '/start/interiors.md',
};

const followUpQuestions = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'lib/start-project/follow-up-questions.json'), 'utf8'),
);

function followUpDocumentTitle(route) {
  const match = route.match(/^\/start\/(repair|upgrade|build|interiors)\/([^/]+)$/);
  if (!match) return null;
  const label = followUpQuestions.labels?.[match[1]];
  const question = followUpQuestions.questions?.[match[1]]?.[match[2]];
  if (!label || !question) return null;
  return `${question} | ${label} | BuildMyHouse`;
}

SEO_PAGES['/tools/milestone-payment-schedule'] = {
  title: 'Milestone Payment Schedule Builder | BuildMyHouse',
  description:
    'Create a simple stage-by-stage payment plan for building or renovating in Nigeria. Control when to pay, what proof to request, and how much buffer to keep for unexpected changes.',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'What is a milestone payment schedule?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'It is a stage-by-stage plan that says when money should be paid, how much should be paid, and what proof should come before payment.',
        },
      },
      {
        '@type': 'Question',
        name: 'Why should I keep a contingency buffer?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Because building and renovation projects in Nigeria can face hidden defects, scope changes, or price movement. A contingency buffer helps you plan for that instead of panicking later.',
        },
      },
      {
        '@type': 'Question',
        name: 'Should I pay the next stage if the current stage is still ongoing?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'No. If the current stage is not genuinely complete, do not proceed casually to the next payment.',
        },
      },
    ],
  },
};

SEO_PAGES['/tools/renovation-budget-planner'] = {
  title: 'Renovation Budget Planner | BuildMyHouse',
  description:
    'Estimate your renovation budget in Nigeria by room, work type, finish level, and location. A simple planning tool for diaspora homeowners who want to renovate with more control.',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Is this a final renovation quote?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'No. This is a rough planning estimate to help you think clearly before the project starts.',
        },
      },
      {
        '@type': 'Question',
        name: 'Why should I add contingency?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Because renovation can uncover hidden problems after work begins, especially in older properties.',
        },
      },
      {
        '@type': 'Question',
        name: 'Which rooms usually cost more to renovate?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Kitchen, bathrooms, roofing, plumbing, and electrical work usually consume more money than lighter cosmetic areas.',
        },
      },
    ],
  },
};

for (const fileName of ['batch-1-seo.json', 'batch-2-seo.json']) {
  const seoPath = path.resolve(process.cwd(), 'lib/tools', fileName);
  if (!fs.existsSync(seoPath)) continue;
  const pages = JSON.parse(fs.readFileSync(seoPath, 'utf8'));
  for (const [route, page] of Object.entries(pages)) {
    SEO_PAGES[route] = page;
  }
}

const startIndexable = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'lib/start-project/indexable.json'), 'utf8'),
);
for (const [route, page] of Object.entries(startIndexable)) {
  SEO_PAGES[route] = { title: page.title, description: page.description };
}

// Titles already used by the page components. Static HTML was falling back to
// "BuildMyHouse Technologies" because these routes were missing here.
const EXISTING_PAGE_SEO = {
  '/artisans': {
    title: 'Artisans and Repair Technicians in Nigeria | BuildMyHouse',
    description:
      'Find plumbers, bricklayers, electricians, roofers and other repair artisans by what needs fixing and where they work. A listing can be public while the profile is still thin. Listing is not the same as verification.',
  },
  '/construction/abuja': {
    title: 'House Construction in Abuja | BuildMyHouse',
    description:
      'Build in Abuja with verified contractor matching, budget visibility, and project tracking across each stage.',
  },
  '/construction/port-harcourt': {
    title: 'House Construction in Port Harcourt | BuildMyHouse',
    description:
      'Execute residential building projects in Port Harcourt with project tracking, verified GC workflows, and payment transparency.',
  },
  '/diaspora/build-in-nigeria-from-uae': {
    title: 'Build in Lagos, Nigeria from UAE/Middle East | BuildMyHouse',
    description:
      'Build or renovate in Lagos, Nigeria while living in UAE or the Middle East, with better project visibility using BuildMyHouse.',
  },
  '/downloads/lagos-permit-starter-checklist': {
    title: 'Download the Lagos Permit Starter Checklist | BuildMyHouse',
    description:
      'Download the free Lagos Permit Starter Checklist for Nigerians abroad. A plain-English guide to help diaspora homeowners understand what to verify before building or renovating in Lagos.',
  },
  '/downloads/remote-renovation-scope-worksheet': {
    title: 'Download the Remote Renovation Scope Worksheet | BuildMyHouse',
    description:
      'Download the free Remote Renovation Scope Worksheet for Nigerians abroad. Plan your renovation clearly, separate repairs from upgrades, control stage progression, and avoid expensive remote-renovation mistakes.',
  },
  '/guides/contractor-vetting-nigeria-diaspora': {
    title: 'Contractor Verification Checklist for Diaspora Nigerians | BuildMyHouse',
    description:
      'A plain-English contractor vetting guide for Nigerians abroad. Learn what to check before hiring a builder or renovation contractor in Nigeria, what documents to ask for, and what red flags should stop your money.',
  },
  '/guides/how-to-finish-an-abandoned-house-in-nigeria-from-abroad': {
    title: 'How to Finish an Abandoned House in Nigeria From Abroad | BuildMyHouse',
    description:
      'A plain-English guide for Nigerians abroad who want to finish an abandoned or uncompleted house in Nigeria. Learn how to assess the structure, reset the scope, control payments, and restart safely.',
  },
  '/guides/lagos-building-permits-and-stage-inspections': {
    title: 'Lagos Building Permits and Stage Inspections | Diaspora Action Guide | BuildMyHouse',
    description:
      'A plain-English Lagos building permits guide for diaspora Nigerians. Learn what approvals you need, how stage inspections work, when not to move to the next stage, and how to build safely from abroad.',
  },
  '/guides/renovation-permit-lagos-repair-vs-renovation': {
    title: 'Renovation vs Repair in Lagos: When You Need More Caution | BuildMyHouse',
    description:
      'A plain-English Lagos guide for Nigerians abroad. Learn the difference between repairs, renovation, remodeling work, and remodelling, and know when to slow down and verify more carefully before your project moves forward.',
  },
  '/guides/weekly-site-updates-standard': {
    title: 'The Weekly Site Update Standard for Diaspora Homeowners | BuildMyHouse',
    description:
      'Learn the exact weekly site updates your contractor should send when you are building or renovating in Nigeria from abroad. A plain-English standard for photos, videos, receipts, milestones, and progress notes.',
  },
  '/homes-for-rent/nigeria': {
    title: 'Homes for Rent in Nigeria | BuildMyHouse',
    description:
      'Browse owner-listed homes for rent in Nigeria with transparent agency fee communication and streamlined inspection requests.',
  },
  '/houses-for-sale/nigeria': {
    title: 'Houses for Sale in Nigeria | BuildMyHouse',
    description: 'Discover houses for sale in Nigeria with clear property details and a modern buyer flow.',
  },
  '/land-for-sale/nigeria': {
    title: 'Land for Sale in Nigeria | BuildMyHouse',
    description:
      'Find land opportunities in Nigeria and prepare for your next construction or investment move with BuildMyHouse.',
  },
  '/mistakes-nigerians-in-diaspora-make-when-building': {
    title: 'Mistakes Nigerians in the Diaspora Make When Building in Nigeria | BuildMyHouse',
    description:
      'Avoid common diaspora building mistakes: informal payments, weak land checks, and unmanaged contractors. Learn what to fix before you fund your build.',
  },
  '/tools': {
    title: 'Property Management Tools for Nigeria | BuildMyHouse',
    description:
      'Explore BuildMyHouse tools for land risk checks, quote comparison, repair triage, budgets, remote oversight, and more — built for Nigeria property work.',
  },
};
for (const [route, page] of Object.entries(EXISTING_PAGE_SEO)) {
  if (!SEO_PAGES[route]) SEO_PAGES[route] = page;
}

function startJsonLd(route, page) {
  const url = `${WEB_URL}${route}`;
  const crumbs = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${WEB_URL}/` },
    { '@type': 'ListItem', position: 2, name: 'Start a project', item: `${WEB_URL}/start` },
  ];
  if (route !== '/start') {
    crumbs.push({ '@type': 'ListItem', position: 3, name: page.h1, item: url });
  }
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        name: page.title,
        description: page.description,
        url,
        provider: { '@type': 'Organization', name: 'BuildMyHouse', url: WEB_URL },
        areaServed: { '@type': 'Country', name: 'Nigeria' },
      },
      { '@type': 'BreadcrumbList', itemListElement: crumbs },
    ],
  };
}

function injectStartCrawlable(html, route) {
  const page = startIndexable[route];
  if (!page) return html;
  const heading = `>${escapeHtml(page.h1)}<`;
  if (html.includes(heading)) return html;
  const items = (page.links || [])
    .map(
      (link) =>
        `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.title)}</a> — ${escapeHtml(link.description || '')}</li>`,
    )
    .join('');
  const block = `<main><h1>${escapeHtml(page.h1)}</h1><p>${escapeHtml(page.intro)}</p><ul>${items}</ul></main>`;
  if (html.includes('id="root">')) return html.replace('id="root">', `id="root">${block}`);
  return html.replace('</body>', `${block}</body>`);
}

function stripTag(html, pattern, needle) {
  return html.replace(pattern, (tag) => (tag.includes(needle) ? '' : tag));
}

function stripJobLinkTrackers(html) {
  let next = stripTag(html, /<script\b[^>]*>[\s\S]*?<\/script>/gi, 'googletagmanager.com/gtm.js');
  next = stripTag(next, /<script\b[^>]*>[\s\S]*?<\/script>/gi, 'connect.facebook.net');
  next = stripTag(next, /<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, 'googletagmanager.com/ns.html');
  next = stripTag(next, /<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, 'facebook.com/tr?');
  return next;
}

function patchPrivateChatHtml(html, title, description, pathPrefix) {
  const image = `${WEB_URL}/og/og-homeowner-1200x630.jpg`;
  const url = `${WEB_URL}${pathPrefix}`;
  let next = html;
  next = upsertTitle(next, title);
  next = upsertMeta(next, 'name', 'description', description);
  next = upsertMeta(next, 'name', 'robots', 'noindex,nofollow');
  next = upsertLink(next, 'canonical', url);
  next = upsertMeta(next, 'property', 'og:type', 'website');
  next = upsertMeta(next, 'property', 'og:title', title);
  next = upsertMeta(next, 'property', 'og:description', description);
  next = upsertMeta(next, 'property', 'og:url', url);
  next = upsertMeta(next, 'property', 'og:image', image);
  next = upsertMeta(next, 'property', 'og:image:width', '1200');
  next = upsertMeta(next, 'property', 'og:image:height', '630');
  next = upsertMeta(next, 'property', 'og:image:type', 'image/jpeg');
  next = upsertMeta(next, 'name', 'twitter:card', 'summary_large_image');
  next = upsertMeta(next, 'name', 'twitter:title', title);
  next = upsertMeta(next, 'name', 'twitter:description', description);
  next = upsertMeta(next, 'name', 'twitter:image', image);
  return stripJobLinkTrackers(next);
}

function patchJobChatInviteHtml(html) {
  return patchPrivateChatHtml(
    html,
    'Your artisan is ready to chat',
    'Talk about the job first. You only pay when you agree on a price.',
    '/j/',
  );
}

function patchHtmlForRoute(html, route, dynamicSeoPages = SEO_PAGES) {
  if (route === '/j/[token]') return patchJobChatInviteHtml(html);
  if (route === '/s/[token]') {
    return patchPrivateChatHtml(html, 'Open your chat', 'Enter the code we send you to open this chat.', '/s/');
  }
  if (route === '/r/[token]') {
    return patchPrivateChatHtml(html, 'Open your chat', 'Enter the code we send you to open this chat.', '/r/');
  }
  const redirectTarget = REDIRECTS[route];
  if (redirectTarget) {
    writeRedirectHtml(route, redirectTarget);
    return null;
  }

  const pageMeta = dynamicSeoPages[route];
  const placeholder = hasRoutePlaceholder(route);
  const canonicalRoute = placeholder
    ? canonicalRouteWithoutPlaceholder(route)
    : pageMeta?.canonicalPath || route;
  const canonicalUrl =
    canonicalRoute === '/' ? `${WEB_URL}/` : `${WEB_URL}${canonicalRoute}`;
  const followUpStart = route.startsWith('/start/') && !startIndexable[route];
  const robots = placeholder
    ? 'noindex,follow'
    : pageMeta?.robots ||
      (NOINDEX_FOLLOW_ROUTES.has(route)
        ? 'noindex,follow'
        : followUpStart
          ? 'noindex,follow'
          : isPrivateRoute(route)
            ? 'noindex,nofollow'
            : 'index,follow');
  const hubMeta = articlesHubMeta(route);
  const title = placeholder
    ? 'BuildMyHouse'
    : (followUpStart && followUpDocumentTitle(route)) || pageMeta?.title || hubMeta?.title || 'BuildMyHouse Technologies';
  const description = placeholder
    ? 'BuildMyHouse'
    : pageMeta?.description ||
      hubMeta?.description ||
      'BuildMyHouse Technologies helps homeowners in Nigeria and abroad plan construction, renovation, and interior projects with verified workflows and stage visibility.';
  const image =
    pageMeta?.image ||
    `${WEB_URL}/engineer-at-buildmyhouse.png`;

  let next = html;
  next = upsertTitle(next, title);
  next = upsertMeta(next, 'name', 'description', description);
  next = upsertMeta(next, 'name', 'robots', robots);
  next = upsertLink(next, 'canonical', canonicalUrl);
  next = upsertMeta(next, 'property', 'og:type', pageMeta?.ogType || 'website');
  next = upsertMeta(next, 'property', 'og:title', title);
  next = upsertMeta(next, 'property', 'og:description', description);
  next = upsertMeta(next, 'property', 'og:url', canonicalUrl);
  next = upsertMeta(next, 'property', 'og:image', image);
  next = upsertMeta(next, 'name', 'twitter:card', 'summary_large_image');
  next = upsertMeta(next, 'name', 'twitter:title', title);
  next = upsertMeta(next, 'name', 'twitter:description', description);
  next = upsertMeta(next, 'name', 'twitter:image', image);
  const markdownPath = MARKDOWN_ALTERNATES[route];
  if (markdownPath) {
    next = upsertLink(
      next,
      'alternate',
      `${WEB_URL}${markdownPath}`,
      'type="text/markdown" title="Markdown version for AI agents"',
    );
  }
  if (route === '/') {
    next = upsertJsonLd(next, 'buildmyhouse-home-jsonld', HOME_JSON_LD);
  }
  if (route === '/demo/project-monitoring') {
    const payload = buildProjectMonitoringVideoJsonLd();
    next = upsertJsonLd(next, 'buildmyhouse-demo-video-jsonld', payload);
  }
  if (pageMeta?.jsonLd) {
    next = upsertJsonLd(next, 'buildmyhouse-route-jsonld', pageMeta.jsonLd);
  }
  if (startIndexable[route]) {
    next = upsertJsonLd(next, 'buildmyhouse-start-jsonld', startJsonLd(route, startIndexable[route]));
  }
  next = injectStartCrawlable(next, route);
  next = injectArticlesHubLinks(next, route);
  if (route === '/articles' || route.startsWith('/articles/page/') || route.startsWith('/articles/topic/')) {
    const cards = publishedArticlesForHub
      .map((article) => ({ href: articleCanonicalPath(article), title: String(article?.title || '') }))
      .filter((item) => item.href && item.title);
    next = upsertJsonLd(next, 'buildmyhouse-articles-hub-jsonld', {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Blog', name: 'BuildMyHouse Articles', url: `${WEB_URL}${route}` },
        {
          '@type': 'ItemList',
          itemListElement: cards.map((card, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: card.title,
            url: `${WEB_URL}${card.href}`,
          })),
        },
      ],
    });
  }
  return next;
}

function walkHtmlFiles(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtmlFiles(fullPath, files);
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(fullPath);
  }
  return files;
}

if (!fs.existsSync(distDir)) {
  console.error('[seo] dist/ not found. Run expo export first.');
  process.exit(1);
}

const indexHtmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(indexHtmlPath)) {
  console.error('[seo] dist/index.html not found.');
  process.exit(1);
}
const spaShellHtml = fs.readFileSync(indexHtmlPath, 'utf8');

function htmlPathForRoute(route) {
  if (route === '/') return indexHtmlPath;
  return path.join(distDir, `${route.slice(1)}.html`);
}

function candidateHtmlPaths(route) {
  if (route === '/') return [indexHtmlPath];
  const rel = route.replace(/^\//, '');
  return [path.join(distDir, `${rel}.html`), path.join(distDir, rel, 'index.html')].filter((filePath) =>
    fs.existsSync(filePath),
  );
}

function visibleBodyText(html) {
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : '';
  return body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function routeFromSitemapLoc(loc) {
  if (loc === WEB_URL || loc === `${WEB_URL}/`) return '/';
  if (!loc.startsWith(WEB_URL)) return '';
  const route = loc.slice(WEB_URL.length).split('?')[0].replace(/\/+$/, '') || '/';
  return route.startsWith('/') ? route : `/${route}`;
}

function readSitemapRoutes() {
  const candidates = [
    path.resolve(process.cwd(), 'public/sitemap.xml'),
    path.join(distDir, 'sitemap.xml'),
  ];
  const sitemapPath = candidates.find((filePath) => fs.existsSync(filePath));
  if (!sitemapPath) return [];
  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  return [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)]
    .map((match) => routeFromSitemapLoc(match[1]))
    .filter(Boolean);
}

function ensureRouteHtml(route) {
  if (route === '/') return { filePath: indexHtmlPath, created: false };
  const filePath = htmlPathForRoute(route);
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, spaShellHtml, 'utf8');
    return { filePath, created: true };
  }
  return { filePath, created: false };
}

async function fetchJsonArray(pathname) {
  try {
    const response = await fetch(`${API_URL}${pathname}`);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function articleCanonicalPath(article) {
  const canonical = String(article?.canonicalPath || '').trim();
  if (canonical.startsWith('/articles/')) return canonical;
  const slug = String(article?.slug || '').trim();
  if (!canonical && slug) return `/articles/${slug}`;
  return '';
}

function buildArticleJsonLd(article) {
  const canonicalPath = articleCanonicalPath(article);
  if (!canonicalPath) return null;
  const canonicalUrl = `${WEB_URL}${canonicalPath}`;
  const title = String(article.title || '').trim();
  const description = String(article.description || article.excerpt || '').trim();
  const image = String(article.coverImageUrl || '').trim();
  const datePublished = String(article.publishedAt || article.updatedAt || '').trim();
  const dateModified = String(article.updatedAt || article.publishedAt || '').trim();

  const topicLabels = {
    'build-abroad': 'Build from abroad',
    'renovate-abroad': 'Renovate from abroad',
    'lagos-compliance': 'Lagos permits',
    general: 'More guides',
  };
  const topic = ['build-abroad', 'renovate-abroad', 'lagos-compliance', 'general'].includes(article.articlePillar)
    ? article.articlePillar
    : 'general';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        mainEntityOfPage: canonicalUrl,
        headline: title,
        description,
        image: image ? [image] : undefined,
        datePublished: datePublished || undefined,
        dateModified: dateModified || undefined,
        author: {
          '@type': 'Person',
          name: String(article.authorName || 'BuildMyHouse Editorial'),
        },
        publisher: {
          '@type': 'Organization',
          name: 'BuildMyHouse Technologies',
          logo: {
            '@type': 'ImageObject',
            url: `${WEB_URL}/favicon.png`,
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${WEB_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Articles', item: `${WEB_URL}/articles` },
          { '@type': 'ListItem', position: 3, name: topicLabels[topic], item: `${WEB_URL}/articles/topic/${topic}` },
          { '@type': 'ListItem', position: 4, name: title, item: canonicalUrl },
        ],
      },
    ],
  };
}

let publishedArticlesForHub = [];

const STATIC_HUB_ARTICLES = [
  { canonicalPath: '/articles/cost-to-build-house-in-nigeria-2026', title: 'Cost to Build a House in Nigeria (2026 Guide)', articlePillar: 'build-abroad', publishedAt: '2026-03-24', updatedAt: '2026-03-24', description: 'A practical 2026 guide to building costs in Nigeria.' },
  { canonicalPath: '/articles/renovation-checklist-for-homeowners-nigeria', title: 'Renovation Checklist for Homeowners in Nigeria', articlePillar: 'renovate-abroad', publishedAt: '2026-03-24', updatedAt: '2026-03-24', description: 'A renovation checklist for homeowners in Nigeria.' },
  { canonicalPath: '/articles/diaspora-guide-build-in-nigeria-from-abroad', title: 'Diaspora Guide: How to Build in Nigeria from Abroad', articlePillar: 'build-abroad', publishedAt: '2026-03-24', updatedAt: '2026-03-24', description: 'How to build in Nigeria from abroad.' },
  { canonicalPath: '/articles/aluminium-window-repair-egbeda-lagos-buildmyhouse-case-study', title: 'She Thought Her Window Needed Replacement. The Inspection Said Otherwise.', articlePillar: 'renovate-abroad', publishedAt: '2026-05-22', updatedAt: '2026-05-22', description: 'An Egbeda aluminium window repair case study.' },
  { canonicalPath: '/articles/buying-property-lagos-from-abroad-due-diligence', title: "The Building Is There. That Doesn't Mean You Should Buy It.", articlePillar: 'lagos-compliance', publishedAt: '2026-10-06', updatedAt: '2026-10-06', description: 'Due diligence for buying property in Lagos from abroad.' },
  { canonicalPath: '/articles/developer-joint-venture-unfinished-building-nigeria', title: 'Your Building Stopped Because the Money Stopped. That Does Not Mean You Should Give It Away.', articlePillar: 'general', publishedAt: '2026-10-09', updatedAt: '2026-10-09', description: 'How to approach a developer partnership for an unfinished building in Nigeria.' },
];

const HUB_TOPICS = {
  'build-abroad': {
    label: 'Build from abroad',
    description: 'Plan funding, choose contractors, and run a new build remotely with milestones, evidence, and clearer accountability.',
  },
  'renovate-abroad': {
    label: 'Renovate from abroad',
    description: 'Scope upgrades, control spend, and track renovation progress from overseas without losing visibility on site.',
  },
  'lagos-compliance': {
    label: 'Lagos permits',
    description: 'Understand permit expectations, stage inspections, and how compliance reduces stop-work risk in Lagos.',
  },
  general: {
    label: 'More topics',
    description: 'Additional articles and tips that support your project planning.',
  },
};

function articlesHubMeta(route) {
  if (route === '/articles') {
    return {
      title: 'Articles | BuildMyHouse',
      description: 'BuildMyHouse articles for homeowners in Nigeria and abroad: building costs, renovation, permits, and how to stay in control of a project.',
    };
  }
  const pageMatch = route.match(/^\/articles\/page\/(\d+)$/);
  if (pageMatch) {
    return {
      title: `Articles, page ${pageMatch[1]} | BuildMyHouse`,
      description: 'More BuildMyHouse articles on building, renovation, and permits in Nigeria.',
    };
  }
  const topicMatch = route.match(/^\/articles\/topic\/([a-z-]+)(?:\/page\/(\d+))?$/);
  if (!topicMatch || !HUB_TOPICS[topicMatch[1]]) return null;
  const topic = HUB_TOPICS[topicMatch[1]];
  const page = topicMatch[2];
  const name = page ? `${topic.label} articles, page ${page}` : `${topic.label} articles`;
  return { title: `${name} | BuildMyHouse`, description: topic.description };
}

function articlesHubLinks(route) {
  const topics = Object.entries(HUB_TOPICS)
    .map(([slug, topic]) => `<li><a href="/articles/topic/${slug}">${escapeHtml(topic.label)}</a></li>`)
    .join('');
  const articles = publishedArticlesForHub
    .map((article) => {
      const href = articleCanonicalPath(article);
      const title = String(article?.title || '').trim();
      if (!href || !title) return '';
      return `<li><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></li>`;
    })
    .filter(Boolean)
    .join('');
  const pageCount = Math.max(1, Math.ceil(publishedArticlesForHub.length / 9));
  const pageLinks = Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => {
    const page = index + 2;
    return `<li><a href="/articles/page/${page}">Page ${page}</a></li>`;
  }).join('');
  // #root is a flex row, so this crawlable list would sit beside the hub.
  // Keep the links in the HTML and clip them out of the layout.
  return `<nav data-bmh-article-links="1" aria-hidden="true" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"><p>Articles index ${escapeHtml(route)}</p><ul>${topics}</ul><ul>${pageLinks}</ul><ul>${articles}</ul></nav>`;
}

function injectArticlesHubLinks(html, route) {
  const isHub = route === '/articles' || route.startsWith('/articles/page/') || route.startsWith('/articles/topic/');
  if (!isHub || html.includes('data-bmh-article-links="1"')) return html;
  const block = articlesHubLinks(route);
  if (html.includes('id="root">')) return html.replace('id="root">', `id="root">${block}`);
  return html.replace('</body>', `${block}</body>`);
}

async function fetchCmsSeoPages() {
  const [articles, servicePages] = await Promise.all([
    fetchJsonArray('/articles'),
    fetchJsonArray('/service-pages'),
  ]);
  const seen = new Set();
  publishedArticlesForHub = [];
  for (const article of [...articles, ...STATIC_HUB_ARTICLES]) {
    if (article?.isPublished === false) continue;
    const route = articleCanonicalPath(article);
    if (!route || seen.has(route)) continue;
    seen.add(route);
    publishedArticlesForHub.push(article);
  }

  /** @type {Record<string, { title: string; description: string; image?: string; ogType?: string; jsonLd?: Record<string, unknown> }>} */
  const pages = {};

  for (const article of articles) {
    if (article?.isPublished === false) continue;
    const route = articleCanonicalPath(article);
    if (!route) continue;
    const title = String(article?.title || '').trim();
    const description = String(article?.description || article?.excerpt || '').trim();
    if (!title || !description) continue;
    pages[route] = {
      title,
      description,
      image: String(article?.coverImageUrl || '').trim() || undefined,
      ogType: 'article',
      jsonLd: buildArticleJsonLd(article) || undefined,
    };
  }

  for (const service of servicePages) {
    if (service?.isPublished === false) continue;
    const route = String(service?.canonicalPath || '').trim();
    if (!route.startsWith('/services/')) continue;
    const payload = service?.payload && typeof service.payload === 'object' ? service.payload : {};
    const title = String(service?.metaTitle || payload.metaTitle || '').trim();
    const description = String(service?.summary || payload.summary || payload.heroLead || '').trim();
    if (!title || !description) continue;
    const image =
      String(payload?.images?.heroMain || payload?.images?.archive?.[0] || '').trim() || undefined;
    pages[route] = {
      title,
      description,
      image,
      ogType: 'website',
    };
  }

  return pages;
}

function loadStaticIndexableRoutes() {
  try {
    const routesConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'lib/seo-indexable-routes.json'), 'utf8'),
    );
    return Array.isArray(routesConfig.exact) ? routesConfig.exact : [];
  } catch {
    return [];
  }
}

function writeNotFoundHtml() {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Page not found | BuildMyHouse</title>
  <meta name="robots" content="noindex,follow" />
  <link rel="canonical" href="${WEB_URL}/404" />
  <style>
    body { margin: 0; font-family: Georgia, serif; background: #060706; color: #f3f0e8; }
    main { min-height: 100vh; display: grid; place-items: center; padding: 2rem; text-align: center; }
    a { color: #22c55e; }
  </style>
</head>
<body>
  <main>
    <div>
      <p>404</p>
      <h1>This page is not available.</h1>
      <p><a href="/">Back to BuildMyHouse</a></p>
    </div>
  </main>
</body>
</html>
`;
  fs.writeFileSync(path.join(distDir, '404.html'), html, 'utf8');
}

function loadSeoCopyOverrides() {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'lib/seo-copy-overrides.json'), 'utf8'));
  } catch {
    return {};
  }
}

function retitleJsonLd(jsonLd, title, description) {
  const clone = JSON.parse(JSON.stringify(jsonLd));
  const nodes = Array.isArray(clone?.['@graph']) ? clone['@graph'] : [clone];
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    if (node['@type'] === 'Article' || node['@type'] === 'Service') {
      if ('headline' in node) node.headline = title;
      if ('name' in node) node.name = title;
      if ('description' in node) node.description = description;
    }
    if (node['@type'] === 'BreadcrumbList' && Array.isArray(node.itemListElement)) {
      const last = node.itemListElement[node.itemListElement.length - 1];
      if (last && typeof last.name === 'string') last.name = title;
    }
  }
  return clone;
}

function applySeoCopyOverrides(pages) {
  const overrides = loadSeoCopyOverrides();
  for (const [route, copy] of Object.entries(overrides)) {
    const title = String(copy?.title || '').trim();
    const description = String(copy?.description || '').trim();
    if (!title || !description) continue;
    const existing = pages[route] || {};
    pages[route] = {
      ...existing,
      title,
      description,
      jsonLd: existing.jsonLd ? retitleJsonLd(existing.jsonLd, title, description) : existing.jsonLd,
    };
  }
}

const cmsSeoPages = await fetchCmsSeoPages();
const dynamicSeoPages = { ...SEO_PAGES, ...cmsSeoPages };
// CMS article titles and Lagos service meta overwrite SEO_PAGES. These query-matched
// titles have to win, including when the CMS record has no separate SEO fields.
applySeoCopyOverrides(dynamicSeoPages);
const indexableRoutes = loadStaticIndexableRoutes();
const routesToEnsure = Array.from(
  new Set([
    ...Object.keys(dynamicSeoPages),
    ...indexableRoutes,
    ...Object.keys(REDIRECTS),
  ]),
).filter((route) => route && route.startsWith('/'));

const sitemapRouteSet = new Set(readSitemapRoutes());
let ensured = 0;
for (const route of routesToEnsure) {
  if (REDIRECTS[route]) {
    writeRedirectHtml(route, REDIRECTS[route]);
    continue;
  }
  if (sitemapRouteSet.has(route)) {
    continue;
  }
  const { created } = ensureRouteHtml(route);
  if (created) {
    ensured += 1;
    console.warn(`[seo] Copied homepage shell for non-sitemap route ${route}`);
  }
}

let patched = 0;
let redirected = 0;

for (const filePath of walkHtmlFiles(distDir)) {
  const route = routeFromHtmlFile(filePath);
  if (route === '/404') continue;
  if (REDIRECTS[route]) {
    writeRedirectHtml(route, REDIRECTS[route]);
    redirected += 1;
    continue;
  }

  const html = fs.readFileSync(filePath, 'utf8').replace(/<link\s+rel="preload"[^>]*\sas="font"[^>]*>\s*/g, '');
  const next = patchHtmlForRoute(html, route, dynamicSeoPages);
  if (next && next !== html) {
    fs.writeFileSync(filePath, next, 'utf8');
    patched += 1;
  }
}

for (const [legacyRoute, targetRoute] of Object.entries(REDIRECTS)) {
  writeRedirectHtml(legacyRoute, targetRoute);
}

let filteredDirectories = 0;
for (const route of FILTERED_DIRECTORY_ROUTES) {
  if (writeFilteredDirectoryHtml(route)) filteredDirectories += 1;
}

writeNotFoundHtml();

const publicDir = path.resolve(process.cwd(), 'public');
const agentMarkdownFiles = [
  'index.md',
  'start.md',
  'start/repair.md',
  'start/upgrade.md',
  'start/build.md',
  'start/interiors.md',
  'pricing/repairs.md',
  'robots.txt',
  'llms.txt',
  'sitemap.xml',
  'lottie/construction-worker-building-wall.json',
];
for (const relativePath of agentMarkdownFiles) {
  const source = path.join(publicDir, relativePath);
  if (!fs.existsSync(source)) continue;
  const target = path.join(distDir, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

// Fail the build if a sitemap URL is missing, repeats the homepage body, or is too thin to index.
const sitemapPath = path.join(distDir, 'sitemap.xml');
if (fs.existsSync(sitemapPath)) {
  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  const locs = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  const homepageText = visibleBodyText(fs.readFileSync(indexHtmlPath, 'utf8'));
  const problems = [];
  const noindexInSitemap = [];
  const filteredInSitemap = locs.filter((loc) => loc.includes('?'));
  if (filteredInSitemap.length) {
    console.error('[seo] Filtered URLs are in the sitemap and must be removed:');
    for (const loc of filteredInSitemap) console.error(`  - ${loc}`);
    process.exit(1);
  }
  for (const loc of locs) {
    const route = routeFromSitemapLoc(loc);
    if (!route || route === '/') continue;
    if (REDIRECTS[route]) continue;
    if (NOINDEX_FOLLOW_ROUTES.has(route)) {
      noindexInSitemap.push(route);
      continue;
    }
    const candidates = candidateHtmlPaths(route);
    if (!candidates.length) {
      problems.push(`${route} (missing HTML)`);
      continue;
    }
    let best = '';
    for (const filePath of candidates) {
      const text = visibleBodyText(fs.readFileSync(filePath, 'utf8'));
      if (text.length > best.length) best = text;
    }
    if (best === homepageText) {
      problems.push(`${route} (body matches homepage)`);
    } else if (best.length < 120) {
      // Spinner shells measured on 7 Oct were 54–76 characters. /professionals/apply
      // is a real short form at about 156 characters, so 300 would fail a page that
      // already has its own copy.
      problems.push(`${route} (visible body ${best.length} chars)`);
    }
  }
  if (noindexInSitemap.length) {
    console.error('[seo] Coming-soon tools are in the sitemap and must be removed:');
    for (const route of noindexInSitemap) console.error(`  - ${route}`);
    process.exit(1);
  }
  if (problems.length) {
    console.error('[seo] Sitemap routes are missing their own HTML:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
}

console.log(
  `[seo] Static SEO injection complete (${patched} patched, ${ensured} ensured, ${Object.keys(cmsSeoPages).length} CMS SEO pages, ${redirected + Object.keys(REDIRECTS).length} redirects, ${filteredDirectories} filtered directory shells).`,
);
