/**
 * Vercel Serverless Function & Express Handler: Dynamic Open Graph & Twitter Card Preview
 * Endpoint: /api/og-preview?type=<type>&id=<id>&serviceKey=<key>&path=<path>
 *
 * Provides pre-rendered Open Graph & Twitter Card HTML for social crawlers
 * (Facebook, WhatsApp, Twitter/X, Telegram, LinkedIn, Discord, Skype).
 * Backward compatible with legacy `/api/og-preview?id=:id` (defaults to type="news").
 * Strictly enforces zero-cache isolation, status/block checks, input sanitization, and HTTPS image whitelisting.
 */

const PROJECT_ID = 'our-puthia-45c6e';
const BASE_URL = 'https://ourputhia.com';
const DEFAULT_FALLBACK_IMAGE = 'https://ourputhia.com/puthia_og_banner.jpg';
const DEFAULT_SITE_NAME = 'আমাদের পুঠিয়া';

const ALLOWED_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'ourputhia.com',
  'www.ourputhia.com',
  'our-puthia-app.vercel.app',
  'images.unsplash.com',
  'upload.wikimedia.org',
]);

// Complete Service Key -> Firestore Collection & Bengali Title Registry
const SERVICE_META_MAP: Record<string, { collection: string; label: string }> = {
  doctor: { collection: 'doctors', label: 'ডাক্তার' },
  hospital: { collection: 'hospitals', label: 'হাসপাতাল ও ক্লিনিক' },
  diagnostic: { collection: 'diagnostics', label: 'ডায়াগনস্টিক সেন্টার' },
  'car-rental': { collection: 'vehicle_rentals', label: 'গাড়ি ভাড়া ও রাইড' },
  emergency: { collection: 'emergency_services', label: 'জরুরি সেবা ও হটলাইন' },
  'fire-service': { collection: 'fire_services', label: 'ফায়ার সার্ভিস' },
  police: { collection: 'police_services', label: 'থানা ও পুলিশ সেবা' },
  lawyer: { collection: 'lawyers', label: 'আইনজীবী ও আইনি সহায়তা' },
  'bus-stand': { collection: 'bus_stands', label: 'বাস স্ট্যান্ড ও কাউন্টার' },
  'local-transport': { collection: 'local_transports', label: 'পরিবহন ও যাতায়াত' },
  train: { collection: 'train_schedules', label: 'ট্রেনের সময়সূচি' },
  entrepreneur: { collection: 'entrepreneurs', label: 'উদ্যোক্তা ডিরেক্টরি' },
  business: { collection: 'businesses', label: 'ব্যবসা ও প্রতিষ্ঠান' },
  'house-rent': { collection: 'house_rents', label: 'বাসা ও ফ্ল্যাট ভাড়া' },
  restaurant: { collection: 'restaurants', label: 'রেস্টুরেন্ট ও খাবার' },
  mistri: { collection: 'mistris', label: 'মিস্ত্রি ও টেকনিশিয়ান' },
  tourist: { collection: 'tourism', label: 'পর্যটন ও দর্শনীয় স্থান' },
  bank: { collection: 'banks', label: 'ব্যাংক ও এটিএম' },
  pharmacy: { collection: 'pharmacies', label: 'ফার্মেসি ও ওষুধ' },
  ambulance: { collection: 'ambulances', label: 'অ্যাম্বুলেন্স সেবা' },
  sports: { collection: 'sports_events', label: 'পুঠিয়ার খেলাধুলা' },
  mosque: { collection: 'mosques', label: 'মসজিদ ও নামাজের সময়' },
  journalist: { collection: 'journalists', label: 'সাংবাদিক ও মিডিয়া' },
  'content-creator': { collection: 'content_creators', label: 'কনটেন্ট ক্রিয়েটর' },
  parlor: { collection: 'parlors', label: 'পার্লার ও বিউটি সেলুন' },
  courier: { collection: 'courier_services', label: 'কুরিয়ার সার্ভিস' },
  video: { collection: 'videos', label: 'ভিডিও গ্যালারি' },
  education: { collection: 'educational_institutions', label: 'শিক্ষা প্রতিষ্ঠান' },
  education_hub: { collection: 'education_posts', label: 'টিউশন ও শিক্ষা হাব' },
  job: { collection: 'jobs', label: 'চাকরি ও নিয়োগ বিজ্ঞপ্তি' },
  ngo: { collection: 'ngos', label: 'এনজিও ও সামাজিক সংস্থা' },
  'blood-donor': { collection: 'blood_donors', label: 'রক্তদাতা ও ব্লাড ব্যাংক' },
  volunteer: { collection: 'volunteers', label: 'স্বেচ্ছাসেবক ও সমাজসেবা' },
  nursery: { collection: 'nurseries', label: 'নার্সারি ও চারাগাছ' },
  hotel: { collection: 'hotels', label: 'হোটেল ও আবাসন' },
  'community-clinic': { collection: 'community_clinics', label: 'কমিউনিটি ক্লিনিক' },
  vaccination: { collection: 'vaccination_centers', label: 'টিকাদান কেন্দ্র' },
  insurance: { collection: 'insurances', label: 'বীমা প্রতিষ্ঠান ও এজেন্ট' },
  officers: { collection: 'officers', label: 'উপজেলা কর্মকর্তা' },
  officer: { collection: 'officers', label: 'উপজেলা কর্মকর্তা' },
  marketplace: { collection: 'marketplace_items', label: 'মার্কেটপ্লেস' },
  eidgah: { collection: 'eidgahs', label: 'ঈদগাহ ময়দান' },
  orphanage: { collection: 'orphanages', label: 'এতিমখানা ও লিল্লাহ বোর্ডিং' },
  zakat: { collection: 'zakat_funds', label: 'যাকাত ও ফিতরা ফান্ড' },
  graveyard: { collection: 'graveyards', label: 'কবরস্থান ও শ্মশানঘাট' },
  temple: { collection: 'temples', label: 'ঐতিহাসিক মন্দির' },
  'cng-auto': { collection: 'cng_autos', label: 'সিএনজি ও অটো স্ট্যান্ড' },
  'bike-share': { collection: 'bike_riders', label: 'বাইক রাইড ও সার্ভিস' },
  'petrol-pump': { collection: 'petrol_pumps', label: 'পেট্রোল পাম্প' },
  freelancing: { collection: 'freelancers', label: 'ফ্রিল্যান্সিং ও আইটি' },
  coaching: { collection: 'coachings', label: 'কোচিং সেন্টার' },
  library: { collection: 'libraries', label: 'লাইব্রেরি ও পাঠাগার' },
  'computer-training': { collection: 'computer_trainings', label: 'কম্পিউটার প্রশিক্ষণ' },
  'digital-center': { collection: 'digital_centers', label: 'ডিজিটাল সেবা ও ইউডিসি' },
  'rural-electricity': { collection: 'rural_electricity', label: 'পল্লী বিদ্যুৎ সেবা' },
  'internet-service': { collection: 'internet_services', label: 'ইন্টারনেট ও টেলিকম' },
  'local-providers': { collection: 'local_providers', label: 'গৃহস্থালি ও লোকাল সার্ভিস' },
  'news-portal': { collection: 'news_portals', label: 'সংবাদপত্র ও পোর্টাল' },
  'social-institution': { collection: 'social_institutions', label: 'সামাজিক ও সাংস্কৃতিক প্রতিষ্ঠান' },
  'cultural-events': { collection: 'cultural_events', label: 'সাংস্কৃতিক অনুষ্ঠান' },
  mela: { collection: 'melas', label: 'মেলা ও উৎসব' },
  'govt-office': { collection: 'govt_offices', label: 'সরকারি অফিস ও দপ্তর' },
  union: { collection: 'unions', label: 'ইউনিয়ন পরিষদ ও সেবা' },
  'important-place': { collection: 'important_places', label: 'গুরুত্বপূর্ণ স্থান ও স্থাপনা' },
  'land-sale': { collection: 'land_sales', label: 'জমি ও ফ্ল্যাট ক্রয়-বিক্রয়' },
  training: { collection: 'trainings', label: 'কর্মমুখী প্রশিক্ষণ' },
  'mobile-banking': { collection: 'mobile_banking_agents', label: 'মোবাইল ব্যাংকিং ও এজেন্ট' },
  'lost-and-found': { collection: 'lost_found_items', label: 'হারানো ও প্রাপ্তি' },
  agriculture: { collection: 'agricultures', label: 'কৃষি তথ্য ও পরামর্শ' },
  'livestock-fisheries': { collection: 'livestock_fisheries', label: 'প্রাণিসম্পদ ও মৎস্য' },
  news: { collection: 'news', label: 'পুঠিয়ার সংবাদ' },
  'it-center': { collection: 'it_centers', label: 'আইটি সেন্টার ও প্রযুক্তি' },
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
  p11: {
    name: 'বানেশ্বর আমের হাট',
    desc: 'রাজশাহী জেলার অন্যতম বৃহৎ ঐতিহ্যবাহী আমের আড়ত ও বাণিজ্যিক কেন্দ্র।',
    address: 'বানেশ্বর বাজার, পুঠিয়া, রাজশাহী',
  },
};

