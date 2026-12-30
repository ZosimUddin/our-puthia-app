/**
 * Vercel Serverless Function & Express Handler: Full HTML SEO Renderer for Dynamic News Articles
 * Endpoint: /api/render-page?type=news&id=<id>
 *
 * Serves unique Bengali <title>, description, self-canonical, og:image, Article/NewsArticle
 * + BreadcrumbList JSON-LD schema, and semantic HTML inside the real Vite app shell
 * for ALL requests (Googlebot, social crawlers, and real users alike).
 * Returns real HTTP 404 with friendly Bengali 404 HTML when an article does not exist.
 */

import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const SITE_NAME = 'আমাদের পুঠিয়া';
const DEFAULT_OG_IMAGE = 'https://ourputhia.com/puthia_og_banner.jpg';

const ALLOWED_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'ourputhia.com',
  'www.ourputhia.com',
  'our-puthia-app.vercel.app',
  'images.unsplash.com',
  'upload.wikimedia.org',
]);

function escapeHtmlAttr(str: unknown): string {
  return String(str ?? '')
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .trim();
}

function escapeHtmlText(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(raw: unknown, fallback: string, maxLen = 160): string {
  if (typeof raw !== 'string') return fallback;
  const stripped = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return fallback;
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen - 3).trim()}...` : stripped;
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(id);
}

function validateImageUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return DEFAULT_OG_IMAGE;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return DEFAULT_OG_IMAGE;
  try {
    const parsed = new URL(trimmed.startsWith('/') ? `${BASE_URL}${trimmed}` : trimmed);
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

function getStr(fields: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    const val = fields?.[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

async function fetchFirestoreDoc(collectionName: string, docId: string): Promise<Record<string, any> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.fields || null;
  } catch {
    return null;
  }
}

function readAppShell(): string | null {
  const candidates = [
    path.join(process.cwd(), 'dist', '_app.html'),
    path.join(process.cwd(), 'dist', 'index.html'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf-8');
      }
    } catch {
      // Ignore read errors
    }
  }
  return null;
}

function stripExistingSeoHead(html: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+(?:name|property)=["'](?:title|description|robots|og:[^"']+|twitter:[^"']+|article:[^"']+)["'][^>]*>\s*/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, '');
}

function renderWithShell(headBlock: string, rootInnerHtml: string): string {
  const shell = readAppShell();
  if (shell) {
    const clean = stripExistingSeoHead(shell);
    return clean
      .replace('</head>', `    ${headBlock}\n  </head>`)
      .replace(/<div id="root">[\s\S]*?<\/div>/, `<div id="root">${rootInnerHtml}</div>`);
  }

  return `<!doctype html>
<html lang="bn" dir="ltr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${headBlock}
  </head>
  <body style="margin:0;background:#fafaf9;font-family:'Hind Siliguri',-apple-system,BlinkMacSystemFont,sans-serif;">
    <div id="root">${rootInnerHtml}</div>
  </body>
