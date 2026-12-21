import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  increment,
  getDocs,
  where
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { logAuditActivity } from './auditLogger';

export interface DailyTrafficPoint {
  name: string;
  visitors: number;
  searches: number;
  services: number;
}

export interface ServiceDemandPoint {
  name: string;
  value: number;
  color: string;
}

export interface OperationalAnalyticsData {
  monthlyVisitors: number;
  weeklySearches: number;
  engagementRate: string;
  satisfactionScore: number;
  reviewsCount: number;
  monthlyGrowthPercent: number;
  dailyTraffic: DailyTrafficPoint[];
  serviceDemands: ServiceDemandPoint[];
  lastUpdated: string;
}

const BENGALI_DAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];

const buildEmptyDailyTraffic = (): DailyTrafficPoint[] => {
  const result: DailyTrafficPoint[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    result.push({
      name: BENGALI_DAYS[d.getDay()],
      visitors: 0,
      searches: 0,
      services: 0,
    });
  }
  return result;
};

// Honest zero-baseline state (no fabricated numbers)
export const DEFAULT_OPERATIONAL_ANALYTICS: OperationalAnalyticsData = {
  monthlyVisitors: 0,
  weeklySearches: 0,
  engagementRate: "0.0%",
  satisfactionScore: 0,
  reviewsCount: 0,
  monthlyGrowthPercent: 0,
  dailyTraffic: buildEmptyDailyTraffic(),
  serviceDemands: [],
  lastUpdated: new Date().toISOString(),
};

const ANALYTICS_DOC_REF = doc(db, 'platform_analytics', 'live_metrics');

const parseTimestampMs = (raw: any): number => {
  if (!raw) return 0;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof raw.seconds === 'number') return raw.seconds * 1000;
  return 0;
};

const getDayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

const classifyServicePath = (path: string): { label: string; color: string } => {
  const p = (path || '').toLowerCase();
  if (/doctor|hospital|clinic|pharmacy|blood|ambulance|diagnostic|vaccin|medicine|health/.test(p)) {
    return { label: "স্বাস্থ্য ও রক্ত", color: "#10b981" };
  }
  if (/business|market|shop|haat|entrepreneur|nursery|parlor|restaurant|hotel|petrol/.test(p)) {
    return { label: "ব্যবসা ও হাট", color: "#3b82f6" };
  }
  if (/govt|union|police|fire|emergency|officer|lawyer|digital|electricity/.test(p)) {
    return { label: "জরুরি প্রশাসন", color: "#f59e0b" };
  }
  if (/rent|house|land|real-estate|flat/.test(p)) {
    return { label: "বাসা ও আবাসন", color: "#8b5cf6" };
  }
  return { label: "অন্যান্য সেবা", color: "#ec4899" };
};

const normalizeAnalyticsData = (raw?: Record<string, any>): OperationalAnalyticsData => {
  if (!raw) return { ...DEFAULT_OPERATIONAL_ANALYTICS, dailyTraffic: buildEmptyDailyTraffic() };
  return {
    monthlyVisitors: Number(raw.monthlyVisitors) || 0,
    weeklySearches: Number(raw.weeklySearches) || 0,
    engagementRate: typeof raw.engagementRate === 'string' && raw.engagementRate ? raw.engagementRate : "0.0%",
    satisfactionScore: Number(raw.satisfactionScore) || 0,
    reviewsCount: Number(raw.reviewsCount) || 0,
    monthlyGrowthPercent: Number(raw.monthlyGrowthPercent) || 0,
    dailyTraffic: Array.isArray(raw.dailyTraffic) && raw.dailyTraffic.length > 0
      ? raw.dailyTraffic
      : buildEmptyDailyTraffic(),
    serviceDemands: Array.isArray(raw.serviceDemands) ? raw.serviceDemands : [],
    lastUpdated: raw.lastUpdated || new Date().toISOString(),
  };
};

/**
 * Computes real operational analytics strictly from actual Firestore documents.
 */