const UNION_FALLBACKS: Record<string, { name: string; about: string }> = {
  '1': {
    name: '১নং পুঠিয়া ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার সদর ইউনিয়ন – ঐতিহাসিক রাজবাড়ী, মঠ ও মন্দিরসমৃদ্ধ জনপদ।',
  },
  '2': {
    name: '২নং জিউপাড়া ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার জিউপাড়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।',
  },
  '3': {
    name: '৩নং ভালুকগাছী ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার ভালুকগাছী ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।',
  },
  '4': {
    name: '৪নং বেলপুকুরিয়া ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার বেলপুকুরিয়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।',
  },
  '5': {
    name: '৫নং বানেশ্বর ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার বানেশ্বর ইউনিয়ন – ঐতিহ্যবাহী আমের হাট, পরিষদ ও নাগরিক সেবা।',
  },
  '6': {
    name: '৬নং শিলমাড়ীয়া ইউনিয়ন',
    about: 'পুঠিয়া উপজেলার শিলমাড়ীয়া ইউনিয়ন – পরিচিতি, পরিষদ তথ্য ও নাগরিক সেবা।',
  },
  '7': {
    name: 'পুঠিয়া পৌরসভা',
    about: 'পুঠিয়া পৌরসভা – নাগরিক সেবা, সনদ, ওয়ার্ড পরিচিতি ও জরুরি যোগাযোগ।',
  },
};