</html>`;
}

function buildNotFoundResponse(res: any, heading = 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', backHref = '/news', backText = 'সকল সংবাদে ফিরে যান') {
  const headBlock = `<title>${escapeHtmlText(heading)} | ${escapeHtmlAttr(SITE_NAME)}</title>
    <meta name="robots" content="noindex, nofollow" />
    <meta name="description" content="দুঃখিত, আপনি যে সংবাদ বা পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে অথবা এখনো প্রকাশিত হয়নি।" />`;

  const rootHtml = `<main style="max-width:640px;margin:64px auto;padding:32px 20px;background:#fff;border-radius:16px;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
      <h1 style="font-size:26px;color:#b91c1c;margin:0 0 12px;">${escapeHtmlText(heading)}</h1>
      <p style="font-size:15px;color:#475569;line-height:1.7;margin:0 0 24px;">দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে, ঠিকানাটি ভুল অথবা এখনো প্রকাশিত হয়নি।</p>
      <a href="${escapeHtmlAttr(backHref)}" style="display:inline-block;background:#064e3b;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;margin:0 6px;">${escapeHtmlText(backText)}</a>
      <a href="/" style="display:inline-block;background:#f1f5f9;color:#0f172a;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;margin:0 6px;">হোম পেজ</a>
    </main>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.statusCode = 404;
  return res.end(renderWithShell(headBlock, rootHtml));
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rawType = String(req.query?.type || req.params?.type || 'news').toLowerCase().trim();
  const id = String(req.query?.id || req.params?.id || '').trim();

  if (rawType === '404') {
    return buildNotFoundResponse(res, 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
  }

  if (rawType !== 'news' || !isValidId(id)) {
    return buildNotFoundResponse(res, 'সংবাদটি পাওয়া যায়নি (৪০৪)', '/news', 'সকল সংবাদ দেখুন');
  }

  const fields = await fetchFirestoreDoc('news', id);
  if (!fields || fields.status?.stringValue !== 'published') {
    return buildNotFoundResponse(res, 'সংবাদটি পাওয়া যায়নি (৪০৪)', '/news', 'সকল সংবাদ দেখুন');
  }

  const headline = cleanText(getStr(fields, 'title'), 'পুঠিয়ার সংবাদ', 180);
  const fullTitle = `${headline} | ${SITE_NAME}`;
  const description = cleanText(
    getStr(fields, 'summary', 'content'),
    'রাজশাহীর পুঠিয়া উপজেলার সর্বশেষ প্রকাশিত সংবাদ ও বিস্তারিত প্রতিবেদন।',
    160
  );
  const bodyExcerpt = cleanText(getStr(fields, 'content', 'summary'), description, 700);
  const imageUrl = validateImageUrl(getStr(fields, 'imageUrl', 'image'));
  const authorName = cleanText(getStr(fields, 'authorName', 'author'), `${SITE_NAME} প্রতিনিধি`, 80);
  const datePublished = fields.publishedAt?.timestampValue || fields.createdAt?.timestampValue || '';
  const canonicalUrl = `${BASE_URL}/news/${encodeURIComponent(id)}`;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${BASE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'সংবাদ', item: `${BASE_URL}/news` },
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
        author: { '@type': 'Organization', name: authorName },
        publisher: {
          '@type': 'Organization',
          '@id': `${BASE_URL}/#organization`,
          name: SITE_NAME,
          logo: { '@type': 'ImageObject', url: `${BASE_URL}/logo.png` },
        },
      },
    ],
  }).replace(/</g, '\\u003c');

  const safeTitle = escapeHtmlAttr(fullTitle);
  const safeDesc = escapeHtmlAttr(description);
  const safeImg = escapeHtmlAttr(imageUrl);
  const safeUrl = escapeHtmlAttr(canonicalUrl);

  const headBlock = `<title>${escapeHtmlText(fullTitle)}</title>
    <meta name="title" content="${safeTitle}" />
    <meta name="description" content="${safeDesc}" />
    <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1" />
    <link rel="canonical" href="${safeUrl}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="${escapeHtmlAttr(SITE_NAME)}" />
    <meta property="og:locale" content="bn_BD" />
    <meta property="og:url" content="${safeUrl}" />
    <meta property="og:title" content="${escapeHtmlAttr(headline)}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${safeImg}" />
    <meta property="og:image:secure_url" content="${safeImg}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapeHtmlAttr(headline)}" />${
      datePublished ? `\n    <meta property="article:published_time" content="${escapeHtmlAttr(datePublished)}" />` : ''
    }
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@amaderputhia" />
    <meta name="twitter:url" content="${safeUrl}" />
    <meta name="twitter:title" content="${escapeHtmlAttr(headline)}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImg}" />
    <script type="application/ld+json">${jsonLd}</script>`;

  const rootHtml = `<article style="max-width:760px;margin:0 auto;padding:24px 16px;color:#0f172a;">
      <nav aria-label="Breadcrumb" style="font-size:13px;color:#475569;margin-bottom:12px;">
        <a href="/" style="color:#047857;text-decoration:none;">${escapeHtmlText(SITE_NAME)}</a> &rsaquo;
        <a href="/news" style="color:#047857;text-decoration:none;">সংবাদ</a> &rsaquo;
        <span>${escapeHtmlText(headline)}</span>
      </nav>
      <h1 style="font-size:28px;line-height:1.35;color:#064e3b;margin:0 0 12px;">${escapeHtmlText(headline)}</h1>
      <p style="font-size:13px;color:#64748b;margin:0 0 16px;">প্রকাশক: ${escapeHtmlText(authorName)}${
        datePublished ? ` • তারিখ: ${escapeHtmlText(datePublished.slice(0, 10))}` : ''
      }</p>
      <img src="${safeImg}" alt="${escapeHtmlAttr(headline)}" style="width:100%;max-height:420px;object-fit:cover;border-radius:12px;margin-bottom:18px;" />
      <p style="font-size:16px;line-height:1.85;color:#1e293b;margin:0 0 20px;">${escapeHtmlText(bodyExcerpt)}</p>
      <p><a href="/news" style="color:#047857;font-weight:700;text-decoration:underline;">← পুঠিয়ার সকল সংবাদ দেখুন</a></p>
    </article>`;

  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  res.statusCode = 200;
  return res.end(renderWithShell(headBlock, rootHtml));
}
