/**
 * CloudFront viewer-request function for buildmyhouse.app
 *
 * 1) 301 legacy alias URLs to their canonical paths
 * 2) Rewrite Expo Router dynamic segments to the bracket shell HTML in S3
 *    (e.g. /tools/price-checker/reports/<uuid> → …/reports/[reportId].html)
 * 3) Rewrite other extensionless public routes to matching .html objects
 *    so crawlers receive per-route SEO (canonical/title) instead of SPA index.html
 */
function compressedSuffix(request) {
  var header = request.headers['accept-encoding'];
  var value = header && header.value ? String(header.value).toLowerCase() : '';
  if (value.indexOf('br') !== -1) return '.br';
  if (value.indexOf('gzip') !== -1) return '.gz';
  return '';
}

function isCompressibleAsset(uri) {
  return (
    uri.endsWith('.js') ||
    uri.endsWith('.css') ||
    uri.endsWith('.json') ||
    uri.endsWith('.svg')
  );
}

function hasQueryString(request) {
  var qs = request.querystring;
  if (!qs) return false;
  for (var key in qs) {
    if (Object.prototype.hasOwnProperty.call(qs, key)) return true;
  }
  return false;
}

function handler(event) {
  var request = event.request;
  var uri = request.uri || '/';

  // Strip accidental .html from the public URL path before redirect matching
  if (uri.endsWith('.html')) {
    uri = uri.slice(0, -5);
  }
  if (uri.length > 1 && uri.endsWith('/')) {
    uri = uri.slice(0, -1);
  }

  var redirects = {
    '/login': '/',
    '/explore': '/property-projects-nigeria',
    '/rent': '/build-opportunities-nigeria',
    '/diaspora/us/build-in-nigeria': '/diaspora/build-in-nigeria-from-usa-canada',
    '/diaspora/uk/build-in-nigeria': '/diaspora/build-in-nigeria-from-uk',
    '/articles/cost-to-build-house-in-nigeria-2024':
      '/articles/cost-to-build-house-in-nigeria-2026',
    '/from-kitchen-to-building-site':
      '/blog/what-tracking-your-food-taught-me-about-building-in-nigeria',
    '/story': '/blog/what-tracking-your-food-taught-me-about-building-in-nigeria',
    '/book-repair': '/start/repair',
    '/book-repair.md': '/start.md',
    '/start-repair': '/start/repair',
    '/articles/understanding-gutter-maintenance': '/services/gutter-maintenance-nigeria',
    '/articles/benefits-of-regular-gutter-cleaning': '/services/gutter-maintenance-nigeria',
    '/services/german-flooring-installation-nigeria': '/renovation/nigeria',
  };

  var target = redirects[uri];
  if (target) {
    var host =
      request.headers.host && request.headers.host.value
        ? request.headers.host.value
        : 'buildmyhouse.app';
    var location = 'https://' + host + (target === '/' ? '/' : target);
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: location },
        'cache-control': { value: 'public, max-age=86400' },
      },
    };
  }

  // Absolute destinations. Same-host redirects above always prefix the request host.
  var externalRedirects = {
    '/partners': 'https://partner.buildmyhouse.app',
  };
  var externalTarget = externalRedirects[uri];
  if (externalTarget) {
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: externalTarget },
        'cache-control': { value: 'public, max-age=86400' },
      },
    };
  }

  // Filtered directory URLs (/professionals?profession=…) share one static shell.
  // inject-static-seo.mjs writes <route>/query.html with noindex,follow and a
  // canonical pointing at the bare path. Unfiltered listings stay indexable.
  // /contractors/lagos filters by path, not query string, so it is not here.
  var filteredListingHtml = {
    '/professionals': '/professionals/query.html',
    '/vendors': '/vendors/query.html',
    '/artisans': '/artisans/query.html',
  };
  if (hasQueryString(request) && filteredListingHtml[uri]) {
    request.uri = filteredListingHtml[uri];
    return request;
  }

  // Leave root and real file assets alone (.js, .css, .png, .xml, etc.)
  if (uri === '/' || uri === '') {
    request.uri = '/index.html';
    return request;
  }

  var lastSlash = uri.lastIndexOf('/');
  var lastSegment = lastSlash >= 0 ? uri.slice(lastSlash + 1) : uri;
  if (lastSegment.indexOf('.') !== -1) {
    // Hashed JS/CSS/JSON/SVG are stored precompressed. CloudFront will not
    // gzip a file larger than 10MB, so pick the encoded object here.
    var suffix = compressedSuffix(request);
    if (suffix && isCompressibleAsset(uri)) {
      request.uri = uri + suffix;
    } else {
      request.uri = uri;
    }
    return request;
  }

  // Expo exports dynamic routes as literal bracket filenames
  // (reports/[reportId].html). Map concrete ids to that shell so paid
  // report links and "Open report" stop 404ing on S3/CloudFront.
  var reportPrefix = '/tools/price-checker/reports/';
  if (uri.indexOf(reportPrefix) === 0) {
    var reportId = uri.slice(reportPrefix.length);
    if (
      reportId &&
      reportId.indexOf('/') === -1 &&
      reportId !== '[reportId]'
    ) {
      request.uri = reportPrefix + '[reportId].html';
      return request;
    }
  }

  var accessPrefix = '/access/';
  if (uri.indexOf(accessPrefix) === 0) {
    var accessToken = uri.slice(accessPrefix.length);
    if (
      accessToken &&
      accessToken.indexOf('/') === -1 &&
      accessToken !== '[token]'
    ) {
      request.uri = accessPrefix + '[token].html';
      return request;
    }
  }

  // Job chat invites: /j/<token> → j/[token].html. The token is not known at build time.
  var jobInvitePrefix = '/j/';
  if (uri.indexOf(jobInvitePrefix) === 0) {
    var jobInviteToken = uri.slice(jobInvitePrefix.length);
    if (
      jobInviteToken &&
      jobInviteToken.indexOf('/') === -1 &&
      jobInviteToken !== '[token]'
    ) {
      request.uri = jobInvitePrefix + '[token].html';
      return request;
    }
  }

  // Sign-in links: /s/<token> → s/[token].html
  var signInPrefix = '/s/';
  if (uri.indexOf(signInPrefix) === 0) {
    var signInToken = uri.slice(signInPrefix.length);
    if (
      signInToken &&
      signInToken.indexOf('/') === -1 &&
      signInToken !== '[token]'
    ) {
      request.uri = signInPrefix + '[token].html';
      return request;
    }
  }

  // Reminder links: /r/<token> → r/[token].html
  var reminderPrefix = '/r/';
  if (uri.indexOf(reminderPrefix) === 0) {
    var reminderToken = uri.slice(reminderPrefix.length);
    if (
      reminderToken &&
      reminderToken.indexOf('/') === -1 &&
      reminderToken !== '[token]'
    ) {
      request.uri = reminderPrefix + '[token].html';
      return request;
    }
  }

  // Signed-in job chat: /job-chats/<id> → job-chats/[id].html
  var jobChatPrefix = '/job-chats/';
  if (uri.indexOf(jobChatPrefix) === 0) {
    var jobChatId = uri.slice(jobChatPrefix.length);
    if (
      jobChatId &&
      jobChatId.indexOf('/') === -1 &&
      jobChatId !== '[id]'
    ) {
      request.uri = jobChatPrefix + '[id].html';
      return request;
    }
  }

  // Vendor claim invites: /vendors/claim/<token> → claim/[token].html
  var vendorClaimPrefix = '/vendors/claim/';
  if (uri.indexOf(vendorClaimPrefix) === 0) {
    var claimToken = uri.slice(vendorClaimPrefix.length);
    if (
      claimToken &&
      claimToken.indexOf('/') === -1 &&
      claimToken !== '[token]'
    ) {
      request.uri = vendorClaimPrefix + '[token].html';
      return request;
    }
  }

  // Professional claim invites: /professionals/claim/<token> → claim/[token].html
  var professionalClaimPrefix = '/professionals/claim/';
  if (uri.indexOf(professionalClaimPrefix) === 0) {
    var professionalClaimToken = uri.slice(professionalClaimPrefix.length);
    if (
      professionalClaimToken &&
      professionalClaimToken.indexOf('/') === -1 &&
      professionalClaimToken !== '[token]'
    ) {
      request.uri = professionalClaimPrefix + '[token].html';
      return request;
    }
  }

  // Artisan claim invites: /artisans/claim/<token> → claim/[token].html
  var artisanClaimPrefix = '/artisans/claim/';
  if (uri.indexOf(artisanClaimPrefix) === 0) {
    var artisanClaimToken = uri.slice(artisanClaimPrefix.length);
    if (
      artisanClaimToken &&
      artisanClaimToken.indexOf('/') === -1 &&
      artisanClaimToken !== '[token]'
    ) {
      request.uri = artisanClaimPrefix + '[token].html';
      return request;
    }
  }

  // Public listing pages are real files (/artisans/<slug>.html and the same
  // for vendors and professionals). Do not send those URLs to the [slug] shell.
  // A daily rebuild publishes listings added after the last deploy.

  // Extensionless app route → S3 .html object with route-specific SEO tags
  request.uri = uri + '.html';
  return request;
}