const STATIC_PAGE_META: Record<string, { title: string; description: string; badge: string }> = {
  '/services': {
    title: 'সকল নাগরিক সেবা ও ডিরেক্টরি',
    description: 'পুঠিয়া উপজেলার ৬০+ নাগরিক সেবা – ডাক্তার, হাসপাতাল, জরুরি নম্বর, পরিবহন, ব্যবসা ও সরকারি অফিস এক প্ল্যাটফর্মে।',
    badge: 'সেবা ডিরেক্টরি',
  },
  '/history': {
    title: 'পুঠিয়ার ইতিহাস, রাজবাড়ী ও ঐতিহ্য',
    description: 'পুঠিয়া রাজবাড়ী, পঞ্চরত্ন শিব মন্দির, গোবিন্দ মন্দির, বড় আহ্নিক মন্দির ও পুঠিয়ার সমৃদ্ধ ঐতিহাসিক ইতিহাস।',
    badge: 'ইতিহাস ও ঐতিহ্য',
  },
  '/tourism': {
    title: 'পুঠিয়া পর্যটন ও দর্শনীয় স্থান',
    description: 'পুঠিয়া রাজবাড়ী, ঐতিহাসিক মন্দিরসমূহ, দিঘি ও দর্শনীয় স্থানে ভ্রমণ নির্দেশিকা এবং যাতায়াত তথ্য।',
    badge: 'ভ্রমণ ও পর্যটন',
  },
  '/photo-gallery': {
    title: 'পুঠিয়া ফটো গ্যালারি',
    description: 'পুঠিয়া উপজেলার প্রকৃতি, ঐতিহ্য, উৎসব ও স্মরণীয় মুহূর্তগুলোর হাই-রেজোলিউশন ছবির সংগ্রহ।',
    badge: 'ফটো গ্যালারি',
  },
  '/video-gallery': {
    title: 'পুঠিয়া ভিডিও গ্যালারি',
    description: 'পুঠিয়ার ঐতিহ্য, সংস্কৃতি ও স্থানীয় বিভিন্ন ইভেন্টের প্রামাণ্য ভিডিও আর্কাইভ।',
    badge: 'ভিডিও গ্যালারি',
  },
  '/media-gallery': {
    title: 'পুঠিয়া মিডিয়া গ্যালারি – ছবি ও ভিডিও',
    description: 'পুঠিয়ার ছবি ও ভিডিও আর্কাইভের সমন্বিত ডিজিটাল মিডিয়া হাব।',
    badge: 'মিডিয়া হাব',
  },
  '/jobs': {
    title: 'চাকরি ও নিয়োগ বিজ্ঞপ্তি – পুঠিয়া',
    description: 'পুঠিয়া ও রাজশাহী অঞ্চলের সরকারি, বেসরকারি ও স্থানীয় চাকরির সর্বশেষ নিয়োগ বিজ্ঞপ্তি।',
    badge: 'চাকরি পোর্টাল',
  },
  '/marketplace': {
    title: 'পুঠিয়া মার্কেটপ্লেস – ক্রয় ও বিক্রয়',
    description: 'পুঠিয়ায় নতুন ও পুরাতন পণ্য, কৃষি পণ্য ও প্রয়োজনীয় সামগ্রী কেনাবেচার বিশ্বস্ত স্থানীয় মার্কেটপ্লেস।',
    badge: 'মার্কেটপ্লেস',
  },
  '/football': {
    title: 'পুঠিয়া ফুটবল টুর্নামেন্ট হাব',
    description: 'পুঠিয়া উপজেলার সকল ফুটবল টুর্নামেন্ট, লাইভ স্কোর, ম্যাচের সময়সূচি, পয়েন্ট টেবিল ও অফিশিয়াল পোস্টার।',
    badge: 'ফুটবল হাব',
  },
  '/news': {
    title: 'পুঠিয়ার তাজা সংবাদ ও আপডেট',
    description: 'পুঠিয়া উপজেলার সর্বশেষ স্থানীয় খবর, উন্নয়নমূলক কার্যক্রম, খেলাধুলা ও গুরুত্বপূর্ণ প্রতিবেদন।',
    badge: 'আমাদের পুঠিয়া সংবাদ',
  },
  '/notice': {
    title: 'জরুরি নোটিশ ও সরকারি বিজ্ঞপ্তি',
    description: 'পুঠিয়া উপজেলা প্রশাসন, ইউনিয়ন পরিষদ ও জরুরি নাগরিক বিজ্ঞপ্তিসমূহ।',
    badge: 'নোটিশ বোর্ড',
  },
  '/unions': {
    title: 'পুঠিয়া উপজেলার ইউনিয়নসমূহ ও পৌরসভা',
    description: 'পুঠিয়ার ৬টি ইউনিয়ন ও পৌরসভার পরিচিতি, চেয়ারম্যান ও সচিবদের তথ্য এবং জরুরি যোগাযোগ নম্বর।',
    badge: 'ইউনিয়ন ডিরেক্টরি',
  },
  '/important-places': {
    title: 'পুঠিয়ার গুরুত্বপূর্ণ স্থান ও স্থাপনা',
    description: 'পুঠিয়া রাজবাড়ী, মন্দির কমপ্লেক্স, সরকারি দপ্তর ও ঐতিহ্যবাহী হাট-বাজারের তথ্য।',
    badge: 'গুরুত্বপূর্ণ স্থান',
  },
  '/upazila-intro': {
    title: 'এক নজরে পুঠিয়া উপজেলা পরিচিতি',
    description: 'রাজশাহী জেলার পুঠিয়া উপজেলার ভৌগোলিক অবস্থান, জনসংখ্যা, ইতিহাস ও প্রশাসনিক তথ্য।',
    badge: 'উপজেলা পরিচিতি',
  },
  '/medicines': {
    title: 'ওষুধের দাম ও জেনেরিক তথ্য ডিরেক্টরি',
    description: 'ওষুধের আনুমানিক খুচরা মূল্য, জেনেরিক বিকল্প ও ওষুধের বিল ক্যালকুলেটর।',
    badge: 'স্বাস্থ্য ও ওষুধ',
  },
  '/weather': {
    title: 'পুঠিয়া আবহাওয়া ও ১৬ দিনের পূর্বাভাস',
    description: 'পুঠিয়ার লাইভ তাপমাত্রা, বৃষ্টিপাত, বাতাসের গতি ও কৃষি আবহাওয়ার পূর্বাভাস।',
    badge: 'লাইভ আবহাওয়া',
  },
  '/vehicle-rental': {
    title: 'পুঠিয়া গাড়ি ও রেন্ট-এ-কার সেবা',
    description: 'ভ্যান, অটো, সিএনজি, নছিমন, পিকআপ, প্রাইভেট কার ও মাইক্রোবাস ভাড়া ও রুট ভাড়ার তালিকা।',
    badge: 'গাড়ি ভাড়া',
  },
  '/smart-map': {
    title: 'পুঠিয়া স্মার্ট ম্যাপ',
    description: 'পুঠিয়া উপজেলার হাসপাতাল, শিক্ষা প্রতিষ্ঠান, সরকারি অফিস ও দর্শনীয় স্থানের ডিজিটাল মানচিত্র।',
    badge: 'স্মার্ট ম্যাপ',
  },
  '/faq': {
    title: 'সাধারণ জিজ্ঞাসা (FAQ) – আমাদের পুঠিয়া',
    description: 'আমাদের পুঠিয়া ডিজিটাল পোর্টাল ব্যবহার সংক্রান্ত সাধারণ প্রশ্ন ও উত্তর।',
    badge: 'সাহায্য কেন্দ্র',
  },
  '/download': {
    title: 'আমাদের পুঠিয়া Android অ্যাপ ডাউনলোড',
    description: 'পুঠিয়ার সকল নাগরিক সেবা পকেটে পেতে এখনই আমাদের পুঠিয়া অফিসিয়াল Android অ্যাপ ডাউনলোড করুন।',
    badge: 'অফিসিয়াল অ্যাপ',
  },
  '/events': {
    title: 'ইভেন্ট গ্যালারি – পুঠিয়া উপজেলা',
    description: 'পুঠিয়া উপজেলার আসন্ন ও সাম্প্রতিক সামাজিক, সাংস্কৃতিক ও কমিউনিটি ইভেন্টের সময়সূচি।',
    badge: 'ইভেন্ট গ্যালারি',
  },
  '/doctors': {
    title: 'পুঠিয়া উপজেলার ডাক্তার তালিকা',
    description: 'পুঠিয়ার বিশেষজ্ঞ ডাক্তার, চেম্বারের ঠিকানা, সময়সূচি ও সিরিয়াল নেওয়ার জরুরি যোগাযোগ নম্বর।',
    badge: 'স্বাস্থ্য ও ডাক্তার',
  },
  '/hospitals': {
    title: 'পুঠিয়ার হাসপাতাল ও ক্লিনিক তালিকা',
    description: 'পুঠিয়া উপজেলা স্বাস্থ্য কমপ্লেক্স, বেসরকারি হাসপাতাল ও ক্লিনিকের ২৪ ঘণ্টা সেবা ও যোগাযোগ তথ্য।',
    badge: 'হাসপাতাল ও ক্লিনিক',
  },
  '/hospital': {
    title: 'পুঠিয়ার হাসপাতাল ও ক্লিনিক তালিকা',
    description: 'পুঠিয়া উপজেলা স্বাস্থ্য কমপ্লেক্স, বেসরকারি হাসপাতাল ও ক্লিনিকের ২৪ ঘণ্টা সেবা ও যোগাযোগ তথ্য।',
    badge: 'হাসপাতাল ও ক্লিনিক',
  },
  '/cultural-events': {
    title: 'পুঠিয়ার সাংস্কৃতিক অনুষ্ঠান ও উৎসব',
    description: 'পুঠিয়া রাজবাড়ী ও উপজেলার সাংস্কৃতিক অনুষ্ঠান, ঐতিহ্যবাহী মেলা ও লোকজ উৎসবের তথ্য।',
    badge: 'সংস্কৃতি ও উৎসব',
  },
  '/announcements': {
    title: 'কমিউনিটি নোটিশ ও ঘোষণা – পুঠিয়া',
    description: 'পুঠিয়া উপজেলার সামাজিক, সাংস্কৃতিক, শিক্ষামূলক ও ধর্মীয় গুরুত্বপূর্ণ নোটিশ ও ঘোষণা।',
    badge: 'কমিউনিটি ঘোষণা',
  },
  '/about': {
    title: 'আমাদের সম্পর্কে – আমাদের পুঠিয়া',
    description: 'আমাদের পুঠিয়া — প্রযুক্তির মাধ্যমে পুঠিয়ার তথ্য, সেবা ও মানুষের সংযোগের একটি আধুনিক ডিজিটাল প্ল্যাটফর্ম।',
    badge: 'আমাদের সম্পর্কে',
  },
  '/contact': {
    title: 'যোগাযোগ করুন – আমাদের পুঠিয়া',
    description: 'আমাদের পুঠিয়া প্ল্যাটফর্মের অফিসিয়াল হটলাইন, ইমেইল ও ঠিকানায় সরাসরি যোগাযোগ করুন।',
    badge: 'সরাসরি যোগাযোগ',
  },
  '/bus': {
    title: 'পুঠিয়া বাসের সময়সূচি ও কাউন্টার',
    description: 'পুঠিয়া ও বানেশ্বর থেকে ঢাকা, রাজশাহীসহ বিভিন্ন রুটের বাসের সময়সূচি ও কাউন্টার নম্বর।',
    badge: 'পরিবহন তথ্য',
  },
  '/transport': {
    title: 'পুঠিয়া পরিবহন ও যাতায়াত তথ্য',
    description: 'পুঠিয়া উপজেলার বাস, ট্রেন, সিএনজি ও স্থানীয় যাতায়াত ব্যবস্থার সম্পূর্ণ সময়সূচি।',
    badge: 'পরিবহন ডিরেক্টরি',
  },
  '/finance': {
    title: 'পুঠিয়া ব্যাংক ও আর্থিক সেবা',
    description: 'পুঠিয়া উপজেলার সরকারি, বেসরকারি ও ইসলামী ব্যাংক, এটিএম বুথ ও মোবাইল ব্যাংকিং সেবা।',
    badge: 'ব্যাংক ও আর্থিক সেবা',
  },
  '/blood-donation': {
    title: 'পুঠিয়া রক্তদান ও রক্তদাতা নেটওয়ার্ক',
    description: 'পুঠিয়ায় জরুরি প্রয়োজনে রক্তদাতা খুঁজুন অথবা স্বেচ্ছায় রক্তদাতা হিসেবে নিবন্ধন করুন।',
    badge: 'রক্তদান নেটওয়ার্ক',
  },
  '/reels': {
    title: 'পুঠিয়া রিলস – শর্ট ভিডিও',
    description: 'পুঠিয়া উপজেলার স্থানীয় শর্ট ভিডিও ও কমিউনিটি রিলস দেখুন।',
    badge: 'পুঠিয়া রিলস',
  },
  '/football/live': {
    title: 'লাইভ ফুটবল স্কোর সেন্টার – পুঠিয়া',
    description: 'লাইভ ফুটবল ম্যাচের রিয়েল-টাইম স্কোরবোর্ড, মিনিটের হিসাব ও গোল টাইমলাইন সরাসরি দেখুন।',
    badge: 'লাইভ স্কোর',
  },
  '/football/matches': {
    title: 'ফুটবল ম্যাচ সময়সূচি ও ফিক্সচার – পুঠিয়া',
    description: 'সকল ফুটবল টুর্নামেন্টের ম্যাচের তারিখ, সময়, ভেন্যু ও ফলাফল দেখুন।',
    badge: 'ম্যাচ ফিক্সচার',
  },
  '/football/tournaments': {
    title: 'পুঠিয়া ফুটবল টুর্নামেন্ট তালিকা',
    description: 'পুঠিয়া উপজেলার সকল ফুটবল টুর্নামেন্টের বিবরণ, ফরম্যাট, নিয়মাবলী ও আয়োজক।',
    badge: 'ফুটবল টুর্নামেন্ট',
  },
  '/football/standings': {
    title: 'ফুটবল পয়েন্ট টেবিল ও স্ট্যান্ডিংস – পুঠিয়া',
    description: 'টুর্নামেন্টের অফিসিয়াল পয়েন্ট টেবিল, দলের অবস্থান ও গোল পার্থক্য সরাসরি দেখুন।',
    badge: 'পয়েন্ট টেবিল',
  },
  '/football/posters': {
    title: 'ফুটবল টুর্নামেন্ট ব্যানার ও পোস্টার গ্যালারি',
    description: 'ফুটবল টুর্নামেন্টের আকর্ষণীয় অফিসিয়াল ব্যানার ও পোস্টার সরাসরি দেখুন এবং ডাউনলোড করুন।',
    badge: 'অফিসিয়াল পোস্টার',
  },
  '/football/results': {
    title: 'ফুটবল ম্যাচ ফলাফল – আমাদের পুঠিয়া',
    description: 'পুঠিয়া অঞ্চলের সমাপ্ত ফুটবল ম্যাচগুলোর ফলাফল ও স্কোরকার্ড দেখুন।',
    badge: 'ম্যাচ ফলাফল',
  },
  '/bus-stands': {
    title: 'পুঠিয়া বাস স্ট্যান্ড ও কাউন্টার তালিকা',
    description: 'পুঠিয়া ও বানেশ্বর বাস স্ট্যান্ডের সকল কাউন্টার, সময়সূচি ও জরুরি যোগাযোগ নম্বর।',
    badge: 'বাস স্ট্যান্ড',
  },
  '/trains': {
    title: 'পুঠিয়া ও রাজশাহী ট্রেনের সময়সূচি',
    description: 'রাজশাহী-ঢাকা ও আশপাশের রুটের আন্তঃনগর ও লোকাল ট্রেনের হালনাগাদ সময়সূচি।',
    badge: 'ট্রেনের সময়সূচি',
  },
  '/banks': {
    title: 'পুঠিয়া ব্যাংক ও এটিএম বুথ তালিকা',
    description: 'পুঠিয়া উপজেলার সরকারি, বেসরকারি ও ইসলামী ব্যাংকের শাখা, এটিএম ও যোগাযোগ তথ্য।',
    badge: 'ব্যাংক ও এটিএম',
  },
  '/diagnostic': {
    title: 'পুঠিয়া ডায়াগনস্টিক সেন্টার তালিকা',
    description: 'পুঠিয়ার নির্ভরযোগ্য ডায়াগনস্টিক সেন্টার, প্যাথলজি ল্যাব ও টেস্টের তথ্য।',
    badge: 'ডায়াগনস্টিক',
  },
  '/pharmacy': {
    title: 'পুঠিয়া ফার্মেসি ও ওষুধের দোকান',
    description: 'পুঠিয়া উপজেলার ২৪ ঘণ্টা খোলা ও নির্ভরযোগ্য ফার্মেসির ঠিকানা এবং ফোন নম্বর।',
    badge: 'ফার্মেসি',
  },
  '/education': {
    title: 'পুঠিয়া শিক্ষা প্রতিষ্ঠান তালিকা',
    description: 'পুঠিয়া উপজেলার স্কুল, কলেজ, মাদ্রাসা ও কারিগরি শিক্ষা প্রতিষ্ঠানের সম্পূর্ণ তালিকা।',
    badge: 'শিক্ষা প্রতিষ্ঠান',
  },
  '/ambulance': {
    title: 'পুঠিয়া জরুরি অ্যাম্বুলেন্স সেবা',
    description: 'পুঠিয়া ও রাজশাহী অঞ্চলে ২৪ ঘণ্টা জরুরি অ্যাম্বুলেন্স কল নম্বর ও ভাড়ার তথ্য।',
    badge: 'জরুরি অ্যাম্বুলেন্স',
  },
  '/police-services': {
    title: 'পুঠিয়া থানা ও পুলিশ সেবা',
    description: 'পুঠিয়া থানা, ওসি, ডিউটি অফিসার ও জরুরি পুলিশ সহায়তার যোগাযোগ নম্বর।',
    badge: 'থানা ও পুলিশ',
  },
  '/fire-service': {
    title: 'পুঠিয়া ফায়ার সার্ভিস ও জরুরি উদ্ধার',
    description: 'পুঠিয়া ফায়ার সার্ভিস স্টেশনের ২৪ ঘণ্টা জরুরি ফোন নম্বর ও অবস্থান।',
    badge: 'ফায়ার সার্ভিস',
  },
  '/lawyers': {
    title: 'পুঠিয়া আইনজীবী ও আইনি সহায়তা',
    description: 'পুঠিয়া ও রাজশাহীর অভিজ্ঞ আইনজীবী, চেম্বারের ঠিকানা ও আইনি পরামর্শের যোগাযোগ তথ্য।',
    badge: 'আইনি সহায়তা',
  },
  '/mosque': {
    title: 'পুঠিয়া মসজিদ ও নামাজের সময়',
    description: 'পুঠিয়া উপজেলার গুরুত্বপূর্ণ মসজিদসমূহ ও দৈনিক নামাজের সময়সূচি।',
    badge: 'মসজিদ ডিরেক্টরি',
  },
  '/temple': {
    title: 'পুঠিয়ার ঐতিহাসিক মন্দিরসমূহ',
    description: 'পঞ্চরত্ন শিব মন্দির, গোবিন্দ মন্দির, ডোল মন্দির ও পুঠিয়ার প্রাচীন মন্দির কমপ্লেক্স।',
    badge: 'ঐতিহাসিক মন্দির',
  },
  '/ngo': {
    title: 'পুঠিয়া এনজিও ও সামাজিক সংস্থা',
    description: 'পুঠিয়া উপজেলায় কর্মরত এনজিও, ক্ষুদ্রঋণ ও সমাজকল্যাণমূলক প্রতিষ্ঠানের তালিকা।',
    badge: 'এনজিও ও সংস্থা',
  },
  '/mistris': {
    title: 'পুঠিয়া মিস্ত্রি ও টেকনিশিয়ান সেবা',
    description: 'ইলেকট্রিশিয়ান, প্লাম্বার, রাজমিস্ত্রি, এসি ও ফ্রিজ টেকনিশিয়ানদের সরাসরি যোগাযোগ নম্বর।',
    badge: 'মিস্ত্রি সেবা',
  },
  '/restaurants': {
    title: 'পুঠিয়া রেস্টুরেন্ট ও খাবারের দোকান',
    description: 'পুঠিয়ার সেরা রেস্টুরেন্ট, হোটেল, ফাস্ট ফুড ও বিখ্যাত মিষ্টির দোকানের তালিকা।',
    badge: 'রেস্টুরেন্ট',
  },
  '/hotels': {
    title: 'পুঠিয়া হোটেল, রিসোর্ট ও আবাসন',
    description: 'পুঠিয়া ও আশপাশে পর্যটকদের থাকার জন্য হোটেল, গেস্ট হাউস ও আবাসন তথ্য।',
    badge: 'হোটেল ও আবাসন',
  },
  '/house-rent': {
    title: 'পুঠিয়া বাসা, ফ্ল্যাট ও মেস ভাড়া (টু-লেট)',
    description: 'পুঠিয়া ও বানেশ্বর এলাকায় ফ্যামিলি বাসা, ব্যাচেলর মেস ও দোকান ভাড়ার সর্বশেষ বিজ্ঞাপন।',
    badge: 'টু-লেট ও ভাড়া',
  },
  '/land-sale': {
    title: 'পুঠিয়া জমি ও ফ্ল্যাট ক্রয়-বিক্রয়',
    description: 'পুঠিয়া উপজেলার জমি, প্লট, বাড়ি ও বাণিজ্যিক স্পেস ক্রয়-বিক্রয়ের নির্ভরযোগ্য তথ্য।',
    badge: 'জমি ও প্রপার্টি',
  },
  '/journalists': {
    title: 'পুঠিয়া সাংবাদিক ও মিডিয়া ডিরেক্টরি',
    description: 'পুঠিয়া উপজেলায় কর্মরত স্থানীয় ও জাতীয় পত্রিকার সাংবাদিকদের যোগাযোগ তালিকা।',
    badge: 'সাংবাদিক ও মিডিয়া',
  },
  '/govt-offices': {
    title: 'পুঠিয়া সরকারি অফিস ও দপ্তরসমূহ',
    description: 'পুঠিয়া উপজেলা প্রশাসন, ভূমি অফিস, কৃষি অফিস ও সকল সরকারি দপ্তরের ঠিকানা ও নম্বর।',
    badge: 'সরকারি অফিস',
  },
  '/officers': {
    title: 'পুঠিয়া উপজেলা কর্মকর্তাদের তালিকা',
    description: 'ইউএনও, এসি ল্যান্ডসহ পুঠিয়া উপজেলার বিভিন্ন দপ্তরের কর্মকর্তাদের যোগাযোগ তথ্য।',
    badge: 'উপজেলা কর্মকর্তা',
  },
  '/agriculture': {
    title: 'পুঠিয়া কৃষি তথ্য ও পরামর্শ',
    description: 'ধান, আম, পান, সবজি চাষ ও বালাই ব্যবস্থাপনায় পুঠিয়ার কৃষকদের জন্য আধুনিক পরামর্শ।',
    badge: 'কৃষি তথ্য',
  },
  '/livestock-fisheries': {
    title: 'পুঠিয়া প্রাণিসম্পদ ও মৎস্য সেবা',
    description: 'পশুচিকিৎসা, খামার ব্যবস্থাপনা ও মৎস্য চাষ সংক্রান্ত সরকারি ও স্থানীয় সহায়তা।',
    badge: 'প্রাণিসম্পদ ও মৎস্য',
  },
  '/news-portals': {
    title: 'পুঠিয়া সংবাদপত্র ও অনলাইন নিউজ পোর্টাল',
    description: 'পুঠিয়া ও রাজশাহীর জনপ্রিয় দৈনিক পত্রিকা ও অনলাইন নিউজ পোর্টালসমূহ।',
    badge: 'সংবাদপত্র',
  },
  '/social-institutions': {
    title: 'পুঠিয়া সামাজিক ও সাংস্কৃতিক প্রতিষ্ঠান',
    description: 'পুঠিয়া উপজেলার ক্লাব, সংগঠন, পাঠাগার ও সাংস্কৃতিক প্রতিষ্ঠানের ডিরেক্টরি।',
    badge: 'সামাজিক প্রতিষ্ঠান',
  },
  '/entrepreneurs': {
    title: 'পুঠিয়া উদ্যোক্তা ডিরেক্টরি',
    description: 'পুঠিয়ার সফল ও উদীয়মান স্থানীয় উদ্যোক্তাদের ব্যবসা ও পণ্যের পরিচিতি।',
    badge: 'উদ্যোক্তা',
  },
  '/freelancing': {
    title: 'পুঠিয়া ফ্রিল্যান্সিং ও আইটি কমিউনিটি',
    description: 'পুঠিয়ার ফ্রিল্যান্সার, ডিজিটাল মার্কেটার ও আইটি প্রশিক্ষণ কেন্দ্রের তথ্য।',
    badge: 'ফ্রিল্যান্সিং ও আইটি',
  },
  '/coaching': {
    title: 'পুঠিয়া কোচিং সেন্টার ও টিউশন',
    description: 'এসএসসি, এইচএসসি, ভর্তি প্রস্তুতি ও একাডেমিক কোচিং সেন্টারসমূহের তালিকা।',
    badge: 'কোচিং সেন্টার',
  },
  '/libraries': {
    title: 'পুঠিয়া লাইব্রেরি ও পাঠাগার',
    description: 'পুঠিয়া উপজেলার সরকারি ও বেসরকারি পাঠাগার এবং বইয়ের দোকানের তথ্য।',
    badge: 'লাইব্রেরি',
  },
  '/couriers': {
    title: 'পুঠিয়া কুরিয়ার সার্ভিস ও পার্সেল',
    description: 'সুন্দরবন, এসএ পরিবহন, স্টেডফাস্ট ও পাঠাও কুরিয়ারের পুঠিয়া শাখার ঠিকানা ও নম্বর।',
    badge: 'কুরিয়ার সার্ভিস',
  },
  '/parlors': {
    title: 'পুঠিয়া পার্লার ও বিউটি সেলুন',
    description: 'পুঠিয়া উপজেলার জনপ্রিয় বিউটি পার্লার ও সেলুনের ঠিকানা এবং যোগাযোগ নম্বর।',
    badge: 'পার্লার ও সেলুন',
  },
  '/nursery': {
    title: 'পুঠিয়া নার্সারি ও চারাগাছ',
    description: 'আম, ফলজ, বনজ ও ফুলের চারা সংগ্রহের জন্য পুঠিয়ার নির্ভরযোগ্য নার্সারি তালিকা।',
    badge: 'নার্সারি',
  },
};

