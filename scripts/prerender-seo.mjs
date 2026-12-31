#!/usr/bin/env node
/**
 * scripts/prerender-seo.mjs
 *
 * Build-time SEO prerenderer for ourputhia.com (Vite + React SPA).
 * Reads the freshly built dist/index.html (preserving all compiled JS/CSS tags),
 * saves a clean noindex SPA shell to dist/_app.html, generates unique Bengali HTML
 * with self-canonical, OG/Twitter tags, JSON-LD (WebPage/BreadcrumbList/Article),
 * and semantic <h1> + text + internal links inside <div id="root"> for:
 *   - Homepage (/) -> dist/index.html
 *   - Every canonical public route -> dist/<route>/index.html
 *   - Curated important places & unions -> dist/important-places/<id>/index.html, dist/unions/<id>/index.html
 *   - Published Firestore news articles -> dist/news/<id>/index.html
 *   - Real 404 page -> dist/404.html (noindex, nofollow, no homepage canonical)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITE_URL,
  SITE_NAME,
  DEFAULT_OG_IMAGE,
  CORE_NAV_LINKS,
  PAGE_SEO_ROUTES,
  IMPORTANT_PLACE_SEO,
  UNION_SEO,
} from './seo-routes.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');
const APP_SHELL_PATH = path.join(DIST_DIR, '_app.html');
const ASSETS_JSON_PATH = path.join(DIST_DIR, '_vite-assets.json');

const PROJECT_ID = 'our-puthia-45c6e';
const ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;

const ALLOWED_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'ourputhia.com',
  'www.ourputhia.com',
  'our-puthia-app.vercel.app',
  'images.unsplash.com',
  'upload.wikimedia.org',
]);

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .trim();
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(raw, fallback, maxLen = 180) {
  if (typeof raw !== 'string') return fallback;
  const stripped = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return fallback;
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen - 3).trim()}...` : stripped;
}

function validateImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return DEFAULT_OG_IMAGE;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return DEFAULT_OG_IMAGE;
  try {
    const parsed = new URL(trimmed.startsWith('/') ? `${SITE_URL}${trimmed}` : trimmed);
    if (parsed.protocol !== 'https:') return DEFAULT_OG_IMAGE;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      ALLOWED_IMAGE_HOSTS.has(host) ||
      host.endsWith('.firebasestorage.app') ||
      host.endsWith('.storage.googleapis.com');
    if (!allowed || parsed.pathname.toLowerCase().endsWith('.svg')) return DEFAULT_OG_IMAGE;
    return parsed.toString();
  } catch {
    return DEFAULT_OG_IMAGE;
  }
}

/**
 * Strips previous SEO tags (<title>, meta title/description/robots/og/twitter, canonical, JSON-LD)
 * so every generated page has exactly one clean set of tags.
 */
