import { db, auth } from '../firebase';
import {
  collection,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  updateDoc
} from 'firebase/firestore';

export type PresenceStatus = 'online' | 'idle' | 'away' | 'disconnected';
export type DeviceType = 'mobile' | 'tablet' | 'desktop';
export type UserRoleType = 'super_admin' | 'admin' | 'moderator' | 'editor' | 'user' | 'guest';

export interface PageHistoryEntry {
  path: string;
  title: string;
  enteredAt: string;
}

export interface UserPresence {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar: string;
  role: UserRoleType;
  currentPath: string;
  pageTitle: string;
  deviceType: DeviceType;
  browser: string;
  os: string;
  location: string;
  status: PresenceStatus;
  lastSeenAt: string;
  startedAt: string;
  durationSeconds: number;
  isRegistered: boolean;
  isNewVisitor?: boolean;
  pageViewsInSession?: number;
  pageHistory?: PageHistoryEntry[];
  referrer?: string;
  referrerUrl?: string;
  language?: string;
  timezone?: string;
  networkType?: string;
  lastAction?: string;
  isKicked?: boolean;
  kickReason?: string;
  broadcastAlert?: string;
  broadcastId?: string;
  broadcastAt?: string;
  screenResolution?: string;
}

export interface BreakdownItem {
  name: string;
  count: number;
}

export interface PresenceSummaryStats {
  totalOnline: number;
  onlineCount: number;
  idleCount: number;
  awayCount: number;
  registeredUsers: number;
  guestVisitors: number;
  adminsOnline: number;
  newVisitors: number;
  returningVisitors: number;
  mobileCount: number;
  desktopCount: number;
  tabletCount: number;
  avgDurationSeconds: number;
  totalSessionPageViews: number;
  topPages: { path: string; title: string; count: number }[];
  locations: BreakdownItem[];
  browsers: BreakdownItem[];
  operatingSystems: BreakdownItem[];
  referrers: BreakdownItem[];
  peakOnlineToday: number;
}

export interface RecentPageViewEntry {
  id: string;
  path: string;
  userId?: string;
  timestamp: string;
}

export interface RecentSearchEntry {
  id: string;
  query: string;
  userId?: string;
  timestamp: string;
}

interface TrackedUserInfo {
  name?: string;
  email?: string;
  role?: string;
  avatar?: string;
}

// Helpers to detect browser, OS, and device
function detectDevice(): { deviceType: DeviceType; browser: string; os: string; networkType: string } {
  if (typeof window === 'undefined') {
    return { deviceType: 'desktop', browser: 'Unknown', os: 'Unknown', networkType: 'unknown' };
  }
  const ua = navigator.userAgent || '';

  let deviceType: DeviceType = 'desktop';
  if (/ipad|tablet|playbook|silk/i.test(ua)) deviceType = 'tablet';
  else if (/mobile|android|iphone|ipod|blackberry|iemobile|opera mini/i.test(ua)) deviceType = 'mobile';

  let browser = 'Other';
  if (ua.includes('SamsungBrowser')) browser = 'Samsung';
  else if (ua.includes('UCBrowser')) browser = 'UC Browser';
  else if (ua.includes('Edg')) browser = 'Edge';
  else if (ua.includes('OPR') || ua.includes('Opera')) browser = 'Opera';
  else if (ua.includes('Firefox')) browser = 'Firefox';
  else if (ua.includes('Chrome') && !ua.includes('Edg')) browser = 'Chrome';
  else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';

  let os = 'Other';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/macintosh|mac os x/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  const navConn = (navigator as any)?.connection;
  const networkType = navConn?.effectiveType ? String(navConn.effectiveType).toUpperCase() : '—';

  return { deviceType, browser, os, networkType };
}

