/**
 * Vercel Serverless Function & Express Handler: Dynamic XML Sitemap
 * Endpoint: /api/sitemap (rewritten from /sitemap.xml)
 *
 * Serves a complete, always-fresh XML sitemap combining:
 *  - All static core, service hub, e-service, resource, football & legal routes (97 URLs)
 *  - Live public Firestore documents: news, photo albums, important places, unions,
 *    football tournaments/matches/posters, and core service directory detail pages.
 */

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const FALLBACK_LASTMOD = '2026-12-19';

interface StaticRouteEntry {
  path: string;
  changefreq: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';
  priority: string;
}

const STATIC_ROUTES: StaticRouteEntry[] = [
  // Core & Navigation
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/news', changefreq: 'daily', priority: '0.9' },
  { path: '/notice', changefreq: 'daily', priority: '0.8' },
  { path: '/services', changefreq: 'weekly', priority: '0.9' },
  { path: '/history', changefreq: 'monthly', priority: '0.9' },
  { path: '/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/upazila-intro', changefreq: 'monthly', priority: '0.8' },
  { path: '/unions', changefreq: 'monthly', priority: '0.8' },
  { path: '/important-places', changefreq: 'monthly', priority: '0.8' },

  // Health & Emergency Hubs
  { path: '/doctors', changefreq: 'weekly', priority: '0.9' },
  { path: '/hospitals', changefreq: 'weekly', priority: '0.9' },
  { path: '/blood-donation', changefreq: 'daily', priority: '0.9' },
  { path: '/diagnostic', changefreq: 'weekly', priority: '0.8' },
  { path: '/pharmacy', changefreq: 'weekly', priority: '0.8' },
  { path: '/medicines', changefreq: 'weekly', priority: '0.8' },
  { path: '/ambulance', changefreq: 'weekly', priority: '0.9' },
  { path: '/police-services', changefreq: 'monthly', priority: '0.8' },
  { path: '/fire-service', changefreq: 'monthly', priority: '0.8' },

  // Education, Civic & Admin Hubs
  { path: '/education', changefreq: 'weekly', priority: '0.8' },
  { path: '/coaching', changefreq: 'weekly', priority: '0.7' },
  { path: '/libraries', changefreq: 'monthly', priority: '0.7' },
  { path: '/govt-offices', changefreq: 'monthly', priority: '0.8' },
  { path: '/officers', changefreq: 'monthly', priority: '0.7' },
  { path: '/lawyers', changefreq: 'weekly', priority: '0.8' },
  { path: '/ngo', changefreq: 'monthly', priority: '0.7' },
  { path: '/social-institutions', changefreq: 'monthly', priority: '0.7' },
  { path: '/journalists', changefreq: 'monthly', priority: '0.7' },
  { path: '/news-portals', changefreq: 'weekly', priority: '0.7' },

  // Economy, Jobs, Property & Local Directory
  { path: '/jobs', changefreq: 'daily', priority: '0.8' },
  { path: '/marketplace', changefreq: 'daily', priority: '0.8' },
  { path: '/business', changefreq: 'weekly', priority: '0.8' },
  { path: '/entrepreneurs', changefreq: 'weekly', priority: '0.7' },
  { path: '/freelancing', changefreq: 'weekly', priority: '0.7' },
  { path: '/banks', changefreq: 'monthly', priority: '0.8' },
  { path: '/couriers', changefreq: 'monthly', priority: '0.7' },
  { path: '/hotels', changefreq: 'weekly', priority: '0.8' },
  { path: '/restaurants', changefreq: 'weekly', priority: '0.8' },
  { path: '/house-rent', changefreq: 'daily', priority: '0.8' },
  { path: '/land-sale', changefreq: 'daily', priority: '0.8' },
  { path: '/mistris', changefreq: 'weekly', priority: '0.7' },
  { path: '/parlors', changefreq: 'weekly', priority: '0.7' },
  { path: '/nursery', changefreq: 'weekly', priority: '0.7' },
  { path: '/agriculture', changefreq: 'weekly', priority: '0.8' },
  { path: '/livestock-fisheries', changefreq: 'weekly', priority: '0.7' },

  // Transport, Weather & Tourism
  { path: '/bus-stands', changefreq: 'weekly', priority: '0.8' },
  { path: '/trains', changefreq: 'weekly', priority: '0.8' },
  { path: '/vehicle-rental', changefreq: 'weekly', priority: '0.8' },
  { path: '/weather', changefreq: 'daily', priority: '0.8' },
  { path: '/tourism', changefreq: 'monthly', priority: '0.8' },
  { path: '/smart-map', changefreq: 'monthly', priority: '0.8' },
  { path: '/travel-map', changefreq: 'weekly', priority: '0.7' },

  // Culture, Religion & Events
  { path: '/mosque', changefreq: 'monthly', priority: '0.7' },
  { path: '/temple', changefreq: 'monthly', priority: '0.8' },
  { path: '/events', changefreq: 'weekly', priority: '0.8' },
  { path: '/cultural-events', changefreq: 'weekly', priority: '0.7' },

  // Media & Sports
  { path: '/photo-gallery', changefreq: 'weekly', priority: '0.8' },
  { path: '/video-gallery', changefreq: 'weekly', priority: '0.8' },
  { path: '/media-gallery', changefreq: 'weekly', priority: '0.8' },
  { path: '/reels', changefreq: 'daily', priority: '0.7' },
  { path: '/football', changefreq: 'daily', priority: '0.8' },
  { path: '/football/tournaments', changefreq: 'weekly', priority: '0.7' },
  { path: '/football/matches', changefreq: 'daily', priority: '0.7' },
  { path: '/football/standings', changefreq: 'weekly', priority: '0.7' },
  { path: '/football/posters', changefreq: 'weekly', priority: '0.7' },

  // E-Service Guides
  { path: '/services/birth-reg', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/nid', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/passport', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/driving-license', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/police-clearance', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/trade-license', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/etin', changefreq: 'monthly', priority: '0.7' },
  { path: '/services/land', changefreq: 'monthly', priority: '0.7' },

  // Resources, Downloads & Tools
  { path: '/resources', changefreq: 'monthly', priority: '0.7' },
  { path: '/downloads', changefreq: 'monthly', priority: '0.7' },
  { path: '/downloads/forms', changefreq: 'monthly', priority: '0.7' },
  { path: '/downloads/pdf', changefreq: 'monthly', priority: '0.7' },
  { path: '/downloads/guidelines', changefreq: 'monthly', priority: '0.7' },
  { path: '/downloads/samples', changefreq: 'monthly', priority: '0.6' },
  { path: '/tools', changefreq: 'monthly', priority: '0.7' },
  { path: '/exclusive-features', changefreq: 'monthly', priority: '0.7' },
  { path: '/news-card-generator', changefreq: 'monthly', priority: '0.7' },
  { path: '/vote-assistant', changefreq: 'monthly', priority: '0.7' },
  { path: '/safe-guide', changefreq: 'monthly', priority: '0.7' },
  { path: '/community-board', changefreq: 'daily', priority: '0.7' },
  { path: '/special-offers', changefreq: 'weekly', priority: '0.7' },
  { path: '/rewards', changefreq: 'weekly', priority: '0.6' },
  { path: '/lost-and-found', changefreq: 'daily', priority: '0.7' },

  // Support, Legal & Info
  { path: '/complaint', changefreq: 'monthly', priority: '0.7' },
  { path: '/live-support', changefreq: 'monthly', priority: '0.7' },
  { path: '/support', changefreq: 'monthly', priority: '0.7' },
  { path: '/faq', changefreq: 'monthly', priority: '0.7' },
  { path: '/contact', changefreq: 'monthly', priority: '0.6' },
  { path: '/download', changefreq: 'monthly', priority: '0.7' },
  { path: '/sitemap', changefreq: 'weekly', priority: '0.6' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.5' },
  { path: '/terms', changefreq: 'yearly', priority: '0.5' },
  { path: '/child-safety', changefreq: 'yearly', priority: '0.6' },
];

const SERVICE_DETAIL_COLLECTIONS: Array<{ collection: string; serviceKey: string; priority: string }> = [
  { collection: 'doctors', serviceKey: 'doctor', priority: '0.7' },
  { collection: 'hospitals', serviceKey: 'hospital', priority: '0.7' },
  { collection: 'diagnostic_centers', serviceKey: 'diagnostic', priority: '0.6' },
  { collection: 'pharmacies', serviceKey: 'pharmacy', priority: '0.6' },
  { collection: 'restaurants', serviceKey: 'restaurant', priority: '0.6' },
  { collection: 'hotels', serviceKey: 'hotel', priority: '0.6' },
  { collection: 'tourism', serviceKey: 'tourist', priority: '0.7' },
  { collection: 'lawyers', serviceKey: 'lawyer', priority: '0.6' },
  { collection: 'jobs', serviceKey: 'job', priority: '0.7' },
  { collection: 'marketplace_items', serviceKey: 'marketplace', priority: '0.6' },
  { collection: 'bus_stands', serviceKey: 'bus-stand', priority: '0.6' },
  { collection: 'banks', serviceKey: 'bank', priority: '0.6' },
  { collection: 'ambulances', serviceKey: 'ambulance', priority: '0.7' },
  { collection: 'educational_institutions', serviceKey: 'education', priority: '0.6' },
  { collection: 'ngos', serviceKey: 'ngo', priority: '0.6' },
  { collection: 'mosques', serviceKey: 'mosque', priority: '0.6' },
  { collection: 'temples', serviceKey: 'temple', priority: '0.7' },
];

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

function isPublicDoc(fields?: Record<string, any>, requirePublished = false): boolean {
  if (!fields) return false;
  if (
    fields.isBlocked?.booleanValue === true ||
    fields.isBanned?.booleanValue === true ||
    fields.isDeleted?.booleanValue === true ||
    fields.isPublic?.booleanValue === false
  ) {
    return false;
  }
  const status = (fields.status?.stringValue || '').toLowerCase();
  if (requirePublished) {
    return status === 'published';
  }
  if (
    status &&
    ['pending', 'rejected', 'draft', 'banned', 'suspended', 'blocked', 'deleted', 'archived', 'hidden'].includes(status)
  ) {
    return false;
  }
  return true;
}

function formatDate(doc: FirestoreDoc): string {
  const candidates = [
    doc.fields?.updatedAt?.timestampValue,
    doc.fields?.publishedAt?.timestampValue,
    doc.fields?.createdAt?.timestampValue,
    doc.updateTime,
    doc.createTime,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.length >= 10) {
      const datePart = val.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
        return datePart;
      }
    }
  }
  return FALLBACK_LASTMOD;
}

