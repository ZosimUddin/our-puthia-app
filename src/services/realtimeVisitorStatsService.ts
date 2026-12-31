import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  getCountFromServer,
} from 'firebase/firestore';
import { db } from '../firebase';
import { logAuditActivity } from './auditLogger';
import {
  getDhakaDateKey,
  getDhakaHour,
  parseTimestampMs,
} from './operationalAnalyticsService';

export interface DailyAnalyticsSummary {
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  label: string; // Short Bengali date label e.g. "৩১ ডিসে"
  fullLabel: string; // e.g. "৩১ ডিসেম্বর ২০২৬"
  pageViews: number;
  uniqueVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  newAccounts: number;
  peakOnline: number;
  devices: { mobile: number; desktop: number; tablet: number };
  referrers: Record<string, number>;
  hours: number[];
}

export interface SiteTotalsSnapshot {
  totalPageViews: number;
  totalVisitors: number;
  totalUniqueBrowsers: number;
  peakOnlineEver: number;
  peakOnlineEverDate: string;
  bestDayDate: string;
  bestDayViews: number;
  bestDayVisitors: number;
  devices: { mobile: number; desktop: number; tablet: number };
  lastUpdated: string;
  todayViews: number;
  todayVisitors: number;
  todayNewVisitors: number;
  todayReturningVisitors: number;
  todayPeakOnline: number;
  todayHours: number[];
  yesterdayViews: number;
  yesterdayVisitors: number;
}

export interface RecentSignupItem {
  id: string;
  name: string;
  role: string;
  union: string;
  photoURL: string;
  createdAt: string;
  createdAtMs: number;
  verified: boolean;
}

export interface AccountStatsSnapshot {
  totalAccounts: number;
  newToday: number;
  newYesterday: number;
  newLast7Days: number;
  newLast30Days: number;
  newThisMonth: number;
  recentSignups: RecentSignupItem[];
  roleCounts: { name: string; value: number }[];
  unionCounts: { name: string; value: number }[];
  dailySignupsMap: Record<string, number>;
}

export interface RankedMetricItem {
  name: string;
  path?: string;
  count: number;
}

export interface WordpressTrafficReport {
  dailyHistory: DailyAnalyticsSummary[];
  last7DaysViews: number;
  last7DaysVisitors: number;
  last30DaysViews: number;
  last30DaysVisitors: number;
  thisMonthViews: number;
  thisMonthVisitors: number;
  bestDay: { date: string; label: string; views: number; visitors: number };
  topPages: RankedMetricItem[];
  topReferrers: RankedMetricItem[];
  hourlyTotals: { hour: string; views: number }[];
  deviceTotals: { mobile: number; desktop: number; tablet: number };
  exactPageViewsCount: number;
  sampledFromPageViews: boolean;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBn = (v: number | string): string => String(v).replace(/\d/g, (d) => BN_DIGITS[+d]);

const BN_MONTHS_SHORT = [
  'জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে',
];

const BN_MONTHS_FULL = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

export function formatDhakaDateShort(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  return `${toBn(parts[2])} ${BN_MONTHS_SHORT[parts[1] - 1] || ''}`;
}

export function formatDhakaDateFull(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  return `${toBn(parts[2])} ${BN_MONTHS_FULL[parts[1] - 1] || ''} ${toBn(parts[0])}`;
}

function getDateKeyOffset(daysAgo: number): string {
  const ms = Date.now() - daysAgo * 24 * 60 * 60 * 1000;
  return getDhakaDateKey(ms);
}

function parseHoursMap(rawHours: any): number[] {
  const arr = new Array(24).fill(0);
  if (!rawHours || typeof rawHours !== 'object') return arr;
  for (let h = 0; h < 24; h++) {
    arr[h] = Number(rawHours[`h${h}`] ?? rawHours[String(h)] ?? 0) || 0;
  }
  return arr;
}

function emptyTotals(): SiteTotalsSnapshot {
  return {
    totalPageViews: 0,
    totalVisitors: 0,
    totalUniqueBrowsers: 0,
    peakOnlineEver: 0,
    peakOnlineEverDate: '',
    bestDayDate: '',
    bestDayViews: 0,
    bestDayVisitors: 0,
    devices: { mobile: 0, desktop: 0, tablet: 0 },
    lastUpdated: '',
    todayViews: 0,
    todayVisitors: 0,
    todayNewVisitors: 0,
    todayReturningVisitors: 0,
    todayPeakOnline: 0,
    todayHours: new Array(24).fill(0),
    yesterdayViews: 0,
    yesterdayVisitors: 0,
  };
}

/**
 * Real-time subscription to compact WordPress-style counter docs:
 * platform_analytics/site_totals, daily_today, and daily_yesterday.
 * Only 3 lightweight document listeners.
 */
export function subscribeToSiteTotals(
  callback: (snapshot: SiteTotalsSnapshot) => void
): () => void {
  const state: SiteTotalsSnapshot = emptyTotals();
  const todayKey = getDateKeyOffset(0);
  const yesterdayKey = getDateKeyOffset(1);

  const emit = () => callback({ ...state, devices: { ...state.devices }, todayHours: [...state.todayHours] });

  const unsubTotals = onSnapshot(
    doc(db, 'platform_analytics', 'site_totals'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        state.totalPageViews = Number(d.totalPageViews) || 0;
        state.totalVisitors = Number(d.totalVisitors) || 0;
        state.totalUniqueBrowsers = Number(d.totalUniqueBrowsers) || 0;
        state.peakOnlineEver = Number(d.peakOnlineEver) || 0;
        state.peakOnlineEverDate = String(d.peakOnlineEverDate || '');
        state.bestDayDate = String(d.bestDayDate || '');
        state.bestDayViews = Number(d.bestDayViews) || 0;
        state.bestDayVisitors = Number(d.bestDayVisitors) || 0;
        state.devices = {
          mobile: Number(d.devices?.mobile) || 0,
          desktop: Number(d.devices?.desktop) || 0,
          tablet: Number(d.devices?.tablet) || 0,
        };
        state.lastUpdated = String(d.lastUpdated || '');
      }
      emit();
    },
    (err) => {
      console.warn('site_totals listener error:', err);
    }
  );