function detectReferrerSource(): { source: string; url: string } {
  if (typeof window === 'undefined') return { source: 'Direct', url: '' };
  const ref = document.referrer || '';
  if (!ref) return { source: 'Direct', url: '' };
  try {
    const parsed = new URL(ref);
    const host = parsed.hostname.toLowerCase();
    if (host === window.location.hostname.toLowerCase()) return { source: 'Internal', url: ref.slice(0, 300) };
    if (host.includes('facebook') || host.includes('fb.')) return { source: 'Facebook', url: ref.slice(0, 300) };
    if (host.includes('google')) return { source: 'Google', url: ref.slice(0, 300) };
    if (host.includes('youtube') || host.includes('youtu.be')) return { source: 'YouTube', url: ref.slice(0, 300) };
    if (host.includes('whatsapp') || host.includes('wa.me')) return { source: 'WhatsApp', url: ref.slice(0, 300) };
    if (host.includes('t.me') || host.includes('telegram')) return { source: 'Telegram', url: ref.slice(0, 300) };
    if (host.includes('bing') || host.includes('yahoo') || host.includes('duckduckgo')) return { source: 'Search', url: ref.slice(0, 300) };
    return { source: host.replace(/^www\./, ''), url: ref.slice(0, 300) };
  } catch {
    return { source: 'Referral', url: ref.slice(0, 300) };
  }
}

function isNewVisitorSession(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const flagKey = 'amader_puthia_visitor_flag';
    const sessionCheckedKey = 'amader_puthia_is_new_session';
    const cached = sessionStorage.getItem(sessionCheckedKey);
    if (cached !== null) return cached === '1';

    const seenBefore = localStorage.getItem(flagKey) === '1';
    localStorage.setItem(flagKey, '1');
    sessionStorage.setItem(sessionCheckedKey, seenBefore ? '0' : '1');
    return !seenBefore;
  } catch {
    return true;
  }
}

function getOrCreateSessionId(forceReset = false): string {
  if (typeof window === 'undefined') return 'sess_ssr';
  const storageKey = 'amader_puthia_session_id';
  let id = forceReset ? null : sessionStorage.getItem(storageKey);
  if (!id || !/^sess_[a-zA-Z0-9_]+$/.test(id)) {
    id = 'sess_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now().toString(36);
    sessionStorage.setItem(storageKey, id);
  }
  return id;
}

function getSessionStartTime(forceReset = false): string {
  if (typeof window === 'undefined') return new Date().toISOString();
  const key = 'amader_puthia_session_start';
  let start = forceReset ? null : sessionStorage.getItem(key);
  if (!start) {
    start = new Date().toISOString();
    sessionStorage.setItem(key, start);
  }
  return start;
}

