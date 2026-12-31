import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  Smartphone,
  Laptop,
  Tablet,
  Globe,
  MapPin,
  Clock,
  RefreshCw,
  Send,
  ShieldCheck,
  UserX,
  Search,
  Eye,
  AlertTriangle,
  TrendingUp,
  Radio,
  Flame,
  Trash2,
  ArrowUpRight,
  UserCheck,
  Wifi,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Download,
  Compass,
  Route,
  MessageSquare,
  Sparkles,
  BarChart3,
  Timer,
  X,
  Filter,
  Users,
  UserPlus,
  CalendarDays,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  Trophy,
  BadgeCheck,
  Zap,
  Globe2,
  Layers,
  Award,
  TrendingDown
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import {
  subscribeToActivePresences,
  computePresenceStats,
  kickUserSession,
  sendBroadcastToActiveUsers,
  sendDirectAlertToSession,
  pruneInactivePresenceRecords,
  fetchRecentVisitorActivity,
  UserPresence,
  PresenceSummaryStats,
  RecentPageViewEntry,
  RecentSearchEntry
} from '../../services/presenceService';
import { logAuditActivity } from '../../services/auditLogger';
import {
  subscribeToSiteTotals,
  subscribeToAccountStats,
  fetchWordpressTrafficReport,
  syncPeakOnlineToFirestore,
  recalculateWordpressStats,
  SiteTotalsSnapshot,
  AccountStatsSnapshot,
  WordpressTrafficReport,
  formatDhakaDateFull
} from '../../services/realtimeVisitorStatsService';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';

const toBengaliNumber = (num: number | string): string => {
  if (num === undefined || num === null) return '০';
  return String(num).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[+d]);
};

interface LiveFeedEvent {
  id: string;
  type: 'join' | 'leave' | 'page' | 'status';
  visitorName: string;
  detail: string;
  timestamp: string;
}

interface TimelinePoint {
  time: string;
  online: number;
  guests: number;
  registered: number;
}

const EMPTY_STATS: PresenceSummaryStats = {
  totalOnline: 0,
  onlineCount: 0,
  idleCount: 0,
  awayCount: 0,
  registeredUsers: 0,
  guestVisitors: 0,
  adminsOnline: 0,
  newVisitors: 0,
  returningVisitors: 0,
  mobileCount: 0,
  desktopCount: 0,
  tabletCount: 0,
  avgDurationSeconds: 0,
  totalSessionPageViews: 0,
  topPages: [],
  locations: [],
  browsers: [],
  operatingSystems: [],
  referrers: [],
  peakOnlineToday: 0
};

const PIE_COLORS = ['#0B7A3B', '#0ea5e9', '#f59e0b', '#8b5cf6', '#f43f5e', '#14b8a6'];

const EMPTY_SITE_TOTALS: SiteTotalsSnapshot = {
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
  yesterdayVisitors: 0
};

const EMPTY_ACCOUNT_STATS: AccountStatsSnapshot = {
  totalAccounts: 0,
  newToday: 0,
  newYesterday: 0,
  newLast7Days: 0,
  newLast30Days: 0,
  newThisMonth: 0,
  recentSignups: [],
  roleCounts: [],
  unionCounts: [],
  dailySignupsMap: {}
};

function playSoftJoinChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore autoplay restriction
  }
}