  const unsubToday = onSnapshot(
    doc(db, 'platform_analytics', `daily_${todayKey}`),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        state.todayViews = Number(d.pageViews) || 0;
        state.todayVisitors = Number(d.uniqueVisitors) || 0;
        state.todayNewVisitors = Number(d.newVisitors) || 0;
        state.todayReturningVisitors = Number(d.returningVisitors) || 0;
        state.todayPeakOnline = Number(d.peakOnline) || 0;
        state.todayHours = parseHoursMap(d.hours);
      } else {
        state.todayViews = 0;
        state.todayVisitors = 0;
        state.todayNewVisitors = 0;
        state.todayReturningVisitors = 0;
        state.todayPeakOnline = 0;
        state.todayHours = new Array(24).fill(0);
      }
      emit();
    },
    (err) => {
      console.warn('daily today listener error:', err);
    }
  );

  const unsubYesterday = onSnapshot(
    doc(db, 'platform_analytics', `daily_${yesterdayKey}`),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        state.yesterdayViews = Number(d.pageViews) || 0;
        state.yesterdayVisitors = Number(d.uniqueVisitors) || 0;
      } else {
        state.yesterdayViews = 0;
        state.yesterdayVisitors = 0;
      }
      emit();
    },
    (err) => {
      console.warn('daily yesterday listener error:', err);
    }
  );

  return () => {
    unsubTotals();
    unsubToday();
    unsubYesterday();
  };
}

const syncedPeakRef = { date: '', todayPeak: 0, everPeak: 0 };

/**
 * Guarded write to persist peak concurrent online record to Firestore so
 * every admin sees the real shared peak instead of local browser storage.
 */
