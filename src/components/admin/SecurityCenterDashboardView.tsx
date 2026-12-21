import React, { useEffect, useState } from 'react';
import {
  Lock,
  Smartphone,
  Globe,
  Terminal,
  RefreshCw,
  CheckCircle2,
  Loader2,
  ShieldCheck
} from 'lucide-react';
import {
  ActiveSession,
  SecurityEventLog,
  fetchSecurityEventLogs,
  getCurrentActiveSessions
} from '../../services/advancedSecurityService';

export const SecurityCenterDashboardView: React.FC = () => {
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [logs, setLogs] = useState<SecurityEventLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadSecurityData = async () => {
    setLoading(true);
    try {
      setSessions(getCurrentActiveSessions());
      const realLogs = await fetchSecurityEventLogs();
      setLogs(realLogs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSecurityData();
  }, []);

  const handleRefresh = async () => {
    await loadSecurityData();
    setStatusMessage('রিয়েল সিকিউরিটি লগ সফলভাবে রিফ্রেশ করা হয়েছে।');
    setTimeout(() => setStatusMessage(null), 3500);
  };

  return (
    <div className="space-y-8 pb-12 text-slate-800">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-rose-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-rose-500/20 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div className="space-y-2">
          <span className="px-3 py-1 bg-rose-500/20 text-rose-300 border border-rose-400/30 rounded-full text-xs font-black uppercase inline-flex items-center gap-1.5">
            <Lock size={14} className="text-rose-400" /> Advanced Security Center
          </span>
          <h1 className="text-2xl sm:text-3xl font-black">নিরাপত্তা ও থ্রেট মনিটরিং ড্যাশবোর্ড</h1>
          <p className="text-xs text-rose-100/90 font-medium max-w-xl">
            বর্তমান সক্রিয় সেশন ও Firestore `security_events` থেকে সংগৃহীত রিয়েল সিকিউরিটি অডিট লগ
          </p>
        </div>

        <button
          onClick={handleRefresh}
          disabled={loading}
          className="px-5 py-3 bg-white text-slate-900 hover:bg-rose-50 rounded-2xl font-black text-xs transition-all shadow-md flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          <span>লগ রিফ্রেশ করুন</span>
        </button>
      </div>

      {statusMessage && (
        <div className="p-4 bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-2xl font-black text-xs flex items-center gap-2">
          <CheckCircle2 size={18} className="text-emerald-700" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Active Sessions Grid */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-6 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-100 pb-3">
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Smartphone size={18} className="text-emerald-700" />
            বর্তমান সক্রিয় সেশন ({sessions.length} টি)
          </h3>
        </div>

        {sessions.length === 0 ? (
          <div className="py-10 text-center text-xs font-bold text-slate-500">
            বর্তমানে কোনো সক্রিয় সেশন পাওয়া যায়নি।
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="p-4 rounded-2xl border space-y-2 transition-all bg-emerald-50/60 border-emerald-300"
              >
                <div className="flex justify-between items-start gap-2">
                  <span className="font-black text-xs text-slate-900 break-all">{sess.userName}</span>
                  <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-full text-[9px] font-black shrink-0">
                    বর্তমান সেশন
                  </span>
                </div>

                <div className="text-[11px] font-bold text-slate-600 space-y-1">
                  <div className="flex items-start gap-1">
                    <Smartphone size={12} className="text-slate-400 shrink-0 mt-0.5" />
                    <span className="break-all">{sess.device}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Globe size={12} className="text-slate-400 shrink-0" />
                    <span>{sess.location}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/60 text-[10px] text-slate-500 font-bold flex justify-between">
                  <span>সর্বশেষ সক্রিয়:</span>
                  <span>{sess.lastActive}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Security Audit & Threat Log Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-6 space-y-4">
        <h3 className="text-base font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
          <Terminal size={18} className="text-rose-600" />
          সিকিউরিটি অডিট ও থ্রেট ইভেন্ট লগ ({logs.length} টি)
        </h3>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
            <Loader2 size={18} className="animate-spin text-emerald-600" />
            <span>রিয়েল লগ লোড হচ্ছে...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
            <ShieldCheck size={32} className="text-emerald-500" />
            <p className="text-xs font-bold text-slate-500">এখনো কোনো সিকিউরিটি ইভেন্ট লগ রেকর্ড হয়নি।</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {logs.map((log) => (
              <div key={log.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                        log.severity === 'critical' || log.severity === 'high'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {log.type}
                    </span>
                    <span className="font-bold text-slate-900">{log.user}</span>
                    {log.ip !== '—' && <span className="text-slate-400 font-mono">({log.ip})</span>}
                  </div>
                  <p className="text-slate-600 font-medium leading-relaxed">{log.details}</p>
                </div>

                <span className="text-[10px] text-slate-400 font-bold shrink-0">{log.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