export const RealtimeUserPresenceMonitor: React.FC = () => {
  const { user } = useAuth();

  const [rawPresences, setRawPresences] = useState<UserPresence[]>([]);
  const [presences, setPresences] = useState<UserPresence[]>([]);
  const [stats, setStats] = useState<PresenceSummaryStats>(EMPTY_STATS);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [liveFeed, setLiveFeed] = useState<LiveFeedEvent[]>([]);
  const [recentPageViews, setRecentPageViews] = useState<RecentPageViewEntry[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const [loading, setLoading] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [activeTab, setActiveTab] = useState<'sessions' | 'totals' | 'activity' | 'charts'>('sessions');

  // WordPress-style all-time, daily & account real-time state
  const [siteTotals, setSiteTotals] = useState<SiteTotalsSnapshot>(EMPTY_SITE_TOTALS);
  const [accountStats, setAccountStats] = useState<AccountStatsSnapshot>(EMPTY_ACCOUNT_STATS);
  const [wpReport, setWpReport] = useState<WordpressTrafficReport | null>(null);
  const [loadingWpReport, setLoadingWpReport] = useState(false);
  const [chartRange, setChartRange] = useState<7 | 30>(7);
  const [recalculating, setRecalculating] = useState(false);
  const dailySignupsRef = useRef<Record<string, number>>({});

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'idle' | 'away'>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [deviceFilter, setDeviceFilter] = useState<string>('all');
  const [visitorTypeFilter, setVisitorTypeFilter] = useState<'all' | 'new' | 'returning'>('all');

  // Modals
  const [selectedUser, setSelectedUser] = useState<UserPresence | null>(null);
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);

  const [directTarget, setDirectTarget] = useState<UserPresence | null>(null);
  const [directText, setDirectText] = useState('');
  const [sendingDirect, setSendingDirect] = useState(false);

  const [userToKick, setUserToKick] = useState<UserPresence | null>(null);
  const [kickReason, setKickReason] = useState('অ্যাডমিন কর্তৃক সেশন সমাপ্ত করা হলো');
  const [kicking, setKicking] = useState(false);
  const [pruning, setPruning] = useState(false);

  // Ticking clock for relative last-seen and duration displays
  const [currentTime, setCurrentTime] = useState(Date.now());
  const prevActiveMapRef = useRef<Map<string, UserPresence>>(new Map());
  const isPausedRef = useRef(isPaused);
  const soundEnabledRef = useRef(soundEnabled);
  const hasInitializedRef = useRef(false);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Re-evaluate active/offline expiry every 5 seconds even without new Firestore pushes
  useEffect(() => {
    if (isPaused || rawPresences.length === 0) return;
    const expiryTimer = setInterval(() => {
      const { active, stats: nextStats } = computePresenceStats(rawPresences, Date.now());
      setPresences(active);
      setStats(nextStats);
    }, 5000);
    return () => clearInterval(expiryTimer);
  }, [rawPresences, isPaused]);

  const loadWpReport = async (signupsMap?: Record<string, number>) => {
    setLoadingWpReport(true);
    try {
      const report = await fetchWordpressTrafficReport(signupsMap || dailySignupsRef.current);
      setWpReport(report);
    } catch {
      console.warn('Could not load WordPress traffic report');
    } finally {
      setLoadingWpReport(false);
    }
  };

  // Real-time WordPress-style site totals (all-time, today, yesterday)
  useEffect(() => {
    const unsubTotals = subscribeToSiteTotals((snap) => {
      if (isPausedRef.current) return;
      setSiteTotals(snap);
    });
    const unsubAccounts = subscribeToAccountStats((accSnap) => {
      if (isPausedRef.current) return;
      dailySignupsRef.current = accSnap.dailySignupsMap;
      setAccountStats(accSnap);
    });
    loadWpReport();
    return () => {
      unsubTotals();
      unsubAccounts();
    };
  }, []);

  // Refresh merged daily chart whenever daily signup buckets become available
  useEffect(() => {
    if (!wpReport) return;
    const signups = accountStats.dailySignupsMap;
    if (Object.keys(signups).length === 0) return;
    setWpReport((prev) => {
      if (!prev) return prev;
      let changed = false;
      const nextHistory = prev.dailyHistory.map((d) => {
        const count = signups[d.date] || 0;
        if (count !== d.newAccounts) {
          changed = true;
          return { ...d, newAccounts: count };
        }
        return d;
      });
      return changed ? { ...prev, dailyHistory: nextHistory } : prev;
    });
  }, [accountStats.dailySignupsMap]);

  // Persist real shared peak online record to Firestore only when strictly higher
  useEffect(() => {
    if (isPaused || stats.totalOnline <= 0) return;
    const todayMax = Math.max(siteTotals.todayPeakOnline, stats.peakOnlineToday);
    if (stats.totalOnline > todayMax || stats.totalOnline > siteTotals.peakOnlineEver) {
      syncPeakOnlineToFirestore(
        stats.totalOnline,
        siteTotals.todayPeakOnline,
        siteTotals.peakOnlineEver
      ).catch(() => {});
    }
  }, [stats.totalOnline, stats.peakOnlineToday, siteTotals.todayPeakOnline, siteTotals.peakOnlineEver, isPaused]);

  const loadRecentActivity = async () => {
    setLoadingActivity(true);
    try {
      const data = await fetchRecentVisitorActivity();
      setRecentPageViews(data.pageViews);
      setRecentSearches(data.searches);
    } catch {
      toast.error('সাম্প্রতিক ভিজিটর অ্যাক্টিভিটি লোড করা যায়নি');
    } finally {
      setLoadingActivity(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'activity') {
      loadRecentActivity();
    } else if (activeTab === 'totals' && !wpReport && !loadingWpReport) {
      loadWpReport();
    }
  }, [activeTab]);

  // Real-time Firestore presence listener
  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeToActivePresences(
      (livePresences, summary, rawDocs) => {
        if (isPausedRef.current) return;

        setRawPresences(rawDocs);
        setPresences(livePresences);
        setStats(summary);
        setLastSyncedAt(new Date());
        setLoading(false);

        const timeLabel = new Date().toLocaleTimeString('bn-BD', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        setTimeline((prev) => {
          const next = [
            ...prev,
            {
              time: timeLabel,
              online: summary.totalOnline,
              guests: summary.guestVisitors,
              registered: summary.registeredUsers
            }
          ];
          return next.slice(-24);
        });

        // Build honest live activity feed by diffing against previous snapshot
        const nextMap = new Map<string, UserPresence>();
        const newEvents: LiveFeedEvent[] = [];
        livePresences.forEach((p) => {
          nextMap.set(p.id, p);
          const prev = prevActiveMapRef.current.get(p.id);
          if (hasInitializedRef.current) {
            if (!prev) {
              newEvents.push({
                id: `join_${p.id}_${Date.now()}`,
                type: 'join',
                visitorName: p.userName,
                detail: `${p.currentPath} পেজে প্রবেশ করেছেন (${p.os} • ${p.browser})`,
                timestamp: new Date().toISOString()
              });
              if (soundEnabledRef.current) playSoftJoinChime();
            } else if (prev.currentPath !== p.currentPath) {
              newEvents.push({
                id: `page_${p.id}_${Date.now()}`,
                type: 'page',
                visitorName: p.userName,
                detail: `${prev.currentPath} → ${p.currentPath}`,
                timestamp: new Date().toISOString()
              });
            } else if (prev.status !== p.status) {
              const label = p.status === 'online' ? 'সক্রিয়' : p.status === 'idle' ? 'নিষ্ক্রিয়' : 'ব্যাকগ্রাউন্ডে';
              newEvents.push({
                id: `st_${p.id}_${Date.now()}`,
                type: 'status',
                visitorName: p.userName,
                detail: `অবস্থা পরিবর্তিত: ${label}`,
                timestamp: new Date().toISOString()
              });
            }
          }
        });

        if (hasInitializedRef.current) {
          prevActiveMapRef.current.forEach((prev, id) => {
            if (!nextMap.has(id)) {
              newEvents.push({
                id: `leave_${id}_${Date.now()}`,
                type: 'leave',
                visitorName: prev.userName,
                detail: `${prev.currentPath} থেকে বিদায় নিয়েছেন`,
                timestamp: new Date().toISOString()
              });
            }
          });
        }

        prevActiveMapRef.current = nextMap;
        hasInitializedRef.current = true;

        if (newEvents.length > 0) {
          setLiveFeed((prev) => [...newEvents, ...prev].slice(0, 40));
        }

        // Keep inspector modal fresh if open
        setSelectedUser((curr) => (curr ? nextMap.get(curr.id) || curr : null));
      },
      () => {
        setLoading(false);
        toast.error('রিয়েল-টাইম ভিজিটর ডাটা লোডে অনুমতি বা সংযোগ সমস্যা হয়েছে।');
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  const filteredPresences = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return presences.filter((p) => {
      const matchesSearch =
        !q ||
        p.userName.toLowerCase().includes(q) ||
        p.userEmail.toLowerCase().includes(q) ||
        p.currentPath.toLowerCase().includes(q) ||
        p.pageTitle.toLowerCase().includes(q) ||
        (p.location || '').toLowerCase().includes(q) ||
        (p.referrer || '').toLowerCase().includes(q) ||
        (p.browser || '').toLowerCase().includes(q) ||
        (p.os || '').toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
      const matchesRole = roleFilter === 'all' || p.role === roleFilter;
      const matchesDevice = deviceFilter === 'all' || p.deviceType === deviceFilter;
      const matchesVisitorType =
        visitorTypeFilter === 'all' ||
        (visitorTypeFilter === 'new' ? p.isNewVisitor !== false : p.isNewVisitor === false);

      return matchesSearch && matchesStatus && matchesRole && matchesDevice && matchesVisitorType;
    });
  }, [presences, searchQuery, statusFilter, roleFilter, deviceFilter, visitorTypeFilter]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setRoleFilter('all');
    setDeviceFilter('all');
    setVisitorTypeFilter('all');
  };

  const hasActiveFilters =
    !!searchQuery ||
    statusFilter !== 'all' ||
    roleFilter !== 'all' ||
    deviceFilter !== 'all' ||
    visitorTypeFilter !== 'all';

  const handleKickConfirm = async () => {
    if (!userToKick) return;
    setKicking(true);
    try {
      await kickUserSession(userToKick.id, kickReason);
      await logAuditActivity({
        action: 'KICK_USER_SESSION',
        details: `সুপার অ্যাডমিন ইউজার সেশন বাতিল করেছেন: ${userToKick.userName} (${userToKick.userEmail || userToKick.id}) - কারণ: ${kickReason}`,
        category: 'security',
        severity: 'warning',
        targetType: 'user_presences',
        targetId: userToKick.id,
        targetName: userToKick.userName
      });
      toast.success(`${userToKick.userName} এর সেশন সফলভাবে বন্ধ করা হয়েছে!`);
      setUserToKick(null);
    } catch (err: any) {
      toast.error('সেশন বন্ধ করতে সমস্যা হয়েছে: ' + (err.message || 'ত্রুটি'));
    } finally {
      setKicking(false);
    }
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) {
      toast.error('অনুগ্রহ করে বার্তার বিবরণ লিখুন');
      return;
    }
    setBroadcasting(true);
    try {
      const res = await sendBroadcastToActiveUsers(broadcastText.trim());
      await logAuditActivity({
        action: 'SEND_LIVE_BROADCAST',
        details: `সুপার অ্যাডমিন সকল অনলাইন ইউজারের কাছে লাইভ বার্তা পাঠিয়েছেন: "${broadcastText.trim()}"`,
        category: 'system',
        severity: 'info',
        targetType: 'user_presences'
      });
      toast.success(`সফলভাবে ${toBengaliNumber(res.count)} জন অনলাইন ইউজারের কাছে লাইভ নোটিশ সম্প্রচার করা হয়েছে!`);
      setBroadcastText('');
      setShowBroadcastModal(false);
    } catch {
      toast.error('বার্তা পাঠাতে সমস্যা হয়েছে');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleDirectMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directTarget || !directText.trim()) return;
    setSendingDirect(true);
    try {
      await sendDirectAlertToSession(directTarget.id, directText.trim());
      toast.success(`${directTarget.userName} এর কাছে সরাসরি বার্তা পাঠানো হয়েছে!`);
      setDirectText('');
      setDirectTarget(null);
    } catch {
      toast.error('সরাসরি বার্তা পাঠাতে সমস্যা হয়েছে');
    } finally {
      setSendingDirect(false);
    }
  };

  const handlePrune = async () => {
    setPruning(true);
    try {
      const res = await pruneInactivePresenceRecords();
      toast.success(`মোট ${toBengaliNumber(res.prunedCount)}টি পুরনো নিষ্ক্রিয় রেকর্ড ক্লিন করা হয়েছে!`);
    } catch {
      toast.error('রেকর্ড ক্লিন করতে সমস্যা হয়েছে');
    } finally {
      setPruning(false);
    }
  };

  const handleRecalculateStats = async () => {
    setRecalculating(true);
    try {
      const res = await recalculateWordpressStats();
      await loadWpReport();
      toast.success(
        `সিঙ্ক সম্পন্ন: মোট ${toBengaliNumber(res.totalPageViews)} ভিউ ও ${toBengaliNumber(res.totalVisitors)} ভিজিটর!`
      );
    } catch {
      toast.error('পরিসংখ্যান রিক্যালকুলেট করতে সমস্যা হয়েছে');
    } finally {
      setRecalculating(false);
    }
  };

  // WordPress-style honest real-time computed metrics
  const effectiveTotalViews = Math.max(
    siteTotals.totalPageViews,
    wpReport?.exactPageViewsCount || 0,
    wpReport?.last30DaysViews || 0
  );
  const effectiveTotalVisitors = Math.max(
    siteTotals.totalVisitors,
    wpReport?.last30DaysVisitors || 0,
    siteTotals.todayVisitors
  );
  const effectiveAvgViewsPerVisitor =
    effectiveTotalVisitors > 0
      ? (effectiveTotalViews / effectiveTotalVisitors).toFixed(1)
      : '0.0';
  const effectiveTodayPeak = Math.max(siteTotals.todayPeakOnline, stats.peakOnlineToday, stats.totalOnline);
  const effectiveEverPeak = Math.max(siteTotals.peakOnlineEver, effectiveTodayPeak);

  const effectiveBestDayViews = Math.max(siteTotals.bestDayViews, wpReport?.bestDay.views || 0);
  const effectiveBestDayDate =
    (wpReport?.bestDay.views || 0) >= siteTotals.bestDayViews && wpReport?.bestDay.date
      ? wpReport.bestDay.label
      : siteTotals.bestDayDate
      ? formatDhakaDateFull(siteTotals.bestDayDate)
      : 'এখনো রেকর্ড হয়নি';
  const effectiveBestDayVisitors =
    (wpReport?.bestDay.views || 0) >= siteTotals.bestDayViews
      ? wpReport?.bestDay.visitors || 0
      : siteTotals.bestDayVisitors;

  const todayHistoryRow = wpReport?.dailyHistory[wpReport.dailyHistory.length - 1];
  const yesterdayHistoryRow =
    wpReport && wpReport.dailyHistory.length >= 2
      ? wpReport.dailyHistory[wpReport.dailyHistory.length - 2]
      : undefined;

  const liveTodayViews = Math.max(siteTotals.todayViews, todayHistoryRow?.pageViews || 0);
  const liveTodayVisitors = Math.max(siteTotals.todayVisitors, todayHistoryRow?.uniqueVisitors || 0);
  const liveYesterdayViews = Math.max(siteTotals.yesterdayViews, yesterdayHistoryRow?.pageViews || 0);
  const liveYesterdayVisitors = Math.max(siteTotals.yesterdayVisitors, yesterdayHistoryRow?.uniqueVisitors || 0);

  const dailyGrowthPct =
    liveYesterdayViews > 0
      ? Math.round(((liveTodayViews - liveYesterdayViews) / liveYesterdayViews) * 100)
      : null;

  const chartSeriesData = useMemo(() => {
    if (!wpReport) return [];
    const list = chartRange === 7 ? wpReport.dailyHistory.slice(-7) : wpReport.dailyHistory;
    return list.map((d) => ({
      ...d,
      label: d.label
    }));
  }, [wpReport, chartRange]);

  const hourlyBarData = useMemo(() => {
    if (wpReport && wpReport.hourlyTotals.some((h) => h.views > 0)) {
      return wpReport.hourlyTotals;
    }
    return siteTotals.todayHours.map((views, h) => ({
      hour: `${toBengaliNumber(String(h).padStart(2, '0'))}:০০`,
      views
    }));
  }, [wpReport, siteTotals.todayHours]);

  const formatJoinDateTime = (iso: string) => {
    if (!iso) return 'তারিখ অজানা';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'তারিখ অজানা';
    return d.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    }) + ' • ' + d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
  };

  const handleExportCsv = () => {
    const headers = [
      'Session ID',
      'Name',
      'Email',
      'Role',
      'Status',
      'Current Path',
      'Page Title',
      'Device',
      'OS',
      'Browser',
      'Location',
      'Referrer',
      'Visitor Type',
      'Duration (sec)',
      'Page Views',
      'Last Seen'
    ];
    const rows = filteredPresences.map((p) => [
      p.id,
      p.userName,
      p.userEmail || '',
      p.role,
      p.status,
      p.currentPath,
      p.pageTitle,
      p.deviceType,
      p.os,
      p.browser,
      p.location,
      p.referrer || 'Direct',
      p.isNewVisitor === false ? 'Returning' : 'New',
      String(p.durationSeconds || 0),
      String(p.pageViewsInSession || 1),
      p.lastSeenAt
    ]);
    const csv =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csv));
    link.setAttribute('download', `live_visitors_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('লাইভ ভিজিটর তালিকা CSV এক্সপোর্ট হয়েছে।');
  };

  const formatDuration = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    if (s < 60) return `${toBengaliNumber(s)} সে.`;
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    if (mins < 60) return `${toBengaliNumber(mins)} মি. ${toBengaliNumber(secs)} সে.`;
    const hours = Math.floor(mins / 60);
    const remainMins = mins % 60;
    return `${toBengaliNumber(hours)} ঘ. ${toBengaliNumber(remainMins)} মি.`;
  };

  const formatLiveDuration = (p: UserPresence) => {
    if (p.startedAt) {
      const startMs = new Date(p.startedAt).getTime();
      if (!Number.isNaN(startMs)) {
        return formatDuration(Math.floor((currentTime - startMs) / 1000));
      }
    }
    return formatDuration(p.durationSeconds || 0);
  };

  const formatLastSeen = (isoStr: string) => {
    if (!isoStr) return 'অজানা';
    const last = new Date(isoStr).getTime();
    if (Number.isNaN(last)) return 'অজানা';
    const diffSec = Math.max(0, Math.floor((currentTime - last) / 1000));
    if (diffSec <= 5) return 'এইমাত্র';
    if (diffSec < 60) return `${toBengaliNumber(diffSec)} সে. আগে`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${toBengaliNumber(mins)} মি. আগে`;
    const hrs = Math.floor(mins / 60);
    return `${toBengaliNumber(hrs)} ঘ. আগে`;
  };

  const renderRoleBadge = (p: UserPresence) => {
    if (p.role === 'super_admin') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-700 border border-purple-200">
          সুপার অ্যাডমিন
        </span>
      );
    }
    if (p.role === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-700 border border-blue-200">
          অ্যাডমিন
        </span>
      );
    }
    if (p.role === 'moderator' || p.role === 'editor') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-700 border border-indigo-200">
          {p.role === 'moderator' ? 'মডারেটর' : 'এডিটর'}
        </span>
      );
    }
    if (p.isRegistered) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-[#0B7A3B] border border-emerald-200">
          নাগরিক
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">
        গেস্ট
      </span>
    );
  };

  const renderStatusBadge = (status: UserPresence['status']) => {
    if (status === 'online') {
      return <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">সক্রিয়</span>;
    }
    if (status === 'idle') {
      return <span className="text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">নিষ্ক্রিয়</span>;
    }
    return <span className="text-[10px] font-black text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">ব্যাকগ্রাউন্ড</span>;
  };

  const devicePieData = [
    { name: 'মোবাইল', value: stats.mobileCount },
    { name: 'ডেস্কটপ', value: stats.desktopCount },
    { name: 'ট্যাবলেট', value: stats.tabletCount }
  ].filter((d) => d.value > 0);

  const statusPieData = [
    { name: 'সক্রিয়', value: stats.onlineCount },
    { name: 'নিষ্ক্রিয়', value: stats.idleCount },
    { name: 'ব্যাকগ্রাউন্ড', value: stats.awayCount }
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-6 w-full max-w-none px-2 sm:px-4 py-4 font-sans pb-16">
      {/* 1. Header & Control Center */}
      <div className="bg-gradient-to-br from-[#0B7A3B] via-[#01412F] to-[#042A1E] rounded-3xl p-5 sm:p-8 text-white shadow-xl shadow-emerald-950/20 relative overflow-hidden border border-emerald-500/40">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 rounded-full bg-emerald-400/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 -mb-20 w-60 h-60 rounded-full bg-teal-400/10 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5 mb-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black border backdrop-blur-md ${
                  isPaused
                    ? 'bg-amber-500/20 text-amber-200 border-amber-300/40'
                    : 'bg-white/20 text-white border-white/30'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full inline-block ${
                    isPaused ? 'bg-amber-300' : 'bg-emerald-300 animate-ping'
                  }`}
                />
                {isPaused ? 'লাইভ পজ করা আছে' : 'রিয়েল-টাইম লাইভ ট্র্যাকিং'}
              </span>
              {lastSyncedAt && (
                <span className="text-[11px] text-emerald-100/90 font-bold">
                  সর্বশেষ সিঙ্ক: {lastSyncedAt.toLocaleTimeString('bn-BD')}
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-3">
              <Activity className="w-7 h-7 sm:w-8 sm:h-8 text-emerald-300 shrink-0" />
              রিয়েল-টাইম ভিজিটর কমান্ড সেন্টার
            </h1>
            <p className="text-emerald-100/90 text-xs sm:text-sm mt-1 max-w-3xl">
              লগইনকৃত নাগরিক ও গেস্ট ভিজিটর—কে কোথা থেকে এসেছেন, কোন পেজ দেখছেন, পুরো পেজ যাত্রা, ডিভাইস, নেটওয়ার্ক ও তাৎক্ষণিক নিয়ন্ত্রণ।
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowBroadcastModal(true)}
              className="px-3.5 py-2.5 bg-white hover:bg-emerald-50 text-[#0B7A3B] font-black text-xs rounded-2xl shadow-lg shadow-black/20 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Radio className="w-4 h-4 text-[#0B7A3B] animate-pulse" />
              ফ্ল্যাশ অ্যালার্ট
            </button>

            <button
              onClick={() => setIsPaused((v) => !v)}
              className="px-3.5 py-2.5 bg-emerald-950/60 hover:bg-emerald-950 text-white font-bold text-xs rounded-2xl border border-emerald-400/30 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              {isPaused ? <Play className="w-4 h-4 text-emerald-300" /> : <Pause className="w-4 h-4 text-amber-300" />}
              {isPaused ? 'রিজিউম' : 'পজ'}
            </button>

            <button
              onClick={() => {
                setSoundEnabled((v) => !v);
                toast.success(!soundEnabled ? 'নতুন ভিজিটর সাউন্ড অ্যালার্ট চালু হয়েছে' : 'সাউন্ড অ্যালার্ট বন্ধ করা হয়েছে');
              }}
              className="px-3 py-2.5 bg-emerald-950/60 hover:bg-emerald-950 text-white font-bold text-xs rounded-2xl border border-emerald-400/30 transition-all flex items-center gap-1.5 cursor-pointer"
              title="নতুন ভিজিটর আসলে সাউন্ড অ্যালার্ট"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-300" /> : <VolumeX className="w-4 h-4 text-slate-300" />}
            </button>

            <button
              onClick={handleExportCsv}
              className="px-3.5 py-2.5 bg-emerald-950/60 hover:bg-emerald-950 text-white font-bold text-xs rounded-2xl border border-emerald-400/30 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-emerald-300" />
              CSV
            </button>

            <button
              onClick={handleRecalculateStats}
              disabled={recalculating}
              className="px-3.5 py-2.5 bg-emerald-950/60 hover:bg-emerald-950 text-white font-bold text-xs rounded-2xl border border-emerald-400/30 transition-all flex items-center gap-1.5 cursor-pointer"
              title="রিয়েল Firestore ডেটা থেকে টোটাল ভিজিটর ও ভিউ রিক্যালকুলেট করুন"
            >
              <RefreshCw className={`w-4 h-4 text-emerald-300 ${recalculating ? 'animate-spin' : ''}`} />
              {recalculating ? 'সিঙ্ক হচ্ছে...' : 'সিঙ্ক'}
            </button>

            <button
              onClick={handlePrune}
              disabled={pruning}
              className="px-3.5 py-2.5 bg-emerald-950/60 hover:bg-emerald-950 text-white font-bold text-xs rounded-2xl border border-emerald-400/30 transition-all flex items-center gap-1.5 cursor-pointer"
              title="১৫ মিনিটের পুরনো বা ডিসকানেক্টেড সেশন ক্লিন করুন"
            >
              <Trash2 className="w-4 h-4 text-emerald-300" />
              {pruning ? 'ক্লিন হচ্ছে...' : 'ক্লিনাপ'}
            </button>
          </div>
        </div>
      </div>

      {/* 2A. WordPress-Style Iconic Hero Total Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs sm:text-sm font-black text-slate-800 flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0B7A3B]" />
            সর্বমোট ভিজিটর ও একাউন্ট সারাংশ (রিয়েল-টাইম)
          </h2>
          <span className="text-[10px] sm:text-[11px] font-bold text-[#0B7A3B] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            WordPress স্টাইল স্ট্যাটস
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          {/* Online Now */}
          <div className="bg-white p-4 rounded-2xl border-2 border-emerald-300/80 shadow-xs hover:shadow-md transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] sm:text-xs font-black text-[#0B7A3B]">মোট অনলাইন</span>
              <span className="w-8 h-8 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center relative">
                <span className="animate-ping absolute inline-flex h-3 w-3 rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#0B7A3B]" />
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {toBengaliNumber(stats.totalOnline)} <span className="text-base font-extrabold text-slate-600">জন</span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1.5">
              সক্রিয় {toBengaliNumber(stats.onlineCount)} • আইডল {toBengaliNumber(stats.idleCount)} • ব্যাক. {toBengaliNumber(stats.awayCount)}
            </p>
          </div>

          {/* All-time Total Visitors */}
          <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:shadow-md hover:border-emerald-200 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] sm:text-xs font-black text-slate-700">সর্বমোট ভিজিটর</span>
              <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {toBengaliNumber(effectiveTotalVisitors)}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1.5">
              ইউনিক ব্রাউজার: {toBengaliNumber(Math.max(siteTotals.totalUniqueBrowsers, effectiveTotalVisitors > 0 ? 1 : 0))}
            </p>
          </div>

          {/* All-time Total Page Views */}
          <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:shadow-md hover:border-emerald-200 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] sm:text-xs font-black text-slate-700">সর্বমোট পেজ ভিউ</span>
              <div className="w-8 h-8 rounded-full bg-cyan-50 text-cyan-600 flex items-center justify-center shrink-0">
                <Eye className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {toBengaliNumber(effectiveTotalViews)}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1.5">
              গড় ভিউ/ভিজিটর: {toBengaliNumber(effectiveAvgViewsPerVisitor)}
            </p>
          </div>

          {/* Total Registered Accounts */}
          <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:shadow-md hover:border-emerald-200 transition-all">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] sm:text-xs font-black text-slate-700">মোট একাউন্ট</span>
              <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0B7A3B] flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {toBengaliNumber(accountStats.totalAccounts)} <span className="text-base font-extrabold text-slate-600">টি</span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-[#0B7A3B] font-bold mt-1.5">
              আজ নতুন: +{toBengaliNumber(accountStats.newToday)} টি একাউন্ট
            </p>
          </div>
        </div>
      </div>

      {/* 2B. Time-Window Breakdown (Today / Yesterday / 7d / 30d / New Accounts / Records) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        {/* Today */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">আজকের ভিজিটর</span>
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0B7A3B] flex items-center justify-center shrink-0">
              <CalendarCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(liveTodayVisitors)} <span className="text-xs font-bold text-slate-400">/ {toBengaliNumber(liveTodayViews)} ভিউ</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1 flex items-center gap-1">
            {dailyGrowthPct !== null ? (
              <span className={`inline-flex items-center gap-0.5 font-black ${dailyGrowthPct >= 0 ? 'text-[#0B7A3B]' : 'text-rose-600'}`}>
                {dailyGrowthPct >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {dailyGrowthPct >= 0 ? '+' : ''}{toBengaliNumber(dailyGrowthPct)}% গতকালের তুলনায়
              </span>
            ) : (
              <span>নতুন {toBengaliNumber(siteTotals.todayNewVisitors)} • ফিরে আসা {toBengaliNumber(siteTotals.todayReturningVisitors)}</span>
            )}
          </p>
        </div>

        {/* Yesterday */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">গতকালের ভিজিটর</span>
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(liveYesterdayVisitors)} <span className="text-xs font-bold text-slate-400">/ {toBengaliNumber(liveYesterdayViews)} ভিউ</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            নতুন একাউন্ট: {toBengaliNumber(accountStats.newYesterday)} টি
          </p>
        </div>

        {/* Last 7 Days */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">গত ৭ দিন</span>
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <CalendarRange className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(wpReport?.last7DaysVisitors || liveTodayVisitors)} <span className="text-xs font-bold text-slate-400">/ {toBengaliNumber(wpReport?.last7DaysViews || liveTodayViews)} ভিউ</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">সাপ্তাহিক মোট ট্রাফিক</p>
        </div>

        {/* Last 30 Days */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">গত ৩০ দিন</span>
            <div className="w-8 h-8 rounded-full bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
              <CalendarDays className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(wpReport?.last30DaysVisitors || liveTodayVisitors)} <span className="text-xs font-bold text-slate-400">/ {toBengaliNumber(wpReport?.last30DaysViews || liveTodayViews)} ভিউ</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            চলতি মাস: {toBengaliNumber(wpReport?.thisMonthViews || liveTodayViews)} ভিউ
          </p>
        </div>

        {/* New Accounts Today */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">আজকের নতুন একাউন্ট</span>
            <div className="w-8 h-8 rounded-full bg-lime-50 text-lime-700 flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {toBengaliNumber(accountStats.newToday)} <span className="text-base font-extrabold text-slate-500">টি</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            গতকাল: {toBengaliNumber(accountStats.newYesterday)} টি
          </p>
        </div>

        {/* New Accounts 7d / 30d */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">নতুন একাউন্ট (৭/৩০ দিন)</span>
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {toBengaliNumber(accountStats.newLast7Days)} <span className="text-base font-bold text-slate-400">/ {toBengaliNumber(accountStats.newLast30Days)}</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            চলতি মাসে: {toBengaliNumber(accountStats.newThisMonth)} টি
          </p>
        </div>

        {/* Best Ever Day */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">সর্বোচ্চ দিনের রেকর্ড</span>
            <div className="w-8 h-8 rounded-full bg-yellow-50 text-yellow-600 flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(effectiveBestDayViews)} <span className="text-xs font-bold text-slate-400">ভিউ</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1 truncate" title={effectiveBestDayDate}>
            {effectiveBestDayDate} ({toBengaliNumber(effectiveBestDayVisitors)} ভিজিটর)
          </p>
        </div>

        {/* Peak Online Ever & Today */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs hover:border-emerald-200 transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">সর্বোচ্চ কনকারেন্ট</span>
            <div className="w-8 h-8 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {toBengaliNumber(effectiveEverPeak)} <span className="text-base font-extrabold text-slate-500">জন</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            আজকের সর্বোচ্চ: {toBengaliNumber(effectiveTodayPeak)} জন
          </p>
        </div>
      </div>

      {/* 2C. Live Session Iconic Breakdown (preserving all original KPI cards) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">নিবন্ধিত নাগরিক</span>
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.registeredUsers)} জন
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">লগইনকৃত অনলাইন</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">গেস্ট ভিজিটর</span>
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.guestVisitors)} জন
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">লগইন ছাড়াই ভিজিট</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">নতুন / ফিরে আসা</span>
            <div className="w-8 h-8 rounded-full bg-violet-50 text-violet-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.newVisitors)} / {toBengaliNumber(stats.returningVisitors)}
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">লাইভ নতুন বনাম নিয়মিত</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">স্টাফ ও অ্যাডমিন</span>
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0B7A3B] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.adminsOnline)} জন
          </div>
          <p className="text-[10px] sm:text-[11px] text-[#0B7A3B] font-bold mt-1">অ্যাডমিন/এডিটর/মডারেটর</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">মোবাইল ইউজার</span>
            <div className="w-8 h-8 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.mobileCount)} জন
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            {stats.totalOnline > 0 ? toBengaliNumber(Math.round((stats.mobileCount / stats.totalOnline) * 100)) : '০'}% মোবাইল ট্রাফিক
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">গড় অবস্থান সময়</span>
            <div className="w-8 h-8 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center">
              <Timer className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 leading-tight">
            {formatDuration(stats.avgDurationSeconds)}
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            সেশন ভিউ: {toBengaliNumber(stats.totalSessionPageViews)}
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">ডেস্কটপ / ট্যাব</span>
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Laptop className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900">
            {toBengaliNumber(stats.desktopCount)} / {toBengaliNumber(stats.tabletCount)}
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">লাইভ ডেস্কটপ ও ট্যাবলেট</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-2xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] sm:text-xs font-black text-slate-700">শীর্ষ ট্রাফিক সোর্স</span>
            <div className="w-8 h-8 rounded-full bg-fuchsia-50 text-fuchsia-600 flex items-center justify-center">
              <Globe2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-900 truncate">
            {wpReport?.topReferrers[0]?.name || stats.referrers[0]?.name || 'Direct'}
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 font-bold mt-1">
            {toBengaliNumber(wpReport?.topReferrers[0]?.count || stats.referrers[0]?.count || 0)} টি ভিজিট
          </p>
        </div>
      </div>

      {/* 2D. WordPress-Style Daily Visitors, Page Views & New Accounts Chart + 24h Peak Hours */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#0B7A3B]" />
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  দৈনিক ভিজিটর, পেজ ভিউ ও নতুন একাউন্ট ট্রেন্ড
                </h3>
                <p className="text-[11px] text-slate-400 font-bold">
                  বাংলাদেশ সময় (Asia/Dhaka) অনুযায়ী রিয়েল-টাইম ডেটা
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
              <button
                onClick={() => setChartRange(7)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                  chartRange === 7 ? 'bg-[#0B7A3B] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ৭ দিন
              </button>
              <button
                onClick={() => setChartRange(30)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                  chartRange === 30 ? 'bg-[#0B7A3B] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ৩০ দিন
              </button>
            </div>
          </div>

          {loadingWpReport && chartSeriesData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs font-bold text-slate-400">
              দৈনিক পরিসংখ্যান লোড হচ্ছে...
            </div>
          ) : chartSeriesData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs font-bold text-slate-400">
              এখনো দৈনিক ট্রাফিক ডাটা তৈরি হয়নি
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartSeriesData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fontWeight: 700 }}
                    interval={chartRange === 30 ? 3 : 0}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fontWeight: 700 }} />
                  <Tooltip />
                  <Bar dataKey="pageViews" fill="#0B7A3B" radius={[4, 4, 0, 0]} name="পেজ ভিউ" />
                  <Bar dataKey="uniqueVisitors" fill="#0ea5e9" radius={[4, 4, 0, 0]} name="ভিজিটর" />
                  <Bar dataKey="newAccounts" fill="#f59e0b" radius={[4, 4, 0, 0]} name="নতুন একাউন্ট" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold pt-1">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0B7A3B]" /> পেজ ভিউ
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> ইউনিক ভিজিটর
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> নতুন একাউন্ট
            </span>
          </div>
        </div>

        {/* 24-Hour Peak Traffic Chart */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#0B7A3B]" />
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  ঘণ্টাভিত্তিক ট্রাফিক (২৪ ঘণ্টা)
                </h3>
                <p className="text-[11px] text-slate-400 font-bold">দিনের কোন সময়ে বেশি ভিজিটর আসে</p>
              </div>
            </div>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourlyBarData} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="hourlyViewsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="hour" tick={{ fontSize: 9, fontWeight: 700 }} interval={5} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fontWeight: 700 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="views"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  fill="url(#hourlyViewsGrad)"
                  name="পেজ ভিউ"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 3. Live Concurrency Chart + Top Pages & Areas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#0B7A3B]" />
              <h3 className="text-sm sm:text-base font-black text-slate-900">
                রিয়েল-টাইম কনকারেন্ট ভিজিটর গ্রাফ (লাইভ সেশন ট্রেন্ড)
              </h3>
            </div>
            <span className="text-[11px] font-bold text-[#0B7A3B] bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
              {toBengaliNumber(timeline.length)} টি লাইভ রিডিং
            </span>
          </div>

          {timeline.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs font-bold text-slate-400">
              লাইভ ডাটা সংগ্রহ হচ্ছে...
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="liveTotalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0B7A3B" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#0B7A3B" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="liveGuestGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fontWeight: 700 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fontWeight: 700 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="online" stroke="#0B7A3B" strokeWidth={2.5} fill="url(#liveTotalGrad)" name="মোট অনলাইন" />
                  <Area type="monotone" dataKey="guests" stroke="#f59e0b" strokeWidth={1.5} fill="url(#liveGuestGrad)" name="গেস্ট" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Locations / Areas */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <MapPin className="w-5 h-5 text-[#0B7A3B]" />
              <h3 className="text-sm sm:text-base font-black text-slate-900">
                ইউনিয়ন ও অঞ্চলভিত্তিক ভিজিটর
              </h3>
            </div>

            {stats.locations.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs font-bold">
                বর্তমানে কোনো সক্রিয় অবস্থানের তথ্য নেই
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {stats.locations.map((loc) => (
                  <button
                    key={loc.name}
                    onClick={() => {
                      setSearchQuery(loc.name);
                      setActiveTab('sessions');
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-emerald-50/50 hover:bg-emerald-100/70 border border-emerald-100 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#0B7A3B] shrink-0" />
                      <span className="text-xs font-black text-slate-800 truncate">{loc.name}</span>
                    </div>
                    <span className="text-[11px] font-black bg-emerald-100 text-[#0B7A3B] px-2.5 py-0.5 rounded-full border border-emerald-200 shrink-0">
                      {toBengaliNumber(loc.count)} জন
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-emerald-100 flex items-center justify-between text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5 font-bold">
              <Wifi className="w-3.5 h-3.5 text-[#0B7A3B]" />
              হার্টবিট ইন্টারভাল
            </span>
            <span className="font-black text-[#0B7A3B]">প্রতি ২৫ সেকেন্ড</span>
          </div>
        </div>
      </div>

      {/* Top Active Pages Bar */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-[#0B7A3B]" />
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              বর্তমানে সক্রিয় জনপ্রিয় পাতা (ক্লিক করে ফিল্টার করুন)
            </h3>
          </div>
          <span className="text-xs font-bold text-[#0B7A3B] bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
            শীর্ষ {toBengaliNumber(stats.topPages.length)} রুট
          </span>
        </div>

        {stats.topPages.length === 0 ? (
          <div className="py-6 text-center text-slate-400 text-xs font-bold">
            বর্তমানে কোনো সক্রিয় পেজ ব্রাউজিং ডেটা নেই
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {stats.topPages.map((page, idx) => {
              const percentage = stats.totalOnline > 0 ? Math.round((page.count / stats.totalOnline) * 100) : 0;
              return (
                <div key={page.path} className="space-y-1.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-100">
                  <div className="flex items-center justify-between text-xs font-bold gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-emerald-100 text-[#0B7A3B] flex items-center justify-center text-[10px] font-black shrink-0">
                        {toBengaliNumber(idx + 1)}
                      </span>
                      <button
                        onClick={() => {
                          setSearchQuery(page.path);
                          setActiveTab('sessions');
                        }}
                        className="text-left text-slate-900 hover:text-[#0B7A3B] truncate font-extrabold cursor-pointer"
                        title={`ফিল্টার করুন: ${page.path}`}
                      >
                        {page.title || page.path}
                      </button>
                      <Link
                        to={page.path}
                        target="_blank"
                        className="text-[#0B7A3B] hover:scale-110 transition-transform shrink-0"
                        title="পেজটি নতুন ট্যাবে খুলুন"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[#0B7A3B] font-black">{toBengaliNumber(page.count)} জন</span>
                      <span className="text-slate-400 text-[10px]">({toBengaliNumber(percentage)}%)</span>
                    </div>
                  </div>
                  <div className="w-full bg-emerald-100/70 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-[#0B7A3B] h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(4, percentage)}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">{page.path}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. View Switcher Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'sessions', label: `সক্রিয় ভিজিটর (${toBengaliNumber(filteredPresences.length)})`, icon: Eye },
          { id: 'totals', label: `টোটাল ও নতুন একাউন্ট (${toBengaliNumber(accountStats.totalAccounts)})`, icon: UserPlus },
          { id: 'activity', label: `লাইভ ইভেন্ট ও সার্চ (${toBengaliNumber(liveFeed.length)})`, icon: Route },
          { id: 'charts', label: 'ভিজিটর বিশ্লেষণ ও উৎস', icon: BarChart3 }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black whitespace-nowrap transition-all cursor-pointer shrink-0 ${
              activeTab === tab.id
                ? 'bg-[#0B7A3B] text-white shadow-md'
                : 'bg-white text-slate-700 border border-emerald-100 hover:bg-emerald-50'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* TAB: TOTALS, TOP PAGES & LIVE RECENT SIGNUPS */}
      {activeTab === 'totals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Live Recent New Accounts */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0B7A3B] flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">সর্বশেষ নতুন একাউন্টসমূহ (লাইভ)</h3>
                  <p className="text-[11px] text-slate-400 font-bold">
                    আজ +{toBengaliNumber(accountStats.newToday)} • ৭ দিনে +{toBengaliNumber(accountStats.newLast7Days)} • মোট {toBengaliNumber(accountStats.totalAccounts)}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-black bg-emerald-50 text-[#0B7A3B] px-2.5 py-1 rounded-full border border-emerald-200">
                রিয়েল-টাইম
              </span>
            </div>

            {accountStats.recentSignups.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">
                এখনো কোনো নিবন্ধিত একাউন্ট পাওয়া যায়নি।
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[28rem] overflow-y-auto pr-1">
                {accountStats.recentSignups.map((acc) => (
                  <div key={acc.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {acc.photoURL ? (
                        <img
                          src={acc.photoURL}
                          alt={acc.name}
                          className="w-10 h-10 rounded-full object-cover border border-emerald-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#0B7A3B] font-black flex items-center justify-center text-sm shrink-0">
                          {acc.name.charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 flex items-center gap-1 truncate">
                          <span className="truncate">{acc.name}</span>
                          {acc.verified && <BadgeCheck className="w-3.5 h-3.5 text-[#0B7A3B] shrink-0" />}
                        </div>
                        <div className="text-[10px] text-slate-500 font-bold truncate">
                          {acc.union} • {acc.role === 'super_admin' ? 'সুপার অ্যাডমিন' : acc.role === 'admin' ? 'অ্যাডমিন' : acc.role === 'moderator' ? 'মডারেটর' : acc.role === 'editor' ? 'এডিটর' : 'নাগরিক'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <Link
                        to={`/profile/${acc.id}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 text-[10px] font-black text-[#0B7A3B] hover:underline"
                      >
                        প্রোফাইল <ArrowUpRight className="w-3 h-3" />
                      </Link>
                      <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                        {formatJoinDateTime(acc.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All-Time / Recent Top Pages from Firestore */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-cyan-50 text-cyan-600 flex items-center justify-center">
                  <Flame className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">সর্বাধিক দেখা পাতাসমূহ (All-Time)</h3>
                  <p className="text-[11px] text-slate-400 font-bold">
                    মোট {toBengaliNumber(effectiveTotalViews)} টি পেজ ভিউ রেকর্ড থেকে সংগৃহীত
                  </p>
                </div>
              </div>
              <button
                onClick={() => loadWpReport()}
                disabled={loadingWpReport}
                className="text-[11px] font-black text-[#0B7A3B] hover:underline cursor-pointer inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingWpReport ? 'animate-spin' : ''}`} /> রিফ্রেশ
              </button>
            </div>

            {!wpReport || wpReport.topPages.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">
                এখনো পর্যাপ্ত পেজ ভিউ রেকর্ড জমা হয়নি।
              </p>
            ) : (
              <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
                {wpReport.topPages.map((pg, idx) => {
                  const maxViews = wpReport.topPages[0]?.count || 1;
                  const pct = Math.round((pg.count / maxViews) * 100);
                  return (
                    <div key={pg.path || pg.name} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-[#0B7A3B] text-[10px] font-black flex items-center justify-center shrink-0">
                            {toBengaliNumber(idx + 1)}
                          </span>
                          <Link
                            to={pg.path || '/'}
                            target="_blank"
                            className="font-mono font-bold text-slate-800 hover:text-[#0B7A3B] truncate"
                          >
                            {pg.name}
                          </Link>
                        </div>
                        <span className="font-black text-[#0B7A3B] shrink-0">
                          {toBengaliNumber(pg.count)} ভিউ
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-emerald-50 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0B7A3B] transition-all duration-500"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top Referrers All-Time */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <div className="w-8 h-8 rounded-full bg-fuchsia-50 text-fuchsia-600 flex items-center justify-center">
                <Compass className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-black text-slate-900">ট্রাফিক সোর্স / রেফারার (ঐতিহাসিক)</h3>
            </div>
            {!wpReport || wpReport.topReferrers.length === 0 ? (
              <p className="py-8 text-center text-xs font-bold text-slate-400">কোনো রেফারার ডাটা নেই।</p>
            ) : (
              <div className="space-y-2.5">
                {wpReport.topReferrers.map((ref) => {
                  const totalRef = wpReport.topReferrers.reduce((s, r) => s + r.count, 0) || 1;
                  const pct = Math.round((ref.count / totalRef) * 100);
                  return (
                    <div key={ref.name} className="space-y-1">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-slate-800">{ref.name}</span>
                        <span className="text-[#0B7A3B]">
                          {toBengaliNumber(ref.count)} ({toBengaliNumber(pct)}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Union & Role Account Distribution */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <MapPin className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-black text-slate-900">ইউনিয়ন ও রোলভিত্তিক একাউন্ট বিভাজন</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <h4 className="text-[11px] font-black text-slate-500 uppercase">ইউনিয়নভিত্তিক</h4>
                {accountStats.unionCounts.length === 0 ? (
                  <p className="text-xs text-slate-400 font-bold">তথ্য নেই</p>
                ) : (
                  accountStats.unionCounts.map((u) => (
                    <div key={u.name} className="flex items-center justify-between text-xs p-2 rounded-xl bg-emerald-50/50 border border-emerald-100">
                      <span className="font-bold text-slate-800 truncate">{u.name}</span>
                      <span className="font-black text-[#0B7A3B] shrink-0">{toBengaliNumber(u.value)}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="space-y-2">
                <h4 className="text-[11px] font-black text-slate-500 uppercase">রোলভিত্তিক</h4>
                {accountStats.roleCounts.length === 0 ? (
                  <p className="text-xs text-slate-400 font-bold">তথ্য নেই</p>
                ) : (
                  accountStats.roleCounts.map((r) => (
                    <div key={r.name} className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50 border border-slate-200/70">
                      <span className="font-bold text-slate-800 truncate">{r.name}</span>
                      <span className="font-black text-slate-700 shrink-0">{toBengaliNumber(r.value)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: LIVE SESSIONS (Dual Desktop Table + Mobile Cards) */}
      {activeTab === 'sessions' && (
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="নাম, ইমেইল, পেজ, ব্রাউজার, রেফারার বা এলাকা..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs bg-emerald-50/40 border border-emerald-200 rounded-xl focus:outline-none focus:border-[#0B7A3B] text-slate-800"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
              <select
                value={statusFilter}
                onChange={(e: any) => setStatusFilter(e.target.value)}
                className="text-xs bg-emerald-50/40 border border-emerald-200 rounded-xl px-3 py-2 text-slate-800 font-bold focus:outline-none focus:border-[#0B7A3B]"
              >
                <option value="all">সকল অবস্থা</option>
                <option value="online">সক্রিয় (Online)</option>
                <option value="idle">নিষ্ক্রিয় (Idle)</option>
                <option value="away">ব্যাকগ্রাউন্ড (Away)</option>
              </select>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="text-xs bg-emerald-50/40 border border-emerald-200 rounded-xl px-3 py-2 text-slate-800 font-bold focus:outline-none focus:border-[#0B7A3B]"
              >
                <option value="all">সকল রোল</option>
                <option value="super_admin">সুপার অ্যাডমিন</option>
                <option value="admin">অ্যাডমিন</option>
                <option value="moderator">মডারেটর</option>
                <option value="editor">এডিটর</option>
                <option value="user">নাগরিক</option>
                <option value="guest">গেস্ট</option>
              </select>

              <select
                value={deviceFilter}
                onChange={(e) => setDeviceFilter(e.target.value)}
                className="text-xs bg-emerald-50/40 border border-emerald-200 rounded-xl px-3 py-2 text-slate-800 font-bold focus:outline-none focus:border-[#0B7A3B]"
              >
                <option value="all">সকল ডিভাইস</option>
                <option value="mobile">মোবাইল</option>
                <option value="desktop">ডেস্কটপ</option>
                <option value="tablet">ট্যাবলেট</option>
              </select>

              <select
                value={visitorTypeFilter}
                onChange={(e: any) => setVisitorTypeFilter(e.target.value)}
                className="text-xs bg-emerald-50/40 border border-emerald-200 rounded-xl px-3 py-2 text-slate-800 font-bold focus:outline-none focus:border-[#0B7A3B]"
              >
                <option value="all">নতুন + নিয়মিত</option>
                <option value="new">শুধু নতুন</option>
                <option value="returning">ফিরে আসা</option>
              </select>

              {hasActiveFilters && (
                <button
                  onClick={handleResetFilters}
                  className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black whitespace-nowrap cursor-pointer inline-flex items-center gap-1"
                >
                  <Filter className="w-3.5 h-3.5" /> রিসেট
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-slate-400 text-xs font-bold">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#0B7A3B]" />
              লাইভ ভিজিটর ডাটা লোড হচ্ছে...
            </div>
          ) : filteredPresences.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-bold">
              এই মুহূর্তে ফিল্টারের সাথে মেলে এমন কোনো সক্রিয় ভিজিটর পাওয়া যায়নি।
            </div>
          ) : (
            <>
              {/* Mobile Cards View */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredPresences.map((p) => {
                  const isCurrentSession = !!user?.uid && p.userId === user.uid;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-2xl border border-emerald-100 bg-emerald-50/20 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            {p.userAvatar ? (
                              <img src={p.userAvatar} alt={p.userName} className="w-10 h-10 rounded-full object-cover border border-emerald-200" />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#0B7A3B] font-black flex items-center justify-center text-sm">
                                {(p.userName || 'V').charAt(0)}
                              </div>
                            )}
                            <span
                              className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${
                                p.status === 'online' ? 'bg-[#0B7A3B]' : p.status === 'idle' ? 'bg-amber-500' : 'bg-slate-400'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-black text-slate-900 text-xs truncate flex items-center gap-1.5">
                              {p.userName}
                              {isCurrentSession && (
                                <span className="text-[9px] bg-emerald-100 text-[#0B7A3B] px-1.5 py-0.5 rounded font-bold">আপনি</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{p.userEmail || 'গেস্ট ব্রাউজার সেশন'}</div>
                          </div>
                        </div>
                        {renderRoleBadge(p)}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-white rounded-xl p-2 border border-slate-100">
                          <span className="text-slate-400 block text-[10px]">বর্তমান পেজ</span>
                          <Link to={p.currentPath} target="_blank" className="font-bold text-[#0B7A3B] truncate block">
                            {p.pageTitle || p.currentPath}
                          </Link>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-slate-100">
                          <span className="text-slate-400 block text-[10px]">উৎস ও এলাকা</span>
                          <span className="font-bold text-slate-800 truncate block">
                            {p.referrer || 'Direct'} • {p.location}
                          </span>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-slate-100">
                          <span className="text-slate-400 block text-[10px]">ডিভাইস</span>
                          <span className="font-bold text-slate-700 truncate block">
                            {p.os} • {p.browser}
                          </span>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-slate-100">
                          <span className="text-slate-400 block text-[10px]">সময়কাল / সক্রিয়</span>
                          <span className="font-bold text-slate-700 truncate block">
                            {formatLiveDuration(p)} • {formatLastSeen(p.lastSeenAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          {renderStatusBadge(p.status)}
                          <span className="text-[10px] font-bold text-slate-500">
                            {p.isNewVisitor === false ? 'নিয়মিত' : 'নতুন'} • {toBengaliNumber(p.pageViewsInSession || 1)} ভিউ
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setSelectedUser(p)}
                            className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-black cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> বিস্তারিত
                          </button>
                          <button
                            onClick={() => setDirectTarget(p)}
                            className="p-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0B7A3B] cursor-pointer"
                            title="সরাসরি মেসেজ পাঠান"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          {p.role !== 'super_admin' && !isCurrentSession && (
                            <button
                              onClick={() => setUserToKick(p)}
                              className="p-1.5 rounded-xl bg-red-50 border border-red-200 text-red-600 cursor-pointer"
                              title="সেশন বন্ধ করুন"
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-emerald-100 text-[11px] font-black text-slate-500 uppercase tracking-wider bg-emerald-50/40">
                      <th className="py-3 px-4 rounded-l-xl">ইউজার ও ধরন</th>
                      <th className="py-3 px-3">রোল</th>
                      <th className="py-3 px-3">বর্তমান পেজ ও ভিউ</th>
                      <th className="py-3 px-3">উৎস (Referrer)</th>
                      <th className="py-3 px-3">ডিভাইস ও এলাকা</th>
                      <th className="py-3 px-3">সময়কাল</th>
                      <th className="py-3 px-3">সর্বশেষ সক্রিয়</th>
                      <th className="py-3 px-4 text-right rounded-r-xl">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50 text-xs">
                    {filteredPresences.map((p) => {
                      const isCurrentSession = !!user?.uid && p.userId === user.uid;
                      return (
                        <tr key={p.id} className="hover:bg-emerald-50/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="relative shrink-0">
                                {p.userAvatar ? (
                                  <img src={p.userAvatar} alt={p.userName} className="w-9 h-9 rounded-full object-cover border border-emerald-200" />
                                ) : (
                                  <div className="w-9 h-9 rounded-full bg-emerald-100 text-[#0B7A3B] font-black flex items-center justify-center text-xs">
                                    {(p.userName || 'V').charAt(0)}
                                  </div>
                                )}
                                <span
                                  className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${
                                    p.status === 'online' ? 'bg-[#0B7A3B]' : p.status === 'idle' ? 'bg-amber-500' : 'bg-slate-400'
                                  }`}
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-black text-slate-900 truncate flex items-center gap-1.5">
                                  {p.userName}
                                  {isCurrentSession && (
                                    <span className="text-[9px] bg-emerald-100 text-[#0B7A3B] px-1.5 py-0.5 rounded font-bold border border-emerald-200">
                                      আপনি
                                    </span>
                                  )}
                                  <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-bold">
                                    {p.isNewVisitor === false ? 'নিয়মিত' : 'নতুন'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {p.userEmail || p.id.substring(0, 18)}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              {renderRoleBadge(p)}
                              {renderStatusBadge(p.status)}
                            </div>
                          </td>

                          <td className="py-3 px-3 max-w-[230px]">
                            <Link
                              to={p.currentPath}
                              target="_blank"
                              className="font-bold text-[#0B7A3B] hover:underline truncate block"
                              title={p.currentPath}
                            >
                              {p.pageTitle || p.currentPath}
                            </Link>
                            <div className="text-[10px] text-slate-400 truncate">
                              {p.currentPath} • {toBengaliNumber(p.pageViewsInSession || 1)} পেজ ভিউ
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">
                              <Compass className="w-3 h-3 text-slate-500" />
                              {p.referrer || 'Direct'}
                            </span>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              {p.deviceType === 'mobile' ? (
                                <Smartphone className="w-4 h-4 text-teal-600 shrink-0" />
                              ) : p.deviceType === 'tablet' ? (
                                <Tablet className="w-4 h-4 text-blue-600 shrink-0" />
                              ) : (
                                <Laptop className="w-4 h-4 text-indigo-600 shrink-0" />
                              )}
                              <div>
                                <div className="font-bold text-slate-700">
                                  {p.os} • {p.browser}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {p.location || 'পুঠিয়া'} {p.networkType && p.networkType !== '—' ? `• ${p.networkType}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-700">
                            {formatLiveDuration(p)}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                              <Clock className="w-3 h-3" />
                              {formatLastSeen(p.lastSeenAt)}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedUser(p)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                                title="সম্পূর্ণ যাত্রা ও সেশন বিবরণ"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setDirectTarget(p)}
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0B7A3B] transition-colors cursor-pointer"
                                title="সরাসরি মেসেজ পাঠান"
                              >
                                <MessageSquare className="w-4 h-4" />
                              </button>
                              {p.role !== 'super_admin' && !isCurrentSession && (
                                <button
                                  onClick={() => setUserToKick(p)}
                                  className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 transition-colors cursor-pointer"
                                  title="সেশন ফোর্স কিক / বন্ধ করুন"
                                >
                                  <UserX className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: LIVE FEED + RECENT PAGE VIEWS & SEARCHES */}
      {activeTab === 'activity' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Live event stream */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#0B7A3B] animate-pulse" />
                লাইভ ইভেন্ট স্ট্রিম
              </h3>
              {liveFeed.length > 0 && (
                <button
                  onClick={() => setLiveFeed([])}
                  className="text-[11px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  ক্লিয়ার
                </button>
              )}
            </div>
            {liveFeed.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">
                এই পেজ খোলা অবস্থায় ভিজিটররা প্রবেশ, পেজ পরিবর্তন বা বিদায় নিলে এখানে সাথে সাথে দেখা যাবে।
              </p>
            ) : (
              <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                {liveFeed.map((ev) => (
                  <div key={ev.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                          ev.type === 'join'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ev.type === 'leave'
                            ? 'bg-rose-100 text-rose-700'
                            : ev.type === 'page'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {ev.type === 'join' ? 'প্রবেশ' : ev.type === 'leave' ? 'বিদায়' : ev.type === 'page' ? 'পেজ বদল' : 'স্ট্যাটাস'}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {new Date(ev.timestamp).toLocaleTimeString('bn-BD')}
                      </span>
                    </div>
                    <div className="font-black text-slate-900">{ev.visitorName}</div>
                    <div className="text-[11px] text-slate-600 break-all">{ev.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Page Views from Firestore */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#0B7A3B]" />
                সাম্প্রতিক পেজ ভিউ (Firestore)
              </h3>
              <button
                onClick={loadRecentActivity}
                disabled={loadingActivity}
                className="text-[11px] font-black text-[#0B7A3B] hover:underline cursor-pointer inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingActivity ? 'animate-spin' : ''}`} /> রিফ্রেশ
              </button>
            </div>
            {loadingActivity ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</p>
            ) : recentPageViews.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">এখনো কোনো পেজ ভিউ রেকর্ড নেই।</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto pr-1">
                {recentPageViews.map((pv) => (
                  <div key={pv.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <Link to={pv.path} target="_blank" className="font-mono font-bold text-[#0B7A3B] hover:underline truncate block">
                        {pv.path}
                      </Link>
                      <span className="text-[10px] text-slate-400">{pv.userId ? `ইউজার: ${pv.userId.slice(0, 12)}` : 'গেস্ট'}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {pv.timestamp ? new Date(pv.timestamp).toLocaleTimeString('bn-BD') : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Searches from Firestore */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Search className="w-4 h-4 text-[#0B7A3B]" />
                সাম্প্রতিক অনুসন্ধান (Search Log)
              </h3>
            </div>
            {loadingActivity ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</p>
            ) : recentSearches.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">এখনো কোনো সার্চ কোয়েরি রেকর্ড নেই।</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto pr-1">
                {recentSearches.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-black text-slate-900 truncate">“{s.query}”</div>
                      <span className="text-[10px] text-slate-400">{s.userId ? `ইউজার: ${s.userId.slice(0, 12)}` : 'গেস্ট'}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {s.timestamp ? new Date(s.timestamp).toLocaleTimeString('bn-BD') : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DEEP ANALYTICS CHARTS & SOURCES */}
      {activeTab === 'charts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Device Split */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <h3 className="text-sm font-black text-slate-900">ডিভাইস বিভাজন</h3>
            {devicePieData.length === 0 ? (
              <p className="py-12 text-center text-xs font-bold text-slate-400">ডাটা নেই</p>
            ) : (
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={devicePieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={4}>
                      {devicePieData.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              {devicePieData.map((d, i) => (
                <span key={d.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                  {d.name}: {toBengaliNumber(d.value)}
                </span>
              ))}
            </div>
          </div>

          {/* Status Split */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <h3 className="text-sm font-black text-slate-900">ভিজিটর স্ট্যাটাস</h3>
            {statusPieData.length === 0 ? (
              <p className="py-12 text-center text-xs font-bold text-slate-400">ডাটা নেই</p>
            ) : (
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={4}>
                      {statusPieData.map((_, i) => (
                        <Cell key={i} fill={['#0B7A3B', '#f59e0b', '#64748b'][i % 3]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              {statusPieData.map((d, i) => (
                <span key={d.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ['#0B7A3B', '#f59e0b', '#64748b'][i % 3] }} />
                  {d.name}: {toBengaliNumber(d.value)}
                </span>
              ))}
            </div>
          </div>

          {/* Traffic Referrers */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <h3 className="text-sm font-black text-slate-900">ট্রাফিক সোর্স (Referrer)</h3>
            {stats.referrers.length === 0 ? (
              <p className="py-12 text-center text-xs font-bold text-slate-400">ডাটা নেই</p>
            ) : (
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.referrers} layout="vertical" margin={{ left: 10, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="name" width={72} tick={{ fontSize: 11, fontWeight: 700 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0B7A3B" radius={[0, 6, 6, 0]} name="ভিজিটর" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Browsers */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4 md:col-span-1 lg:col-span-2">
            <h3 className="text-sm font-black text-slate-900">ব্রাউজার ব্যবহার</h3>
            {stats.browsers.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">ডাটা নেই</p>
            ) : (
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.browsers}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fontWeight: 700 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0ea5e9" radius={[6, 6, 0, 0]} name="ভিজিটর" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Operating Systems */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-100 shadow-2xs space-y-4">
            <h3 className="text-sm font-black text-slate-900">অপারেটিং সিস্টেম (OS)</h3>
            {stats.operatingSystems.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-slate-400">ডাটা নেই</p>
            ) : (
              <div className="space-y-2.5">
                {stats.operatingSystems.map((item) => {
                  const pct = stats.totalOnline > 0 ? Math.round((item.count / stats.totalOnline) * 100) : 0;
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-slate-800">{item.name}</span>
                        <span className="text-[#0B7A3B]">{toBengaliNumber(item.count)} ({toBengaliNumber(pct)}%)</span>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div className="bg-[#0B7A3B] h-full rounded-full" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Enhanced Session Inspector Modal (Full Journey + Tech Metadata) */}
      <AnimatePresence>
        {selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  {selectedUser.userAvatar ? (
                    <img src={selectedUser.userAvatar} alt={selectedUser.userName} className="w-12 h-12 rounded-2xl object-cover border border-emerald-200 shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-[#0B7A3B] flex items-center justify-center font-black text-lg shrink-0">
                      {(selectedUser.userName || 'V').charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-black text-slate-900 text-base truncate">{selectedUser.userName}</h3>
                    <p className="text-xs text-slate-500 truncate">{selectedUser.userEmail || 'গেস্ট সেশন'}</p>
                    <div className="flex items-center gap-1.5 mt-1">
                      {renderRoleBadge(selectedUser)}
                      {renderStatusBadge(selectedUser.status)}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedUser(null)}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">সেশন আইডি</span>
                  <span className="font-mono font-bold text-slate-800 break-all text-[11px]">{selectedUser.id}</span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">বর্তমান পেজ</span>
                  <Link to={selectedUser.currentPath} target="_blank" className="font-bold text-[#0B7A3B] hover:underline break-all">
                    {selectedUser.currentPath}
                  </Link>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">রেফারার / উৎস</span>
                  <span className="font-bold text-slate-800">{selectedUser.referrer || 'Direct'}</span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">OS ও ব্রাউজার</span>
                  <span className="font-bold text-slate-800">{selectedUser.os} ({selectedUser.browser})</span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">ডিভাইস ও স্ক্রিন</span>
                  <span className="font-bold text-slate-800">
                    {selectedUser.deviceType} • {selectedUser.screenResolution || '—'}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">নেটওয়ার্ক ও ভাষা</span>
                  <span className="font-bold text-slate-800">
                    {selectedUser.networkType || '—'} • {selectedUser.language || '—'}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">এলাকা ও টাইমজোন</span>
                  <span className="font-bold text-slate-800">
                    {selectedUser.location || 'পুঠিয়া'} ({selectedUser.timezone || 'Asia/Dhaka'})
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">সেশন শুরু / সময়কাল</span>
                  <span className="font-bold text-slate-800">{formatLiveDuration(selectedUser)}</span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50">
                  <span className="text-slate-400 block text-[10px] mb-0.5">মোট পেজ ভিউ</span>
                  <span className="font-bold text-slate-800">{toBengaliNumber(selectedUser.pageViewsInSession || 1)} টি</span>
                </div>
              </div>

              {/* Live Page Journey Timeline */}
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Route className="w-4 h-4 text-[#0B7A3B]" />
                  এই সেশনের পেজ যাত্রা (Page Journey)
                </h4>
                {!selectedUser.pageHistory || selectedUser.pageHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 font-bold bg-slate-50 rounded-2xl p-4 text-center">
                    বর্তমান পেজ: {selectedUser.currentPath}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {selectedUser.pageHistory.map((step, idx) => (
                      <div key={`${step.path}_${idx}`} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-emerald-50/40 border border-emerald-100 text-xs">
                        <div className="min-w-0">
                          <Link to={step.path} target="_blank" className="font-bold text-[#0B7A3B] hover:underline truncate block">
                            {step.title || step.path}
                          </Link>
                          <span className="text-[10px] text-slate-400 font-mono truncate block">{step.path}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 shrink-0 font-bold">
                          {step.enteredAt ? new Date(step.enteredAt).toLocaleTimeString('bn-BD') : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-slate-100">
                <button
                  onClick={() => setSelectedUser(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  onClick={() => {
                    setDirectTarget(selectedUser);
                    setSelectedUser(null);
                  }}
                  className="flex-1 py-2.5 bg-[#0B7A3B] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> মেসেজ পাঠান
                </button>
                {selectedUser.role !== 'super_admin' && selectedUser.userId !== user?.uid && (
                  <button
                    onClick={() => {
                      setUserToKick(selectedUser);
                      setSelectedUser(null);
                    }}
                    className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                  >
                    সেশন কিক করুন
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 6. Direct Single-Visitor Message Modal */}
      <AnimatePresence>
        {directTarget && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-emerald-500/30 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 text-[#0B7A3B]">
                  <MessageSquare className="w-5 h-5" />
                  <h3 className="font-black text-base text-slate-900">সরাসরি লাইভ মেসেজ</h3>
                </div>
                <button onClick={() => setDirectTarget(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                প্রাপক: <strong className="text-slate-900">{directTarget.userName}</strong> ({directTarget.currentPath})
              </p>
              <form onSubmit={handleDirectMessageSubmit} className="space-y-4">
                <textarea
                  rows={3}
                  placeholder="আপনার বার্তা লিখুন যা সরাসরি এই ভিজিটরের স্ক্রিনে ভেসে উঠবে..."
                  value={directText}
                  onChange={(e) => setDirectText(e.target.value)}
                  className="w-full text-xs p-3 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:border-[#0B7A3B]"
                  required
                />
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDirectTarget(null)}
                    className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={sendingDirect}
                    className="flex-1 py-2.5 bg-[#0B7A3B] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingDirect ? 'পাঠানো হচ্ছে...' : 'পাঠান'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Kick Confirmation Modal */}
      <AnimatePresence>
        {userToKick && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-500/30 space-y-4"
            >
              <div className="flex items-center gap-3 text-red-600">
                <AlertTriangle className="w-7 h-7 shrink-0" />
                <h3 className="font-black text-base text-slate-900">সেশন বাতিল ও কিক নিশ্চিতকরণ</h3>
              </div>
              <p className="text-xs text-slate-600">
                আপনি কি নিশ্চিত যে <strong>{userToKick.userName}</strong> ({userToKick.userEmail || userToKick.id}) এর লাইভ সেশনটি বন্ধ করতে চান?
              </p>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">কারণ:</label>
                <input
                  type="text"
                  value={kickReason}
                  onChange={(e) => setKickReason(e.target.value)}
                  className="w-full text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-red-500"
                />
              </div>
              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={() => setUserToKick(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  onClick={handleKickConfirm}
                  disabled={kicking}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {kicking ? 'বন্ধ করা হচ্ছে...' : 'হ্যাঁ, কিক করুন'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 8. Global Broadcast Announcement Modal */}
      <AnimatePresence>
        {showBroadcastModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-emerald-500/30 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 text-[#0B7A3B]">
                  <Radio className="w-5 h-5 animate-pulse" />
                  <h3 className="font-black text-base text-slate-900">লাইভ ফ্ল্যাশ বার্তা সম্প্রচার</h3>
                </div>
                <button onClick={() => setShowBroadcastModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                এই বার্তাটি বর্তমানে সক্রিয় সকল <strong>({toBengaliNumber(stats.totalOnline)} জন)</strong> ভিজিটরের স্ক্রিনে তাৎক্ষণিকভাবে ভেসে উঠবে।
              </p>
              <form onSubmit={handleBroadcastSubmit} className="space-y-4">
                <textarea
                  rows={4}
                  placeholder="যেমন: জরুরি নোটিশ: কিছুক্ষণ পর নতুন সেবা যুক্ত করা হবে..."
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                  className="w-full text-xs p-3 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:border-[#0B7A3B]"
                  required
                />
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowBroadcastModal(false)}
                    className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={broadcasting}
                    className="flex-1 py-2.5 bg-[#0B7A3B] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {broadcasting ? 'পাঠানো হচ্ছে...' : 'এখনই সম্প্রচার করুন'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default RealtimeUserPresenceMonitor;