async function computeRealAnalyticsFromFirestore(): Promise<OperationalAnalyticsData> {
  const now = new Date();
  const nowMs = now.getTime();
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const sixtyDaysAgoMs = nowMs - 60 * 24 * 60 * 60 * 1000;
  const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  const [pvSnap, searchSnap, citizenRevSnap, revSnap] = await Promise.all([
    getDocs(query(collection(db, 'page_views'), orderBy('timestamp', 'desc'), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'search_events'), orderBy('timestamp', 'desc'), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'citizen_reviews'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'reviews'), limit(500))).catch(() => null),
  ]);

  // Build rolling 7-day buckets ending today
  const dayBuckets: DailyTrafficPoint[] = [];
  const dayKeyToIndex = new Map<string, number>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    dayKeyToIndex.set(getDayKey(d.getTime()), dayBuckets.length);
    dayBuckets.push({
      name: BENGALI_DAYS[d.getDay()],
      visitors: 0,
      searches: 0,
      services: 0,
    });
  }

  let current30dViews = 0;
  let prev30dViews = 0;
  let serviceClicks30d = 0;
  const demandCounts = new Map<string, { value: number; color: string }>();

  pvSnap?.forEach((docSnap) => {
    const d = docSnap.data();
    const ts = parseTimestampMs(d.timestamp);
    const path = String(d.path || '/');
    if (ts >= thirtyDaysAgoMs || ts === 0) {
      current30dViews += 1;
      const isServiceRoute = path !== '/' && !path.startsWith('/admin') && !path.startsWith('/super-admin');
      if (isServiceRoute) {
        serviceClicks30d += 1;
        const cat = classifyServicePath(path);
        const existing = demandCounts.get(cat.label);
        if (existing) {
          existing.value += 1;
        } else {
          demandCounts.set(cat.label, { value: 1, color: cat.color });
        }
      }
      if (ts > 0) {
        const idx = dayKeyToIndex.get(getDayKey(ts));
        if (idx !== undefined) {
          dayBuckets[idx].visitors += 1;
          if (isServiceRoute) dayBuckets[idx].services += 1;
        }
      }
    } else if (ts >= sixtyDaysAgoMs && ts < thirtyDaysAgoMs) {
      prev30dViews += 1;
    }
  });

  let weeklySearches = 0;
  let monthlySearches = 0;
  searchSnap?.forEach((docSnap) => {
    const d = docSnap.data();
    const ts = parseTimestampMs(d.timestamp);
    if (ts >= thirtyDaysAgoMs || ts === 0) monthlySearches += 1;
    if (ts >= sevenDaysAgoMs || ts === 0) weeklySearches += 1;
    if (ts > 0) {
      const idx = dayKeyToIndex.get(getDayKey(ts));
      if (idx !== undefined) {
        dayBuckets[idx].searches += 1;
      }
    }
  });

  // Combine citizen_reviews and reviews for real satisfaction rating
  let totalReviews = 0;
  let ratingSum = 0;
  const seenReviewIds = new Set<string>();
  const collectReview = (docSnap: any) => {
    if (seenReviewIds.has(docSnap.id)) return;
    seenReviewIds.add(docSnap.id);
    const r = Number(docSnap.data()?.rating);
    if (r >= 1 && r <= 5) {
      totalReviews += 1;
      ratingSum += r;
    }
  };
  citizenRevSnap?.forEach(collectReview);
  revSnap?.forEach(collectReview);

  const satisfactionScore = totalReviews > 0 ? Number((ratingSum / totalReviews).toFixed(1)) : 0;

  // Real engagement rate = (service clicks + monthly searches + reviews) / monthly views
  const activeInteractions = serviceClicks30d + monthlySearches + totalReviews;
  const rawEngagement = current30dViews > 0
    ? Math.min(100, (activeInteractions / current30dViews) * 100)
    : 0;
  const engagementRate = `${rawEngagement.toFixed(1)}%`;

  // Real 30d growth percentage
  const monthlyGrowthPercent = prev30dViews > 0
    ? Number((((current30dViews - prev30dViews) / prev30dViews) * 100).toFixed(1))
    : 0;

  // Real demand percentages
  const totalDemandHits = Array.from(demandCounts.values()).reduce((sum, item) => sum + item.value, 0);
  const serviceDemands: ServiceDemandPoint[] = totalDemandHits > 0
    ? Array.from(demandCounts.entries())
        .map(([name, info]) => ({
          name,
          value: Math.max(1, Math.round((info.value / totalDemandHits) * 100)),
          color: info.color,
        }))
        .sort((a, b) => b.value - a.value)
    : [];

  return {
    monthlyVisitors: current30dViews,
    weeklySearches,
    engagementRate,
    satisfactionScore,
    reviewsCount: totalReviews,
    monthlyGrowthPercent,
    dailyTraffic: dayBuckets,
    serviceDemands,
    lastUpdated: now.toISOString(),
  };
}

/**
 * Ensures live metrics document exists using real computed data (never fake baselines).
 */
export async function initializeAnalyticsIfMissing(): Promise<OperationalAnalyticsData> {
  try {
    const docSnap = await getDoc(ANALYTICS_DOC_REF);
    if (docSnap.exists()) {
      return normalizeAnalyticsData(docSnap.data());
    }
    const realData = await computeRealAnalyticsFromFirestore();
    await setDoc(ANALYTICS_DOC_REF, realData, { merge: true });
    return realData;
  } catch (error) {
    console.warn('Could not read/initialize live analytics:', error);
    return { ...DEFAULT_OPERATIONAL_ANALYTICS, dailyTraffic: buildEmptyDailyTraffic() };
  }
}