function getPageHistory(): PageHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem('amader_puthia_page_history');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function pushPageHistory(path: string, title: string): { history: PageHistoryEntry[]; count: number } {
  if (typeof window === 'undefined') return { history: [], count: 1 };
  const safePath = (path || '/').slice(0, 300);
  const safeTitle = (title || safePath).slice(0, 120);
  const existing = getPageHistory();
  let next = existing;
  if (!existing[0] || existing[0].path !== safePath) {
    next = [{ path: safePath, title: safeTitle, enteredAt: new Date().toISOString() }, ...existing].slice(0, 12);
    try {
      sessionStorage.setItem('amader_puthia_page_history', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  let count = next.length;
  try {
    const prevCount = parseInt(sessionStorage.getItem('amader_puthia_session_pv') || '0', 10);
    if (!existing[0] || existing[0].path !== safePath) {
      count = prevCount + 1;
      sessionStorage.setItem('amader_puthia_session_pv', String(count));
    } else {
      count = Math.max(1, prevCount);
    }
  } catch {
    // ignore
  }
  return { history: next, count };
}

function normalizeRole(rawRole: string | undefined, email: string | null | undefined, isSignedIn: boolean): UserRoleType {
  if (email === 'mdzosimuddin31@gmail.com') return 'super_admin';
  const r = (rawRole || '').toLowerCase();
  if (r === 'super_admin') return 'super_admin';
  if (r === 'admin') return 'admin';
  if (r === 'moderator') return 'moderator';
  if (r === 'editor') return 'editor';
  if (isSignedIn) return 'user';
  return 'guest';
}

let heartbeatInterval: any = null;
let currentPathname = '/';
let currentDocTitle = 'আমাদের পুঠিয়া';
let isAway = false;
let isIdle = false;
let idleTimeout: any = null;
let lastActionText = 'পেজ ভিজিট';
let lastAuthUid: string | null = null;
let cachedUserInfo: TrackedUserInfo = {};
let broadcastCallback: ((msg: string, id?: string) => void) | null = null;
let kickCallback: ((reason: string) => void) | null = null;

const HEARTBEAT_FREQUENCY_MS = 25000;
export const OFFLINE_THRESHOLD_SECONDS = 75;

function getInitialReferrer(): { source: string; url: string } {
  if (typeof window === 'undefined') return { source: 'Direct', url: '' };
  try {
    const saved = sessionStorage.getItem('amader_puthia_referrer');
    if (saved) return JSON.parse(saved);
    const detected = detectReferrerSource();
    sessionStorage.setItem('amader_puthia_referrer', JSON.stringify(detected));
    return detected;
  } catch {
    return detectReferrerSource();
  }
}

export function updatePresencePage(path: string, title?: string) {
  currentPathname = (path || '/').slice(0, 300);
  if (title) currentDocTitle = title.slice(0, 180);
  else if (typeof document !== 'undefined') currentDocTitle = (document.title || path).slice(0, 180);
  lastActionText = 'পেজ পরিবর্তন';
  pushPageHistory(currentPathname, currentDocTitle);
  sendHeartbeat();
}

export function onPresenceEvents(callbacks: {
  onBroadcast?: (msg: string, id?: string) => void;
  onKicked?: (reason: string) => void;
}) {
  if (callbacks.onBroadcast) broadcastCallback = callbacks.onBroadcast;
  if (callbacks.onKicked) kickCallback = callbacks.onKicked;
}

async function sendHeartbeat(overrideStatus?: PresenceStatus) {
  try {
    if (typeof window === 'undefined') return;

    const currentUser = auth.currentUser;
    const currentUid = currentUser?.uid || null;

    // Reset session ID when switching from authenticated user to guest (or different user)
    let forceReset = false;
    if (lastAuthUid !== null && lastAuthUid !== currentUid) {
      forceReset = true;
    }
    lastAuthUid = currentUid;

    const sessionId = getOrCreateSessionId(forceReset);
    const startTimeStr = getSessionStartTime(forceReset);
    const durationSec = Math.floor((Date.now() - new Date(startTimeStr).getTime()) / 1000);

    const { deviceType, browser, os, networkType } = detectDevice();
    const { history, count: pageViewsInSession } = pushPageHistory(
      currentPathname || window.location.pathname || '/',
      currentDocTitle || document.title || 'আমাদের পুঠিয়া'
    );
    const refInfo = getInitialReferrer();

    let status: PresenceStatus = 'online';
    if (overrideStatus) {
      status = overrideStatus;
    } else if (isAway) {
      status = 'away';
    } else if (isIdle) {
      status = 'idle';
    }

    if (status === 'idle') lastActionText = 'নিষ্ক্রিয় (Idle)';
    else if (status === 'away') lastActionText = 'ট্যাব ব্যাকগ্রাউন্ডে';
    else if (status === 'online' && overrideStatus === 'online') lastActionText = 'সক্রিয় ব্রাউজিং';

    let locationName = 'পুঠিয়া সদর';
    try {
      const storedUnion = localStorage.getItem('user_selected_union');
      if (storedUnion && storedUnion.trim()) locationName = storedUnion.trim().slice(0, 100);
    } catch {
      // ignore
    }

    const displayName = currentUser
      ? (cachedUserInfo.name || currentUser.displayName || currentUser.email?.split('@')[0] || 'নাগরিক')
      : 'অজ্ঞাত ভিজিটর (Guest)';

    const role = normalizeRole(cachedUserInfo.role, currentUser?.email, !!currentUser);

    let timezone = 'Asia/Dhaka';
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka';
    } catch {
      // ignore
    }

    const presenceData: Partial<UserPresence> = {
      id: sessionId,
      userId: currentUser?.uid || 'guest_' + sessionId.substring(5, 13),
      userName: displayName.slice(0, 100),
      userEmail: (currentUser?.email || '').slice(0, 150),
      userAvatar: (cachedUserInfo.avatar || currentUser?.photoURL || '').slice(0, 500),
      role,
      currentPath: (currentPathname || window.location.pathname || '/').slice(0, 300),
      pageTitle: (currentDocTitle || document.title || 'আমাদের পুঠিয়া').slice(0, 180),
      deviceType,
      browser,
      os,
      location: locationName,
      status,
      lastSeenAt: new Date().toISOString(),
      startedAt: startTimeStr,
      durationSeconds: Math.max(0, durationSec),
      isRegistered: !!currentUser,
      isNewVisitor: isNewVisitorSession(),
      pageViewsInSession,
      pageHistory: history.slice(0, 12),
      referrer: refInfo.source.slice(0, 120),
      referrerUrl: refInfo.url.slice(0, 400),
      language: (navigator.language || 'bn-BD').slice(0, 20),
      timezone: timezone.slice(0, 60),
      networkType,
      lastAction: lastActionText.slice(0, 100),
      screenResolution: `${window.screen?.width || 0}x${window.screen?.height || 0}`
    };

    const presenceRef = doc(db, 'user_presences', sessionId);
    await setDoc(presenceRef, presenceData, { merge: true });
  } catch (err) {
    console.warn('Presence heartbeat update silent err:', err);
  }
}

export function startPresenceTracking(userInfo?: TrackedUserInfo) {
  if (typeof window === 'undefined') return;
  cachedUserInfo = userInfo || {};

  sendHeartbeat('online');

  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    sendHeartbeat();
  }, HEARTBEAT_FREQUENCY_MS);

  const resetIdleTimer = () => {
    if (isIdle) {
      isIdle = false;
      sendHeartbeat('online');
    }
    if (idleTimeout) clearTimeout(idleTimeout);
    idleTimeout = setTimeout(() => {
      isIdle = true;
      sendHeartbeat('idle');
    }, 120000);
  };

  window.addEventListener('mousemove', resetIdleTimer, { passive: true });
  window.addEventListener('keydown', resetIdleTimer, { passive: true });
  window.addEventListener('scroll', resetIdleTimer, { passive: true });
  window.addEventListener('touchstart', resetIdleTimer, { passive: true });
  resetIdleTimer();

  const handleVisibilityChange = () => {
    if (document.hidden) {
      isAway = true;
      sendHeartbeat('away');
    } else {
      isAway = false;
      isIdle = false;
      sendHeartbeat('online');
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const handleBeforeUnload = () => {
    const sessionId = getOrCreateSessionId();
    const presenceRef = doc(db, 'user_presences', sessionId);
    setDoc(
      presenceRef,
      { status: 'disconnected', lastSeenAt: new Date().toISOString() },
      { merge: true }
    ).catch(() => {});
  };
  window.addEventListener('beforeunload', handleBeforeUnload);

  const sessionId = getOrCreateSessionId();
  const unsubDoc = onSnapshot(
    doc(db, 'user_presences', sessionId),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as UserPresence;
        if (data.isKicked && kickCallback) {
          kickCallback(data.kickReason || 'অ্যাডমিনিস্ট্রেটর আপনার বর্তমান সেশন বাতিল করেছেন।');
        }
        if (data.broadcastAlert && broadcastCallback) {
          broadcastCallback(data.broadcastAlert, data.broadcastId || data.broadcastAt || data.broadcastAlert);
        }
      }
    },
    (err) => {
      console.warn('Presence doc listener error:', err);
    }
  );

  return () => {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (idleTimeout) clearTimeout(idleTimeout);
    window.removeEventListener('mousemove', resetIdleTimer);
    window.removeEventListener('keydown', resetIdleTimer);
    window.removeEventListener('scroll', resetIdleTimer);
    window.removeEventListener('touchstart', resetIdleTimer);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('beforeunload', handleBeforeUnload);
    unsubDoc();
  };
}