async function fetchCollection(collectionName: string, pageSize = 100): Promise<FirestoreDoc[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}?pageSize=${pageSize}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const json = await response.json();
    return Array.isArray(json?.documents) ? json.documents : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(_req: any, res: any) {
  const urls = new Map<string, { loc: string; lastmod: string; changefreq: string; priority: string }>();

  const addUrl = (path: string, lastmod: string, changefreq: string, priority: string) => {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    const loc = `${BASE_URL}${normalized}`;
    if (!urls.has(loc)) {
      urls.set(loc, { loc, lastmod, changefreq, priority });
    }
  };

  // 1. Static core & hub routes
  for (const entry of STATIC_ROUTES) {
    addUrl(entry.path, FALLBACK_LASTMOD, entry.changefreq, entry.priority);
  }

  // Fallback important places & unions (always indexed even if Firestore query fails)
  for (const pid of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) {
    addUrl(`/important-places/${pid}`, FALLBACK_LASTMOD, 'monthly', '0.7');
  }
  for (const uid of ['1', '2', '3', '4', '5', '6', '7']) {
    addUrl(`/unions/${uid}`, FALLBACK_LASTMOD, 'monthly', '0.7');
  }

  // 2. Parallel Firestore fetches for dynamic content
  const [
    newsDocs,
    albumDocs,
    placeDocs,
    unionDocs,
    tournamentDocs,
    matchDocs,
    posterDocs,
    ...serviceDocLists
  ] = await Promise.all([
    fetchCollection('news', 200),
    fetchCollection('photo_albums', 100),
    fetchCollection('important_places', 100),
    fetchCollection('union_profiles', 50),
    fetchCollection('footballTournaments', 60),
    fetchCollection('footballMatches', 80),
    fetchCollection('footballPosters', 60),
    ...SERVICE_DETAIL_COLLECTIONS.map((cfg) => fetchCollection(cfg.collection, 80)),
  ]);

  // News articles
  for (const doc of newsDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields, true)) continue;
    addUrl(`/news/${encodeURIComponent(id)}`, formatDate(doc), 'weekly', '0.8');
  }

  // Photo albums
  for (const doc of albumDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    const status = (doc.fields?.status?.stringValue || '').toLowerCase();
    if (status && status !== 'approved' && status !== 'published') continue;
    addUrl(`/photo-gallery/${encodeURIComponent(id)}`, formatDate(doc), 'monthly', '0.7');
  }

  // Important places
  for (const doc of placeDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    addUrl(`/important-places/${encodeURIComponent(id)}`, formatDate(doc), 'monthly', '0.7');
  }

  // Unions
  for (const doc of unionDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    addUrl(`/unions/${encodeURIComponent(id)}`, formatDate(doc), 'monthly', '0.7');
  }

  // Football hub items
  for (const doc of tournamentDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    addUrl(`/football/tournaments/${encodeURIComponent(id)}`, formatDate(doc), 'weekly', '0.7');
  }
  for (const doc of matchDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    addUrl(`/football/matches/${encodeURIComponent(id)}`, formatDate(doc), 'daily', '0.6');
  }
  for (const doc of posterDocs) {
    const id = extractDocId(doc.name);
    if (!id || !isPublicDoc(doc.fields)) continue;
    addUrl(`/football/posters/${encodeURIComponent(id)}`, formatDate(doc), 'weekly', '0.6');
  }

  // Core service detail listings
  SERVICE_DETAIL_COLLECTIONS.forEach((cfg, idx) => {
    const docs = serviceDocLists[idx] || [];
    for (const doc of docs) {
      const id = extractDocId(doc.name);
      if (!id || !isPublicDoc(doc.fields)) continue;
      addUrl(
        `/service/${encodeURIComponent(cfg.serviceKey)}/${encodeURIComponent(id)}`,
        formatDate(doc),
        'monthly',
        cfg.priority
      );
    }
  });

  const entriesXml = Array.from(urls.values())
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${escapeXml(u.changefreq)}</changefreq>
    <priority>${escapeXml(u.priority)}</priority>
  </url>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entriesXml}
</urlset>
`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=900, s-maxage=1800, stale-while-revalidate=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 200;
  return res.end(xml);
}