function stripExistingSeoHead(html) {
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+(?:name|property)=["'](?:title|description|robots|og:[^"']+|twitter:[^"']+|article:[^"']+)["'][^>]*>\s*/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<!--\s*Structured Data \(Schema\.org JSON-LD\)\s*-->\s*<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, '');
}

/**
 * Builds clean <head> SEO block (meta + OG + Twitter + JSON-LD).
 */
function buildSeoHeadBlock({
  title,
  description,
  canonicalUrl,
  imageUrl = DEFAULT_OG_IMAGE,
  ogType = 'website',
  robots = 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1',
  publishedTime,
  jsonLdGraph,
}) {
  const safeTitleText = escapeHtmlText(title);
  const safeTitleAttr = escapeHtmlAttr(title);
  const safeDescAttr = escapeHtmlAttr(description);
  const safeImageAttr = escapeHtmlAttr(imageUrl);
  const safeCanonicalAttr = canonicalUrl ? escapeHtmlAttr(canonicalUrl) : '';

  const canonicalTag = safeCanonicalAttr
    ? `\n    <link rel="canonical" href="${safeCanonicalAttr}" />`
    : '';
  const ogUrlTag = safeCanonicalAttr
    ? `\n    <meta property="og:url" content="${safeCanonicalAttr}" />`
    : '';
  const twitterUrlTag = safeCanonicalAttr
    ? `\n    <meta name="twitter:url" content="${safeCanonicalAttr}" />`
    : '';
  const publishedTag = publishedTime
    ? `\n    <meta property="article:published_time" content="${escapeHtmlAttr(publishedTime)}" />`
    : '';

  const jsonLdScript = jsonLdGraph
    ? `\n    <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': jsonLdGraph,
      }).replace(/</g, '\\u003c')}</script>`
    : '';

  return `<title>${safeTitleText}</title>
    <meta name="title" content="${safeTitleAttr}" />
    <meta name="description" content="${safeDescAttr}" />
    <meta name="robots" content="${escapeHtmlAttr(robots)}" />${canonicalTag}
    <meta property="og:type" content="${escapeHtmlAttr(ogType)}" />
    <meta property="og:site_name" content="${escapeHtmlAttr(SITE_NAME)}" />
    <meta property="og:locale" content="bn_BD" />${ogUrlTag}
    <meta property="og:title" content="${safeTitleAttr}" />
    <meta property="og:description" content="${safeDescAttr}" />
    <meta property="og:image" content="${safeImageAttr}" />
    <meta property="og:image:secure_url" content="${safeImageAttr}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${safeTitleAttr}" />${publishedTag}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@amaderputhia" />${twitterUrlTag}
    <meta name="twitter:title" content="${safeTitleAttr}" />
    <meta name="twitter:description" content="${safeDescAttr}" />
    <meta name="twitter:image" content="${safeImageAttr}" />${jsonLdScript}`;
}

/**
 * Semantic visible Bengali HTML placed inside <div id="root"> so crawlers and non-JS
 * HTTP clients read a real H1, body text, breadcrumb, and internal links.
 * React mounts and replaces #root seamlessly on hydration/boot.
 */
function buildSemanticRootHtml({ h1, description, badge, breadcrumbs = [], links = [], articleMeta, articleBody }) {
  const safeH1 = escapeHtmlText(h1);
  const safeDesc = escapeHtmlText(description);
  const safeBadge = badge
    ? `<p style="display:inline-block;font-size:12px;font-weight:700;color:#065f46;background:#ecfdf5;border:1px solid #d1fae5;border-radius:999px;padding:4px 12px;margin:0 0 12px;">${escapeHtmlText(badge)}</p>`
    : '';

  const breadcrumbHtml =
    breadcrumbs.length > 0
      ? `<nav aria-label="Breadcrumb" style="font-size:12px;color:#64748b;margin-bottom:12px;">${breadcrumbs
          .map((item, idx) =>
            idx === breadcrumbs.length - 1
              ? `<span style="color:#0f172a;font-weight:600;">${escapeHtmlText(item.name)}</span>`
              : `<a href="${escapeHtmlAttr(item.href)}" style="color:#047857;text-decoration:none;font-weight:600;">${escapeHtmlText(item.name)}</a> &rsaquo; `
          )
          .join('')}</nav>`
      : '';

  const metaHtml = articleMeta
    ? `<p style="font-size:13px;color:#64748b;margin:0 0 14px;">${escapeHtmlText(articleMeta)}</p>`
    : '';

  const bodyHtml = articleBody
    ? `<p style="font-size:15px;line-height:1.8;color:#1e293b;margin:0 0 18px;">${escapeHtmlText(articleBody)}</p>`
    : '';

  const navLinks = links.length > 0 ? links : CORE_NAV_LINKS;
  const linksHtml = `<nav aria-label="প্রধান বিভাগসমূহ" style="margin-top:20px;"><ul style="list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;">${navLinks
    .map(
      (l) =>
        `<li><a href="${escapeHtmlAttr(l.href)}" style="display:flex;align-items:center;justify-content:center;text-align:center;min-height:46px;padding:10px 12px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#065f46;font-size:13px;font-weight:700;text-decoration:none;box-shadow:0 2px 8px rgba(15,23,42,0.04);">${escapeHtmlText(l.label)}</a></li>`
    )
    .join('')}</ul></nav>`;

  return `<div style="min-height:100vh;background:#f8fafc;font-family:'Hind Siliguri',system-ui,-apple-system,sans-serif;color:#0f172a;">
      <header style="position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #f1f5f9;box-shadow:0 1px 3px rgba(15,23,42,0.04);">
        <div style="max-width:1280px;margin:0 auto;padding:0 16px;height:60px;display:flex;align-items:center;justify-content:space-between;">
          <a href="/" style="display:flex;align-items:center;gap:10px;text-decoration:none;">
            <img src="/pwa-192x192.png" alt="আমাদের পুঠিয়া" width="40" height="40" style="width:40px;height:40px;border-radius:999px;object-fit:contain;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,0.08);" />
            <span style="display:flex;flex-direction:column;line-height:1.1;">
              <span style="font-size:19px;font-weight:900;letter-spacing:-0.01em;">
                <span style="color:#006a4e;">আমাদের</span> <span style="color:#d32f2f;">পুঠিয়া</span>
              </span>
              <span style="font-size:10px;font-weight:700;color:rgba(0,106,78,0.85);">— তথ্য ও সেবা এখন হাতের মুঠোয় —</span>
            </span>
          </a>
        </div>
      </header>
      <main style="max-width:1040px;margin:0 auto;padding:18px 16px 32px;">
        ${breadcrumbHtml}
        <section style="background:linear-gradient(135deg,#ffffff 0%,#f0fdf4 100%);border:1px solid #d1fae5;border-radius:24px;padding:22px 20px;box-shadow:0 4px 20px rgba(6,78,59,0.05);">
          ${safeBadge}
          <h1 style="font-size:24px;line-height:1.35;font-weight:800;margin:0 0 10px;color:#064e3b;">${safeH1}</h1>
          <p style="font-size:14.5px;line-height:1.7;color:#334155;margin:0;">${safeDesc}</p>
          ${metaHtml}
          ${bodyHtml}
        </section>
        ${linksHtml}
      </main>
    </div>`;
}

function injectIntoTemplate(cleanTemplate, headBlock, rootInnerHtml) {
  let out = cleanTemplate;
  if (out.includes('<!-- Primary Meta Tags -->')) {
    out = out.replace('<!-- Primary Meta Tags -->', `<!-- Primary Meta Tags -->\n    ${headBlock}`);
  } else {
    out = out.replace('</head>', `    ${headBlock}\n  </head>`);
  }
  out = out.replace('<div id="root"></div>', `<div id="root">${rootInnerHtml}</div>`);
  return out;
}

function writeRouteHtml(routePath, html) {
  const normalized = routePath === '/' ? '/' : routePath.replace(/\/+$/, '');
  const targetFile =
    normalized === '/' ? INDEX_HTML_PATH : path.join(DIST_DIR, normalized.slice(1), 'index.html');
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, html, 'utf-8');
}

