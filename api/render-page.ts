/**
 * Vercel Serverless Function & Express Handler: Full HTML SEO & App-Shell Renderer
 * Endpoint: /api/render-page?type=<type>&id=<id>&serviceKey=<key>&slug=<slug>&path=<path>
 *
 * Handles ALL dynamic routes so shared/refreshed URLs return HTTP 200 with the real
 * Vite app shell and route-appropriate Bengali metadata, while truly unknown routes
 * and non-existent dynamic IDs return real HTTP 404.
 *
 * Supported types:
 *  - news                (/news/:id)                  -> index, follow + Article/NewsArticle JSON-LD
 *  - service-hub         (/service/:serviceKey)       -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - service             (/service/:serviceKey/:id)   -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - profile             (/profile/:id, /citizen/:id) -> noindex, follow (privacy + thin content)
 *  - football-tournament (/football/tournaments/:id)  -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - football-match      (/football/matches/:id)      -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - football-poster     (/football/posters/:id)      -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - album               (/photo-gallery/:id)         -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - place               (/important-places/:id)      -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - union               (/unions/:id)                -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - custom-page         (/p/:slug)                   -> index, follow + BreadcrumbList/WebPage JSON-LD
 *  - spa                 (known app/auth/admin routes)-> HTTP 200 app shell, noindex, nofollow
 *  - 404                 (explicit not found)         -> HTTP 404, noindex, nofollow
 */

import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const SITE_NAME = 'আমাদের পুঠিয়া';
const DEFAULT_OG_IMAGE = 'https://ourputhia.com/puthia_og_banner.jpg';

const ALLOWED_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'res.cloudinary.com',
  'ourputhia.com',
  'www.ourputhia.com',
  'our-puthia-app.vercel.app',
  'images.unsplash.com',
  'upload.wikimedia.org',
  'lh3.googleusercontent.com',
]);