export function computePresenceStats(rawDocs: UserPresence[], nowMs: number = Date.now()): {
  active: UserPresence[];
  stats: PresenceSummaryStats;
} {
  const active: UserPresence[] = [];
  let onlineCount = 0;
  let idleCount = 0;
  let awayCount = 0;
  let registeredUsers = 0;
  let guestVisitors = 0;
  let adminsOnline = 0;
  let newVisitors = 0;
  let returningVisitors = 0;
  let mobileCount = 0;
  let desktopCount = 0;
  let tabletCount = 0;
  let totalDuration = 0;
  let totalSessionPageViews = 0;

  const pageMap: Record<string, { title: string; count: number }> = {};
  const locMap: Record<string, number> = {};
  const browserMap: Record<string, number> = {};
  const osMap: Record<string, number> = {};
  const refMap: Record<string, number> = {};

  rawDocs.forEach((data) => {
    const lastSeenMs = data.lastSeenAt ? new Date(data.lastSeenAt).getTime() : 0;
    const diffSec = (nowMs - lastSeenMs) / 1000;
    if (diffSec > OFFLINE_THRESHOLD_SECONDS || data.status === 'disconnected') return;

    active.push(data);

    if (data.status === 'idle') idleCount++;
    else if (data.status === 'away') awayCount++;
    else onlineCount++;

    if (data.isRegistered) registeredUsers++;
    else guestVisitors++;

    if (data.role === 'super_admin' || data.role === 'admin' || data.role === 'moderator' || data.role === 'editor') {
      adminsOnline++;
    }

    if (data.isNewVisitor === false) returningVisitors++;
    else newVisitors++;

    if (data.deviceType === 'mobile') mobileCount++;
    else if (data.deviceType === 'tablet') tabletCount++;
    else desktopCount++;

    totalDuration += Math.max(0, data.durationSeconds || 0);
    totalSessionPageViews += Math.max(1, data.pageViewsInSession || 1);

    const p = data.currentPath || '/';
    const t = data.pageTitle || p;
    if (!pageMap[p]) pageMap[p] = { title: t, count: 1 };
    else pageMap[p].count++;

    const loc = data.location || 'পুঠিয়া';
    locMap[loc] = (locMap[loc] || 0) + 1;

    const br = data.browser || 'Other';
    browserMap[br] = (browserMap[br] || 0) + 1;

    const os = data.os || 'Other';
    osMap[os] = (osMap[os] || 0) + 1;

    const ref = data.referrer || 'Direct';
    refMap[ref] = (refMap[ref] || 0) + 1;
  });

  active.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());

  const totalOnline = active.length;
  const avgDurationSeconds = totalOnline > 0 ? Math.round(totalDuration / totalOnline) : 0;

  const toSortedList = (map: Record<string, number>, max = 8): BreakdownItem[] =>
    Object.entries(map)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, max);

  let peakOnlineToday = totalOnline;
  try {
    const todayStr = new Date().toISOString().slice(0, 10);
    const peakKey = `admin_peak_online_${todayStr}`;
    const storedPeak = parseInt(localStorage.getItem(peakKey) || '0', 10);
    if (totalOnline > storedPeak) {
      peakOnlineToday = totalOnline;
      localStorage.setItem(peakKey, String(totalOnline));
    } else {
      peakOnlineToday = storedPeak;
    }
  } catch {
    // ignore
  }

  return {
    active,
    stats: {
      totalOnline,
      onlineCount,
      idleCount,
      awayCount,
      registeredUsers,
      guestVisitors,
      adminsOnline,
      newVisitors,
      returningVisitors,
      mobileCount,
      desktopCount,
      tabletCount,
      avgDurationSeconds,
      totalSessionPageViews,
      topPages: Object.entries(pageMap)
        .map(([path, info]) => ({ path, title: info.title, count: info.count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      locations: toSortedList(locMap, 10),
      browsers: toSortedList(browserMap, 8),
      operatingSystems: toSortedList(osMap, 8),
      referrers: toSortedList(refMap, 8),
      peakOnlineToday: Math.max(peakOnlineToday, totalOnline)
    }
  };
}

export function subscribeToActivePresences(
  callback: (presences: UserPresence[], stats: PresenceSummaryStats, rawPresences: UserPresence[]) => void,
  onError?: (err: any) => void
) {
  const q = query(collection(db, 'user_presences'), orderBy('lastSeenAt', 'desc'), limit(250));

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const rawPresences = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as UserPresence));
      const { active, stats } = computePresenceStats(rawPresences);
      callback(active, stats, rawPresences);
    },
    (error) => {
      console.error('Failed to subscribe to user presences:', error);
      onError?.(error);
    }
  );

  return unsub;
}