function buildHomepageSchema() {
  return [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      alternateName: ['আমাদের পুঠিয়া', 'Our Puthia', 'Puthia App'],
      description: PAGE_SEO_ROUTES['/'].description,
      inLanguage: 'bn-BD',
      publisher: { '@id': `${SITE_URL}/#organization` },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${SITE_URL}/?search={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: 'রাজশাহী জেলার পুঠিয়া উপজেলার তথ্য, ডিজিটাল সেবা, জরুরি যোগাযোগ ও নাগরিক সেবা প্ল্যাটফর্ম।',
      logo: {
        '@type': 'ImageObject',
        '@id': `${SITE_URL}/#logo`,
        url: `${SITE_URL}/logo.png`,
        width: 512,
        height: 512,
        caption: 'আমাদের পুঠিয়া লোগো',
      },
      sameAs: ['https://facebook.com/ourPuthiabd'],
    },
    {
      '@type': 'AdministrativeArea',
      '@id': `${SITE_URL}/#puthia-upazila`,
      name: 'পুঠিয়া উপজেলা (Puthia Upazila)',
      alternateName: ['Puthia Rajbari', 'পুঠিয়া রাজবাড়ী'],
      description: 'রাজশাহী জেলার ঐতিহাসিক ও ঐতিহ্যবাহী উপজেলা পুঠিয়া, যা মহারানী হেমন্তকুমারী ও শিব মন্দিরের জন্য বিখ্যাত।',
      geo: { '@type': 'GeoCoordinates', latitude: 24.3683, longitude: 88.8358 },
      containedInPlace: {
        '@type': 'AdministrativeArea',
        name: 'রাজশাহী জেলা',
        containedInPlace: { '@type': 'Country', name: 'বাংলাদেশ' },
      },
    },
    {
      '@type': 'TouristAttraction',
      name: 'পুঠিয়া রাজবাড়ী ও মন্দির কমপ্লেক্স (Puthia Temple Complex)',
      description: 'বাংলাদেশের অন্যতম প্রাচীন টেরাকোটা সমৃদ্ধ হিন্দু মন্দির স্থাপত্য রাজবাড়ী ও দোল মন্দির।',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'পুঠিয়া',
        addressRegion: 'রাজশাহী',
        addressCountry: 'BD',
      },
    },
  ];
}