// Complete Service Key -> Firestore Collection(s) & Bengali Label Registry
const SERVICE_META_MAP: Record<string, { collections: string[]; label: string; description?: string }> = {
  doctor: { collections: ['doctors'], label: 'ডাক্তার' },
  hospital: { collections: ['hospitals'], label: 'হাসপাতাল ও ক্লিনিক' },
  diagnostic: { collections: ['diagnostic_centers', 'diagnostics'], label: 'ডায়াগনস্টিক সেন্টার' },
  'car-rental': { collections: ['vehicle_rentals'], label: 'গাড়ি ভাড়া ও রাইড' },
  emergency: { collections: ['emergency_services'], label: 'জরুরি সেবা ও হটলাইন' },
  'fire-service': { collections: ['fire_services'], label: 'ফায়ার সার্ভিস' },
  police: { collections: ['police_services'], label: 'থানা ও পুলিশ সেবা' },
  lawyer: { collections: ['lawyers'], label: 'আইনজীবী ও আইনি সহায়তা' },
  'bus-stand': { collections: ['bus_stands'], label: 'বাস স্ট্যান্ড ও কাউন্টার' },
  'local-transport': { collections: ['local_transports'], label: 'পরিবহন ও যাতায়াত' },
  train: { collections: ['train_schedules'], label: 'ট্রেনের সময়সূচি' },
  entrepreneur: { collections: ['entrepreneurs'], label: 'উদ্যোক্তা ডিরেক্টরি' },
  business: { collections: ['businesses'], label: 'ব্যবসা ও প্রতিষ্ঠান' },
  'house-rent': { collections: ['house_rents'], label: 'বাসা ও ফ্ল্যাট ভাড়া' },
  restaurant: { collections: ['restaurants'], label: 'রেস্টুরেন্ট ও খাবার' },
  mistri: { collections: ['mistris'], label: 'মিস্ত্রি ও টেকনিশিয়ান' },
  tourist: { collections: ['tourism'], label: 'পর্যটন ও দর্শনীয় স্থান' },
  bank: { collections: ['banks'], label: 'ব্যাংক ও এটিএম' },
  pharmacy: { collections: ['pharmacies'], label: 'ফার্মেসি ও ওষুধ' },
  ambulance: { collections: ['ambulances'], label: 'অ্যাম্বুলেন্স সেবা' },
  sports: {
    collections: ['sports_events'],
    label: 'পুঠিয়ার খেলাধুলা',
    description: 'রাজশাহীর পুঠিয়া উপজেলার স্টেডিয়াম, টুর্নামেন্ট, লাইভ স্কোর, স্থানীয় ক্লাব এবং ক্রীড়া ইভেন্টের নির্ভরযোগ্য তথ্য।',
  },
  mosque: { collections: ['mosques'], label: 'মসজিদ ও নামাজের সময়' },
  journalist: { collections: ['journalists'], label: 'সাংবাদিক ও মিডিয়া' },
  'content-creator': { collections: ['content_creators'], label: 'কনটেন্ট ক্রিয়েটর' },
  parlor: { collections: ['parlors'], label: 'পার্লার ও বিউটি সেলুন' },
  courier: { collections: ['courier_services'], label: 'কুরিয়ার সার্ভিস' },
  video: { collections: ['videos'], label: 'ভিডিও গ্যালারি' },
  education: { collections: ['educational_institutions'], label: 'শিক্ষা প্রতিষ্ঠান' },
  education_hub: {
    collections: ['education_posts'],
    label: 'টিউশন ও শিক্ষা হাব',
    description: 'রাজশাহীর পুঠিয়া উপজেলার হোম টিউটর, প্রাইভেট ব্যাচ ও শিক্ষা সংক্রান্ত সকল বিজ্ঞাপন ও গুরুত্বপূর্ণ তথ্য।',
  },
  job: { collections: ['jobs'], label: 'চাকরি ও নিয়োগ বিজ্ঞপ্তি' },
  ngo: { collections: ['ngos'], label: 'এনজিও ও সামাজিক সংস্থা' },
  'blood-donor': { collections: ['blood_donors'], label: 'রক্তদাতা ও ব্লাড ব্যাংক' },
  volunteer: { collections: ['volunteers'], label: 'স্বেচ্ছাসেবক ও সমাজসেবা' },
  nursery: { collections: ['nurseries'], label: 'নার্সারি ও চারাগাছ' },
  hotel: { collections: ['hotels'], label: 'হোটেল ও আবাসন' },
  'community-clinic': { collections: ['community_clinics'], label: 'কমিউনিটি ক্লিনিক' },
  vaccination: { collections: ['vaccination_centers'], label: 'টিকাদান কেন্দ্র' },
  insurance: { collections: ['insurances'], label: 'বীমা প্রতিষ্ঠান ও এজেন্ট' },
  officers: { collections: ['officers'], label: 'উপজেলা কর্মকর্তা' },
  officer: { collections: ['officers'], label: 'উপজেলা কর্মকর্তা' },
  marketplace: { collections: ['marketplace_items'], label: 'মার্কেটপ্লেস' },
  eidgah: { collections: ['eidgahs'], label: 'ঈদগাহ ময়দান' },
  orphanage: { collections: ['orphanages'], label: 'এতিমখানা ও লিল্লাহ বোর্ডিং' },
  zakat: { collections: ['zakat_funds'], label: 'যাকাত ও ফিতরা ফান্ড' },
  graveyard: { collections: ['graveyards'], label: 'কবরস্থান ও শ্মশানঘাট' },
  temple: { collections: ['temples'], label: 'ঐতিহাসিক মন্দির' },
  'cng-auto': { collections: ['cng_autos'], label: 'সিএনজি ও অটো স্ট্যান্ড' },
  'bike-share': { collections: ['bike_riders'], label: 'বাইক রাইড ও সার্ভিস' },
  'petrol-pump': { collections: ['petrol_pumps'], label: 'পেট্রোল পাম্প' },
  freelancing: { collections: ['freelancers'], label: 'ফ্রিল্যান্সিং ও আইটি' },
  coaching: { collections: ['coachings'], label: 'কোচিং সেন্টার' },
  library: { collections: ['libraries'], label: 'লাইব্রেরি ও পাঠাগার' },
  'computer-training': { collections: ['computer_trainings'], label: 'কম্পিউটার প্রশিক্ষণ' },
  'digital-center': { collections: ['digital_centers'], label: 'ডিজিটাল সেবা ও ইউডিসি' },
  'rural-electricity': { collections: ['rural_electricity'], label: 'পল্লী বিদ্যুৎ সেবা' },
  'internet-service': { collections: ['internet_services'], label: 'ইন্টারনেট ও টেলিকম' },
  'local-providers': { collections: ['local_providers'], label: 'গৃহস্থালি ও লোকাল সার্ভিস' },
  'news-portal': { collections: ['news_portals'], label: 'সংবাদপত্র ও পোর্টাল' },
  'social-institution': { collections: ['social_institutions'], label: 'সামাজিক ও সাংস্কৃতিক প্রতিষ্ঠান' },
  'cultural-events': { collections: ['cultural_events'], label: 'সাংস্কৃতিক অনুষ্ঠান' },
  mela: { collections: ['melas'], label: 'মেলা ও উৎসব' },
  'govt-office': { collections: ['govt_offices'], label: 'সরকারি অফিস ও দপ্তর' },
  union: { collections: ['unions'], label: 'ইউনিয়ন পরিষদ ও সেবা' },
  'important-place': { collections: ['important_places'], label: 'গুরুত্বপূর্ণ স্থান ও স্থাপনা' },
  'land-sale': { collections: ['land_sales'], label: 'জমি ও ফ্ল্যাট ক্রয়-বিক্রয়' },
  training: { collections: ['trainings'], label: 'কর্মমুখী প্রশিক্ষণ' },
  'mobile-banking': {
    collections: ['mobile_banking_agents'],
    label: 'মোবাইল ব্যাংকিং ও এজেন্ট',
    description: 'রাজশাহীর পুঠিয়া ও বানেশ্বরে বিকাশ, নগদ, রকেট, উপায় ও সেলফিন ক্যাশ আউট ও এজেন্ট পয়েন্টের তালিকা।',
  },
  'lost-and-found': { collections: ['lost_found_items'], label: 'হারানো ও প্রাপ্তি' },
  agriculture: { collections: ['agricultures'], label: 'কৃষি তথ্য ও পরামর্শ' },
  'livestock-fisheries': { collections: ['livestock_fisheries'], label: 'প্রাণিসম্পদ ও মৎস্য' },
  news: { collections: ['news'], label: 'পুঠিয়ার সংবাদ' },
  'it-center': { collections: ['it_centers'], label: 'আইটি সেন্টার ও প্রযুক্তি' },
};