export async function kickUserSession(
  sessionId: string,
  reason: string = 'অ্যাডমিনিস্ট্রেটর কর্তৃক সেশন সমাপ্ত করা হয়েছে'
) {
  const docRef = doc(db, 'user_presences', sessionId);
  await updateDoc(docRef, {
    isKicked: true,
    kickReason: reason,
    status: 'disconnected',
    lastSeenAt: new Date().toISOString()
  });
  return { success: true };
}

export async function sendDirectAlertToSession(sessionId: string, message: string) {
  const docRef = doc(db, 'user_presences', sessionId);
  const nowIso = new Date().toISOString();
  await updateDoc(docRef, {
    broadcastAlert: message,
    broadcastId: `direct_${Date.now()}`,
    broadcastAt: nowIso
  });
  return { success: true };
}

export async function sendBroadcastToActiveUsers(message: string) {
  const colRef = query(collection(db, 'user_presences'), orderBy('lastSeenAt', 'desc'), limit(250));
  const snapshot = await getDocs(colRef);
  const now = Date.now();
  const broadcastId = `bcast_${Date.now()}`;
  const broadcastAt = new Date().toISOString();
  const updatePromises: Promise<any>[] = [];

  snapshot.docs.forEach((d) => {
    const data = d.data() as UserPresence;
    const lastSeenMs = data.lastSeenAt ? new Date(data.lastSeenAt).getTime() : 0;
    if ((now - lastSeenMs) / 1000 <= OFFLINE_THRESHOLD_SECONDS && data.status !== 'disconnected') {
      updatePromises.push(
        updateDoc(doc(db, 'user_presences', d.id), {
          broadcastAlert: message,
          broadcastId,
          broadcastAt
        })
      );
    }
  });

  await Promise.all(updatePromises);
  return { success: true, count: updatePromises.length };
}