function buildInnerPageSchema({ title, description, canonicalUrl, breadcrumbs }) {
  return [
    {
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbs.map((b, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: b.name,
        item: b.item,
      })),
    },
    {
      '@type': 'WebPage',
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: 'bn-BD',
      isPartOf: {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
      },
    },
  ];
}

function buildNewsArticleSchema({ headline, description, canonicalUrl, imageUrl, datePublished, authorName }) {
  return [
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'সংবাদ', item: `${SITE_URL}/news` },
        { '@type': 'ListItem', position: 3, name: headline, item: canonicalUrl },
      ],
    },
    {
      '@type': ['Article', 'NewsArticle'],
      headline,
      description,
      image: [imageUrl],
      datePublished: datePublished || undefined,
      dateModified: datePublished || undefined,
      inLanguage: 'bn-BD',
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
      author: {
        '@type': 'Organization',
        name: authorName || `${SITE_NAME} প্রতিনিধি`,
      },
      publisher: {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: SITE_NAME,
        logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` },
      },
    },
  ];
}

async function fetchPublishedNews() {
  const articles = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({ pageSize: '100' });
    if (pageToken) params.set('pageToken', pageToken);
    for (const f of ['title', 'summary', 'content', 'imageUrl', 'image', 'status', 'authorName', 'author', 'createdAt', 'publishedAt']) {
      params.append('mask.fieldPaths', f);
    }
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/news?${params.toString()}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) break;
    const data = await res.json();
    if (Array.isArray(data.documents)) {
      articles.push(...data.documents);
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return articles;
}

async function main() {
  if (!fs.existsSync(INDEX_HTML_PATH)) {
    throw new Error(`dist/index.html not found at ${INDEX_HTML_PATH}. Run vite build first.`);
  }

  const rawIndexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
  const cleanTemplate = stripExistingSeoHead(rawIndexHtml);

  // Extract compiled script & stylesheet asset tags for dynamic serverless HTML injection
  const scriptTags = rawIndexHtml.match(/<script\s+type=["']module["'][^>]*src=["'][^"']+["'][^>]*><\/script>/gi) || [];
  const styleTags = rawIndexHtml.match(/<link\s+rel=["']stylesheet["'][^>]*href=["']\/assets\/[^"']+["'][^>]*>/gi) || [];
  const preloadTags = rawIndexHtml.match(/<link\s+rel=["']modulepreload["'][^>]*href=["']\/assets\/[^"']+["'][^>]*>/gi) || [];
  fs.writeFileSync(
    ASSETS_JSON_PATH,
    JSON.stringify({ scriptTags, styleTags, preloadTags }, null, 2),
    'utf-8'
  );

  // 1. Save clean noindex SPA shell for authenticated/utility app routes
  const appShellHtml = injectIntoTemplate(
    cleanTemplate,
    buildSeoHeadBlock({
      title: `${SITE_NAME} – ডিজিটাল পোর্টাল`,
      description: PAGE_SEO_ROUTES['/'].description,
      canonicalUrl: '',
      robots: 'noindex, nofollow',
    }),
    ''
  );
  fs.writeFileSync(APP_SHELL_PATH, appShellHtml, 'utf-8');

  // 2. Prerender homepage + every canonical public route
  let routeCount = 0;
  for (const [routePath, meta] of Object.entries(PAGE_SEO_ROUTES)) {
    const canonicalUrl = routePath === '/' ? `${SITE_URL}/` : `${SITE_URL}${routePath}`;
    const breadcrumbs =
      routePath === '/'
        ? []
        : [
            { name: SITE_NAME, href: '/', item: `${SITE_URL}/` },
            { name: meta.badge || meta.h1, href: routePath, item: canonicalUrl },
          ];

    const headBlock = buildSeoHeadBlock({
      title: meta.title,
      description: meta.description,
      canonicalUrl,
      imageUrl: DEFAULT_OG_IMAGE,
      ogType: 'website',
      jsonLdGraph:
        routePath === '/'
          ? buildHomepageSchema()
          : buildInnerPageSchema({ title: meta.title, description: meta.description, canonicalUrl, breadcrumbs }),
    });

    const rootHtml = buildSemanticRootHtml({
      h1: meta.h1,
      description: meta.description,
      badge: meta.badge,
      breadcrumbs,
      links: meta.links || CORE_NAV_LINKS,
    });

    writeRouteHtml(routePath, injectIntoTemplate(cleanTemplate, headBlock, rootHtml));
    routeCount++;
  }

  // 3. Curated important places (/important-places/p1..p11)
  for (const [id, info] of Object.entries(IMPORTANT_PLACE_SEO)) {
    const routePath = `/important-places/${id}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const breadcrumbs = [
      { name: SITE_NAME, href: '/', item: `${SITE_URL}/` },
      { name: 'গুরুত্বপূর্ণ স্থান', href: '/important-places', item: `${SITE_URL}/important-places` },
      { name: info.h1, href: routePath, item: canonicalUrl },
    ];
    const headBlock = buildSeoHeadBlock({
      title: info.title,
      description: info.description,
      canonicalUrl,
      jsonLdGraph: buildInnerPageSchema({ title: info.title, description: info.description, canonicalUrl, breadcrumbs }),
    });
    const rootHtml = buildSemanticRootHtml({
      h1: info.h1,
      description: info.description,
      badge: 'গুরুত্বপূর্ণ স্থান ও ঐতিহ্য',
      breadcrumbs,
    });
    writeRouteHtml(routePath, injectIntoTemplate(cleanTemplate, headBlock, rootHtml));
    routeCount++;
  }

  // 4. Union profile pages (/unions/1..7)
  for (const [id, info] of Object.entries(UNION_SEO)) {
    const routePath = `/unions/${id}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const title = `${info.name} – পুঠিয়া উপজেলা | ${SITE_NAME}`;
    const breadcrumbs = [
      { name: SITE_NAME, href: '/', item: `${SITE_URL}/` },
      { name: 'ইউনিয়ন পরিষদ', href: '/unions', item: `${SITE_URL}/unions` },
      { name: info.name, href: routePath, item: canonicalUrl },
    ];
    const headBlock = buildSeoHeadBlock({
      title,
      description: info.desc,
      canonicalUrl,
      jsonLdGraph: buildInnerPageSchema({ title, description: info.desc, canonicalUrl, breadcrumbs }),
    });
    const rootHtml = buildSemanticRootHtml({
      h1: info.name,
      description: info.desc,
      badge: 'ইউনিয়ন পরিষদ',
      breadcrumbs,
    });
    writeRouteHtml(routePath, injectIntoTemplate(cleanTemplate, headBlock, rootHtml));
    routeCount++;
  }

  // 4b. Unique non-duplicate /service/:key directory hubs
  const UNIQUE_SERVICE_HUBS = [
    {
      path: '/service/sports',
      title: 'পুঠিয়ার খেলাধুলা ও ক্রীড়া ইভেন্ট | আমাদের পুঠিয়া',
      h1: 'পুঠিয়ার খেলাধুলা ও ক্রীড়া ইভেন্ট',
      description: 'রাজশাহীর পুঠিয়া উপজেলার স্টেডিয়াম, টুর্নামেন্ট, লাইভ স্কোর, স্থানীয় ক্লাব এবং ক্রীড়া ইভেন্টের নির্ভরযোগ্য তথ্য এক জায়গায় দেখুন।',
      badge: 'খেলাধুলা',
    },
    {
      path: '/service/education_hub',
      title: 'পুঠিয়া টিউশন ও শিক্ষা হাব | আমাদের পুঠিয়া',
      h1: 'পুঠিয়া টিউশন ও শিক্ষা হাব',
      description: 'রাজশাহীর পুঠিয়া উপজেলার হোম টিউটর, প্রাইভেট ব্যাচ ও শিক্ষা সংক্রান্ত সকল বিজ্ঞাপন ও গুরুত্বপূর্ণ তথ্য সহজেই খুঁজে নিন।',
      badge: 'টিউশন ও শিক্ষা হাব',
    },
    {
      path: '/service/mobile-banking',
      title: 'পুঠিয়ার মোবাইল ব্যাংকিং ও এজেন্ট | আমাদের পুঠিয়া',
      h1: 'পুঠিয়ার মোবাইল ব্যাংকিং ও এজেন্ট তালিকা',
      description: 'রাজশাহীর পুঠিয়া ও বানেশ্বরে বিকাশ, নগদ, রকেট, উপায় ও সেলফিন ক্যাশ আউট ও এজেন্ট পয়েন্টের ঠিকানা ও যোগাযোগ তথ্য জানুন।',
      badge: 'মোবাইল ব্যাংকিং',
    },
  ];
  for (const hub of UNIQUE_SERVICE_HUBS) {
    const canonicalUrl = `${SITE_URL}${hub.path}`;
    const breadcrumbs = [
      { name: SITE_NAME, href: '/', item: `${SITE_URL}/` },
      { name: 'সকল সেবা', href: '/services', item: `${SITE_URL}/services` },
      { name: hub.badge, href: hub.path, item: canonicalUrl },
    ];
    const headBlock = buildSeoHeadBlock({
      title: hub.title,
      description: hub.description,
      canonicalUrl,
      jsonLdGraph: buildInnerPageSchema({ title: hub.title, description: hub.description, canonicalUrl, breadcrumbs }),
    });
    const rootHtml = buildSemanticRootHtml({
      h1: hub.h1,
      description: hub.description,
      badge: hub.badge,
      breadcrumbs,
    });
    writeRouteHtml(hub.path, injectIntoTemplate(cleanTemplate, headBlock, rootHtml));
    routeCount++;
  }

  // 5. Published Firestore news articles (/news/:id)
  let newsCount = 0;
  try {
    const newsDocs = await fetchPublishedNews();
    for (const doc of newsDocs) {
      const id = (doc.name || '').split('/').pop() || '';
      if (!id || !ID_REGEX.test(id)) continue;
      const fields = doc.fields || {};
      if (fields.status?.stringValue !== 'published') continue;

      const headline = cleanText(fields.title?.stringValue, 'পুঠিয়ার সংবাদ', 180);
      const description = cleanText(
        fields.summary?.stringValue || fields.content?.stringValue,
        'রাজশাহীর পুঠিয়া উপজেলার সর্বশেষ প্রকাশিত সংবাদ ও বিস্তারিত প্রতিবেদন।',
        160
      );
      const bodyExcerpt = cleanText(fields.content?.stringValue || fields.summary?.stringValue, description, 600);
      const imageUrl = validateImageUrl(fields.imageUrl?.stringValue || fields.image?.stringValue);
      const authorName = cleanText(fields.authorName?.stringValue || fields.author?.stringValue, `${SITE_NAME} প্রতিনিধি`, 80);
      const datePublished = fields.publishedAt?.timestampValue || fields.createdAt?.timestampValue || '';
      const routePath = `/news/${id}`;
      const canonicalUrl = `${SITE_URL}/news/${encodeURIComponent(id)}`;
      const title = `${headline} | ${SITE_NAME}`;

      const breadcrumbs = [
        { name: SITE_NAME, href: '/', item: `${SITE_URL}/` },
        { name: 'সংবাদ', href: '/news', item: `${SITE_URL}/news` },
        { name: headline, href: routePath, item: canonicalUrl },
      ];

      const headBlock = buildSeoHeadBlock({
        title,
        description,
        canonicalUrl,
        imageUrl,
        ogType: 'article',
        publishedTime: datePublished,
        jsonLdGraph: buildNewsArticleSchema({ headline, description, canonicalUrl, imageUrl, datePublished, authorName }),
      });

      const rootHtml = buildSemanticRootHtml({
        h1: headline,
        description,
        badge: 'আমাদের পুঠিয়া সংবাদ',
        breadcrumbs,
        articleMeta: datePublished ? `প্রকাশক: ${authorName} • তারিখ: ${datePublished.slice(0, 10)}` : `প্রকাশক: ${authorName}`,
        articleBody: bodyExcerpt !== description ? bodyExcerpt : '',
        links: [
          { href: '/news', label: 'সকল সংবাদ' },
          { href: '/', label: 'হোম পেজ' },
          ...CORE_NAV_LINKS.slice(0, 6),
        ],
      });

      writeRouteHtml(routePath, injectIntoTemplate(cleanTemplate, headBlock, rootHtml));
      newsCount++;
    }
  } catch (err) {
    console.warn(`[prerender-seo] Warning: could not prerender Firestore news articles: ${err?.message || err}`);
  }

  // 6. Real 404.html (served with HTTP 404 status by Vercel and Express)
  const notFoundHead = buildSeoHeadBlock({
    title: `পৃষ্ঠাটি পাওয়া যায়নি (৪০৪) | ${SITE_NAME}`,
    description: 'দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে অথবা ঠিকানাটি সঠিক নয়।',
    canonicalUrl: '',
    robots: 'noindex, nofollow',
  });
  const notFoundRoot = buildSemanticRootHtml({
    h1: 'পৃষ্ঠাটি খুঁজে পাওয়া যায়নি (৪০৪)',
    description: 'দুঃখিত, আপনি যে ঠিকানাটি খুঁজছেন তা পাওয়া যায়নি অথবা সরিয়ে ফেলা হয়েছে। নিচের লিংকগুলো থেকে প্রয়োজনীয় পাতায় ফিরে যান।',
    badge: 'ত্রুটি ৪০৪',
    links: [{ href: '/', label: 'হোম পেজে ফিরে যান' }, ...CORE_NAV_LINKS],
  });
  fs.writeFileSync(path.join(DIST_DIR, '404.html'), injectIntoTemplate(cleanTemplate, notFoundHead, notFoundRoot), 'utf-8');

  console.log(`[prerender-seo] Done! Prerendered ${routeCount} routes + ${newsCount} news articles + dist/404.html + dist/_app.html.`);
}

main().catch((err) => {
  console.error('[prerender-seo] FATAL:', err);
  process.exit(1);
});