function escapeHtmlText(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlAttr(str: string): string {
  if (!str) return '';
  return str
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .trim();
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
}

function cleanText(raw: unknown, fallback: string, maxLen = 200): string {
  if (typeof raw !== 'string') return fallback;
  const stripped = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return fallback;
  return stripped.length > maxLen ? stripped.substring(0, maxLen - 3) + '...' : stripped;
}

function validateImageUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return DEFAULT_FALLBACK_IMAGE;
  const trimmed = rawUrl.trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed || trimmed.length > 2000) return DEFAULT_FALLBACK_IMAGE;
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('file:')) {
    return DEFAULT_FALLBACK_IMAGE;
  }

  try {
    const parsed = new URL(trimmed.startsWith('/') ? `${BASE_URL}${trimmed}` : trimmed);
    if (parsed.protocol !== 'https:') return DEFAULT_FALLBACK_IMAGE;
    if (parsed.username || parsed.password) return DEFAULT_FALLBACK_IMAGE;
    if (parsed.port && parsed.port !== '443') return DEFAULT_FALLBACK_IMAGE;

    const hostname = parsed.hostname.toLowerCase();
    const isAllowedHost =
      ALLOWED_IMAGE_HOSTS.has(hostname) ||
      hostname.endsWith('.firebasestorage.app') ||
      hostname.endsWith('.storage.googleapis.com');

    if (!isAllowedHost) return DEFAULT_FALLBACK_IMAGE;
    if (parsed.pathname.toLowerCase().endsWith('.svg')) return DEFAULT_FALLBACK_IMAGE;

    return parsed.toString();
  } catch {
    return DEFAULT_FALLBACK_IMAGE;
  }
}

