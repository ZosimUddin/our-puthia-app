#!/usr/bin/env node
/**
 * scripts/generate-sitemap.mjs
 *
 * Comprehensive Dynamic Sitemap Generator for "আমাদের পুঠিয়া"
 * Merges canonical static URLs (public/sitemap.xml), registered service directory URLs
 * from servicesConfig.ts + additionalServicesConfig.ts, and paginated live documents
 * from Firestore REST API (news, photo albums, service items, football hub, citizen profiles).
 *
 * Resilient Error Policy:
 * - Individual collection 403/404 or network timeouts: Warn and skip collection; never abort build.
 * - XML validation / code failures: Throw fatal error, clean tmp file, abort build (exit code 1).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DUPLICATE_SERVICE_KEYS, DUPLICATE_REDIRECTS } from './seo-routes.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_SITEMAP_PATH = path.join(ROOT_DIR, 'public', 'sitemap.xml');
const SERVICES_CONFIG_PATH = path.join(ROOT_DIR, 'src', 'config', 'servicesConfig.ts');
const ADDITIONAL_SERVICES_CONFIG_PATH = path.join(ROOT_DIR, 'src', 'config', 'additionalServicesConfig.ts');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_SITEMAP_PATH = path.join(DIST_DIR, 'sitemap.xml');
const TEMP_SITEMAP_PATH = path.join(DIST_DIR, 'sitemap.xml.tmp');

const SITE_ORIGIN = 'https://ourputhia.com';
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_SITEMAP_URLS = 50000;
const PAGE_SIZE = 300;
const MAX_PAGES_PER_COLLECTION = 50;

// Service collection -> canonical serviceKey & hub path mapping for publicly readable directory collections
const DIRECTORY_COLLECTION_TO_KEY = [
  { collection: 'doctors', serviceKey: 'doctor', hubPath: '/doctors' },
  { collection: 'hospitals', serviceKey: 'hospital', hubPath: '/hospitals' },
  { collection: 'diagnostic_centers', serviceKey: 'diagnostic', hubPath: '/diagnostic' },
  { collection: 'educational_institutions', serviceKey: 'education', hubPath: '/education' },
  { collection: 'banks', serviceKey: 'bank', hubPath: '/banks' },
  { collection: 'ngos', serviceKey: 'ngo', hubPath: '/ngo' },
  { collection: 'emergency_services', serviceKey: 'emergency', hubPath: '' },
  { collection: 'tourism', serviceKey: 'tourist', hubPath: '/tourism' },
  { collection: 'jobs', serviceKey: 'job', hubPath: '/jobs' },
  { collection: 'businesses', serviceKey: 'business', hubPath: '/business' },
  { collection: 'volunteers', serviceKey: 'volunteer', hubPath: '' },
  { collection: 'videos', serviceKey: 'video', hubPath: '/video-gallery' },
  { collection: 'vehicle_rentals', serviceKey: 'car-rental', hubPath: '/vehicle-rental' },
];

const IMPORTANT_PLACE_IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p11'];
const UNION_DETAIL_IDS = ['1'];

/**
 * Escapes characters for XML safety
 */
function escapeXml(unsafe) {
  if (unsafe == null) return '';
  return String(unsafe).replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

/**
 * Loads project ID from configuration
 */
function getProjectId() {
  try {
    const configPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (config.projectId) return config.projectId;
    }
  } catch (err) {
    console.warn('[generate-sitemap] Warning reading firebase-applet-config.json, falling back to default:', err.message);
  }
  return 'our-puthia-45c6e';
}

/**
 * Reads static sitemap blocks from public/sitemap.xml and returns { blocks, locs }
 */
