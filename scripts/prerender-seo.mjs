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
  'res.cloudinary.com',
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
const NAV_ICONS = {
  '/doctors': { bg: '#ecfdf5', color: '#047857', svg: '<path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/>' },
  '/hospitals': { bg: '#eff6ff', color: '#1d4ed8', svg: '<path d="M12 6v4"/><path d="M14 14h-4"/><path d="M14 18h-4"/><path d="M14 8h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>' },
  '/blood-donation': { bg: '#fef2f2', color: '#dc2626', svg: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>' },
  '/tourism': { bg: '#f0fdfa', color: '#0f766e', svg: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>' },
  '/history': { bg: '#fffbeb', color: '#b45309', svg: '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>' },
  '/news': { bg: '#f0f9ff', color: '#0369a1', svg: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>' },
  '/jobs': { bg: '#f5f3ff', color: '#6d28d9', svg: '<rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>' },
  '/education': { bg: '#eef2ff', color: '#4338ca', svg: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>' },
  '/services': { bg: '#ecfdf5', color: '#047857', svg: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>' },
  '/ambulance': { bg: '#fff1f2', color: '#be123c', svg: '<path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.684-.948l-1.923-.641a1 1 0 0 1-.578-.502l-1.539-3.076A1 1 0 0 0 16.382 8H14"/><path d="M8 8v4"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>' },
  '/bus-stands': { bg: '#fff7ed', color: '#c2410c', svg: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>' },
  '/unions': { bg: '#ecfdf5', color: '#047857', svg: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>' },
};

function renderServiceIconBox(href) {
  const icon = NAV_ICONS[href] || NAV_ICONS['/services'];
  return `<span style="width:42px;height:42px;border-radius:14px;background:${icon.bg};color:${icon.color};display:flex;align-items:center;justify-content:center;margin-bottom:6px;flex-shrink:0;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon.svg}</svg></span>`;
}

function buildSemanticRootHtml({ h1, description, badge, breadcrumbs = [], links = [], articleMeta, articleBody, isHome = false }) {
  const safeH1 = escapeHtmlText(h1);
  const safeDesc = escapeHtmlText(description);
  const safeBadge = badge
    ? `<p style="display:inline-block;font-size:11px;font-weight:700;color:#065f46;background:#ecfdf5;border:1px solid #d1fae5;border-radius:999px;padding:3px 10px;margin:0 0 10px;">${escapeHtmlText(badge)}</p>`
    : '';

  const breadcrumbHtml =
    breadcrumbs.length > 0
      ? `<nav aria-label="Breadcrumb" style="font-size:12px;color:#64748b;margin-bottom:10px;">${breadcrumbs
          .map((item, idx) =>
            idx === breadcrumbs.length - 1
              ? `<span style="color:#0f172a;font-weight:600;">${escapeHtmlText(item.name)}</span>`
              : `<a href="${escapeHtmlAttr(item.href)}" style="color:#047857;text-decoration:none;font-weight:600;">${escapeHtmlText(item.name)}</a> &rsaquo; `
          )
          .join('')}</nav>`
      : '';

  const metaHtml = articleMeta
    ? `<p style="font-size:12.5px;color:#64748b;margin:10px 0 0;">${escapeHtmlText(articleMeta)}</p>`
    : '';

  const bodyHtml = articleBody
    ? `<p style="font-size:14.5px;line-height:1.75;color:#1e293b;margin:10px 0 0;">${escapeHtmlText(articleBody)}</p>`
    : '';

  const navLinks = links.length > 0 ? links : CORE_NAV_LINKS;

  const headerHtml = `<header style="position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #f1f5f9;">
      <div style="max-width:1280px;margin:0 auto;padding:0 12px;height:60px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <a href="/" style="display:flex;align-items:center;gap:8px;text-decoration:none;min-width:0;">
          <img src="/pwa-192x192.png" alt="আমাদের পুঠিয়া" width="40" height="40" style="width:40px;height:40px;border-radius:999px;object-fit:contain;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,0.08);flex-shrink:0;" />
          <span style="display:flex;flex-direction:column;line-height:1.1;min-width:0;">
            <span style="font-size:19px;font-weight:900;letter-spacing:-0.01em;white-space:nowrap;">
              <span style="color:#006a4e;">আমাদের</span> <span style="color:#d32f2f;">পুঠিয়া</span>
            </span>
            <span style="font-size:9.5px;font-weight:700;color:rgba(0,106,78,0.88);white-space:nowrap;">— তথ্য ও সেবা এখন হাতের মুঠোয় —</span>
          </span>
        </a>
        <div aria-hidden="true" style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span style="width:32px;height:32px;border-radius:999px;background:#ecfdf5;border:1px solid #d1fae5;display:flex;align-items:center;justify-content:center;color:#065f46;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
          <span style="width:32px;height:32px;border-radius:999px;background:#ecfdf5;border:1px solid #d1fae5;display:flex;align-items:center;justify-content:center;color:#065f46;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
          <span style="width:32px;height:32px;border-radius:999px;background:#ecfdf5;border:1px solid #d1fae5;display:flex;align-items:center;justify-content:center;color:#065f46;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg></span>
        </div>
      </div>
    </header>`;

  const gridCss = `<style>.op-shell-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;list-style:none;padding:0;margin:0}@media(min-width:768px){.op-shell-grid{grid-template-columns:repeat(6,minmax(0,1fr));gap:14px}}@media(min-width:1024px){.op-shell-grid{grid-template-columns:repeat(8,minmax(0,1fr));gap:14px}}.op-shell-card{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:94px;padding:10px 6px;background:#fff;border:1px solid #f1f5f9;border-radius:20px;color:#1e293b;font-size:11.5px;font-weight:800;line-height:1.25;text-decoration:none;box-shadow:0 2px 10px rgba(0,0,0,0.03)}</style>`;

  if (isHome) {
    const gridHtml = `<section style="max-width:1280px;margin:0 auto;padding:8px 14px 28px;">
        <div style="text-align:center;margin:8px 0 12px;">
          <h2 style="font-size:18px;font-weight:900;color:#0f172a;margin:0;">এক নজরে সকল সেবা</h2>
          <p style="font-size:12px;font-weight:600;color:#64748b;margin:2px 0 0;">আপনার প্রয়োজনীয় সকল তথ্য ও সেবা এক জায়গায়</p>
        </div>
        <nav aria-label="প্রধান বিভাগসমূহ"><ul class="op-shell-grid">${navLinks
          .map(
            (l) =>
              `<li><a href="${escapeHtmlAttr(l.href)}" class="op-shell-card">${renderServiceIconBox(l.href)}<span>${escapeHtmlText(l.label)}</span></a></li>`
          )
          .join('')}</ul></nav>
      </section>`;

    return `<div style="min-height:100vh;background:#ffffff;font-family:'Hind Siliguri',system-ui,-apple-system,sans-serif;color:#0f172a;">
      ${gridCss}
      ${headerHtml}
      <div style="background:#ecfdf5;border-bottom:1px solid #d1fae5;padding:7px 14px;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:#065f46;">
        <span style="background:#d1fae5;border:1px solid #a7f3d0;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:800;flex-shrink:0;">নোটিশ</span>
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">পুঠিয়া উপজেলায় উন্নয়নের ধারা অব্যাহত রাখতে সবাইকে একসাথে কাজ করতে হবে।</span>
      </div>
      <main>
        <div style="max-width:1280px;margin:0 auto;padding:12px 14px 6px;">
          <div style="border-radius:20px;background:linear-gradient(125deg,#064e3b 0%,#047857 58%,#0f766e 100%);padding:22px 18px;color:#fff;box-shadow:0 6px 20px rgba(6,78,59,0.16);min-height:122px;display:flex;flex-direction:column;justify-content:center;">
            <h1 style="font-size:19px;line-height:1.3;font-weight:900;margin:0 0 6px;color:#ffffff;">${safeH1}</h1>
            <p style="font-size:12.5px;line-height:1.5;font-weight:500;margin:0;color:rgba(236,253,245,0.92);">${safeDesc}</p>
          </div>
        </div>
        ${gridHtml}
      </main>
    </div>`;
  }

  const linksHtml = `<nav aria-label="প্রধান বিভাগসমূহ" style="margin-top:18px;"><ul class="op-shell-grid">${navLinks
    .map(
      (l) =>
        `<li><a href="${escapeHtmlAttr(l.href)}" class="op-shell-card">${renderServiceIconBox(l.href)}<span>${escapeHtmlText(l.label)}</span></a></li>`
    )
    .join('')}</ul></nav>`;

  return `<div style="min-height:100vh;background:#f8fafc;font-family:'Hind Siliguri',system-ui,-apple-system,sans-serif;color:#0f172a;">
      ${gridCss}
      ${headerHtml}
      <main style="max-width:1040px;margin:0 auto;padding:16px 14px 32px;">
        ${breadcrumbHtml}
        <section style="background:linear-gradient(135deg,#ffffff 0%,#f0fdf4 100%);border:1px solid #d1fae5;border-radius:22px;padding:18px 16px;box-shadow:0 4px 16px rgba(6,78,59,0.04);">
          ${safeBadge}
          <h1 style="font-size:21px;line-height:1.35;font-weight:800;margin:0 0 8px;color:#064e3b;">${safeH1}</h1>
          <p style="font-size:13.5px;line-height:1.65;color:#334155;margin:0;">${safeDesc}</p>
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
      isHome: routePath === '/',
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

  // 5b. Dedicated /auth/action static noindex shell (password reset & email verification links)
  const authActionHead = buildSeoHeadBlock({
    title: `অ্যাকাউন্ট যাচাই ও পাসওয়ার্ড রিসেট | ${SITE_NAME}`,
    description: 'আপনার আমাদের পুঠিয়া অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন অথবা ইমেইল যাচাই সম্পন্ন করুন।',
    canonicalUrl: `${SITE_URL}/auth/action`,
    robots: 'noindex, nofollow',
  });
  const authActionRoot = buildSemanticRootHtml({
    h1: 'অ্যাকাউন্ট যাচাই ও পাসওয়ার্ড রিসেট',
    description: 'আপনার অনুরোধ যাচাই করা হচ্ছে। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করুন...',
    badge: 'নিরাপত্তা কেন্দ্র',
    links: [
      { href: '/login', label: 'লগইন পেজ' },
      { href: '/', label: 'হোম পেজ' },
    ],
  });
  writeRouteHtml('/auth/action', injectIntoTemplate(cleanTemplate, authActionHead, authActionRoot));
  routeCount++;

  const privateSpaShells = [
    {
      path: '/account-security',
      title: `অ্যাকাউন্ট নিরাপত্তা ও প্রাইভেসি | ${SITE_NAME}`,
      h1: 'অ্যাকাউন্ট নিরাপত্তা কেন্দ্র',
      description: 'আপনার আমাদের পুঠিয়া অ্যাকাউন্টের পাসওয়ার্ড, সক্রিয় ডিভাইস ও নিরাপত্তা সেটিংস পরিচালনা করুন।',
      badge: 'নিরাপত্তা কেন্দ্র',
    },
    {
      path: '/profile',
      title: `আমার প্রোফাইল | ${SITE_NAME}`,
      h1: 'আমার প্রোফাইল',
      description: 'আপনার আমাদের পুঠিয়া অ্যাকাউন্ট প্রোফাইল ও নিরাপত্তা তথ্য দেখুন।',
      badge: 'প্রোফাইল',
    },
  ];
  for (const shell of privateSpaShells) {
    const head = buildSeoHeadBlock({
      title: shell.title,
      description: shell.description,
      canonicalUrl: `${SITE_URL}${shell.path}`,
      robots: 'noindex, nofollow',
    });
    const root = buildSemanticRootHtml({
      h1: shell.h1,
      description: shell.description,
      badge: shell.badge,
      links: [
        { href: '/login', label: 'লগইন পেজ' },
        { href: '/', label: 'হোম পেজ' },
      ],
    });
    writeRouteHtml(shell.path, injectIntoTemplate(cleanTemplate, head, root));
    routeCount++;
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