const IMPORTANT_PLACES_FALLBACK: Record<string, { name: string; desc: string; address: string; image?: string }> = {
  p1: {
    name: 'পুঠিয়া রাজবাড়ী',
    desc: '১৮৯৫ সালে নির্মিত ঐতিহাসিক পুঠিয়া রাজবাড়ী ও মন্দির চত্বর – রাজশাহীর অন্যতম প্রত্নতাত্ত্বিক নিদর্শন।',
    address: 'পুঠিয়া সদর, পুঠিয়া, রাজশাহী',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e0/Puthia_Rajbari%2C_Rajshahi.jpg/800px-Puthia_Rajbari%2C_Rajshahi.jpg',
  },
  p2: {
    name: 'গোবিন্দ মন্দির',
    desc: 'রামায়ণ ও মহাভারতের টেরাকোটা অলংকরণে সমৃদ্ধ পুঠিয়ার প্রাচীন চারচালা মন্দির।',
    address: 'রাজবাড়ী প্রাঙ্গণ, পুঠিয়া',
  },
  p3: {
    name: 'শিব মন্দির',
    desc: 'শিব সরোবরের পাড়ে অবস্থিত বাংলাদেশের অন্যতম বৃহৎ ঐতিহাসিক পঞ্চরত্ন শিব মন্দির।',
    address: 'শিব সরোবরের পাড়ে, পুঠিয়া',
  },
  p4: {
    name: 'জগন্নাথ মন্দির',
    desc: 'পুঠিয়া রাজবাড়ী চত্বরের প্রাচীন ঐতিহ্যবাহী জগন্নাথ মন্দির।',
    address: 'পুঠিয়া সদর, রাজশাহী',
  },
  p5: {
    name: 'পুঠিয়া উপজেলা পরিষদ',
    desc: 'পুঠিয়া উপজেলার প্রশাসনিক ও সরকারি নাগরিক সেবা প্রদানের মূল কেন্দ্র।',
    address: 'উপজেলা পরিষদ চত্বর, পুঠিয়া',
  },
  p6: {
    name: 'পুঠিয়া থানা',
    desc: 'পুঠিয়া মডেল থানা – ২৪ ঘণ্টা আইন-শৃঙ্খলা ও জরুরি নিরাপত্তা সেবা।',
    address: 'থানা রোড, পুঠিয়া সদর',
  },
  p7: {
    name: 'পুঠিয়া উপজেলা স্বাস্থ্য কমপ্লেক্স',
    desc: 'পুঠিয়া উপজেলার ৫০ শয্যাবিশিষ্ট প্রধান সরকারি হাসপাতাল ও ২৪ ঘণ্টা জরুরি চিকিৎসা কেন্দ্র।',
    address: 'হাসপাতাল রোড, পুঠিয়া',
  },
  p8: {
    name: 'বড় আহ্নিক মন্দির',
    desc: 'পুঠিয়া রাজবাড়ী কমপ্লেক্সের অন্যতম প্রাচীন দোচালা ও চারচালা স্থাপত্যশৈলীর মন্দির।',
    address: 'পুঠিয়া রাজবাড়ী প্রাঙ্গণ, রাজশাহী',
  },
  p9: {
    name: 'ছোট শিব মন্দির',
    desc: 'পুঠিয়া মন্দির কমপ্লেক্সের প্রাচীন ঐতিহাসিক ছোট শিব মন্দির।',
    address: 'পুঠিয়া সদর, রাজশাহী',
  },
  p10: {
    name: 'দোল মন্দির',
    desc: 'চারতলা বিশিষ্ট ঐতিহ্যবাহী দোল মন্দির, পুঠিয়া রাজবাড়ীর অন্যতম প্রধান আকর্ষণ।',
    address: 'পুঠিয়া রাজবাড়ী প্রাঙ্গণ, রাজশাহী',
  },
  p11: {
    name: 'বানেশ্বর আমের হাট',
    desc: 'রাজশাহী জেলার অন্যতম বৃহৎ ঐতিহ্যবাহী আমের আড়ত ও বাণিজ্যিক কেন্দ্র।',
    address: 'বানেশ্বর বাজার, পুঠিয়া, রাজশাহী',
  },
};

const UNION_FALLBACKS: Record<string, { name: string; about: string }> = {
  '1': { name: '১নং পুঠিয়া ইউনিয়ন', about: 'পুঠিয়া উপজেলার সদর ইউনিয়ন – ঐতিহাসিক রাজবাড়ী, মঠ ও মন্দিরসমৃদ্ধ জনপদ।' },
  '2': { name: '২নং জিউপাড়া ইউনিয়ন', about: 'পুঠিয়া উপজেলার জিউপাড়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।' },
  '3': { name: '৩নং ভালুকগাছী ইউনিয়ন', about: 'পুঠিয়া উপজেলার ভালুকগাছী ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।' },
  '4': { name: '৪নং বেলপুকুরিয়া ইউনিয়ন', about: 'পুঠিয়া উপজেলার বেলপুকুরিয়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।' },
  '5': { name: '৫নং বানেশ্বর ইউনিয়ন', about: 'পুঠিয়া উপজেলার বানেশ্বর ইউনিয়ন – ঐতিহ্যবাহী আমের হাট, পরিষদ ও নাগরিক সেবা।' },
  '6': { name: '৬নং শিলমাড়ীয়া ইউনিয়ন', about: 'পুঠিয়া উপজেলার শিলমাড়ীয়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।' },
  '7': { name: 'পুঠিয়া পৌরসভা', about: 'পুঠিয়া পৌরসভা – নাগরিক সেবা, সনদ, ওয়ার্ড পরিচিতি ও জরুরি যোগাযোগ।' },
};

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