function extractStaticUrlBlocks() {
  const sourcePath = fs.existsSync(PUBLIC_SITEMAP_PATH) ? PUBLIC_SITEMAP_PATH : DIST_SITEMAP_PATH;
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Static sitemap source not found at ${sourcePath}`);
  }

  const rawXml = fs.readFileSync(sourcePath, 'utf-8');
  const urlBlocks = [];
  const locs = new Set();
  const regex = /(<!--[\s\S]*?-->\s*)?<url>([\s\S]*?)<\/url>/g;
  let match;
  while ((match = regex.exec(rawXml)) !== null) {
    const block = match[0].trim();
    const locMatch = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/);
    const loc = locMatch?.[1]?.trim();
    if (loc && !locs.has(loc)) {
      locs.add(loc);
      urlBlocks.push(block);
    }
  }

  if (urlBlocks.length === 0) {
    throw new Error(`No <url> blocks found in static sitemap (${sourcePath})`);
  }

  return { urlBlocks, locs };
}

/**
 * Extracts all registered service keys & collections from servicesConfig.ts + additionalServicesConfig.ts
 */
function extractRegisteredServices() {
  const services = [];
  const seenKeys = new Set();

  for (const filePath of [SERVICES_CONFIG_PATH, ADDITIONAL_SERVICES_CONFIG_PATH]) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf-8');
    const regex = /id:\s*['"]([a-zA-Z0-9_-]+)['"],\s*title:\s*['"][^'"]+['"],[\s\S]*?collectionName:\s*['"]([a-zA-Z0-9_-]+)['"]/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
      const id = match[1];
      const collectionName = match[2];
      if (!seenKeys.has(id)) {
        seenKeys.add(id);
        services.push({ id, collectionName });
      }
    }
  }

  return services;
}

/**
 * Paginated Firestore REST fetcher (GET documents?pageSize=300&pageToken=...)
 * Uses mask.fieldPaths to keep responses lightweight and handles 403/404 gracefully.
 */
async function fetchCollectionPaginated(projectId, collectionName, maskFields = []) {
  const docs = [];
  let pageToken = '';
  let pageCount = 0;

  while (pageCount < MAX_PAGES_PER_COLLECTION) {
    pageCount++;
    const params = new URLSearchParams();
    params.set('pageSize', String(PAGE_SIZE));
    if (pageToken) {
      params.set('pageToken', pageToken);
    }
    for (const field of maskFields) {
      params.append('mask.fieldPaths', field);
    }

    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collectionName)}?${params.toString()}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 403 || response.status === 404) {
      console.warn(`[generate-sitemap] Collection "${collectionName}" returned HTTP ${response.status} — skipping.`);
      return docs;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText} fetching collection "${collectionName}"`);
    }

    const data = await response.json();
    if (Array.isArray(data.documents)) {
      docs.push(...data.documents);
    }

    if (!data.nextPageToken) {
      break;
    }
    pageToken = data.nextPageToken;
  }

  return docs;
}

/**
 * Extracts a real YYYY-MM-DD lastmod date from a Firestore REST document.
 * Checks updatedAt, publishedAt, createdAt (timestampValue or stringValue), then updateTime/createTime.
 * Returns '' if no valid real date is available (never fakes a date).
 */
function extractLastMod(doc) {
  const fields = doc?.fields || {};
  const candidates = [
    fields.updatedAt?.timestampValue,
    fields.updatedAt?.stringValue,
    fields.publishedAt?.timestampValue,
    fields.publishedAt?.stringValue,
    fields.createdAt?.timestampValue,
    fields.createdAt?.stringValue,
    doc?.updateTime,
    doc?.createTime,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.length >= 10) {
      const datePart = val.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && !Number.isNaN(Date.parse(datePart))) {
        return datePart;
      }
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) {
        return new Date(parsed).toISOString().slice(0, 10);
      }
    }
  }
  return '';
}

function maxDate(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return b > a ? b : a;
}

/**
 * Helper to create a clean <url> XML entry (omits <lastmod> if unknown)
 */
function buildUrlBlock(locUrl, changefreq = 'weekly', priority = '0.7', lastmod = '') {
  const lastmodLine = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : '';
  return `  <url>
    <loc>${escapeXml(locUrl)}</loc>${lastmodLine}
    <changefreq>${escapeXml(changefreq)}</changefreq>
    <priority>${escapeXml(priority)}</priority>
  </url>`;
}

/**
 * Checks if a Firestore document is public/visible (not draft, pending, rejected, deleted, or blocked)
 */
function isPublicDocument(fields = {}) {
  if (fields.isBlocked?.booleanValue === true || fields.isBanned?.booleanValue === true || fields.isDeleted?.booleanValue === true) {
    return false;
  }
  const status = (fields.status?.stringValue || '').toLowerCase();
  if (status && ['pending', 'rejected', 'draft', 'banned', 'suspended', 'blocked', 'deleted', 'archived', 'hidden'].includes(status)) {
    return false;
  }
  return true;
}