function getStrField(fields: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    const val = fields?.[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function isPublicDoc(fields: Record<string, any>): boolean {
  if (fields?.isBlocked?.booleanValue === true || fields?.isBanned?.booleanValue === true || fields?.isDeleted?.booleanValue === true) {
    return false;
  }
  const status = (fields?.status?.stringValue || '').toLowerCase();
  if (status && ['pending', 'rejected', 'draft', 'banned', 'suspended', 'blocked', 'deleted', 'archived', 'hidden'].includes(status)) {
    return false;
  }
  return true;
}

async function fetchFirestoreDoc(collectionName: string, docId: string): Promise<Record<string, any> | null> {
  const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(firestoreUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const doc = await response.json();
    return doc?.fields || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildNotFoundHtml(backPath = '/news', heading = 'তথ্যটি পাওয়া যায়নি'): string {
  const safeBack = escapeHtmlAttr(`${BASE_URL}${backPath}`);
  const safeHeading = escapeHtmlText(heading);
  return `<!doctype html>
<html lang="bn" dir="ltr">
<head>
  <meta charset="UTF-8">
  <title>${safeHeading} – আমাদের পুঠিয়া</title>
  <meta name="robots" content="noindex, nofollow">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f3f4f6; color: #1f2937; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
    .card { background: #ffffff; border-radius: 12px; padding: 32px; max-width: 480px; text-align: center; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
    h1 { color: #b91c1c; font-size: 20px; margin-bottom: 12px; }
    p { font-size: 14px; color: #4b5563; margin-bottom: 24px; line-height: 1.5; }
    a { display: inline-block; background: #064e3b; color: #ffffff; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: 500; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeHeading}</h1>
    <p>আপনি যে পাতা বা তথ্যটি খুঁজছেন তা মুছে ফেলা হয়েছে অথবা এখনো প্রকাশিত হয়নি।</p>
    <a href="${safeBack}">আমাদের পুঠিয়ায় ফিরে যান</a>
  </div>
</body>
</html>`;
}

function buildPreviewHtml(params: {
  title: string;
  description: string;
  imageUrl: string;
  canonicalUrl: string;
  badgeText: string;
  ctaText: string;
  ogType?: 'article' | 'website' | 'profile';
  publishedTime?: string;
  authorName?: string;
}): string {
  const safeTitle = escapeHtmlAttr(params.title);
  const safeTitleText = escapeHtmlText(params.title);
  const safeDesc = escapeHtmlAttr(params.description);
  const safeDescText = escapeHtmlText(params.description);
  const safeImage = escapeHtmlAttr(params.imageUrl);
  const safeUrl = escapeHtmlAttr(params.canonicalUrl);
  const safeSiteName = escapeHtmlAttr(DEFAULT_SITE_NAME);
  const safeBadge = escapeHtmlText(params.badgeText);
  const safeCta = escapeHtmlText(params.ctaText);
  const ogType = params.ogType || 'article';
  const safeTimeMeta = params.publishedTime
    ? `\n  <meta property="article:published_time" content="${escapeHtmlAttr(params.publishedTime)}">`
    : '';

  const isNewsArticle = ogType === 'article' && params.canonicalUrl.includes('/news/');
  const breadcrumbItems = isNewsArticle
    ? [
        { '@type': 'ListItem', position: 1, name: DEFAULT_SITE_NAME, item: `${BASE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'সংবাদ', item: `${BASE_URL}/news` },
        { '@type': 'ListItem', position: 3, name: params.title, item: params.canonicalUrl },
      ]
    : [
        { '@type': 'ListItem', position: 1, name: DEFAULT_SITE_NAME, item: `${BASE_URL}/` },
        { '@type': 'ListItem', position: 2, name: params.title, item: params.canonicalUrl },
      ];

  const schemaGraph: Record<string, any>[] = [
    {
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
  ];

  if (isNewsArticle) {
    schemaGraph.push({
      '@type': ['Article', 'NewsArticle'],
      headline: params.title,
      description: params.description,
      image: [params.imageUrl],
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': params.canonicalUrl,
      },
      datePublished: params.publishedTime || undefined,
      dateModified: params.publishedTime || undefined,
      author: {
        '@type': 'Organization',
        name: params.authorName || `${DEFAULT_SITE_NAME} প্রতিনিধি`,
      },
      inLanguage: 'bn-BD',
      publisher: {
        '@type': 'Organization',
        '@id': `${BASE_URL}/#organization`,
        name: DEFAULT_SITE_NAME,
        logo: {
          '@type': 'ImageObject',
          url: `${BASE_URL}/logo.png`,
        },
        sameAs: ['https://facebook.com/ourPuthiabd'],
      },
    });
  } else {
    schemaGraph.push({
      '@type': 'WebPage',
      name: params.title,
      description: params.description,
      url: params.canonicalUrl,
      inLanguage: 'bn-BD',
      isPartOf: {
        '@type': 'WebSite',
        '@id': `${BASE_URL}/#website`,
        name: DEFAULT_SITE_NAME,
        url: `${BASE_URL}/`,
      },
    });
  }

  const safeJsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': schemaGraph,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="bn" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitleText} – ${safeSiteName}</title>
  <meta name="description" content="${safeDesc}">
  <link rel="canonical" href="${safeUrl}">
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">

  <!-- Open Graph / Facebook / WhatsApp -->
  <meta property="og:site_name" content="${safeSiteName}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:locale" content="bn_BD">
  <meta property="og:url" content="${safeUrl}">
  <meta property="og:title" content="${safeTitle}">
  <meta property="og:description" content="${safeDesc}">
  <meta property="og:image" content="${safeImage}">
  <meta property="og:image:secure_url" content="${safeImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${safeTitle}">${safeTimeMeta}

  <!-- Twitter / X Card -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@amaderputhia">
  <meta name="twitter:url" content="${safeUrl}">
  <meta name="twitter:title" content="${safeTitle}">
  <meta name="twitter:description" content="${safeDesc}">
  <meta name="twitter:image" content="${safeImage}">

  <!-- Structured Data (JSON-LD) -->
  <script type="application/ld+json">${safeJsonLd}</script>

  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; display: flex; justify-content: center; }
    .container { max-width: 680px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .banner { width: 100%; height: auto; aspect-ratio: 1200 / 630; object-fit: cover; display: block; background: #064e3b; }
    .content { padding: 24px; }
    .badge { display: inline-block; background: #dcfce7; color: #166534; font-size: 12px; font-weight: 600; padding: 4px 8px; border-radius: 6px; margin-bottom: 12px; }
    h1 { font-size: 22px; line-height: 1.4; margin: 0 0 12px 0; color: #0f172a; }
    p { font-size: 15px; line-height: 1.6; color: #475569; margin: 0 0 24px 0; }
    .btn { display: inline-flex; align-items: center; justify-content: center; background: #047857; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 15px; }
    .btn:hover { background: #065f46; }
  </style>
</head>
<body>
  <div class="container">
    <img src="${safeImage}" alt="${safeTitle}" class="banner" loading="eager">
    <div class="content">
      <span class="badge">${safeBadge}</span>
      <h1>${safeTitleText}</h1>
      <p>${safeDescText}</p>
      <a href="${safeUrl}" class="btn">${safeCta}</a>
    </div>
  </div>
</body>
</html>`;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rawType = String(req.query?.type || req.params?.type || 'news').toLowerCase().trim();
  const id = req.query?.id || req.params?.id;
  const serviceKey = String(req.query?.serviceKey || req.params?.serviceKey || '').trim();
  const pagePath = String(req.query?.path || '').trim();

  try {
    // 1. NEWS ARTICLE (/news/:id or legacy /api/og-preview?id=:id)
    if (rawType === 'news') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/news', 'সংবাদটি পাওয়া যায়নি'));
      }

      const fields = await fetchFirestoreDoc('news', id);
      if (!fields || fields.status?.stringValue !== 'published') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/news', 'সংবাদটি পাওয়া যায়নি'));
      }

      const title = cleanText(getStrField(fields, 'title'), 'সংবাদ – আমাদের পুঠিয়া', 200);
      const description = cleanText(
        getStrField(fields, 'summary', 'content'),
        'আমাদের পুঠিয়া উপজেলার সর্বশেষ প্রকাশিত সংবাদ ও বিস্তারিত তথ্য বিবরণী।',
        200
      );
      const imageUrl = validateImageUrl(getStrField(fields, 'imageUrl', 'image'));
      const authorName = cleanText(getStrField(fields, 'authorName', 'author'), `${DEFAULT_SITE_NAME} প্রতিনিধি`, 80);
      const publishedTime = fields.publishedAt?.timestampValue || fields.createdAt?.timestampValue;
      const canonicalUrl = `${BASE_URL}/news/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title,
          description,
          imageUrl,
          canonicalUrl,
          badgeText: 'আমাদের পুঠিয়া সংবাদ',
          ctaText: 'আমাদের পুঠিয়া অ্যাপে সম্পূর্ণ সংবাদটি পড়ুন →',
          ogType: 'article',
          publishedTime,
          authorName,
        })
      );
    }

    // 2. SERVICE DIRECTORY OR DETAIL (/service/:serviceKey and /service/:serviceKey/:id)
    if (rawType === 'service') {
      const meta = SERVICE_META_MAP[serviceKey];
      if (!meta) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/services', 'সেবাটি পাওয়া যায়নি'));
      }

      if (!id) {
        const canonicalUrl = `${BASE_URL}/service/${encodeURIComponent(serviceKey)}`;
        res.statusCode = 200;
        return res.end(
          buildPreviewHtml({
            title: `${meta.label} – পুঠিয়া ডিরেক্টরি`,
            description: `পুঠিয়া উপজেলার সকল যাচাইকৃত ${meta.label} সংক্রান্ত তথ্য, ঠিকানা ও যোগাযোগ নম্বর।`,
            imageUrl: DEFAULT_FALLBACK_IMAGE,
            canonicalUrl,
            badgeText: meta.label,
            ctaText: `${meta.label} তালিকা দেখুন →`,
            ogType: 'website',
          })
        );
      }

      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml(`/service/${serviceKey}`, 'সেবার তথ্য পাওয়া যায়নি'));
      }

      let fields = await fetchFirestoreDoc(meta.collection, id);
      if (!fields && meta.collection === 'diagnostics') {
        fields = await fetchFirestoreDoc('diagnostic_centers', id);
      }
      if (!fields) {
        fields = await fetchFirestoreDoc('upazila_services', id);
      }

      if (!fields || !isPublicDoc(fields)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml(`/service/${serviceKey}`, 'সেবার তথ্য পাওয়া যায়নি'));
      }

      const itemTitle = cleanText(
        getStrField(fields, 'name', 'title', 'businessName', 'centerName', 'companyName', 'stationName', 'donorName'),
        meta.label,
        140
      );
      const itemSub = cleanText(
        getStrField(fields, 'description', 'subtitle', 'speciality', 'designation', 'chamberAddress', 'address', 'location'),
        `পুঠিয়া উপজেলার বিশ্বস্ত ${meta.label} সেবা ও যোগাযোগের বিস্তারিত তথ্য।`,
        200
      );
      const phone = getStrField(fields, 'phone', 'contactNumber', 'emergencyPhone');
      const fullDesc = phone ? `${itemSub} | যোগাযোগ: ${phone}` : itemSub;
      const imageUrl = validateImageUrl(getStrField(fields, 'imageUrl', 'image', 'photo', 'coverImage'));
      const canonicalUrl = `${BASE_URL}/service/${encodeURIComponent(serviceKey)}/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title: `${itemTitle} – ${meta.label}`,
          description: cleanText(fullDesc, itemSub, 200),
          imageUrl,
          canonicalUrl,
          badgeText: meta.label,
          ctaText: 'বিস্তারিত ও যোগাযোগ নম্বর দেখুন →',
          ogType: 'website',
        })
      );
    }

    // 3. PHOTO ALBUM (/photo-gallery/:id)
    if (rawType === 'album') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/photo-gallery', 'অ্যালবামটি পাওয়া যায়নি'));
      }

      const fields = await fetchFirestoreDoc('photo_albums', id);
      const status = (fields?.status?.stringValue || '').toLowerCase();
      if (!fields || (status && status !== 'approved' && status !== 'published')) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/photo-gallery', 'অ্যালবামটি পাওয়া যায়নি'));
      }

      const title = cleanText(getStrField(fields, 'title'), 'পুঠিয়া ফটো গ্যালারি', 160);
      const description = cleanText(
        getStrField(fields, 'description'),
        `${title} – পুঠিয়ার ঐতিহ্য ও সুন্দর মুহূর্তগুলোর ফটো অ্যালবাম।`,
        200
      );
      const imageUrl = validateImageUrl(getStrField(fields, 'coverImage', 'imageUrl', 'image'));
      const canonicalUrl = `${BASE_URL}/photo-gallery/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title,
          description,
          imageUrl,
          canonicalUrl,
          badgeText: 'পুঠিয়া ফটো গ্যালারি',
          ctaText: 'সম্পূর্ণ ফটো অ্যালবাম দেখুন →',
          ogType: 'article',
        })
      );
    }

    // 4. IMPORTANT PLACES (/important-places/:id)
    if (rawType === 'place') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/important-places', 'স্থানটি পাওয়া যায়নি'));
      }

      const fields = await fetchFirestoreDoc('important_places', id);
      const fallback = IMPORTANT_PLACES_FALLBACK[id];

      if (!fields && !fallback) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/important-places', 'স্থানটি পাওয়া যায়নি'));
      }

      const name = fields
        ? cleanText(getStrField(fields, 'name', 'title'), fallback?.name || 'পুঠিয়ার গুরুত্বপূর্ণ স্থান', 140)
        : fallback!.name;
      const desc = fields
        ? cleanText(getStrField(fields, 'desc', 'description', 'history'), fallback?.desc || `${name} – পুঠিয়া, রাজশাহী।`, 200)
        : fallback!.desc;
      const rawImg = fields ? getStrField(fields, 'image', 'imageUrl') || fallback?.image : fallback?.image;
      const imageUrl = validateImageUrl(rawImg);
      const canonicalUrl = `${BASE_URL}/important-places/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title: `${name} – পুঠিয়ার গুরুত্বপূর্ণ স্থান`,
          description: desc,
          imageUrl,
          canonicalUrl,
          badgeText: 'গুরুত্বপূর্ণ স্থান ও ঐতিহ্য',
          ctaText: 'বিস্তারিত তথ্য ও লোকেশন দেখুন →',
          ogType: 'article',
        })
      );
    }

    // 5. UNION DETAILS (/unions/:id)
    if (rawType === 'union') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/unions', 'ইউনিয়নের তথ্য পাওয়া যায়নি'));
      }

      const fields = await fetchFirestoreDoc('union_profiles', id);
      const fallback = UNION_FALLBACKS[id];

      if (!fields && !fallback) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/unions', 'ইউনিয়নের তথ্য পাওয়া যায়নি'));
      }

      const name = fields
        ? cleanText(getStrField(fields, 'name'), fallback?.name || 'পুঠিয়া ইউনিয়ন পরিষদ', 140)
        : fallback!.name;
      const about = fields
        ? cleanText(getStrField(fields, 'about', 'history'), fallback?.about || `${name} সম্পর্কিত বিস্তারিত তথ্য।`, 200)
        : fallback!.about;
      const canonicalUrl = `${BASE_URL}/unions/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title: `${name} – পুঠিয়া উপজেলা`,
          description: about,
          imageUrl: DEFAULT_FALLBACK_IMAGE,
          canonicalUrl,
          badgeText: 'ইউনিয়ন ও প্রশাসনিক তথ্য',
          ctaText: 'ইউনিয়ন প্রোফাইল ও যোগাযোগ দেখুন →',
          ogType: 'website',
        })
      );
    }

    // 6. CITIZEN PUBLIC PROFILE (/profile/:id or /citizen/:id)
    if (rawType === 'profile') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/', 'প্রোফাইলটি পাওয়া যায়নি'));
      }

      let fields = await fetchFirestoreDoc('users', id);
      if (!fields) {
        fields = await fetchFirestoreDoc('user_profiles', id);
      }

      if (!fields || !isPublicDoc(fields)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/', 'প্রোফাইলটি পাওয়া যায়নি'));
      }

      const name = cleanText(getStrField(fields, 'displayName', 'name', 'fullName'), 'নাগরিক প্রোফাইল – আমাদের পুঠিয়া', 120);
      const union = getStrField(fields, 'union', 'village', 'address');
      const bio = getStrField(fields, 'bio', 'profession', 'occupation');
      const description = cleanText(
        bio || (union ? `${name} (${union}) – আমাদের পুঠিয়া কমিউনিটি প্রোফাইল।` : ''),
        `${name} – আমাদের পুঠিয়া ডিজিটাল প্ল্যাটফর্মের নাগরিক প্রোফাইল।`,
        200
      );
      const imageUrl = validateImageUrl(getStrField(fields, 'photoURL', 'avatar', 'imageUrl'));
      const prefix = req.query?.routePrefix === 'citizen' ? 'citizen' : 'profile';
      const canonicalUrl = `${BASE_URL}/${prefix}/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title: `${name} – নাগরিক প্রোফাইল`,
          description,
          imageUrl,
          canonicalUrl,
          badgeText: 'নাগরিক প্রোফাইল',
          ctaText: 'প্রোফাইল দেখুন →',
          ogType: 'profile',
        })
      );
    }

    // 7. FOOTBALL HUB ITEMS (matches, tournaments, posters)
    if (rawType === 'football-match' || rawType === 'football-tournament' || rawType === 'football-poster') {
      if (!isValidId(id)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/football', 'ফুটবল তথ্য পাওয়া যায়নি'));
      }

      const colMap: Record<string, { collection: string; routePrefix: string; badge: string; fallbackTitle: string }> = {
        'football-match': {
          collection: 'footballMatches',
          routePrefix: '/football/matches',
          badge: 'ফুটবল ম্যাচ ও লাইভ স্কোর',
          fallbackTitle: 'পুঠিয়া ফুটবল ম্যাচ',
        },
        'football-tournament': {
          collection: 'footballTournaments',
          routePrefix: '/football/tournaments',
          badge: 'ফুটবল টুর্নামেন্ট',
          fallbackTitle: 'পুঠিয়া ফুটবল টুর্নামেন্ট',
        },
        'football-poster': {
          collection: 'footballPosters',
          routePrefix: '/football/posters',
          badge: 'টুর্নামেন্ট পোস্টার',
          fallbackTitle: 'পুঠিয়া ফুটবল পোস্টার',
        },
      };

      const cfg = colMap[rawType];
      const fields = await fetchFirestoreDoc(cfg.collection, id);
      if (!fields || !isPublicDoc(fields) || fields.isPublic?.booleanValue === false) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/football', 'ফুটবল তথ্য পাওয়া যায়নি'));
      }

      const homeTeam = getStrField(fields, 'homeTeamName', 'teamAName', 'homeTeam');
      const awayTeam = getStrField(fields, 'awayTeamName', 'teamBName', 'awayTeam');
      const matchHeadline = homeTeam && awayTeam ? `${homeTeam} vs ${awayTeam}` : '';
      const title = cleanText(getStrField(fields, 'title', 'name', 'matchTitle') || matchHeadline, cfg.fallbackTitle, 160);
      const description = cleanText(
        getStrField(fields, 'description', 'caption', 'venue', 'tournamentName'),
        `${title} – পুঠিয়া ফুটবল টুর্নামেন্ট হাবের লাইভ আপডেট ও বিস্তারিত।`,
        200
      );
      const imageUrl = validateImageUrl(getStrField(fields, 'posterUrl', 'bannerUrl', 'imageUrl', 'thumbnailUrl', 'logoUrl'));
      const canonicalUrl = `${BASE_URL}${cfg.routePrefix}/${encodeURIComponent(id)}`;

      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title,
          description,
          imageUrl,
          canonicalUrl,
          badgeText: cfg.badge,
          ctaText: 'বিস্তারিত ও লাইভ আপডেট দেখুন →',
          ogType: 'article',
        })
      );
    }

    // 8. STATIC PUBLIC PAGE PREVIEW (/api/og-preview?type=page&path=/history etc.)
    if (rawType === 'page') {
      const normalizedPath = pagePath.startsWith('/') ? pagePath.replace(/\/+$/, '') || '/' : `/${pagePath}`;
      const pageMeta = STATIC_PAGE_META[normalizedPath];
      if (!pageMeta) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.statusCode = 404;
        return res.end(buildNotFoundHtml('/', 'পেজটি পাওয়া যায়নি'));
      }

      const canonicalUrl = `${BASE_URL}${normalizedPath}`;
      res.statusCode = 200;
      return res.end(
        buildPreviewHtml({
          title: pageMeta.title,
          description: pageMeta.description,
          imageUrl: DEFAULT_FALLBACK_IMAGE,
          canonicalUrl,
          badgeText: pageMeta.badge,
          ctaText: 'আমাদের পুঠিয়া অ্যাপে দেখুন →',
          ogType: 'website',
        })
      );
    }

    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.statusCode = 404;
    return res.end(buildNotFoundHtml('/'));
  } catch (err: any) {
    console.error(`[OG-Preview] Error rendering preview type=${rawType} id=${id}:`, err?.message || err);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.statusCode = 500;
    return res.end(buildNotFoundHtml('/'));
  }
}