function getStr(fields: Record<string, any> | null | undefined, ...keys: string[]): string {
  if (!fields) return '';
  for (const key of keys) {
    const val = fields?.[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function isPublicDoc(fields: Record<string, any> | null | undefined, requirePublished = false): boolean {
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

type FetchResult = { status: number; fields: Record<string, any> | null };

async function fetchFirestoreDocWithStatus(collectionName: string, docId: string): Promise<FetchResult> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { status: response.status, fields: null };
    const data = await response.json();
    return { status: 200, fields: data?.fields || null };
  } catch {
    return { status: 0, fields: null };
  }
}

async function fetchFirestoreDoc(collectionName: string, docId: string): Promise<Record<string, any> | null> {
  const result = await fetchFirestoreDocWithStatus(collectionName, docId);
  return result.fields;
}

async function fetchServiceItemDoc(
  serviceKey: string,
  id: string
): Promise<{ fields: Record<string, any> | null; foundStatus: number }> {
  const meta = SERVICE_META_MAP[serviceKey];
  const candidates = [...(meta?.collections || []), 'upazila_services'];
  let sawAccessOrNetworkError = false;

  for (const col of candidates) {
    const result = await fetchFirestoreDocWithStatus(col, id);
    if (result.fields) {
      return { fields: result.fields, foundStatus: 200 };
    }
    if (result.status === 0 || result.status === 403 || result.status >= 500) {
      sawAccessOrNetworkError = true;
    }
  }

  return { fields: null, foundStatus: sawAccessOrNetworkError ? 503 : 404 };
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

function buildHeadBlock(opts: {
  title: string;
  headline?: string;
  description: string;
  canonicalUrl?: string;
  imageUrl?: string;
  ogType?: string;
  robots?: string;
  publishedTime?: string;
  jsonLdGraph?: Record<string, any>[];
}): string {
  const fullTitle = opts.title;
  const ogTitle = opts.headline || fullTitle;
  const safeTitle = escapeHtmlAttr(fullTitle);
  const safeOgTitle = escapeHtmlAttr(ogTitle);
  const safeDesc = escapeHtmlAttr(opts.description);
  const safeImg = escapeHtmlAttr(opts.imageUrl || DEFAULT_OG_IMAGE);
  const robots = opts.robots || 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';
  const safeUrl = opts.canonicalUrl ? escapeHtmlAttr(opts.canonicalUrl) : '';

  const lines = [
    `<title>${escapeHtmlText(fullTitle)}</title>`,
    `<meta name="title" content="${safeTitle}" />`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
  ];

  if (safeUrl) {
    lines.push(`<link rel="canonical" href="${safeUrl}" />`);
  }

  lines.push(
    `<meta property="og:type" content="${escapeHtmlAttr(opts.ogType || 'website')}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(SITE_NAME)}" />`,
    `<meta property="og:locale" content="bn_BD" />`
  );
  if (safeUrl) {
    lines.push(`<meta property="og:url" content="${safeUrl}" />`);
  }
  lines.push(
    `<meta property="og:title" content="${safeOgTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:image" content="${safeImg}" />`,
    `<meta property="og:image:secure_url" content="${safeImg}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${safeOgTitle}" />`
  );

  if (opts.publishedTime) {
    lines.push(`<meta property="article:published_time" content="${escapeHtmlAttr(opts.publishedTime)}" />`);
  }

  lines.push(
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="@amaderputhia" />`
  );
  if (safeUrl) {
    lines.push(`<meta name="twitter:url" content="${safeUrl}" />`);
  }
  lines.push(
    `<meta name="twitter:title" content="${safeOgTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImg}" />`
  );

  if (opts.jsonLdGraph && opts.jsonLdGraph.length > 0) {
    const jsonLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': opts.jsonLdGraph,
    }).replace(/</g, '\\u003c');
    lines.push(`<script type="application/ld+json">${jsonLd}</script>`);
  }

  return lines.join('\n    ');
}

function buildSemanticPage(opts: {
  h1: string;
  description: string;
  badge?: string;
  breadcrumbs?: Array<{ name: string; href: string }>;
  metaLine?: string;
  bodyText?: string;
  imageUrl?: string;
  backHref?: string;
  backText?: string;
}): string {
  const breadcrumbHtml =
    opts.breadcrumbs && opts.breadcrumbs.length > 0
      ? `<nav aria-label="Breadcrumb" style="font-size:13px;color:#475569;margin-bottom:12px;">${opts.breadcrumbs
          .map((item, idx) =>
            idx === opts.breadcrumbs!.length - 1
              ? `<span>${escapeHtmlText(item.name)}</span>`
              : `<a href="${escapeHtmlAttr(item.href)}" style="color:#047857;text-decoration:none;">${escapeHtmlText(item.name)}</a> &rsaquo; `
          )
          .join('')}</nav>`
      : '';

  const imgHtml = opts.imageUrl
    ? `<img src="${escapeHtmlAttr(opts.imageUrl)}" alt="${escapeHtmlAttr(opts.h1)}" style="width:100%;max-height:420px;object-fit:cover;border-radius:12px;margin-bottom:18px;" />`
    : '';

  return `<div style="min-height:100vh;background:#f8fafc;font-family:'Hind Siliguri',system-ui,-apple-system,sans-serif;color:#0f172a;">
      <header style="position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #f1f5f9;box-shadow:0 1px 3px rgba(15,23,42,0.04);">
        <div style="max-width:1280px;margin:0 auto;padding:0 16px;height:60px;display:flex;align-items:center;">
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
      <article style="max-width:820px;margin:0 auto;padding:18px 16px 32px;">
        ${breadcrumbHtml}
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:22px 20px;box-shadow:0 4px 20px rgba(15,23,42,0.04);">
          ${opts.badge ? `<p style="display:inline-block;font-size:12px;font-weight:700;color:#065f46;background:#ecfdf5;border:1px solid #d1fae5;border-radius:999px;padding:4px 12px;margin:0 0 12px;">${escapeHtmlText(opts.badge)}</p>` : ''}
          <h1 style="font-size:24px;line-height:1.35;font-weight:800;color:#064e3b;margin:0 0 12px;">${escapeHtmlText(opts.h1)}</h1>
          ${opts.metaLine ? `<p style="font-size:13px;color:#64748b;margin:0 0 14px;">${escapeHtmlText(opts.metaLine)}</p>` : ''}
          ${imgHtml}
          <p style="font-size:15px;line-height:1.85;color:#1e293b;margin:0 0 20px;">${escapeHtmlText(opts.bodyText || opts.description)}</p>
          ${
            opts.backHref && opts.backText
              ? `<p style="margin:0;"><a href="${escapeHtmlAttr(opts.backHref)}" style="display:inline-flex;align-items:center;padding:10px 16px;background:#ecfdf5;border:1px solid #d1fae5;border-radius:14px;color:#065f46;font-size:13px;font-weight:700;text-decoration:none;">← ${escapeHtmlText(opts.backText)}</a></p>`
              : ''
          }
        </div>
      </article>
    </div>`;
}

function buildNotFoundResponse(
  res: any,
  heading = 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)',
  backHref = '/',
  backText = 'হোম পেজে ফিরে যান'
) {
  const headBlock = buildHeadBlock({
    title: `${heading} | ${SITE_NAME}`,
    description: 'দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে অথবা ঠিকানাটি সঠিক নয়।',
    robots: 'noindex, nofollow',
  });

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

function sendOkHtml(
  res: any,
  headBlock: string,
  rootHtml: string,
  opts?: { cacheControl?: string; robotsHeader?: string }
) {
  if (opts?.robotsHeader) {
    res.setHeader('X-Robots-Tag', opts.robotsHeader);
  }
  res.setHeader('Cache-Control', opts?.cacheControl || 'public, s-maxage=300, stale-while-revalidate=600');
  res.statusCode = 200;
  return res.end(renderWithShell(headBlock, rootHtml));
}

function buildBreadcrumbSchema(items: Array<{ name: string; item: string }>) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((b, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: b.name,
      item: b.item,
    })),
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rawType = String(req.query?.type || req.params?.type || 'news').toLowerCase().trim();
  const id = String(req.query?.id || req.params?.id || '').trim();
  const serviceKey = String(req.query?.serviceKey || req.params?.serviceKey || '').trim().toLowerCase();
  const slug = String(req.query?.slug || req.params?.slug || '').trim();
  const routePrefix = String(req.query?.routePrefix || 'profile').trim().toLowerCase() === 'citizen' ? 'citizen' : 'profile';

  // 1. Explicit 404
  if (rawType === '404') {
    return buildNotFoundResponse(res, 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
  }

  // 2. Known private/auth/admin/dynamic SPA routes (always 200 + noindex, nofollow)
  if (rawType === 'spa') {
    const headBlock = buildHeadBlock({
      title: `${SITE_NAME} – ডিজিটাল পোর্টাল`,
      description: 'রাজশাহীর পুঠিয়া উপজেলার নাগরিক সেবা ও ডিজিটাল প্ল্যাটফর্ম।',
      robots: 'noindex, nofollow',
    });
    return sendOkHtml(res, headBlock, '', {
      cacheControl: 'no-cache, no-store, must-revalidate',
      robotsHeader: 'noindex, nofollow',
    });
  }

  // 3. News Articles (/news/:id)
  if (rawType === 'news') {
    if (!isValidId(id)) {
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

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline,
      description,
      canonicalUrl,
      imageUrl,
      ogType: 'article',
      publishedTime: datePublished || undefined,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'সংবাদ', item: `${BASE_URL}/news` },
          { name: headline, item: canonicalUrl },
        ]),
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
    });

    const rootHtml = buildSemanticPage({
      h1: headline,
      description,
      bodyText: bodyExcerpt,
      metaLine: `প্রকাশক: ${authorName}${datePublished ? ` • তারিখ: ${datePublished.slice(0, 10)}` : ''}`,
      imageUrl,
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'সংবাদ', href: '/news' },
        { name: headline, href: `/news/${id}` },
      ],
      backHref: '/news',
      backText: 'পুঠিয়ার সকল সংবাদ দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 4. Service Directory Hub (/service/:serviceKey)
  if (rawType === 'service-hub') {
    const meta = SERVICE_META_MAP[serviceKey];
    if (!meta) {
      return buildNotFoundResponse(res, 'সেবা বিভাগটি পাওয়া যায়নি (৪০৪)', '/services', 'সকল সেবা দেখুন');
    }

    const canonicalUrl = `${BASE_URL}/service/${encodeURIComponent(serviceKey)}`;
    const fullTitle = `${meta.label} – পুঠিয়া | ${SITE_NAME}`;
    const description =
      meta.description ||
      `রাজশাহীর পুঠিয়া উপজেলার ${meta.label} সম্পর্কিত তথ্য, তালিকা ও জরুরি যোগাযোগ নম্বর এক জায়গায় দেখুন।`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: meta.label,
      description,
      canonicalUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'সকল সেবা', item: `${BASE_URL}/services` },
          { name: meta.label, item: canonicalUrl },
        ]),
        {
          '@type': 'WebPage',
          name: fullTitle,
          description,
          url: canonicalUrl,
          inLanguage: 'bn-BD',
        },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: meta.label,
      description,
      badge: 'পুঠিয়া সেবা ডিরেক্টরি',
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'সকল সেবা', href: '/services' },
        { name: meta.label, href: `/service/${serviceKey}` },
      ],
      backHref: '/services',
      backText: 'পুঠিয়ার সকল সেবা দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 5. Service Detail Item (/service/:serviceKey/:id)
  if (rawType === 'service') {
    const meta = SERVICE_META_MAP[serviceKey];
    if (!meta || !isValidId(id)) {
      return buildNotFoundResponse(res, 'সেবা তথ্যটি পাওয়া যায়নি (৪০৪)', '/services', 'সকল সেবা দেখুন');
    }

    const { fields, foundStatus } = await fetchServiceItemDoc(serviceKey, id);
    if (!fields) {
      if (foundStatus === 503) {
        // Transient network/permission error: serve 200 app shell so SPA can load from client SDK
        const canonicalUrl = `${BASE_URL}/service/${encodeURIComponent(serviceKey)}/${encodeURIComponent(id)}`;
        const title = `${meta.label} – পুঠিয়া | ${SITE_NAME}`;
        const desc = `রাজশাহীর পুঠিয়া উপজেলার ${meta.label} সম্পর্কিত বিস্তারিত তথ্য ও যোগাযোগ নম্বর।`;
        return sendOkHtml(
          res,
          buildHeadBlock({ title, headline: meta.label, description: desc, canonicalUrl }),
          buildSemanticPage({ h1: meta.label, description: desc, backHref: '/services', backText: 'সকল সেবা দেখুন' }),
          { cacheControl: 'no-cache' }
        );
      }
      return buildNotFoundResponse(res, 'সেবা তথ্যটি পাওয়া যায়নি (৪০৪)', '/services', 'সকল সেবা দেখুন');
    }

    if (!isPublicDoc(fields)) {
      return buildNotFoundResponse(res, 'সেবা তথ্যটি পাওয়া যায়নি (৪০৪)', '/services', 'সকল সেবা দেখুন');
    }

    const itemName = cleanText(
      getStr(fields, 'name', 'title', 'fullName', 'headline', 'company', 'institutionName', 'hospitalName'),
      meta.label,
      160
    );
    const address = cleanText(getStr(fields, 'address', 'location', 'union', 'department', 'venueAddress'), 'পুঠিয়া, রাজশাহী', 120);
    const rawDesc = getStr(fields, 'description', 'subtitle', 'details', 'bio', 'about', 'summary', 'chamber');
    const description = cleanText(rawDesc, `${itemName} — ${meta.label}, ${address}। আমাদের পুঠিয়া ডিরেক্টরি।`, 160);
    const bodyText = cleanText(rawDesc, description, 600);
    const imageUrl = validateImageUrl(getStr(fields, 'imageUrl', 'image', 'photoURL', 'photo', 'banner', 'coverImage', 'thumbnail'));
    const canonicalUrl = `${BASE_URL}/service/${encodeURIComponent(serviceKey)}/${encodeURIComponent(id)}`;
    const fullTitle = `${itemName} – ${meta.label} | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: itemName,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'সকল সেবা', item: `${BASE_URL}/services` },
          { name: meta.label, item: `${BASE_URL}/service/${encodeURIComponent(serviceKey)}` },
          { name: itemName, item: canonicalUrl },
        ]),
        {
          '@type': 'WebPage',
          name: fullTitle,
          description,
          url: canonicalUrl,
          inLanguage: 'bn-BD',
        },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: itemName,
      description,
      bodyText,
      metaLine: `${meta.label} • ${address}`,
      badge: meta.label,
      imageUrl: imageUrl !== DEFAULT_OG_IMAGE ? imageUrl : undefined,
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'সকল সেবা', href: '/services' },
        { name: itemName, href: `/service/${serviceKey}/${id}` },
      ],
      backHref: '/services',
      backText: 'সকল সেবা দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 6. Citizen Profile Pages (/profile/:id, /citizen/:id) — ALWAYS noindex, follow!
  if (rawType === 'profile') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'প্রোফাইলটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
    }

    const result = await fetchFirestoreDocWithStatus('publicProfiles', id);
    if (result.status === 404) {
      return buildNotFoundResponse(res, 'প্রোফাইলটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
    }

    const fields = result.fields;
    if (fields && !isPublicDoc(fields)) {
      return buildNotFoundResponse(res, 'প্রোফাইলটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
    }

    // Privacy: read ONLY sanitized publicProfiles (displayName/name, union, photoURL — never phone, email, address, or FCM tokens!)
    const displayName = cleanText(getStr(fields, 'displayName', 'name'), 'নাগরিক প্রোফাইল', 100);
    const union = cleanText(getStr(fields, 'union', 'upazila'), 'পুঠিয়া', 60);
    const imageUrl = validateImageUrl(getStr(fields, 'photoURL', 'avatar'));
    const fullTitle = `${displayName} – নাগরিক প্রোফাইল | ${SITE_NAME}`;
    const description = `${displayName} — রাজশাহীর পুঠিয়া উপজেলার (${union}) নিবন্ধিত নাগরিক প্রোফাইল।`;
    const canonicalUrl = `${BASE_URL}/${routePrefix}/${encodeURIComponent(id)}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: displayName,
      description,
      canonicalUrl,
      imageUrl,
      ogType: 'profile',
      robots: 'noindex, follow',
    });

    const rootHtml = buildSemanticPage({
      h1: displayName,
      description,
      badge: 'নাগরিক প্রোফাইল',
      backHref: '/',
      backText: 'হোম পেজে ফিরে যান',
    });

    return sendOkHtml(res, headBlock, rootHtml, {
      cacheControl: 'private, max-age=60',
      robotsHeader: 'noindex, follow',
    });
  }

  // 7. Football Tournaments (/football/tournaments/:id, /football/standings/:id)
  if (rawType === 'football-tournament') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'টুর্নামেন্টটি পাওয়া যায়নি (৪০৪)', '/football/tournaments', 'সকল টুর্নামেন্ট দেখুন');
    }

    const result = await fetchFirestoreDocWithStatus('footballTournaments', id);
    if (result.status === 404 || (result.fields && !isPublicDoc(result.fields))) {
      return buildNotFoundResponse(res, 'টুর্নামেন্টটি পাওয়া যায়নি (৪০৪)', '/football/tournaments', 'সকল টুর্নামেন্ট দেখুন');
    }

    const fields = result.fields;
    const name = cleanText(getStr(fields, 'name', 'title'), 'ফুটবল টুর্নামেন্ট', 160);
    const venue = cleanText(getStr(fields, 'venueName', 'venueAddress'), 'পুঠিয়া, রাজশাহী', 120);
    const organizer = cleanText(getStr(fields, 'organizer'), SITE_NAME, 100);
    const description = cleanText(getStr(fields, 'description'), `${name} — ভেন্যু: ${venue}, আয়োজক: ${organizer}।`, 160);
    const imageUrl = validateImageUrl(getStr(fields, 'bannerUrl', 'imageUrl', 'image', 'posterUrl'));
    const canonicalUrl = `${BASE_URL}/football/tournaments/${encodeURIComponent(id)}`;
    const fullTitle = `${name} | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: name,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'ফুটবল হাব', item: `${BASE_URL}/football` },
          { name: 'টুর্নামেন্ট', item: `${BASE_URL}/football/tournaments` },
          { name, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: name,
      description,
      metaLine: `ভেন্যু: ${venue} • আয়োজক: ${organizer}`,
      badge: 'পুঠিয়া ফুটবল টুর্নামেন্ট',
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'ফুটবল', href: '/football' },
        { name: 'টুর্নামেন্ট', href: '/football/tournaments' },
        { name, href: `/football/tournaments/${id}` },
      ],
      backHref: '/football/tournaments',
      backText: 'সকল ফুটবল টুর্নামেন্ট দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 8. Football Matches (/football/matches/:id)
  if (rawType === 'football-match') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'ম্যাচটি পাওয়া যায়নি (৪০৪)', '/football/matches', 'সকল ম্যাচ দেখুন');
    }

    const result = await fetchFirestoreDocWithStatus('footballMatches', id);
    if (result.status === 404 || (result.fields && !isPublicDoc(result.fields))) {
      return buildNotFoundResponse(res, 'ম্যাচটি পাওয়া যায়নি (৪০৪)', '/football/matches', 'সকল ম্যাচ দেখুন');
    }

    const fields = result.fields;
    const home = cleanText(getStr(fields, 'homeTeamName'), 'দল ১', 80);
    const away = cleanText(getStr(fields, 'awayTeamName'), 'দল ২', 80);
    const matchTitle = fields ? `${home} বনাম ${away}` : 'ফুটবল ম্যাচ';
    const tournamentName = cleanText(getStr(fields, 'tournamentName'), 'পুঠিয়া ফুটবল টুর্নামেন্ট', 120);
    const venue = cleanText(getStr(fields, 'venueName', 'venueAddress'), 'পুঠিয়া, রাজশাহী', 100);
    const matchDate = getStr(fields, 'matchDate');
    const description = cleanText(
      getStr(fields, 'notes'),
      `${matchTitle} — ${tournamentName}। ভেন্যু: ${venue}${matchDate ? `, তারিখ: ${matchDate}` : ''}।`,
      160
    );
    const canonicalUrl = `${BASE_URL}/football/matches/${encodeURIComponent(id)}`;
    const fullTitle = `${matchTitle} – ${tournamentName} | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: matchTitle,
      description,
      canonicalUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'ফুটবল হাব', item: `${BASE_URL}/football` },
          { name: 'ম্যাচ', item: `${BASE_URL}/football/matches` },
          { name: matchTitle, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: matchTitle,
      description,
      metaLine: `${tournamentName} • ভেন্যু: ${venue}${matchDate ? ` • তারিখ: ${matchDate}` : ''}`,
      badge: 'ফুটবল ম্যাচ',
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'ফুটবল', href: '/football' },
        { name: 'ম্যাচ', href: '/football/matches' },
        { name: matchTitle, href: `/football/matches/${id}` },
      ],
      backHref: '/football/matches',
      backText: 'সকল ফুটবল ম্যাচ দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 9. Football Posters (/football/posters/:id)
  if (rawType === 'football-poster') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'পোস্টারটি পাওয়া যায়নি (৪০৪)', '/football/posters', 'সকল পোস্টার দেখুন');
    }

    const result = await fetchFirestoreDocWithStatus('footballPosters', id);
    if (result.status === 404 || (result.fields && !isPublicDoc(result.fields))) {
      return buildNotFoundResponse(res, 'পোস্টারটি পাওয়া যায়নি (৪০৪)', '/football/posters', 'সকল পোস্টার দেখুন');
    }

    const fields = result.fields;
    const teamA = getStr(fields, 'teamAName');
    const teamB = getStr(fields, 'teamBName');
    const mainTitle = cleanText(getStr(fields, 'mainTitleText', 'title'), 'ফুটবল টুর্নামেন্ট পোস্টার', 120);
    const posterTitle = teamA && teamB ? `${teamA} বনাম ${teamB} – ${mainTitle}` : mainTitle;
    const venue = cleanText(getStr(fields, 'venueText', 'venueSubText'), 'পুঠিয়া, রাজশাহী', 100);
    const dateText = getStr(fields, 'dateText');
    const description = cleanText(
      getStr(fields, 'mottoText', 'organizerText'),
      `${posterTitle} — ভেন্যু: ${venue}${dateText ? `, তারিখ: ${dateText}` : ''}।`,
      160
    );
    const imageUrl = validateImageUrl(getStr(fields, 'imageUrl', 'posterUrl', 'image'));
    const canonicalUrl = `${BASE_URL}/football/posters/${encodeURIComponent(id)}`;
    const fullTitle = `${posterTitle} | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: posterTitle,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'ফুটবল হাব', item: `${BASE_URL}/football` },
          { name: 'পোস্টার', item: `${BASE_URL}/football/posters` },
          { name: posterTitle, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: posterTitle,
      description,
      metaLine: `ভেন্যু: ${venue}${dateText ? ` • তারিখ: ${dateText}` : ''}`,
      badge: 'অফিশিয়াল ফুটবল পোস্টার',
      breadcrumbs: [
        { name: SITE_NAME, href: '/' },
        { name: 'ফুটবল', href: '/football' },
        { name: 'পোস্টার', href: '/football/posters' },
        { name: posterTitle, href: `/football/posters/${id}` },
      ],
      backHref: '/football/posters',
      backText: 'সকল ফুটবল পোস্টার দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 10. Photo Albums (/photo-gallery/:id)
  if (rawType === 'album') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'অ্যালবামটি পাওয়া যায়নি (৪০৪)', '/photo-gallery', 'ফটো গ্যালারিতে ফিরে যান');
    }

    const result = await fetchFirestoreDocWithStatus('photo_albums', id);
    if (result.status === 404 || (result.fields && !isPublicDoc(result.fields))) {
      return buildNotFoundResponse(res, 'অ্যালবামটি পাওয়া যায়নি (৪০৪)', '/photo-gallery', 'ফটো গ্যালারিতে ফিরে যান');
    }

    const fields = result.fields;
    const title = cleanText(getStr(fields, 'title', 'name'), 'ফটো অ্যালবাম', 140);
    const description = cleanText(getStr(fields, 'description', 'caption'), `${title} — পুঠিয়া ফটো গ্যালারি, আমাদের পুঠিয়া।`, 160);
    const imageUrl = validateImageUrl(getStr(fields, 'coverImage', 'coverUrl', 'imageUrl', 'image'));
    const canonicalUrl = `${BASE_URL}/photo-gallery/${encodeURIComponent(id)}`;
    const fullTitle = `${title} – ফটো গ্যালারি | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: title,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'ফটো গ্যালারি', item: `${BASE_URL}/photo-gallery` },
          { name: title, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: title,
      description,
      badge: 'ফটো গ্যালারি',
      backHref: '/photo-gallery',
      backText: 'সকল ফটো অ্যালবাম দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 11. Important Places (/important-places/:id)
  if (rawType === 'place') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'স্থানটি পাওয়া যায়নি (৪০৪)', '/important-places', 'গুরুত্বপূর্ণ স্থান দেখুন');
    }

    const fallback = IMPORTANT_PLACES_FALLBACK[id];
    const result = await fetchFirestoreDocWithStatus('important_places', id);
    if (!result.fields && !fallback && result.status === 404) {
      return buildNotFoundResponse(res, 'স্থানটি পাওয়া যায়নি (৪০৪)', '/important-places', 'গুরুত্বপূর্ণ স্থান দেখুন');
    }

    const fields = result.fields;
    const name = cleanText(getStr(fields, 'name', 'title'), fallback?.name || 'গুরুত্বপূর্ণ স্থান', 140);
    const description = cleanText(getStr(fields, 'description', 'about'), fallback?.desc || `${name} — পুঠিয়া, রাজশাহী।`, 160);
    const imageUrl = validateImageUrl(getStr(fields, 'imageUrl', 'image') || fallback?.image);
    const canonicalUrl = `${BASE_URL}/important-places/${encodeURIComponent(id)}`;
    const fullTitle = `${name} – পুঠিয়া | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: name,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'গুরুত্বপূর্ণ স্থান', item: `${BASE_URL}/important-places` },
          { name, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: name,
      description,
      badge: 'গুরুত্বপূর্ণ স্থান ও ঐতিহ্য',
      backHref: '/important-places',
      backText: 'সকল গুরুত্বপূর্ণ স্থান দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 12. Unions (/unions/:id)
  if (rawType === 'union') {
    if (!isValidId(id)) {
      return buildNotFoundResponse(res, 'ইউনিয়ন তথ্য পাওয়া যায়নি (৪০৪)', '/unions', 'সকল ইউনিয়ন দেখুন');
    }

    const fallback = UNION_FALLBACKS[id];
    const result = await fetchFirestoreDocWithStatus('union_profiles', id);
    if (!result.fields && !fallback && result.status === 404) {
      return buildNotFoundResponse(res, 'ইউনিয়ন তথ্য পাওয়া যায়নি (৪০৪)', '/unions', 'সকল ইউনিয়ন দেখুন');
    }

    const fields = result.fields;
    const name = cleanText(getStr(fields, 'name', 'title'), fallback?.name || 'ইউনিয়ন পরিষদ', 140);
    const description = cleanText(getStr(fields, 'about', 'description'), fallback?.about || `${name} — পুঠিয়া উপজেলা, রাজশাহী।`, 160);
    const imageUrl = validateImageUrl(getStr(fields, 'bannerUrl', 'imageUrl', 'image'));
    const canonicalUrl = `${BASE_URL}/unions/${encodeURIComponent(id)}`;
    const fullTitle = `${name} – পুঠিয়া উপজেলা | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: name,
      description,
      canonicalUrl,
      imageUrl,
      jsonLdGraph: [
        buildBreadcrumbSchema([
          { name: SITE_NAME, item: `${BASE_URL}/` },
          { name: 'ইউনিয়ন পরিষদ', item: `${BASE_URL}/unions` },
          { name, item: canonicalUrl },
        ]),
        { '@type': 'WebPage', name: fullTitle, description, url: canonicalUrl, inLanguage: 'bn-BD' },
      ],
    });

    const rootHtml = buildSemanticPage({
      h1: name,
      description,
      badge: 'ইউনিয়ন পরিষদ',
      backHref: '/unions',
      backText: 'সকল ইউনিয়ন পরিষদ দেখুন',
    });

    return sendOkHtml(res, headBlock, rootHtml);
  }

  // 13. Custom Sub-menu Pages (/p/:slug)
  if (rawType === 'custom-page') {
    if (!isValidId(slug)) {
      return buildNotFoundResponse(res, 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
    }

    const result = await fetchFirestoreDocWithStatus('sub_menu_pages', slug);
    if (!result.fields || !isPublicDoc(result.fields)) {
      return buildNotFoundResponse(res, 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
    }

    const title = cleanText(getStr(result.fields, 'title', 'name'), SITE_NAME, 140);
    const description = cleanText(getStr(result.fields, 'description', 'content', 'summary'), `${title} — ${SITE_NAME}`, 160);
    const canonicalUrl = `${BASE_URL}/p/${encodeURIComponent(slug)}`;
    const fullTitle = `${title} | ${SITE_NAME}`;

    const headBlock = buildHeadBlock({
      title: fullTitle,
      headline: title,
      description,
      canonicalUrl,
    });

    return sendOkHtml(res, headBlock, buildSemanticPage({ h1: title, description, backHref: '/', backText: 'হোম পেজে ফিরে যান' }));
  }

  return buildNotFoundResponse(res, 'পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)', '/', 'হোম পেজে ফিরে যান');
}