export async function syncPeakOnlineToFirestore(
  totalOnline: number,
  knownTodayPeak = 0,
  knownEverPeak = 0
): Promise<void> {
  if (totalOnline <= 0) return;
  const todayKey = getDateKeyOffset(0);
  if (syncedPeakRef.date !== todayKey) {
    syncedPeakRef.date = todayKey;
    syncedPeakRef.todayPeak = 0;
  }

  const effectiveTodayPeak = Math.max(knownTodayPeak, syncedPeakRef.todayPeak);
  const effectiveEverPeak = Math.max(knownEverPeak, syncedPeakRef.everPeak);

  const tasks: Promise<any>[] = [];
  if (totalOnline > effectiveTodayPeak) {
    syncedPeakRef.todayPeak = totalOnline;
    tasks.push(
      setDoc(
        doc(db, 'platform_analytics', `daily_${todayKey}`),
        {
          date: todayKey,
          peakOnline: totalOnline,
          lastUpdated: new Date().toISOString(),
        },
        { merge: true }
      )
    );
  }
  if (totalOnline > effectiveEverPeak) {
    syncedPeakRef.everPeak = totalOnline;
    tasks.push(
      setDoc(
        doc(db, 'platform_analytics', 'site_totals'),
        {
          peakOnlineEver: totalOnline,
          peakOnlineEverDate: todayKey,
          lastUpdated: new Date().toISOString(),
        },
        { merge: true }
      )
    );
  }
  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

function normalizeUserDoc(id: string, data: Record<string, any>): RecentSignupItem {
  const createdMs = parseTimestampMs(data.createdAt || data.registeredAt || data.joinedAt || data.updatedAt);
  const name = String(data.displayName || data.name || data.fullName || 'সম্মানিত নাগরিক').trim();
  const role = String(data.role || 'user').toLowerCase();
  const union = String(data.union || data.upazila || data.location || '').trim();
  const photoURL = String(data.photoURL || data.avatar || '').trim();
  const verified = Boolean(data.verified || data.isVerified || data.emailVerified);
  return {
    id,
    name: name || 'সম্মানিত নাগরিক',
    role,
    union: union || 'উল্লেখ নেই',
    photoURL,
    createdAt: createdMs > 0 ? new Date(createdMs).toISOString() : '',
    createdAtMs: createdMs,
    verified,
  };
}

function computeAccountStatsFromDocs(
  docs: RecentSignupItem[],
  exactTotal: number
): AccountStatsSnapshot {
  const todayKey = getDateKeyOffset(0);
  const yesterdayKey = getDateKeyOffset(1);
  const currentMonthPrefix = todayKey.slice(0, 7); // YYYY-MM

  const last7Keys = new Set<string>();
  const last30Keys = new Set<string>();
  for (let i = 0; i < 7; i++) last7Keys.add(getDateKeyOffset(i));
  for (let i = 0; i < 30; i++) last30Keys.add(getDateKeyOffset(i));

  let newToday = 0;
  let newYesterday = 0;
  let newLast7Days = 0;
  let newLast30Days = 0;
  let newThisMonth = 0;

  const roleMap = new Map<string, number>();
  const unionMap = new Map<string, number>();
  const dailySignupsMap: Record<string, number> = {};

  const ROLE_LABELS: Record<string, string> = {
    super_admin: 'সুপার অ্যাডমিন',
    admin: 'অ্যাডমিন',
    moderator: 'মডারেটর',
    editor: 'এডিটর',
    merchant: 'ব্যবসায়ী/মার্চেন্ট',
    vendor: 'ভেন্ডর',
    doctor: 'ডাক্তার',
    donor: 'রক্তদাতা',
    user: 'নাগরিক',
    citizen: 'নাগরিক',
  };

  docs.forEach((u) => {
    const roleLabel = ROLE_LABELS[u.role] || 'নাগরিক';
    roleMap.set(roleLabel, (roleMap.get(roleLabel) || 0) + 1);

    const unionLabel = u.union && u.union !== 'উল্লেখ নেই' ? u.union : 'অনির্ধারিত';
    unionMap.set(unionLabel, (unionMap.get(unionLabel) || 0) + 1);

    if (u.createdAtMs > 0) {
      const dk = getDhakaDateKey(u.createdAtMs);
      dailySignupsMap[dk] = (dailySignupsMap[dk] || 0) + 1;
      if (dk === todayKey) newToday += 1;
      if (dk === yesterdayKey) newYesterday += 1;
      if (last7Keys.has(dk)) newLast7Days += 1;
      if (last30Keys.has(dk)) newLast30Days += 1;
      if (dk.startsWith(currentMonthPrefix)) newThisMonth += 1;
    }
  });

  const sortedRecent = [...docs].sort((a, b) => b.createdAtMs - a.createdAtMs);

  return {
    totalAccounts: Math.max(exactTotal, docs.length),
    newToday,
    newYesterday,
    newLast7Days,
    newLast30Days,
    newThisMonth,
    recentSignups: sortedRecent.slice(0, 25),
    roleCounts: Array.from(roleMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value),
    unionCounts: Array.from(unionMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10),
    dailySignupsMap,
  };
}

/**
 * Real-time subscription to total accounts + new signups (today / 7d / 30d / month)
 * + recent signup list. Uses getCountFromServer for exact total count.
 */
export function subscribeToAccountStats(
  callback: (snapshot: AccountStatsSnapshot) => void
): () => void {
  let exactTotal = 0;
  let lastDocs: RecentSignupItem[] = [];
  let isDisposed = false;

  const emit = () => {
    if (isDisposed) return;
    callback(computeAccountStatsFromDocs(lastDocs, exactTotal));
  };

  // Exact total user count from server aggregation (counts docs even without createdAt)
  getCountFromServer(collection(db, 'users'))
    .then((countSnap) => {
      exactTotal = countSnap.data().count;
      emit();
    })
    .catch((err) => {
      console.debug('users getCountFromServer fallback:', err);
    });

  let fallbackUnsub: (() => void) | null = null;

  const orderedQuery = query(
    collection(db, 'users'),
    orderBy('createdAt', 'desc'),
    limit(250)
  );

  const unsub = onSnapshot(
    orderedQuery,
    (snap) => {
      const items: RecentSignupItem[] = [];
      snap.forEach((docSnap) => {
        items.push(normalizeUserDoc(docSnap.id, docSnap.data() || {}));
      });
      if (items.length > 0) {
        lastDocs = items;
        if (items.length > exactTotal) exactTotal = items.length;
        emit();
      } else if (!fallbackUnsub) {
        // Fallback if existing user docs lack createdAt index field
        fallbackUnsub = onSnapshot(
          query(collection(db, 'users'), limit(250)),
          (fbSnap) => {
            const fbItems: RecentSignupItem[] = [];
            fbSnap.forEach((docSnap) => {
              fbItems.push(normalizeUserDoc(docSnap.id, docSnap.data() || {}));
            });
            lastDocs = fbItems;
            if (fbItems.length > exactTotal) exactTotal = fbItems.length;
            emit();
          },
          () => {}
        );
      }
    },
    (err) => {
      console.warn('users ordered listener error, trying unordered:', err);
      if (!fallbackUnsub) {
        fallbackUnsub = onSnapshot(
          query(collection(db, 'users'), limit(250)),
          (fbSnap) => {
            const fbItems: RecentSignupItem[] = [];
            fbSnap.forEach((docSnap) => {
              fbItems.push(normalizeUserDoc(docSnap.id, docSnap.data() || {}));
            });
            lastDocs = fbItems;
            if (fbItems.length > exactTotal) exactTotal = fbItems.length;
            emit();
          },
          () => {}
        );
      }
    }
  );

  return () => {
    isDisposed = true;
    unsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

/**
 * Fetches 30-day WordPress-style traffic report directly from Firestore:
 * combines real daily_YYYY-MM-DD counters with real page_views history backfill.
 */
export async function fetchWordpressTrafficReport(
  dailySignupsMap: Record<string, number> = {}
): Promise<WordpressTrafficReport> {
  const days = 30;
  const dateKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    dateKeys.push(getDateKeyOffset(i));
  }

  const dailyPromises = dateKeys.map((dk) =>
    getDoc(doc(db, 'platform_analytics', `daily_${dk}`)).catch(() => null)
  );

  const [dailySnaps, pvSnap, pvCountSnap] = await Promise.all([
    Promise.all(dailyPromises),
    getDocs(query(collection(db, 'page_views'), orderBy('timestamp', 'desc'), limit(1500))).catch(
      () => null
    ),
    getCountFromServer(collection(db, 'page_views')).catch(() => null),
  ]);

  const dailyDocMap = new Map<string, DailyAnalyticsSummary>();
  dateKeys.forEach((dk, idx) => {
    const snap = dailySnaps[idx];
    const d = snap && snap.exists() ? snap.data() : null;
    dailyDocMap.set(dk, {
      date: dk,
      label: formatDhakaDateShort(dk),
      fullLabel: formatDhakaDateFull(dk),
      pageViews: Number(d?.pageViews) || 0,
      uniqueVisitors: Number(d?.uniqueVisitors) || 0,
      newVisitors: Number(d?.newVisitors) || 0,
      returningVisitors: Number(d?.returningVisitors) || 0,
      newAccounts: dailySignupsMap[dk] || 0,
      peakOnline: Number(d?.peakOnline) || 0,
      devices: {
        mobile: Number(d?.devices?.mobile) || 0,
        desktop: Number(d?.devices?.desktop) || 0,
        tablet: Number(d?.devices?.tablet) || 0,
      },
      referrers: d?.referrers && typeof d.referrers === 'object' ? { ...d.referrers } : {},
      hours: parseHoursMap(d?.hours),
    });
  });

  // Track page_views aggregation for top pages, referrers, hourly, and honest backfill
  const pvCountByDay = new Map<string, number>();
  const pvUsersByDay = new Map<string, Set<string>>();
  const pageMap = new Map<string, number>();
  const referrerMap = new Map<string, number>();
  const hourlyMap = new Array(24).fill(0);
  const deviceCounts = { mobile: 0, desktop: 0, tablet: 0 };

  let pvDocCount = 0;
  pvSnap?.forEach((docSnap) => {
    pvDocCount += 1;
    const d = docSnap.data();
    const path = String(d.path || '/').split('?')[0];
    pageMap.set(path, (pageMap.get(path) || 0) + 1);

    const ref = String(d.referrer || 'Direct').trim() || 'Direct';
    if (ref !== 'Internal') {
      referrerMap.set(ref, (referrerMap.get(ref) || 0) + 1);
    }

    const devType = String(d.deviceType || '').toLowerCase();
    const rawDev = String(d.device || '').toLowerCase();
    if (devType === 'mobile' || (!devType && /mobile|android|iphone|ipod/.test(rawDev))) {
      deviceCounts.mobile += 1;
    } else if (devType === 'tablet' || (!devType && /ipad|tablet/.test(rawDev))) {
      deviceCounts.tablet += 1;
    } else {
      deviceCounts.desktop += 1;
    }

    const ts = parseTimestampMs(d.timestamp);
    if (ts > 0) {
      const dk = typeof d.dateKey === 'string' && d.dateKey ? d.dateKey : getDhakaDateKey(ts);
      pvCountByDay.set(dk, (pvCountByDay.get(dk) || 0) + 1);

      const uid = String(d.userId || '').trim();
      if (uid && uid !== 'anonymous') {
        if (!pvUsersByDay.has(dk)) pvUsersByDay.set(dk, new Set());
        pvUsersByDay.get(dk)!.add(uid);
      }

      const h = getDhakaHour(ts);
      hourlyMap[h] += 1;
    }
  });

  // Merge real daily_* counters with honest backfill from page_views if a day's counter is missing/lower
  const dailyHistory: DailyAnalyticsSummary[] = dateKeys.map((dk) => {
    const entry = dailyDocMap.get(dk)!;
    const pvForDay = pvCountByDay.get(dk) || 0;
    const pvUniqueEstimate = Math.max(
      pvUsersByDay.get(dk)?.size || 0,
      entry.uniqueVisitors,
      pvForDay > 0 && entry.uniqueVisitors === 0 ? 1 : 0
    );

    const mergedViews = Math.max(entry.pageViews, pvForDay);
    const mergedUnique = entry.uniqueVisitors > 0 ? entry.uniqueVisitors : pvUniqueEstimate;

    return {
      ...entry,
      pageViews: mergedViews,
      uniqueVisitors: mergedUnique,
      newAccounts: dailySignupsMap[dk] || 0,
    };
  });

  // Aggregate referrer totals from daily docs if richer
  const dailyRefAgg = new Map<string, number>();
  dailyHistory.forEach((day) => {
    Object.entries(day.referrers || {}).forEach(([k, v]) => {
      dailyRefAgg.set(k, (dailyRefAgg.get(k) || 0) + (Number(v) || 0));
    });
  });

  const finalRefMap = dailyRefAgg.size > 0 ? dailyRefAgg : referrerMap;
  const topReferrers: RankedMetricItem[] = Array.from(finalRefMap.entries())
    .map(([name, count]) => ({ name, count }))
    .filter((x) => x.count > 0 && x.name !== 'Internal')
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const topPages: RankedMetricItem[] = Array.from(pageMap.entries())
    .map(([path, count]) => ({ name: path, path, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  // Merge hourly distribution from daily docs if available, otherwise page_views
  const dailyHoursSum = new Array(24).fill(0);
  dailyHistory.forEach((day) => {
    day.hours.forEach((val, h) => {
      dailyHoursSum[h] += val;
    });
  });
  const hasDailyHours = dailyHoursSum.some((v) => v > 0);
  const hourlyTotals = (hasDailyHours ? dailyHoursSum : hourlyMap).map((views, h) => ({
    hour: `${toBn(String(h).padStart(2, '0'))}:০০`,
    views,
  }));

  const currentMonthPrefix = getDateKeyOffset(0).slice(0, 7);
  const last7Slice = dailyHistory.slice(-7);

  const last7DaysViews = last7Slice.reduce((s, d) => s + d.pageViews, 0);
  const last7DaysVisitors = last7Slice.reduce((s, d) => s + d.uniqueVisitors, 0);
  const last30DaysViews = dailyHistory.reduce((s, d) => s + d.pageViews, 0);
  const last30DaysVisitors = dailyHistory.reduce((s, d) => s + d.uniqueVisitors, 0);
  const thisMonthViews = dailyHistory
    .filter((d) => d.date.startsWith(currentMonthPrefix))
    .reduce((s, d) => s + d.pageViews, 0);
  const thisMonthVisitors = dailyHistory
    .filter((d) => d.date.startsWith(currentMonthPrefix))
    .reduce((s, d) => s + d.uniqueVisitors, 0);

  let bestDay = { date: '', label: '—', views: 0, visitors: 0 };
  dailyHistory.forEach((d) => {
    if (d.pageViews > bestDay.views || (d.pageViews === bestDay.views && d.uniqueVisitors > bestDay.visitors)) {
      bestDay = {
        date: d.date,
        label: d.fullLabel,
        views: d.pageViews,
        visitors: d.uniqueVisitors,
      };
    }
  });

  const exactPageViewsCount = Math.max(pvCountSnap?.data().count || 0, pvDocCount);

  return {
    dailyHistory,
    last7DaysViews,
    last7DaysVisitors,
    last30DaysViews,
    last30DaysVisitors,
    thisMonthViews,
    thisMonthVisitors,
    bestDay,
    topPages,
    topReferrers,
    hourlyTotals,
    deviceTotals: deviceCounts,
    exactPageViewsCount,
    sampledFromPageViews: pvDocCount >= 1500,
  };
}

/**
 * Admin reconciliation action: recalculates site_totals from real Firestore
 * page_views and daily_* records so older pre-upgrade traffic is included honestly.
 */
export async function recalculateWordpressStats(): Promise<{
  totalPageViews: number;
  totalVisitors: number;
  bestDayViews: number;
  bestDayDate: string;
}> {
  const [existingTotalsSnap, pvCountSnap, pvSnap] = await Promise.all([
    getDoc(doc(db, 'platform_analytics', 'site_totals')).catch(() => null),
    getCountFromServer(collection(db, 'page_views')).catch(() => null),
    getDocs(query(collection(db, 'page_views'), orderBy('timestamp', 'desc'), limit(2000))).catch(() => null),
  ]);

  const existing = existingTotalsSnap?.exists() ? existingTotalsSnap.data() : {};
  const exactPvTotal = pvCountSnap?.data().count || 0;

  const dayPv = new Map<string, number>();
  const dayUsers = new Map<string, Set<string>>();
  pvSnap?.forEach((docSnap) => {
    const d = docSnap.data();
    const ts = parseTimestampMs(d.timestamp);
    if (ts <= 0) return;
    const dk = typeof d.dateKey === 'string' && d.dateKey ? d.dateKey : getDhakaDateKey(ts);
    dayPv.set(dk, (dayPv.get(dk) || 0) + 1);
    const uid = String(d.userId || '').trim();
    if (uid && uid !== 'anonymous') {
      if (!dayUsers.has(dk)) dayUsers.set(dk, new Set());
      dayUsers.get(dk)!.add(uid);
    }
  });

  let bestDayDate = String(existing?.bestDayDate || '');
  let bestDayViews = Number(existing?.bestDayViews) || 0;
  let bestDayVisitors = Number(existing?.bestDayVisitors) || 0;
  let computedVisitorDays = 0;

  dayPv.forEach((views, dk) => {
    const uv = Math.max(dayUsers.get(dk)?.size || 0, views > 0 ? 1 : 0);
    computedVisitorDays += uv;
    if (views > bestDayViews) {
      bestDayViews = views;
      bestDayDate = dk;
      bestDayVisitors = uv;
    }
  });

  const totalPageViews = Math.max(Number(existing?.totalPageViews) || 0, exactPvTotal, pvSnap?.size || 0);
  const totalVisitors = Math.max(Number(existing?.totalVisitors) || 0, computedVisitorDays);

  await setDoc(
    doc(db, 'platform_analytics', 'site_totals'),
    {
      totalPageViews,
      totalVisitors,
      bestDayDate,
      bestDayViews,
      bestDayVisitors,
      lastUpdated: new Date().toISOString(),
    },
    { merge: true }
  );

  await logAuditActivity({
    action: 'RECALCULATE_VISITOR_STATS',
    category: 'system',
    details: `WordPress-style visitor stats reconciled from real Firestore records: ${totalPageViews} views, ${totalVisitors} visitors`,
    newState: { totalPageViews, totalVisitors, bestDayDate, bestDayViews },
  });

  return { totalPageViews, totalVisitors, bestDayViews, bestDayDate };
}
