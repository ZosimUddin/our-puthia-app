/**
 * Vercel Serverless Function & Express Handler: Google News XML Sitemap
 * Endpoint: /api/news-sitemap (rewritten from /news-sitemap.xml)
 *
 * Publishes recent published Bengali news articles in the Google News Sitemap format.
 */

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const PUBLICATION_NAME = 'আমাদের পুঠিয়া';
const PUBLICATION_LANG = 'bn';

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

function getStr(fields: Record<string, any> | undefined, ...keys: string[]): string {
  if (!fields) return '';
  for (const key of keys) {
    const val = fields[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) {
      return val.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function getPubIso(doc: FirestoreDoc): string {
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
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) {
        return new Date(parsed).toISOString();
      }
    }
  }
  return new Date().toISOString();
}

async function fetchPublishedNews(): Promise<FirestoreDoc[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/news?pageSize=200`;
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
      .sort((a, b) => Date.parse(getPubIso(b)) - Date.parse(getPubIso(a)));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(_req: any, res: any) {
  const articles = await fetchPublishedNews();

  const itemsXml = articles
    .slice(0, 100)
    .map((doc) => {
      const id = extractDocId(doc.name);
      const title = getStr(doc.fields, 'title');
      if (!id || !title) return '';
      const pubDate = getPubIso(doc);
      const loc = `${BASE_URL}/news/${encodeURIComponent(id)}`;
      return `  <url>
    <loc>${escapeXml(loc)}</loc>
    <news:news>
      <news:publication>
        <news:name>${escapeXml(PUBLICATION_NAME)}</news:name>
        <news:language>${escapeXml(PUBLICATION_LANG)}</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(pubDate)}</news:publication_date>
      <news:title>${escapeXml(title)}</news:title>
    </news:news>
  </url>`;
    })
    .filter(Boolean)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${itemsXml}
</urlset>
`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 200;
  return res.end(xml);
}