/**
 * Validates XML structure and ensures compliance with Sitemap 0.9 protocol
 */
async function validateSitemapXml(xmlString) {
  if (typeof xmlString !== 'string' || !xmlString.trim()) {
    throw new Error('Sitemap XML is empty');
  }

  if (!xmlString.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    throw new Error('Missing or invalid XML declaration');
  }

  if (!xmlString.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">') || !xmlString.trim().endsWith('</urlset>')) {
    throw new Error('Invalid <urlset> root element or missing namespace');
  }

  try {
    const { DOMParser } = await import('@xmldom/xmldom');
    const parserErrors = [];
    const parser = new DOMParser({
      onError: (level, msg) => {
        if (level === 'error' || level === 'fatalError') {
          parserErrors.push(`[${level}] ${msg}`);
        }
      },
    });

    const doc = parser.parseFromString(xmlString, 'text/xml');
    if (parserErrors.length > 0) {
      throw new Error(`XML Parser errors: ${parserErrors.join('; ')}`);
    }

    const root = doc.documentElement;
    if (!root || root.nodeName !== 'urlset') {
      throw new Error(`Expected root element <urlset>, got <${root ? root.nodeName : 'null'}>`);
    }

    const urls = doc.getElementsByTagName('url');
    if (!urls || urls.length === 0) {
      throw new Error('DOM validation failed: 0 <url> tags found');
    }
    if (urls.length > MAX_SITEMAP_URLS) {
      throw new Error(`Sitemap exceeds maximum 50,000 URLs limit: got ${urls.length}`);
    }

    for (let i = 0; i < urls.length; i++) {
      const u = urls[i];
      const locs = u.getElementsByTagName('loc');
      if (!locs || locs.length !== 1 || !locs[0].textContent?.trim()) {
        throw new Error(`Invalid <url> entry at position ${i}: missing or multiple <loc> tag`);
      }
      const loc = locs[0].textContent.trim();
      if (!loc.startsWith(SITE_ORIGIN)) {
        throw new Error(`Invalid <loc> domain at position ${i}: ${loc}`);
      }
    }
  } catch (domErr) {
    if (
      domErr.message &&
      (domErr.message.includes('XML Parser') ||
        domErr.message.includes('Invalid <url>') ||
        domErr.message.includes('Invalid <loc>') ||
        domErr.message.includes('Expected root') ||
        domErr.message.includes('maximum 50,000'))
    ) {
      throw domErr;
    }

    const openUrl = (xmlString.match(/<url>/g) || []).length;
    const closeUrl = (xmlString.match(/<\/url>/g) || []).length;
    if (openUrl === 0 || openUrl !== closeUrl) {
      throw new Error(`Tag count mismatch: ${openUrl} <url> open vs ${closeUrl} </url> close`);
    }

    const openLoc = (xmlString.match(/<loc>/g) || []).length;
    const closeLoc = (xmlString.match(/<\/loc>/g) || []).length;
    if (openLoc !== closeLoc || openLoc !== openUrl) {
      throw new Error(`Tag count mismatch: ${openLoc} <loc> vs ${openUrl} <url>`);
    }
  }
}

/**
 * Main execution
 */
