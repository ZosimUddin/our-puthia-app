import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import { auth, db } from '../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { getFriendlyAuthErrorMessage } from '../utils/authMessages';
import SEO from '../components/SEO';
// @ts-ignore
import templeBg from '../assets/images/puthia_temple_bg_1783616072369.jpg';

type ActionMode =
  | 'resetPassword'
  | 'verifyEmail'
  | 'verifyAndChangeEmail'
  | 'recoverEmail'
  | string;

type PageStatus = 'verifying' | 'ready' | 'submitting' | 'success' | 'error';

function resolveSafeContinuePath(rawUrl: string | null): string {
  if (!rawUrl) return '/login';
  try {
    if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
      return rawUrl;
    }
    const parsed = new URL(rawUrl);
    const allowedHosts = new Set([
      'ourputhia.com',
      'www.ourputhia.com',
      window.location.hostname,
    ]);
    if (allowedHosts.has(parsed.hostname)) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/login';
    }
  } catch {
    // Ignore malformed continueUrl and fall back to /login
  }
  return '/login';
}

function mapActionCodeError(err: any): string {
  const code = err?.code || '';
  if (code === 'auth/expired-action-code') {
    return 'এই লিংকটির মেয়াদ শেষ হয়ে গেছে। নিরাপত্তার জন্য পাসওয়ার্ড রিসেট বা ভেরিফিকেশন লিংক সীমিত সময় পর্যন্ত কার্যকর থাকে। অনুগ্রহ করে নতুন করে একটি লিংক পাঠান।';
  }
  if (code === 'auth/invalid-action-code') {
    return 'এই লিংকটি অকার্যকর অথবা ইতিমধ্যে ব্যবহার করা হয়েছে। প্রয়োজন হলে অনুগ্রহ করে নতুন রিসেট লিংক অনুরোধ করুন।';
  }
  if (code === 'auth/user-disabled') {
    return 'এই অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় করা আছে। সহায়তার জন্য অ্যাডমিন বা সাপোর্টে যোগাযোগ করুন।';
  }
  if (code === 'auth/user-not-found') {
    return 'এই লিংকের সাথে যুক্ত কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।';
  }
  return getFriendlyAuthErrorMessage(err);
}

const AuthActionPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const mode = (searchParams.get('mode') || '') as ActionMode;
  const oobCode = searchParams.get('oobCode') || '';
  const continueUrl = searchParams.get('continueUrl');
  const safeContinuePath = useMemo(() => resolveSafeContinuePath(continueUrl), [continueUrl]);

  const [status, setStatus] = useState<PageStatus>('verifying');
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [successTitle, setSuccessTitle] = useState<string>('');
  const [successDescription, setSuccessDescription] = useState<string>('');

  useEffect(() => {
    let isMounted = true;

    const initializeAction = async () => {
      if (!oobCode || !mode) {
        if (!isMounted) return;
        setErrorMessage('অ্যাকাউন্ট যাচাই বা পাসওয়ার্ড রিসেট করার সঠিক লিংক বা কোড পাওয়া যায়নি।');
        setStatus('error');
        return;
      }

      try {
        if (mode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, oobCode);
          if (!isMounted) return;
          setAccountEmail(email);
          setStatus('ready');
        } else if (mode === 'verifyEmail' || mode === 'verifyAndChangeEmail') {
          const info = await checkActionCode(auth, oobCode).catch(() => null);
          await applyActionCode(auth, oobCode);
          if (auth.currentUser) {
            await auth.currentUser.reload().catch(() => {});
            try {
              const verifiedEmail = info?.data?.email || auth.currentUser.email;
              await updateDoc(doc(db, 'users', auth.currentUser.uid), {
                emailVerifyStatus: 'verified',
                ...(verifiedEmail ? { email: verifiedEmail } : {}),
              });
            } catch (syncErr) {
              console.warn('Could not sync emailVerifyStatus:', syncErr);
            }
          }
          if (!isMounted) return;
          if (info?.data?.email) {
            setAccountEmail(info.data.email);
          }
          setSuccessTitle(
            mode === 'verifyAndChangeEmail'
              ? 'নতুন ইমেইল সফলভাবে যাচাই হয়েছে'
              : 'ইমেইল সফলভাবে ভেরিফাই হয়েছে'
          );
          setSuccessDescription(
            'আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টের ইমেইল যাচাই সম্পন্ন হয়েছে। এখন আপনি নিরাপদে সব সেবা ব্যবহার করতে পারবেন।'
          );
          setStatus('success');
        } else if (mode === 'recoverEmail') {
          const info = await checkActionCode(auth, oobCode);
          await applyActionCode(auth, oobCode);
          if (!isMounted) return;
          setAccountEmail(info?.data?.email || '');
          setSuccessTitle('পূর্বের ইমেইল পুনরুদ্ধার সম্পন্ন হয়েছে');
          setSuccessDescription(
            'আপনার অ্যাকাউন্টের পূর্বের ইমেইল ঠিকানা পুনরুদ্ধার করা হয়েছে। নিরাপত্তার স্বার্থে প্রয়োজনে পাসওয়ার্ড পরিবর্তন করে নিন।'
          );
          setStatus('success');
        } else {
          if (!isMounted) return;
          setErrorMessage('এই লিংকের অ্যাকশন ধরনটি সমর্থিত নয়। অনুগ্রহ করে আবার চেষ্টা করুন।');
          setStatus('error');
        }
      } catch (err: any) {
        if (!isMounted) return;
        console.error('Firebase auth action error:', err);
        setErrorMessage(mapActionCodeError(err));
        setStatus('error');
      }
    };

    initializeAction();

    return () => {
      isMounted = false;
    };
  }, [mode, oobCode]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (newPassword.length < 6) {
      setFormError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('দুই ঘরের পাসওয়ার্ড একরকম হয়নি। অনুগ্রহ করে মিলিয়ে দেখুন।');
      return;
    }

    setStatus('submitting');
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setSuccessTitle('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে');
      setSuccessDescription(
        'আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টে নতুন পাসওয়ার্ড সেট করা হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারেন।'
      );
      setStatus('success');
    } catch (err: any) {
      console.error('Confirm password reset error:', err);
      const code = err?.code || '';
      if (code === 'auth/weak-password') {
        setFormError('পাসওয়ার্ডটি খুবই দুর্বল। অনুগ্রহ করে অক্ষর ও সংখ্যা মিলিয়ে অন্তত ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।');
        setStatus('ready');
      } else if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setErrorMessage(mapActionCodeError(err));
        setStatus('error');
      } else {
        setFormError(getFriendlyAuthErrorMessage(err));
        setStatus('ready');
      }
    }
  };

  const passwordStrengthText = useMemo(() => {
    if (!newPassword) return null;
    if (newPassword.length < 6) return { label: 'দুর্বল (কমপক্ষে ৬ অক্ষর দিন)', tone: 'text-rose-600' };
    const hasLetterAndDigit = /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword);
    if (newPassword.length >= 8 && hasLetterAndDigit) {
      return { label: 'শক্তিশালী পাসওয়ার্ড', tone: 'text-emerald-700' };
    }
    return { label: 'মাঝারি — অক্ষর ও সংখ্যা মেশালে আরও নিরাপদ হবে', tone: 'text-amber-700' };
  }, [newPassword]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f2fcf9] via-[#f7fcfb] to-[#eaf5f2] flex flex-col items-center justify-center p-4 relative overflow-hidden font-sans">
      <SEO
        title="অ্যাকাউন্ট যাচাই ও পাসওয়ার্ড রিসেট - আমাদের পুঠিয়া"
        description="আপনার আমাদের পুঠিয়া অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন অথবা ইমেইল যাচাই সম্পন্ন করুন।"
        path="/auth/action"
        noIndex={true}
      />

      <div
        className="absolute inset-0 bg-cover bg-center opacity-[0.06] mix-blend-overlay pointer-events-none"
        style={{ backgroundImage: `url(${templeBg})` }}
      />

      <div className="w-full max-w-[440px] z-10 space-y-5">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-emerald-950/80 hover:text-[#007a55] font-bold text-sm transition-colors py-2 min-h-[44px]"
          >
            <ArrowLeft size={18} />
            <span>হোমে ফিরে যান</span>
          </Link>
          <span className="text-xs font-extrabold text-[#007a55] tracking-tight">
            আমাদের পুঠিয়া · নিরাপত্তা কেন্দ্র
          </span>
        </div>

        <div className="bg-white border border-emerald-100 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          {/* Header emblem & brand */}
          <div className="text-center space-y-3">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E5FDF6] border border-emerald-200 flex items-center justify-center text-[#007a55]">
              {status === 'success' ? (
                <ShieldCheck size={30} />
              ) : status === 'error' ? (
                <AlertCircle size={30} className="text-rose-600" />
              ) : mode === 'resetPassword' ? (
                <KeyRound size={30} />
              ) : (
                <MailCheck size={30} />
              )}
            </div>

            {status === 'verifying' && (
              <>
                <h1 className="text-xl sm:text-2xl font-black text-[#01412F]">
                  অনুরোধ যাচাই করা হচ্ছে
                </h1>
                <p className="text-sm text-slate-600">
                  অনুগ্রহ করে কয়েক মুহূর্ত অপেক্ষা করুন, আমরা আপনার নিরাপত্তা লিংকটি পরীক্ষা করছি।
                </p>
              </>
            )}

            {(status === 'ready' || status === 'submitting') && mode === 'resetPassword' && (
              <>
                <h1 className="text-xl sm:text-2xl font-black text-[#01412F]">
                  নতুন পাসওয়ার্ড সেট করুন
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {accountEmail ? (
                    <>
                      <span className="font-bold text-slate-800">{accountEmail}</span> অ্যাকাউন্টের জন্য একটি নতুন ও নিরাপদ পাসওয়ার্ড দিন।
                    </>
                  ) : (
                    'আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টের জন্য একটি নতুন পাসওয়ার্ড দিন।'
                  )}
                </p>
              </>
            )}

            {status === 'success' && (
              <>
                <h1 className="text-xl sm:text-2xl font-black text-[#01412F]">
                  {successTitle}
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {successDescription}
                </p>
              </>
            )}

            {status === 'error' && (
              <>
                <h1 className="text-xl sm:text-2xl font-black text-rose-700">
                  লিংকটি কার্যকর নয়
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {errorMessage}
                </p>
              </>
            )}
          </div>

          {/* Verifying spinner */}
          {status === 'verifying' && (
            <div className="flex flex-col items-center py-6 gap-3">
              <div className="w-9 h-9 border-4 border-emerald-200 border-t-[#009664] rounded-full animate-spin" />
              <span className="text-xs font-bold text-slate-500">তথ্য যাচাই চলছে...</span>
            </div>
          )}

          {/* Reset password form */}
          {(status === 'ready' || status === 'submitting') && mode === 'resetPassword' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {formError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-xs sm:text-sm font-bold text-rose-700">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="new-password"
                  className="block text-xs sm:text-sm font-bold text-slate-700"
                >
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <Lock
                    size={17}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700 pointer-events-none"
                  />
                  <input
                    id="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    className="w-full min-h-[46px] pl-10 pr-12 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-[#009664]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {passwordStrengthText && (
                  <p className={`text-xs font-bold ${passwordStrengthText.tone}`}>
                    {passwordStrengthText.label}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-password"
                  className="block text-xs sm:text-sm font-bold text-slate-700"
                >
                  নতুন পাসওয়ার্ড নিশ্চিত করুন
                </label>
                <div className="relative">
                  <Lock
                    size={17}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700 pointer-events-none"
                  />
                  <input
                    id="confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="পাসওয়ার্ডটি পুনরায় লিখুন"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    className="w-full min-h-[46px] pl-10 pr-12 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-[#009664]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={status === 'submitting'}
                className="w-full min-h-[48px] py-3 px-5 bg-[#009664] hover:bg-[#007a55] text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {status === 'submitting' ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 size={18} />
                    <span>পাসওয়ার্ড সেভ করুন</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* Success Actions */}
          {status === 'success' && (
            <div className="space-y-3 pt-1">
              {accountEmail && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-center text-xs font-bold text-emerald-900">
                  যাচাইকৃত অ্যাকাউন্ট: {accountEmail}
                </div>
              )}
              <button
                type="button"
                onClick={() => navigate(safeContinuePath || '/login')}
                className="w-full min-h-[48px] py-3 px-5 bg-[#009664] hover:bg-[#007a55] text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{safeContinuePath.startsWith('/profile') ? 'প্রোফাইলে ফিরে যান' : 'লগইন পেজে যান'}</span>
              </button>
            </div>
          )}

          {/* Error Actions */}
          {status === 'error' && (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => navigate('/forgot-password')}
                className="w-full min-h-[48px] py-3 px-5 bg-[#009664] hover:bg-[#007a55] text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>নতুন পাসওয়ার্ড রিসেট লিংক পাঠান</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full min-h-[44px] py-2.5 px-5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-2xl font-bold text-sm transition-colors cursor-pointer"
              >
                লগইন পেজে ফিরে যান
              </button>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-500 font-semibold">
          © ২০২৬ আমাদের পুঠিয়া · সহায়তা প্রয়োজন?{' '}
          <Link to="/contact" className="text-[#007a55] font-bold hover:underline">
            যোগাযোগ করুন
          </Link>
        </p>
      </div>
    </div>
  );
};

export default AuthActionPage;
