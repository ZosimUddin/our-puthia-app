/**
 * Vercel Serverless Function & Express Handler: RSS 2.0 News Feed
 * Endpoint: /api/rss (rewritten from /rss.xml)
 *
 * Publishes latest published news articles in RSS 2.0 format for search engines & feed readers.
 */

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const SITE_NAME = 'আমাদের পুঠিয়া';
const FEED_DESC = 'রাজশাহী জেলার পুঠিয়া উপজেলার সর্বশেষ সংবাদ, ঐতিহ্য, উন্নয়ন ও নাগরিক প্রতিবেদন।';

interface FirestoreDoc {
  name?: string;
  fields?: Record<string, any>;
  updateTime?: string;
  createTime?: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractDocId(docName?: string): string {
  if (!docName) return '';
  const parts = docName.split('/');
  const id = parts[parts.length - 1] || '';
  return /^[a-zA-Z0-9_-]{1,120}$/.test(id) ? id : '';
}

function cleanText(raw: unknown, maxLen = 300): string {
  if (typeof raw !== 'string') return '';
  const stripped = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return '';
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen - 3)}...` : stripped;
}

function getStr(fields: Record<string, any> | undefined, ...keys: string[]): string {
  if (!fields) return '';
  for (const key of keys) {
    const val = fields[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function getPubMs(doc: FirestoreDoc): number {
  const candidates = [
    doc.fields?.publishedAt?.timestampValue,
    doc.fields?.publishedAt?.stringValue,
    doc.fields?.createdAt?.timestampValue,
    doc.fields?.createdAt?.stringValue,
    doc.fields?.updatedAt?.timestampValue,
    doc.fields?.updatedAt?.stringValue,
    doc.createTime,
    doc.updateTime,
  ];
  for (const val of candidates) {
    if (typeof val === 'string') {
      const ms = Date.parse(val);
      if (!Number.isNaN(ms)) return ms;
    }
  }
  return Date.now();
}

async function fetchPublishedNews(): Promise<FirestoreDoc[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/news?pageSize=100`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const json = await response.json();
    const docs: FirestoreDoc[] = Array.isArray(json?.documents) ? json.documents : [];
    return docs
      .filter((doc) => doc.fields?.status?.stringValue === 'published' && doc.fields?.isDeleted?.booleanValue !== true)
      .sort((a, b) => getPubMs(b) - getPubMs(a));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(_req: any, res: any) {
  const articles = await fetchPublishedNews();
  const lastBuildDate = articles.length > 0 ? new Date(getPubMs(articles[0])).toUTCString() : new Date().toUTCString();

  const itemsXml = articles
    .slice(0, 50)
    .map((doc) => {
      const id = extractDocId(doc.name);
      const title = cleanText(getStr(doc.fields, 'title'), 200);
      if (!id || !title) return '';
      const desc = cleanText(
        getStr(doc.fields, 'summary', 'subtitle', 'content'),
        320
      ) || `${title} – ${SITE_NAME}`;
      const category = cleanText(getStr(doc.fields, 'category'), 60);
      const link = `${BASE_URL}/news/${encodeURIComponent(id)}`;
      const pubDate = new Date(getPubMs(doc)).toUTCString();
      const categoryTag = category ? `\n      <category>${escapeXml(category)}</category>` : '';

      return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>${categoryTag}
      <description>${escapeXml(desc)}</description>
    </item>`;
    })
    .filter(Boolean)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${SITE_NAME} – সংবাদ ও আপডেট`)}</title>
    <link>${escapeXml(`${BASE_URL}/news`)}</link>
    <description>${escapeXml(FEED_DESC)}</description>
    <language>bn</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(`${BASE_URL}/rss.xml`)}" rel="self" type="application/rss+xml" />
    <image>
      <url>${escapeXml(`${BASE_URL}/logo.png`)}</url>
      <title>${escapeXml(SITE_NAME)}</title>
      <link>${escapeXml(`${BASE_URL}/`)}</link>
    </image>
${itemsXml}
  </channel>
</rss>
`;

  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 200;
  return res.end(xml);
}