async function main() {
  console.log('[generate-sitemap] Starting comprehensive dynamic sitemap generation...');

  if (!fs.existsSync(DIST_DIR)) {
    fs.mkdirSync(DIST_DIR, { recursive: true });
  }

  // 1. Read existing static URL blocks
  let staticBlocks = [];
  let seenLocs;
  try {
    const parsed = extractStaticUrlBlocks();
    staticBlocks = parsed.urlBlocks;
    seenLocs = parsed.locs;
    console.log(`[generate-sitemap] Loaded ${staticBlocks.length} static URL blocks from public/sitemap.xml.`);
  } catch (err) {
    console.error('[generate-sitemap] Programming/Config error reading static sitemap:', err.message);
    process.exit(1);
  }

  const dynamicEntries = [];
  const hubLastMod = new Map();
  const recordHubDate = (hubPath, dateStr) => {
    if (!hubPath || !dateStr) return;
    const locUrl = hubPath.startsWith('http') ? hubPath : `${SITE_ORIGIN}${hubPath}`;
    hubLastMod.set(locUrl, maxDate(hubLastMod.get(locUrl), dateStr));
  };

  const addEntry = (locUrl, changefreq = 'weekly', priority = '0.7', lastmod = '') => {
    if (!locUrl || seenLocs.has(locUrl)) return false;
    if (staticBlocks.length + dynamicEntries.length >= MAX_SITEMAP_URLS) return false;
    seenLocs.add(locUrl);
    dynamicEntries.push({ locUrl, changefreq, priority, lastmod });
    return true;
  };

  // 2. Add only non-duplicate Service Directory routes (/service/:key) from TS config files
  const registeredServices = extractRegisteredServices();
  const validServiceKeys = new Set(registeredServices.map((s) => s.id));
  let serviceRouteCount = 0;
  for (const svc of registeredServices) {
    if (DUPLICATE_SERVICE_KEYS.has(svc.id)) continue;
    const candidatePath = `/service/${svc.id}`;
    if (DUPLICATE_REDIRECTS[candidatePath]) continue;
    if (addEntry(`${SITE_ORIGIN}/service/${encodeURIComponent(svc.id)}`, 'weekly', '0.8')) {
      serviceRouteCount++;
    }
  }
  console.log(`[generate-sitemap] Added ${serviceRouteCount} unique non-duplicate /service/:key directory URL(s).`);

  // 3. Add curated landmark & union detail routes
  for (const placeId of IMPORTANT_PLACE_IDS) {
    addEntry(`${SITE_ORIGIN}/important-places/${encodeURIComponent(placeId)}`, 'monthly', '0.7');
  }
  for (const unionId of UNION_DETAIL_IDS) {
    addEntry(`${SITE_ORIGIN}/unions/${encodeURIComponent(unionId)}`, 'monthly', '0.7');
  }

  // 4. Fetch paginated collections from Firestore REST API (non-fatal per collection)
  const projectId = getProjectId();
  console.log(`[generate-sitemap] Querying Firestore REST API for project "${projectId}"...`);

  const stats = {
    news: 0,
    albums: 0,
    serviceItems: 0,
    football: 0,
    profiles: 0,
    subPages: 0,
  };

  // 4a. News articles (status === 'published')
  try {
    const newsDocs = await fetchCollectionPaginated(projectId, 'news', ['status', 'updatedAt', 'publishedAt', 'createdAt']);
    for (const doc of newsDocs) {
      const docId = (doc.name || '').split('/').pop() || '';
      if (!docId || !ID_REGEX.test(docId)) continue;
      const status = doc.fields?.status?.stringValue;
      if (status !== 'published') continue;
      const lastmod = extractLastMod(doc);
      if (addEntry(`${SITE_ORIGIN}/news/${encodeURIComponent(docId)}`, 'weekly', '0.7', lastmod)) {
        stats.news++;
      }
      recordHubDate('/news', lastmod);
      recordHubDate('/', lastmod);
    }
  } catch (err) {
    console.warn(`[generate-sitemap] Warning fetching news: ${err.message}`);
  }

  // 4b. Photo Albums
  try {
    const albumDocs = await fetchCollectionPaginated(projectId, 'photo_albums', ['status', 'updatedAt', 'publishedAt', 'createdAt']);
    for (const doc of albumDocs) {
      const docId = (doc.name || '').split('/').pop() || '';
      if (!docId || !ID_REGEX.test(docId)) continue;
      const status = (doc.fields?.status?.stringValue || '').toLowerCase();
      if (status && status !== 'approved' && status !== 'published') continue;
      const lastmod = extractLastMod(doc);
      if (addEntry(`${SITE_ORIGIN}/photo-gallery/${encodeURIComponent(docId)}`, 'monthly', '0.7', lastmod)) {
        stats.albums++;
      }
      recordHubDate('/photo-gallery', lastmod);
      recordHubDate('/media-gallery', lastmod);
      recordHubDate('/', lastmod);
    }
  } catch (err) {
    console.warn(`[generate-sitemap] Warning fetching photo_albums: ${err.message}`);
  }

  // 4c. Public Service Directory Items (/service/:serviceKey/:id)
  for (const { collection, serviceKey, hubPath } of DIRECTORY_COLLECTION_TO_KEY) {
    try {
      const docs = await fetchCollectionPaginated(projectId, collection, ['status', 'isBlocked', 'isBanned', 'isDeleted', 'updatedAt', 'publishedAt', 'createdAt']);
      for (const doc of docs) {
        const docId = (doc.name || '').split('/').pop() || '';
        if (!docId || !ID_REGEX.test(docId)) continue;
        if (!isPublicDocument(doc.fields)) continue;
        const lastmod = extractLastMod(doc);
        if (addEntry(`${SITE_ORIGIN}/service/${encodeURIComponent(serviceKey)}/${encodeURIComponent(docId)}`, 'weekly', '0.6', lastmod)) {
          stats.serviceItems++;
        }
        if (hubPath) {
          recordHubDate(hubPath, lastmod);
          if (hubPath === '/video-gallery') recordHubDate('/media-gallery', lastmod);
        }
        recordHubDate(`/service/${encodeURIComponent(serviceKey)}`, lastmod);
        recordHubDate('/services', lastmod);
        recordHubDate('/', lastmod);
      }
    } catch (err) {
      console.warn(`[generate-sitemap] Warning fetching directory "${collection}": ${err.message}`);
    }
  }

  // 4d. Generic upazila_services collection (resolve serviceKey dynamically)
  try {
    const upazilaDocs = await fetchCollectionPaginated(projectId, 'upazila_services', ['status', 'serviceKey', 'category', 'isBlocked', 'updatedAt', 'publishedAt', 'createdAt']);
    for (const doc of upazilaDocs) {
      const docId = (doc.name || '').split('/').pop() || '';
      if (!docId || !ID_REGEX.test(docId)) continue;
      if (!isPublicDocument(doc.fields)) continue;
      const rawKey = doc.fields?.serviceKey?.stringValue || doc.fields?.category?.stringValue || '';
      if (!rawKey || !validServiceKeys.has(rawKey)) continue;
      const lastmod = extractLastMod(doc);
      if (addEntry(`${SITE_ORIGIN}/service/${encodeURIComponent(rawKey)}/${encodeURIComponent(docId)}`, 'weekly', '0.6', lastmod)) {
        stats.serviceItems++;
      }
      recordHubDate(`/service/${encodeURIComponent(rawKey)}`, lastmod);
      recordHubDate('/services', lastmod);
      recordHubDate('/', lastmod);
    }
  } catch (err) {
    console.warn(`[generate-sitemap] Warning fetching upazila_services: ${err.message}`);
  }

  // 4e. Football Hub dynamic pages (tournaments, matches, posters)
  for (const { collection, prefix, changefreq } of [
    { collection: 'footballTournaments', prefix: '/football/tournaments', changefreq: 'weekly' },
    { collection: 'footballMatches', prefix: '/football/matches', changefreq: 'daily' },
    { collection: 'footballPosters', prefix: '/football/posters', changefreq: 'weekly' },
  ]) {
    try {
      const docs = await fetchCollectionPaginated(projectId, collection, ['status', 'isPublic', 'updatedAt', 'publishedAt', 'createdAt']);
      for (const doc of docs) {
        const docId = (doc.name || '').split('/').pop() || '';
        if (!docId || !ID_REGEX.test(docId)) continue;
        if (!isPublicDocument(doc.fields)) continue;
        if (doc.fields?.isPublic?.booleanValue === false) continue;
        const lastmod = extractLastMod(doc);
        if (addEntry(`${SITE_ORIGIN}${prefix}/${encodeURIComponent(docId)}`, changefreq, '0.6', lastmod)) {
          stats.football++;
        }
        recordHubDate(prefix, lastmod);
        recordHubDate('/football', lastmod);
        recordHubDate('/', lastmod);
      }
    } catch (err) {
      console.warn(`[generate-sitemap] Warning fetching ${collection}: ${err.message}`);
    }
  }

  // 4f. Sub-menu custom pages (/p/:slug)
  try {
    const subPages = await fetchCollectionPaginated(projectId, 'sub_menu_pages', ['slug', 'status', 'isPublished', 'updatedAt', 'publishedAt', 'createdAt']);
    for (const doc of subPages) {
      const docId = (doc.name || '').split('/').pop() || '';
      if (!isPublicDocument(doc.fields)) continue;
      if (doc.fields?.isPublished?.booleanValue === false) continue;
      const slug = (doc.fields?.slug?.stringValue || docId).trim();
      if (!slug || !ID_REGEX.test(slug)) continue;
      const lastmod = extractLastMod(doc);
      if (addEntry(`${SITE_ORIGIN}/p/${encodeURIComponent(slug)}`, 'monthly', '0.6', lastmod)) {
        stats.subPages++;
      }
      recordHubDate('/', lastmod);
    }
  } catch (err) {
    console.warn(`[generate-sitemap] Warning fetching sub_menu_pages: ${err.message}`);
  }

  // Citizen profile URLs (/profile/:id) are intentionally excluded from sitemap.xml
  // (privacy + thin content; served with <meta name="robots" content="noindex, follow">).

  console.log(
    `[generate-sitemap] Dynamic Firestore URLs -> news: ${stats.news}, albums: ${stats.albums}, serviceItems: ${stats.serviceItems}, football: ${stats.football}, subPages: ${stats.subPages}, profiles: 0 (excluded)`
  );

  // 5. Assemble XML (inject real hub lastmod dates where available; omit unknown dates)
  const formattedStatic = staticBlocks
    .map((block) => {
      const locMatch = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/);
      const loc = locMatch?.[1]?.trim();
      const realLastMod = loc ? hubLastMod.get(loc) || '' : '';
      let updatedBlock = block;
      if (realLastMod && !/<lastmod>/.test(updatedBlock)) {
        updatedBlock = updatedBlock.replace(
          /<loc>\s*([^<\s]+)\s*<\/loc>/,
          `<loc>$1</loc><lastmod>${escapeXml(realLastMod)}</lastmod>`
        );
      }
      // Normalize single-line <url><loc>...</loc>...</url> into clean multi-line XML
      updatedBlock = updatedBlock
        .replace(/></g, '>\n<');
      return updatedBlock
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return '';
          if (trimmed.startsWith('<!--') || trimmed.startsWith('<url') || trimmed.startsWith('</url')) {
            return '  ' + trimmed;
          }
          return '    ' + trimmed;
        })
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const formattedDynamic = dynamicEntries
    .map((entry) => buildUrlBlock(entry.locUrl, entry.changefreq, entry.priority, entry.lastmod || hubLastMod.get(entry.locUrl) || ''))
    .join('\n');

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${formattedStatic}
${formattedDynamic ? '\n' + formattedDynamic : ''}
</urlset>
`;

  // 6. Validate XML
  try {
    await validateSitemapXml(sitemapXml);
    console.log('[generate-sitemap] XML validation passed successfully.');
  } catch (validationErr) {
    console.error('[generate-sitemap] FATAL: Generated XML validation failed:', validationErr.message);
    if (fs.existsSync(TEMP_SITEMAP_PATH)) {
      try { fs.unlinkSync(TEMP_SITEMAP_PATH); } catch (_) {}
    }
    process.exit(1);
  }

  // 7. Atomic file write
  try {
    fs.writeFileSync(TEMP_SITEMAP_PATH, sitemapXml, 'utf-8');
    fs.renameSync(TEMP_SITEMAP_PATH, DIST_SITEMAP_PATH);
    const totalUrls = staticBlocks.length + dynamicEntries.length;
    console.log(`[generate-sitemap] Successfully generated dynamic sitemap at dist/sitemap.xml!`);
    console.log(`[generate-sitemap] Summary: ${staticBlocks.length} static URLs + ${dynamicEntries.length} dynamic URLs = ${totalUrls} total URLs.`);
  } catch (writeErr) {
    console.error('[generate-sitemap] FATAL: File system write error:', writeErr.message);
    if (fs.existsSync(TEMP_SITEMAP_PATH)) {
      try { fs.unlinkSync(TEMP_SITEMAP_PATH); } catch (_) {}
    }
    process.exit(1);
  }
}

main().catch((fatalErr) => {
  console.error('[generate-sitemap] Unhandled fatal error:', fatalErr);
  if (fs.existsSync(TEMP_SITEMAP_PATH)) {
    try { fs.unlinkSync(TEMP_SITEMAP_PATH); } catch (_) {}
  }
  process.exit(1);
});