export async function pruneInactivePresenceRecords() {
  const colRef = query(collection(db, 'user_presences'), limit(300));
  const snapshot = await getDocs(colRef);
  const now = Date.now();
  const deletePromises: Promise<any>[] = [];

  snapshot.docs.forEach((d) => {
    const data = d.data() as UserPresence;
    const lastSeenMs = data.lastSeenAt ? new Date(data.lastSeenAt).getTime() : 0;
    if (now - lastSeenMs > 15 * 60 * 1000 || data.status === 'disconnected') {
      deletePromises.push(deleteDoc(doc(db, 'user_presences', d.id)));
    }
  });

  await Promise.all(deletePromises);
  return { success: true, prunedCount: deletePromises.length };
}

export async function fetchRecentVisitorActivity(): Promise<{
  pageViews: RecentPageViewEntry[];
  searches: RecentSearchEntry[];
}> {
  const [pvSnap, seSnap] = await Promise.all([
    getDocs(query(collection(db, 'page_views'), orderBy('timestamp', 'desc'), limit(30))).catch(() => null),
    getDocs(query(collection(db, 'search_events'), orderBy('timestamp', 'desc'), limit(30))).catch(() => null)
  ]);

  const toIso = (val: any): string => {
    if (!val) return '';
    if (val?.toDate) return val.toDate().toISOString();
    if (typeof val === 'string') return val;
    return '';
  };

  const pageViews: RecentPageViewEntry[] = pvSnap
    ? pvSnap.docs.map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          id: d.id,
          path: String(data.path || '/'),
          userId: data.userId ? String(data.userId) : undefined,
          timestamp: toIso(data.timestamp || data.createdAt)
        };
      })
    : [];

  const searches: RecentSearchEntry[] = seSnap
    ? seSnap.docs.map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          id: d.id,
          query: String(data.query || ''),
          userId: data.userId ? String(data.userId) : undefined,
          timestamp: toIso(data.timestamp || data.createdAt)
        };
      }).filter((item) => item.query.trim().length > 0)
    : [];

  return { pageViews, searches };
}