/**
 * Subscribes to real-time updates of operational analytics from Firestore.
 */
export function subscribeToOperationalAnalytics(
  callback: (data: OperationalAnalyticsData) => void
): () => void {
  const unsubscribe = onSnapshot(
    ANALYTICS_DOC_REF,
    (docSnap) => {
      if (docSnap.exists()) {
        callback(normalizeAnalyticsData(docSnap.data()));
      } else {
        callback({ ...DEFAULT_OPERATIONAL_ANALYTICS, dailyTraffic: buildEmptyDailyTraffic() });
      }
    },
    (error) => {
      console.warn("Analytics real-time listener error:", error);
      callback({ ...DEFAULT_OPERATIONAL_ANALYTICS, dailyTraffic: buildEmptyDailyTraffic() });
    }
  );

  return unsubscribe;
}

/**
 * Record a real page view in Firestore (throttled per path per session).
 */
export async function trackRealtimePageView(path: string, userId?: string): Promise<void> {
  try {
    const cleanPath = (path || '/').split('?')[0];
    if (
      cleanPath.startsWith('/admin') ||
      cleanPath.startsWith('/super-admin') ||
      cleanPath.startsWith('/superadmin')
    ) {
      return;
    }

    if (typeof navigator !== 'undefined' && /Lighthouse|Googlebot|Chrome-Lighthouse|PageSpeed|insights/i.test(navigator.userAgent || '')) {
      return;
    }

    const sessionKey = `puthia_pv_${cleanPath}`;
    if (typeof sessionStorage !== 'undefined') {
      if (sessionStorage.getItem(sessionKey)) return;
      sessionStorage.setItem(sessionKey, '1');
    }

    const today = new Date();
    const pvRef = doc(collection(db, 'page_views'));
    await setDoc(pvRef, {
      id: pvRef.id,
      path: cleanPath,
      userId: userId || 'anonymous',
      timestamp: today.toISOString(),
      device: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : 'browser'
    });

    await setDoc(
      ANALYTICS_DOC_REF,
      {
        monthlyVisitors: increment(1),
        lastUpdated: today.toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    console.debug('trackRealtimePageView error:', error);
  }
}

/**
 * Record a real search query in Firestore and update live search counter.
 */
export async function trackRealtimeSearch(queryStr: string, userId?: string): Promise<void> {
  try {
    const trimmed = (queryStr || '').trim();
    if (trimmed.length < 2) return;

    const today = new Date();
    const searchRef = doc(collection(db, 'search_events'));
    await setDoc(searchRef, {
      id: searchRef.id,
      query: trimmed.slice(0, 120),
      userId: userId || 'anonymous',
      timestamp: today.toISOString()
    });

    await setDoc(
      ANALYTICS_DOC_REF,
      {
        weeklySearches: increment(1),
        lastUpdated: today.toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    console.debug('trackRealtimeSearch error:', error);
  }
}

/**
 * Submit a real citizen review and update live satisfaction score strictly from real reviews.
 */
export async function submitCitizenReview(review: {
  rating: number;
  comment?: string;
  userName?: string;
  category?: string;
}): Promise<void> {
  const currentUserId = auth.currentUser?.uid || 'anonymous';
  const currentUserName = auth.currentUser?.displayName || review.userName || 'সম্মানিত নাগরিক';
  const today = new Date();

  const reviewRef = doc(collection(db, 'citizen_reviews'));
  await setDoc(reviewRef, {
    id: reviewRef.id,
    userId: currentUserId,
    userName: currentUserName,
    rating: review.rating,
    comment: review.comment || '',
    category: review.category || 'নাগরিক সেবা',
    createdAt: today.toISOString()
  });

  try {
    const realData = await computeRealAnalyticsFromFirestore();
    await setDoc(ANALYTICS_DOC_REF, realData, { merge: true });
  } catch (e) {
    console.warn("Could not update review score in analytics doc:", e);
  }
}

/**
 * Super Admin action to strictly recalculate live operational metrics from real Firestore collections.
 */
export async function recalculateOperationalMetrics(): Promise<OperationalAnalyticsData> {
  const updatedData = await computeRealAnalyticsFromFirestore();
  await setDoc(ANALYTICS_DOC_REF, updatedData);

  await logAuditActivity({
    action: 'UPDATE_OPERATIONAL_ANALYTICS',
    category: 'system',
    details: 'Super Admin synchronized operational analytics directly from live Firestore data',
    newState: {
      monthlyVisitors: updatedData.monthlyVisitors,
      weeklySearches: updatedData.weeklySearches,
      reviewsCount: updatedData.reviewsCount,
      satisfactionScore: updatedData.satisfactionScore,
    }
  });

  return updatedData;
}
