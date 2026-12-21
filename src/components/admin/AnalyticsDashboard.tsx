import React, { useState, useEffect } from "react";
import {
  TrendingUp,
  Users,
  Eye,
  Search,
  Loader2,
  RefreshCw,
  BarChart3,
  FileText,
  Server,
  Flame,
  FileSpreadsheet,
  Sparkles,
  Download
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts";
import { collection, getCountFromServer, getDocs, limit, query } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "../../firebase";
import { getAnalyticsSummary } from "../../api";
import { AnalyticsSummary } from "../../types";

interface RealPlatformCounts {
  users: number;
  posts: number;
  comments: number;
  messages: number;
  reports: number;
  friendRequests: number;
  news: number;
  businesses: number;
}

const EMPTY_COUNTS: RealPlatformCounts = {
  users: 0,
  posts: 0,
  comments: 0,
  messages: 0,
  reports: 0,
  friendRequests: 0,
  news: 0,
  businesses: 0
};

async function safeCount(colName: string): Promise<number> {
  try {
    const snap = await getCountFromServer(collection(db, colName));
    return snap.data().count;
  } catch {
    try {
      const snap = await getDocs(query(collection(db, colName), limit(500)));
      return snap.size;
    } catch {
      return 0;
    }
  }
}

export default function AnalyticsDashboard() {
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [counts, setCounts] = useState<RealPlatformCounts>(EMPTY_COUNTS);
  const [firestoreLatencyMs, setFirestoreLatencyMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubTab, setActiveSubTab] = useState<"social" | "intel" | "visitor" | "reports" | "server">("social");

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const start = performance.now();
    try {
      const [
        analyticsData,
        users,
        posts,
        comments,
        messages,
        reports,
        friendRequests,
        news,
        businesses
      ] = await Promise.all([
        getAnalyticsSummary(),
        safeCount("users"),
        Promise.all([safeCount("discussions"), safeCount("reels")]).then(([d, r]) => d + r),
        safeCount("discussion_comments"),
        safeCount("chats"),
        safeCount("reports"),
        safeCount("friend_requests"),
        safeCount("news"),
        safeCount("businesses")
      ]);
      setSummary(analyticsData);
      setCounts({
        users,
        posts,
        comments,
        messages,
        reports,
        friendRequests,
        news,
        businesses
      });
      setFirestoreLatencyMs(Math.round(performance.now() - start));
    } catch (error) {
      console.error("Error fetching real analytics:", error);
      toast.error("রিয়েল অ্যানালিটিক্স ডাটা লোড করা যায়নি।");
    } finally {
      setLoading(false);
    }
  };

  const currentSummary: AnalyticsSummary = summary || {
    todayVisitors: 0,
    totalViews: 0,
    searchCount: 0,
    weeklyVisits: [],
    popularPages: [],
    popularSearches: []
  };

  const handleExportCsv = () => {
    const rows: string[][] = [
      ["Metric", "Value"],
      ["Today Views", String(currentSummary.todayVisitors)],
      ["Total Tracked Page Views", String(currentSummary.totalViews)],
      ["Total Tracked Searches", String(currentSummary.searchCount)],
      ["Users", String(counts.users)],
      ["Adda Posts", String(counts.posts)],
      ["Adda Comments", String(counts.comments)],
      ["Chats", String(counts.messages)],
      ["Reports", String(counts.reports)],
      ["Friend Requests", String(counts.friendRequests)],
      ["News", String(counts.news)],
      ["Businesses", String(counts.businesses)]
    ];

    const csvContent =
      "data:text/csv;charset=utf-8," +
      rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `puthia_real_analytics_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("রিয়েল অ্যানালিটিক্স CSV ডাউনলোড হয়েছে।");
  };

  if (loading) {
    return (
      <div className="py-32 flex flex-col items-center justify-center text-slate-400">
        <Loader2 className="animate-spin mb-4 text-[#006a4e]" size={40} />
        <p className="font-bold text-slate-700">রিয়েল ডাটাবেজ অ্যানালিটিক্স লোড হচ্ছে...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 w-full max-w-full overflow-hidden text-slate-800">
      {/* Header Banner */}
      <div className="w-full bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-900 p-6 sm:p-8 md:p-10 text-white shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 rounded-3xl border border-emerald-700/50">
        <div className="space-y-2 max-w-3xl">
          <span className="px-3 py-1 bg-white/20 border border-white/20 text-white text-xs font-black rounded-full uppercase inline-flex items-center gap-1.5 shadow-xs">
            <Sparkles size={14} className="text-emerald-300" /> Live Firestore Analytics
          </span>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight">
            প্ল্যাটফর্ম ডাটা অ্যানালিটিক্স ড্যাশবোর্ড
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100 font-medium leading-relaxed">
            Firestore ডাটাবেজ থেকে সরাসরি সংগৃহীত প্রকৃত ভিজিট, সার্চ, ইউজার, পোস্ট, নিউজ ও রিপোর্টের পরিসংখ্যান
          </p>
        </div>

        <button
          onClick={fetchData}
          className="px-6 py-3.5 bg-white text-emerald-900 hover:bg-emerald-50 rounded-2xl font-black text-xs transition-all shadow-lg flex items-center gap-2 cursor-pointer shrink-0 active:scale-95"
        >
          <RefreshCw size={15} className="text-emerald-700" /> রিয়েল ডাটা সিঙ্ক
        </button>
      </div>

      {/* Sub Tab Navigation */}
      <div className="w-full">
        <div className="flex items-center gap-2 bg-emerald-50/70 p-2 rounded-2xl border border-emerald-100 overflow-x-auto no-scrollbar shadow-xs">
          {[
            { id: "social", label: "প্ল্যাটফর্ম ওভারভিউ", icon: Flame },
            { id: "intel", label: "জনপ্রিয় পেজ ও সার্চ", icon: BarChart3 },
            { id: "visitor", label: "ভিজিটর ট্রেন্ড", icon: TrendingUp },
            { id: "reports", label: "রিপোর্ট এক্সপোর্ট", icon: FileText },
            { id: "server", label: "ডাটাবেজ কানেকশন", icon: Server }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id as any)}
              className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black transition-all whitespace-nowrap cursor-pointer shrink-0 min-w-max ${
                activeSubTab === tab.id
                  ? "bg-emerald-700 text-white shadow-md font-black"
                  : "text-emerald-900 hover:bg-emerald-100/80 hover:text-emerald-950"
              }`}
            >
              <tab.icon size={16} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div className="w-full space-y-8">
        {/* TAB 0: REAL PLATFORM OVERVIEW */}
        {activeSubTab === "social" && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { label: "আজকের পেজ ভিউ", val: currentSummary.todayVisitors, sub: "page_views (আজ)", color: "border-emerald-200 bg-emerald-50/50 text-[#0B7A3B]", icon: Eye },
                { label: "মোট ট্র্যাকড ভিউ", val: currentSummary.totalViews, sub: "সর্বশেষ রেকর্ড", color: "border-teal-200 bg-teal-50/50 text-teal-800", icon: TrendingUp },
                { label: "মোট অনুসন্ধান", val: currentSummary.searchCount, sub: "search_events", color: "border-blue-200 bg-blue-50/50 text-blue-800", icon: Search },
                { label: "নিবন্ধিত ইউজার", val: counts.users, sub: "users কালেকশন", color: "border-indigo-200 bg-indigo-50/50 text-indigo-800", icon: Users },
                { label: "আড্ডা পোস্ট", val: counts.posts, sub: "adda_posts", color: "border-purple-200 bg-purple-50/50 text-purple-800", icon: Flame },
                { label: "আড্ডা মন্তব্য", val: counts.comments, sub: "adda_comments", color: "border-sky-200 bg-sky-50/50 text-sky-800", icon: BarChart3 },
                { label: "প্রকাশিত নিউজ", val: counts.news, sub: "news কালেকশন", color: "border-amber-200 bg-amber-50/50 text-amber-800", icon: FileText },
                { label: "রিপোর্ট / অভিযোগ", val: counts.reports, sub: "reports কালেকশন", color: "border-rose-200 bg-rose-50/50 text-rose-800", icon: Server }
              ].map((m) => (
                <div key={m.label} className={`p-4 rounded-3xl border shadow-2xs space-y-1.5 ${m.color}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-black uppercase opacity-80">{m.label}</p>
                    <m.icon size={15} className="opacity-70" />
                  </div>
                  <h3 className="text-2xl font-black text-slate-900">{m.val.toLocaleString("bn-BD")}</h3>
                  <p className="text-[10px] font-bold opacity-75">{m.sub}</p>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900">কালেকশনভিত্তিক প্রকৃত রেকর্ড সংখ্যা</h3>
                  <p className="text-xs text-slate-500 font-bold">Firestore-এর প্রতিটি সক্রিয় কালেকশনের বর্তমান মোট সংখ্যা</p>
                </div>
                <button
                  onClick={handleExportCsv}
                  className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-[#0B7A3B] border border-emerald-200 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5"
                >
                  <FileSpreadsheet size={15} /> এক্সপোর্ট CSV
                </button>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[
                      { name: "ইউজার", count: counts.users },
                      { name: "পোস্ট", count: counts.posts },
                      { name: "মন্তব্য", count: counts.comments },
                      { name: "চ্যাট", count: counts.messages },
                      { name: "ফ্রেন্ড রিকো.", count: counts.friendRequests },
                      { name: "নিউজ", count: counts.news },
                      { name: "ব্যবসা", count: counts.businesses },
                      { name: "রিপোর্ট", count: counts.reports }
                    ]}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fontWeight: 700 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fontWeight: 700 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0B7A3B" radius={[6, 6, 0, 0]} name="মোট রেকর্ড" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: POPULAR PAGES & SEARCHES */}
        {activeSubTab === "intel" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black text-slate-900">সবচেয়ে বেশি ভিজিট হওয়া পেজসমূহ</h3>
                <p className="text-[11px] text-slate-500 font-bold">রিয়েল `page_views` লগ থেকে সংগৃহীত</p>
              </div>
              {currentSummary.popularPages.length === 0 ? (
                <p className="py-10 text-center text-xs font-bold text-slate-400">
                  এখনো কোনো পেজ ভিউ রেকর্ড হয়নি।
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {currentSummary.popularPages.map((p, idx) => (
                    <div key={idx} className="py-3 flex items-center justify-between text-xs gap-3">
                      <span className="font-mono font-bold text-slate-800 truncate">{p.path}</span>
                      <span className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full font-black text-[11px] shrink-0">
                        {p.count.toLocaleString("bn-BD")} ভিউ
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black text-slate-900">শীর্ষ নাগরিক অনুসন্ধানসমূহ</h3>
                <p className="text-[11px] text-slate-500 font-bold">রিয়েল `search_events` লগ থেকে সংগৃহীত</p>
              </div>
              {currentSummary.popularSearches.length === 0 ? (
                <p className="py-10 text-center text-xs font-bold text-slate-400">
                  এখনো কোনো সার্চ কোয়েরি রেকর্ড হয়নি।
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {currentSummary.popularSearches.map((s, idx) => (
                    <div key={idx} className="py-3 flex items-center justify-between text-xs gap-3">
                      <span className="font-bold text-slate-900 truncate">“{s.query}”</span>
                      <span className="px-2.5 py-1 bg-blue-50 text-blue-800 border border-blue-200 rounded-full font-black text-[11px] shrink-0">
                        {s.count.toLocaleString("bn-BD")} বার
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: VISITOR ANALYTICS */}
        {activeSubTab === "visitor" && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-6">
            <div>
              <h3 className="text-base font-black text-slate-900">গত ৭ দিনের রিয়েল ভিজিট ট্রেন্ড</h3>
              <p className="text-xs text-slate-500 font-bold">প্রকৃত `page_views` এন্ট্রি অনুযায়ী দৈনিক হিসাব</p>
            </div>

            {currentSummary.weeklyVisits.length === 0 ? (
              <p className="py-16 text-center text-xs font-bold text-slate-400">
                এখনো কোনো ভিজিট ট্রেন্ড ডাটা জমা হয়নি।
              </p>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={currentSummary.weeklyVisits}>
                    <defs>
                      <linearGradient id="colorVisits" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#006a4e" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#006a4e" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                    <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} />
                    <Tooltip />
                    <Area type="monotone" dataKey="count" stroke="#006a4e" strokeWidth={3} fillOpacity={1} fill="url(#colorVisits)" name="পেজ ভিউ" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: REPORTS */}
        {activeSubTab === "reports" && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
            <h3 className="text-base font-black text-slate-900">রিয়েল অ্যানালিটিক্স রিপোর্ট এক্সপোর্ট</h3>
            <p className="text-xs text-slate-500 font-bold">
              বর্তমান Firestore ডাটাবেজের প্রকৃত পরিসংখ্যান CSV ফরম্যাটে ডাউনলোড করুন।
            </p>
            <div className="pt-4 border-t border-slate-100 flex gap-3">
              <button
                onClick={handleExportCsv}
                className="px-5 py-2.5 bg-[#006a4e] hover:bg-emerald-800 text-white rounded-xl text-xs font-black shadow-md cursor-pointer inline-flex items-center gap-2"
              >
                <Download size={15} /> রিয়েল ডাটা সামারি (CSV)
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: DATABASE CONNECTION HEALTH */}
        {activeSubTab === "server" && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">Firestore কানেকশন ও প্রকৃত রেসপন্স টাইম</h3>
              <button
                onClick={fetchData}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw size={13} /> পুনরায় টেস্ট করুন
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <span className="text-[10px] text-slate-400 font-black block">ডাটাবেজ রাউন্ড-ট্রিপ সময়</span>
                <span className="text-xl font-black text-emerald-700">
                  {firestoreLatencyMs !== null ? `${firestoreLatencyMs} ms` : "—"}
                </span>
              </div>
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <span className="text-[10px] text-slate-400 font-black block">সিঙ্ককৃত মোট ভিউ রেকর্ড</span>
                <span className="text-xl font-black text-slate-900">
                  {currentSummary.totalViews.toLocaleString("bn-BD")}
                </span>
              </div>
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <span className="text-[10px] text-slate-400 font-black block">সিঙ্ককৃত মোট সার্চ রেকর্ড</span>
                <span className="text-xl font-black text-slate-900">
                  {currentSummary.searchCount.toLocaleString("bn-BD")}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
