import React, { useState, useEffect, useMemo } from 'react';
import { copyToClipboard } from '../../utils/clipboard';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate, useLocation, useParams, useSearchParams, Link } from 'react-router-dom';
import { SEO } from '../../components/SEO';
import {
  Newspaper,
  Calendar,
  Clock,
  X,
  Edit,
  Trash2,
  Plus,
  ChevronRight,
  ChevronLeft,
  Image as ImageIcon,
  GraduationCap,
  Trophy,
  ShieldAlert,
  TrendingUp,
  Users,
  Palette,
  Globe,
  Eye,
  Bookmark,
  Search,
  Share2,
  Megaphone,
  CheckCircle2,
  ArrowLeft,
  Heart,
  MessageSquare,
  RefreshCw,
  Filter,
  Tag,
  MapPin,
  Mic,
  MicOff,
  ChevronDown,
  Edit3,
  RotateCcw,
  Compass,
  LayoutGrid,
  LayoutList,
  FolderOpen,
  User
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import Header from '../../components/home/Header';
import Footer from '../../components/home/Footer';
import BottomNavigation from '../../components/home/BottomNavigation';
import { toast } from 'sonner';
import {
  NewsItem,
  NewsComment,
  onNewsSnapshot,
  onSingleNewsSnapshot,
  onNewsCommentsSnapshot,
  addNewsComment,
  deleteNewsComment,
  toggleNewsLike,
  incrementNewsView,
  createNews,
  updateNews,
  deleteNews,
  submitCitizenReport,
  normalizeNewsImage,
  estimateBengaliReadingTime
} from '../../services/newsService';
import { WordPressRichEditor } from '../../components/editor/WordPressRichEditor';
import { extractPlainText } from '../../utils/sanitizeHtml';
import { buildNewsArticleSchema } from '../../utils/seoHelpers';
import { WpArticleReader } from '../../components/news/WpArticleReader';
import { WpPostEditorModal } from '../../components/news/WpPostEditorModal';

const toBengaliNumber = (num: number | string): string => {
  const englishToBengaliMap: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯'
  };
  return String(num).replace(/[0-9]/g, (digit) => englishToBengaliMap[digit] || digit);
};

const getBengaliFullDate = (): string => {
  const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  const months = [
    'জানুয়ারি',
    'ফেব্রুয়ারি',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টেম্বর',
    'অক্টোবর',
    'নভেম্বর',
    'ডিসেম্বর'
  ];
  const now = new Date();
  const dayName = days[now.getDay()];
  const dayNum = toBengaliNumber(now.getDate());
  const monthName = months[now.getMonth()];
  const yearNum = toBengaliNumber(now.getFullYear());
  return `${dayName}, ${dayNum} ${monthName} ${yearNum}`;
};

const PUTHIA_UNIONS_LIST = [
  { id: 'all', label: 'সকল এলাকা' },
  { id: 'পুঠিয়া সদর', label: 'পুঠিয়া সদর' },
  { id: 'বেলপুকুরিয়া', label: 'বেলপুকুরিয়া' },
  { id: 'বানেশ্বর', label: 'বানেশ্বর' },
  { id: 'ভালুকগাছি', label: 'ভালুকগাছি' },
  { id: 'জিউপাড়া', label: 'জিউপাড়া' },
  { id: 'শিলমাড়িয়া', label: 'শিলমাড়িয়া' },
  { id: 'রাজশাহী সিটি', label: 'রাজশাহী সিটি করপোরেশন' }
];

const CATEGORY_MAP = [
  { id: 'all', label: 'সব সংবাদ', icon: Newspaper },
  { id: 'রাজনীতি', label: 'রাজনীতি', icon: Globe },
  { id: 'শিক্ষা', label: 'শিক্ষা', icon: GraduationCap },
  { id: 'খেলা', label: 'খেলা', icon: Trophy },
  { id: 'অপরাধ', label: 'অপরাধ', icon: ShieldAlert },
  { id: 'উন্নয়ন', label: 'উন্নয়ন', icon: TrendingUp },
  { id: 'সামাজিক', label: 'সামাজিক', icon: Users },
  { id: 'সংস্কৃতি', label: 'সংস্কৃতি', icon: Palette },
  { id: 'ভ্রমণ গাইড', label: 'ভ্রমণ গাইড', icon: Compass }
];

const News: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { id: paramId } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const queryId = searchParams.get('id');
  const { user, userProfile } = useAuth();

  // Real-time news state
  const [newsList, setNewsList] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  // WordPress Feed Controls
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [activeTagFilter, setActiveTagFilter] = useState<string>('');
  const [selectedUnion, setSelectedUnion] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'discussed'>('newest');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sidebarTab, setSidebarTab] = useState<'popular' | 'discussed'>('popular');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [visibleCount, setVisibleCount] = useState(8);
  const [currentFeaturedIndex, setCurrentFeaturedIndex] = useState(0);
  const [tickerIndex, setTickerIndex] = useState(0);
  const [tickerPaused, setTickerPaused] = useState(false);

  // Active Reading News Modal
  const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);

  // Real-time Comments for currently selected news
  const [liveComments, setLiveComments] = useState<NewsComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);

  // Likes & Bookmarks
  const [isLikedLocally, setIsLikedLocally] = useState(false);
  const [currentLikesCount, setCurrentLikesCount] = useState(0);
  const [bookmarks, setBookmarks] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('news_bookmarks');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Citizen Journalist Report Modal State
  const [showSendReportModal, setShowSendReportModal] = useState(false);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [reporterLocation, setReporterLocation] = useState('');
  const [reporterContent, setReporterContent] = useState('');
  const [reporterImage, setReporterImage] = useState('');

  // WordPress Post Editor Modal State
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState('উন্নয়ন');
  const [formDate, setFormDate] = useState('');
  const [formTime, setFormTime] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formImage, setFormImage] = useState('');
  const [formImageCaption, setFormImageCaption] = useState('');
  const [formFeatured, setFormFeatured] = useState(false);
  const [formIsBreaking, setFormIsBreaking] = useState(false);
  const [formStatus, setFormStatus] = useState<'published' | 'draft' | 'pending'>('published');
  const [formAuthorName, setFormAuthorName] = useState('');
  const [formAuthorRole, setFormAuthorRole] = useState('স্টাফ রিপোর্টার');
  const [formReporterLocation, setFormReporterLocation] = useState('পুঠিয়া, রাজশাহী');
  const [formTags, setFormTags] = useState<string[]>(['পুঠিয়া']);
  const [imageUploading, setImageUploading] = useState(false);

  // Delete & Refresh States
  const [newsToDelete, setNewsToDelete] = useState<NewsItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isStaff =
    user?.email === 'mdzosimuddin31@gmail.com' ||
    userProfile?.role === 'admin' ||
    userProfile?.role === 'super_admin' ||
    userProfile?.role === 'staff' ||
    userProfile?.role === 'editor';

  const handleSelectNews = (item: NewsItem) => {
    if (item.status && item.status !== 'published') {
      toast.error('সংবাদটি অপ্রকাশিত রয়েছে অথবা সরিয়ে নেওয়া হয়েছে');
      return;
    }
    setSelectedNews(item);
    navigate(`/news/${item.id}`);
  };

  const handleCloseNews = () => {
    setSelectedNews(null);
    if (paramId || queryId) {
      navigate('/news');
    }
  };

  const handleNewsLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, item: NewsItem) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    handleSelectNews(item);
  };

  const handleImageFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetSetter: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('অনুগ্রহ করে সঠিক ছবি নির্বাচন করুন (JPG, PNG, WEBP)');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error('ছবি সর্বোচ্চ ১০ মেগাবাইট হতে পারবে');
      return;
    }

    setImageUploading(true);
    const toastId = toast.loading('ছবি আপলোড ও প্রসেস করা হচ্ছে...');

    try {
      const { uploadPostMedia } = await import('../../services/firebaseStorageService');
      const res = await uploadPostMedia(user?.uid || 'guest_news_reporter', file);
      if (res && res.downloadUrl) {
        targetSetter(res.downloadUrl);
        toast.success('ছবি সফলভাবে আপলোড হয়েছে!', { id: toastId });
        setImageUploading(false);
        return;
      }
    } catch (err) {
      console.warn('Firebase Storage upload fallback to client-side compression:', err);
    }

    try {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxDim = 1200;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
            targetSetter(compressedUrl);
            toast.success('ছবি সফলভাবে যুক্ত করা হয়েছে!', { id: toastId });
          } else {
            targetSetter(event.target?.result as string);
            toast.success('ছবি যুক্ত করা হয়েছে!', { id: toastId });
          }
          setImageUploading(false);
        };
        img.onerror = () => {
          targetSetter(event.target?.result as string);
          toast.success('ছবি যুক্ত করা হয়েছে!', { id: toastId });
          setImageUploading(false);
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    } catch {
      toast.error('ছবি প্রসেস করতে সমস্যা হয়েছে', { id: toastId });
      setImageUploading(false);
    }
  };

  // 1. Subscribe to Real-time News stream (Firebase Live Listener)
  useEffect(() => {
    setLoading(true);
    const unsubscribe = onNewsSnapshot((items) => {
      setNewsList(items);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // 1.1 Deep-link, back/forward history navigation and legacy query parameter handler
  useEffect(() => {
    const currentTargetId = paramId || queryId;

    if (!currentTargetId) {
      if (selectedNews) {
        setSelectedNews(null);
      }
      return;
    }

    if (!paramId && queryId) {
      navigate(`/news/${queryId}`, { replace: true });
      return;
    }

    if (selectedNews?.id === currentTargetId) {
      return;
    }

    const matched = newsList.find((n) => n.id === currentTargetId);
    if (matched) {
      if (!matched.status || matched.status === 'published') {
        setSelectedNews(matched);
      } else {
        setSelectedNews(null);
        toast.error('সংবাদটি অপ্রকাশিত রয়েছে অথবা সরিয়ে নেওয়া হয়েছে');
        navigate('/news', { replace: true });
      }
      return;
    }

    if (loading) {
      return;
    }

    let hasHandledInitialFetch = false;
    const unsubscribe = onSingleNewsSnapshot(currentTargetId, (liveItem) => {
      if (liveItem && liveItem.status === 'published') {
        setSelectedNews(liveItem);
      } else if (!hasHandledInitialFetch) {
        hasHandledInitialFetch = true;
        setSelectedNews(null);
        toast.error('সংবাদটি খুঁজে পাওয়া যায়নি বা সরিয়ে ফেলা হয়েছে');
        navigate('/news', { replace: true });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [paramId, queryId, newsList, loading, navigate]);

  // 2. Real-time Single News & Comments listener when reader is open
  useEffect(() => {
    if (!selectedNews) {
      setLiveComments([]);
      return;
    }

    incrementNewsView(selectedNews.id);

    const userUid = user?.uid || 'guest';
    const liked = selectedNews.likes?.includes(userUid) || false;
    setIsLikedLocally(liked);
    setCurrentLikesCount(selectedNews.likesCount || 0);

    let isLiveClosureHandled = false;
    const activeNewsId = selectedNews.id;

    const unsubscribeSingle = onSingleNewsSnapshot(activeNewsId, (liveItem) => {
      if (liveItem && liveItem.status === 'published') {
        setSelectedNews(liveItem);
        setCurrentLikesCount(liveItem.likesCount || 0);
        setIsLikedLocally(liveItem.likes?.includes(userUid) || false);
      } else if (!isLiveClosureHandled) {
        isLiveClosureHandled = true;
        setSelectedNews(null);
        navigate('/news', { replace: true });
        toast.error('সংবাদটি সরিয়ে নেওয়া হয়েছে বা অপ্রকাশিত করা হয়েছে');
      }
    });

    const unsubscribeComments = onNewsCommentsSnapshot(activeNewsId, (comments) => {
      setLiveComments(comments);
    });

    return () => {
      unsubscribeSingle();
      unsubscribeComments();
    };
  }, [selectedNews?.id, user?.uid, navigate]);

  // Body scroll lock + Escape key handling for modals
  useEffect(() => {
    const isAnyOverlayOpen = Boolean(selectedNews) || showAdminModal || showSendReportModal;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAdminModal) setShowAdminModal(false);
        else if (showSendReportModal) setShowSendReportModal(false);
        else if (selectedNews) handleCloseNews();
      }
    };

    if (isAnyOverlayOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedNews, showAdminModal, showSendReportModal]);

  // Published news baseline
  const publishedNews = useMemo(
    () => newsList.filter((item) => !item.status || item.status === 'published'),
    [newsList]
  );

  // Breaking / Ticker stories rotation
  const tickerStories = useMemo(() => {
    const breaking = publishedNews.filter((n) => n.isBreaking);
    return (breaking.length > 0 ? breaking : publishedNews).slice(0, 6);
  }, [publishedNews]);

  useEffect(() => {
    if (tickerStories.length <= 1 || tickerPaused) return;
    const timer = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % tickerStories.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [tickerStories.length, tickerPaused]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
      toast.success('তাজা সংবাদ লাইভ সিঙ্ক সম্পন্ন হয়েছে!');
    }, 450);
  };

  // Like Toggle
  const handleToggleLike = async (newsItem: NewsItem) => {
    const userUid =
      user?.uid ||
      localStorage.getItem('anonymous_uid') ||
      (() => {
        const newId = 'anon_' + Math.random().toString(36).substring(2, 9);
        localStorage.setItem('anonymous_uid', newId);
        return newId;
      })();

    const willBeLiked = !isLikedLocally;
    setIsLikedLocally(willBeLiked);
    setCurrentLikesCount((prev) => (willBeLiked ? prev + 1 : Math.max(0, prev - 1)));

    try {
      const res = await toggleNewsLike(newsItem.id, userUid);
      setCurrentLikesCount(res.likesCount);
      setIsLikedLocally(res.liked);
      if (res.liked) {
        toast.success('পছন্দ করেছেন!');
      }
    } catch (err) {
      console.error('Like toggle error:', err);
      setIsLikedLocally(!willBeLiked);
      setCurrentLikesCount((prev) => (willBeLiked ? Math.max(0, prev - 1) : prev + 1));
    }
  };

  // Comment Submission
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNews || !commentInput.trim() || isSubmittingComment) return;

    setIsSubmittingComment(true);
    try {
      await addNewsComment(selectedNews.id, commentInput.trim(), {
        uid: user?.uid || 'anon_' + Math.random().toString(36).substring(2, 8),
        name:
          userProfile?.name || user?.displayName || user?.email?.split('@')[0] || 'পুঠিয়ার নাগরিক',
        email: user?.email || '',
        photoURL: user?.photoURL || ''
      });
      setCommentInput('');
      toast.success('আপনার মন্তব্য প্রকাশিত হয়েছে!');
    } catch (err) {
      console.error('Error adding comment:', err);
      toast.error('মন্তব্য যোগ করতে সমস্যা হয়েছে।');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!selectedNews) return;
    try {
      await deleteNewsComment(selectedNews.id, commentId);
      toast.success('মন্তব্য মুছে ফেলা হয়েছে');
    } catch {
      toast.error('মন্তব্য মোছা যায়নি');
    }
  };

  const toggleBookmark = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setBookmarks((prev) => {
      const next = prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id];
      try {
        localStorage.setItem('news_bookmarks', JSON.stringify(next));
      } catch (err) {
        console.error(err);
      }
      toast.success(
        next.includes(id) ? 'সংবাদটি বুকমার্কে সংরক্ষিত হয়েছে' : 'বুকমার্ক থেকে সরানো হয়েছে'
      );
      return next;
    });
  };

  const handleSendReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reporterName.trim() || !reporterPhone.trim() || !reporterContent.trim()) {
      toast.error('সবগুলো তথ্য সঠিকভাবে পূরণ করুন');
      return;
    }

    setReportSubmitting(true);
    try {
      await submitCitizenReport(
        {
          reporterName,
          reporterPhone,
          reporterLocation: reporterLocation || 'পুঠিয়া',
          reporterContent,
          imageUrl: reporterImage
        },
        user ? { uid: user.uid, email: user.email || '' } : undefined
      );

      setReportSuccess(true);
      toast.success('আপনার সংবাদ সফলভাবে পাঠানো হয়েছে! যাচাই শেষে প্রকাশিত হবে।');
      setTimeout(() => {
        setReportSuccess(false);
        setShowSendReportModal(false);
        setReporterName('');
        setReporterPhone('');
        setReporterLocation('');
        setReporterContent('');
        setReporterImage('');
      }, 2000);
    } catch (err) {
      console.error('Report submit error:', err);
      toast.error('সংবাদ জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleAdminFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) {
      toast.error('শিরোনাম ও বিস্তারিত কন্টেন্ট দেওয়া আবশ্যক');
      return;
    }

    if (!user) {
      toast.info('সংবাদ প্রকাশ বা জমা দিতে অনুগ্রহ করে প্রথমে লগইন করুন।');
      navigate('/login', { state: { from: location.pathname } });
      return;
    }

    setAdminSubmitting(true);
    try {
      const isDirectPublish = Boolean(isStaff);
      const now = new Date();
      const bnMonths = [
        'জানুয়ারি',
        'ফেব্রুয়ারি',
        'মার্চ',
        'এপ্রিল',
        'মে',
        'জুন',
        'জুলাই',
        'আগস্ট',
        'সেপ্টেম্বর',
        'অক্টোবর',
        'নভেম্বর',
        'ডিসেম্বর'
      ];
      const autoDate = `${now.getDate().toLocaleString('bn-BD')} ${bnMonths[now.getMonth()]} ${now
        .getFullYear()
        .toLocaleString('bn-BD')
        .replace(/,/g, '')}`;
      const autoTime = now.toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });

      const plainExcerpt =
        formSubtitle.trim() || extractPlainText(formContent.trim()).slice(0, 140);
      const readingLabel = estimateBengaliReadingTime(formContent).label;

      const payload = {
        title: formTitle.trim(),
        subtitle: formSubtitle.trim(),
        category: formCategory,
        date: formDate || autoDate,
        time: formTime || autoTime,
        content: formContent.trim(),
        summary: plainExcerpt,
        image: normalizeNewsImage(formImage),
        imageCaption: formImageCaption.trim(),
        featured: isDirectPublish ? formFeatured : false,
        isBreaking: isDirectPublish ? formIsBreaking : false,
        readingTime: readingLabel,
        tags: formTags.length > 0 ? formTags : [formCategory, 'পুঠিয়া'],
        authorName:
          formAuthorName.trim() ||
          userProfile?.name ||
          user?.displayName ||
          (isDirectPublish ? 'আমাদের পুঠিয়া প্রতিনিধি' : 'নাগরিক সাংবাদিক'),
        authorRole: formAuthorRole.trim() || (isDirectPublish ? 'স্টাফ রিপোর্টার' : 'নাগরিক প্রতিনিধি'),
        reporterLocation: formReporterLocation.trim() || 'পুঠিয়া, রাজশাহী',
        status: isDirectPublish ? formStatus : ('pending' as const),
        verified: isDirectPublish,
        authorId: user.uid,
        userId: user.uid,
        createdBy: user.uid
      };

      if (editingId && isDirectPublish) {
        await updateNews(editingId, payload, {
          uid: user.uid,
          email: user.email || '',
          name: userProfile?.name || user.displayName
        });
        toast.success('সংবাদ সফলভাবে আপডেট করা হয়েছে!');
      } else {
        await createNews(payload, {
          uid: user.uid,
          email: user.email || '',
          name: userProfile?.name || user.displayName
        });
        if (isDirectPublish) {
          toast.success('নতুন সংবাদ রিয়েল-টাইমে প্রকাশিত হয়েছে!');
        } else {
          toast.success(
            'আপনার সংবাদ সফলভাবে জমা হয়েছে! অ্যাডমিন যাচাইয়ের পর এটি মূল ফিডে প্রকাশিত হবে।',
            { duration: 4000 }
          );
        }
      }

      setShowAdminModal(false);
      setEditingId(null);
      resetAdminForm();
    } catch (err: any) {
      console.error('Error saving news:', err);
      const msg = err?.message || String(err);
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        toast.error('অনুমতি ত্রুটি: সংবাদ সংরক্ষণ করা যায়নি। দয়া করে পুনঃরায় লগইন করুন।');
      } else {
        toast.error('সংবাদ সংরক্ষণ করা যায়নি। ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।');
      }
    } finally {
      setAdminSubmitting(false);
    }
  };

  const resetAdminForm = () => {
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory('উন্নয়ন');
    const now = new Date();
    const bnMonths = [
      'জানুয়ারি',
      'ফেব্রুয়ারি',
      'মার্চ',
      'এপ্রিল',
      'মে',
      'জুন',
      'জুলাই',
      'আগস্ট',
      'সেপ্টেম্বর',
      'অক্টোবর',
      'নভেম্বর',
      'ডিসেম্বর'
    ];
    const bnDate = `${now.getDate().toLocaleString('bn-BD')} ${bnMonths[now.getMonth()]} ${now
      .getFullYear()
      .toLocaleString('bn-BD')
      .replace(/,/g, '')}`;
    const bnTime = now.toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    setFormDate(bnDate);
    setFormTime(bnTime);
    setFormContent('');
    setFormImage('');
    setFormImageCaption('');
    setFormFeatured(false);
    setFormIsBreaking(false);
    setFormStatus('published');
    setFormAuthorName(
      userProfile?.name ||
        user?.displayName ||
        (isStaff ? 'আমাদের পুঠিয়া প্রতিনিধি' : 'নাগরিক সাংবাদিক')
    );
    setFormAuthorRole(isStaff ? 'স্টাফ রিপোর্টার' : 'নাগরিক প্রতিনিধি');
    setFormReporterLocation('পুঠিয়া, রাজশাহী');
    setFormTags(['পুঠিয়া']);
    setEditingId(null);
  };

  const handleOpenSendReport = () => {
    if (!user) {
      toast.info('সংবাদ পাঠাতে দয়া করে প্রথমে লগইন করুন।');
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    setShowSendReportModal(true);
  };

  const handleOpenAdminModal = () => {
    if (!user) {
      toast.info('নতুন সংবাদ লিখতে দয়া করে প্রথমে লগইন করুন।');
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    resetAdminForm();
    setShowAdminModal(true);
  };

  const handleOpenEdit = (item: NewsItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle || '');
    setFormCategory(item.category);
    setFormDate(item.date);
    setFormTime(item.time);
    setFormContent(item.content);
    setFormImage(normalizeNewsImage(item.image));
    setFormImageCaption(item.imageCaption || '');
    setFormFeatured(Boolean(item.featured));
    setFormIsBreaking(Boolean(item.isBreaking));
    setFormStatus(item.status === 'draft' || item.status === 'pending' ? item.status : 'published');
    setFormAuthorName(item.authorName || '');
    setFormAuthorRole(item.authorRole || 'স্টাফ রিপোর্টার');
    setFormReporterLocation(item.reporterLocation || 'পুঠিয়া, রাজশাহী');
    setFormTags(item.tags && item.tags.length > 0 ? item.tags : [item.category, 'পুঠিয়া']);
    setShowAdminModal(true);
  };

  const handleDelete = (item: NewsItem, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setNewsToDelete(item);
  };

  const confirmDelete = async (id: string) => {
    setIsDeleting(true);
    setNewsList((prev) => prev.filter((item) => item.id !== id));
    if (selectedNews?.id === id) {
      handleCloseNews();
    }
    setNewsToDelete(null);

    try {
      await deleteNews(id, {
        uid: user?.uid || 'admin',
        email: user?.email || '',
        name: userProfile?.name
      });
      toast.success('সংবাদটি সফলভাবে মুছে ফেলা হয়েছে!');
    } catch (err: any) {
      console.error('Delete news error:', err);
      toast.error('সংবাদ মুছতে সমস্যা হয়েছে: ' + (err.message || ''));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleNativeShare = async (item: NewsItem) => {
    const shareUrl = `${window.location.origin}/news/${item.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: item.title,
          text: extractPlainText(item.summary || item.title),
          url: shareUrl
        });
      } catch {
        // user cancelled share
      }
    } else {
      copyToClipboard(shareUrl);
      toast.success('সংবাদের লিঙ্ক কপি করা হয়েছে!');
    }
  };

  const handleVoiceSearch = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast.error('আপনার ব্রাউজারে বাংলা ভয়েস ইনপুট সাপোর্ট করছে না। অনুগ্রহ করে লিখে খুঁজুন।');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'bn-BD';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
        toast('স্পষ্ট করে কথা বলুন...');
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        toast.success(`ভয়েস পেয়েছি: "${transcript}"`);
        setSearchTerm(transcript);
        setIsListening(false);
      };

      recognition.onerror = () => {
        toast.error('ভয়েস সনাক্ত করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  // Filtered & Searched News (Strictly Published News for public views)
  const filteredItems = useMemo(() => {
    let list = publishedNews.filter((item) => {
      const matchCategory =
        activeFilter === 'all'
          ? true
          : activeFilter === 'খেলা'
            ? item.category === 'খেলা' || item.category === 'খেলাধুলা'
            : item.category === activeFilter;

      const query = searchTerm.toLowerCase().trim();
      const matchSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.content.toLowerCase().includes(query) ||
        (item.authorName && item.authorName.toLowerCase().includes(query)) ||
        (item.reporterLocation && item.reporterLocation.toLowerCase().includes(query)) ||
        (item.tags && item.tags.some((t) => t.toLowerCase().includes(query)));

      const matchUnion =
        selectedUnion === 'all' ||
        (item.reporterLocation &&
          item.reporterLocation.toLowerCase().includes(selectedUnion.toLowerCase())) ||
        (item.title && item.title.toLowerCase().includes(selectedUnion.toLowerCase())) ||
        (item.content && item.content.toLowerCase().includes(selectedUnion.toLowerCase()));

      const tagQ = activeTagFilter.trim().toLowerCase();
      const matchTag =
        !tagQ ||
        (item.tags && item.tags.some((t) => t.toLowerCase() === tagQ)) ||
        item.category.toLowerCase() === tagQ ||
        item.title.toLowerCase().includes(tagQ);

      return matchCategory && matchSearch && matchUnion && matchTag;
    });

    if (sortBy === 'popular') {
      list = [...list].sort((a, b) => (b.views || 0) - (a.views || 0));
    } else if (sortBy === 'discussed') {
      list = [...list].sort(
        (a, b) => (b.commentsCount || 0) + (b.likesCount || 0) - ((a.commentsCount || 0) + (a.likesCount || 0))
      );
    }

    return list;
  }, [publishedNews, activeFilter, searchTerm, selectedUnion, activeTagFilter, sortBy]);

  // Featured Lead Story + Secondary Spotlight
  const featuredNews = useMemo(() => {
    const picked = publishedNews.filter(
      (item) => item.featured || item.category === 'ভ্রমণ গাইড' || item.category === 'উন্নয়ন'
    );
    return (picked.length > 0 ? picked : publishedNews).slice(0, 5);
  }, [publishedNews]);

  const showSpotlightSection =
    featuredNews.length > 0 &&
    activeFilter === 'all' &&
    !searchTerm &&
    selectedUnion === 'all' &&
    !activeTagFilter &&
    sortBy === 'newest';

  const activeFeatured = featuredNews[currentFeaturedIndex] || featuredNews[0];
  const secondaryHighlights = useMemo(() => {
    if (!showSpotlightSection || publishedNews.length <= 1) return [];
    const activeId = activeFeatured?.id;
    return publishedNews.filter((n) => n.id !== activeId).slice(0, 2);
  }, [showSpotlightSection, publishedNews, activeFeatured?.id]);

  // Sidebar Lists
  const popularNews = useMemo(
    () => [...publishedNews].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5),
    [publishedNews]
  );

  const discussedNews = useMemo(
    () =>
      [...publishedNews]
        .sort(
          (a, b) =>
            (b.commentsCount || 0) + (b.likesCount || 0) - ((a.commentsCount || 0) + (a.likesCount || 0))
        )
        .slice(0, 5),
    [publishedNews]
  );

  // Dynamic Category Counts
  const categoryCounts = useMemo(() => {
    return publishedNews.reduce((acc, curr) => {
      const cat = curr.category === 'খেলাধুলা' ? 'খেলা' : curr.category || 'অন্যান্য';
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
  }, [publishedNews]);

  // Dynamic Tag Cloud
  const popularTags = useMemo(() => {
    const counts: Record<string, number> = {};
    publishedNews.forEach((n) => {
      const tags = n.tags && n.tags.length > 0 ? n.tags : [n.category];
      tags.forEach((t) => {
        const clean = t.trim().replace(/^#/, '');
        if (clean) counts[clean] = (counts[clean] || 0) + 1;
      });
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([name, count]) => ({ name, count }));
  }, [publishedNews]);

  const hasActiveFilters =
    activeFilter !== 'all' ||
    Boolean(searchTerm.trim()) ||
    selectedUnion !== 'all' ||
    Boolean(activeTagFilter) ||
    sortBy !== 'newest';

  const resetAllFilters = () => {
    setActiveFilter('all');
    setSearchTerm('');
    setSelectedUnion('all');
    setActiveTagFilter('');
    setSortBy('newest');
    setVisibleCount(8);
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 pb-20 md:pb-12 flex flex-col justify-between font-sans">
      <SEO
        title={selectedNews ? `${selectedNews.title} — পুঠিয়া সংবাদ` : 'পুঠিয়া সংবাদ — স্থানীয় সংবাদ পোর্টাল'}
        description={
          selectedNews
            ? extractPlainText(selectedNews.summary || selectedNews.content).slice(0, 160)
            : 'পুঠিয়া উপজেলার সকল সংবাদ, ঐতিহ্য, উন্নয়ন ও খবরাখবর একনজরে পড়ুন'
        }
        path={selectedNews ? `/news/${selectedNews.id}` : '/news'}
        type={selectedNews ? 'article' : 'website'}
        image={normalizeNewsImage(selectedNews?.image) || undefined}
        jsonLd={
          selectedNews && (!selectedNews.status || selectedNews.status === 'published')
            ? buildNewsArticleSchema(selectedNews)
            : undefined
        }
      />
      <Header />

      <main className="flex-1 pb-8">
        {/* ===================================================================== */}
        {/* 1. WORDPRESS EDITORIAL NEWSPAPER MASTHEAD                              */}
        {/* ===================================================================== */}
        <section className="bg-[#006a4e] text-white border-b border-emerald-900/20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
            {/* Top Utility Strip */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer flex items-center justify-center transition-colors active:scale-95"
                  title="পূর্ববর্তী পেজে ফিরে যান"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="text-xs text-emerald-100/90 font-medium hidden sm:flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-emerald-200" />
                  <span>{getBengaliFullDate()}</span>
                  <span className="text-emerald-300/60">·</span>
                  <span className="tabular-nums">মোট {toBengaliNumber(publishedNews.length)}টি প্রতিবেদন</span>
                </div>
              </div>

              {/* Action Toolbar */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={isRefreshing}
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
                  title="তাজা সংবাদ রিফ্রেশ করুন"
                >
                  <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
                  <span className="hidden md:inline">সিঙ্ক</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenSendReport}
                  className="min-h-[44px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer flex items-center gap-1.5 text-xs font-bold transition-colors"
                >
                  <Megaphone size={15} />
                  <span>সংবাদ পাঠান</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenAdminModal}
                  className="min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-emerald-50 text-[#006a4e] cursor-pointer flex items-center gap-1.5 text-xs font-black transition-colors shadow-xs"
                >
                  <Plus size={16} />
                  <span>{isStaff ? 'নতুন পোস্ট' : 'লিখুন'}</span>
                </button>
              </div>
            </div>

            {/* Masthead Publication Title */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pt-1 border-t border-white/15">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-emerald-200/90 sm:hidden mb-1">
                  {getBengaliFullDate()} · {toBengaliNumber(publishedNews.length)}টি সংবাদ
                </div>
                <h1 className="font-editorial-serif text-2xl sm:text-4xl font-bold tracking-tight text-white">
                  আমাদের পুঠিয়া সংবাদ
                </h1>
                <p className="text-xs sm:text-sm text-emerald-100/90 mt-1 max-w-2xl">
                  পুঠিয়া উপজেলার সর্বশেষ খবর, ঐতিহ্য, ভ্রমণ গাইড ও নাগরিক প্রতিবেদনের বিশ্বস্ত অনলাইন সংস্করণ
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 2. BREAKING / LATEST NEWS TICKER BAR (WordPress Magazine Strip)       */}
        {/* ===================================================================== */}
        {tickerStories.length > 0 && (
          <div
            className="bg-white border-b border-stone-200/90"
            onMouseEnter={() => setTickerPaused(true)}
            onMouseLeave={() => setTickerPaused(false)}
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="text-[11px] font-black uppercase tracking-wider text-rose-700 shrink-0 border-r border-stone-200 pr-2.5">
                  তাজা খবর
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectNews(tickerStories[tickerIndex % tickerStories.length])}
                  className="min-h-0 min-w-0 text-left text-xs sm:text-sm font-semibold text-stone-800 hover:text-[#006a4e] truncate cursor-pointer transition-colors"
                >
                  {tickerStories[tickerIndex % tickerStories.length]?.title}
                </button>
              </div>

              {tickerStories.length > 1 && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setTickerIndex(
                        (prev) => (prev - 1 + tickerStories.length) % tickerStories.length
                      )
                    }
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
                    aria-label="পূর্ববর্তী শিরোনাম"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTickerIndex((prev) => (prev + 1) % tickerStories.length)}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
                    aria-label="পরবর্তী শিরোনাম"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* 3. WORDPRESS CATEGORY NAVIGATION + SEARCH / FILTER TOOLBAR            */}
        {/* ===================================================================== */}
        <div className="bg-white border-b border-stone-200 sticky top-[56px] sm:top-[64px] z-20 shadow-2xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            {/* Editorial Underline Tab Navigation (Zero Pill Clutter) */}
            <nav
              aria-label="সংবাদ বিভাগসমূহ"
              className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar border-b border-stone-100"
            >
              {CATEGORY_MAP.map((cat) => {
                const isSelected = activeFilter === cat.id;
                const count =
                  cat.id === 'all' ? publishedNews.length : categoryCounts[cat.id] || 0;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setActiveFilter(cat.id);
                      setVisibleCount(8);
                    }}
                    className={`min-h-[44px] px-3 sm:px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                      isSelected
                        ? 'border-[#006a4e] text-[#006a4e]'
                        : 'border-transparent text-stone-600 hover:text-stone-900 hover:border-stone-300'
                    }`}
                  >
                    <span>{cat.label}</span>
                    {count > 0 && (
                      <span
                        className={`text-[10px] tabular-nums font-semibold ${
                          isSelected ? 'text-[#006a4e]' : 'text-stone-400'
                        }`}
                      >
                        ({toBengaliNumber(count)})
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Search, Area, Sort & Layout Switcher Row */}
            <div className="py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2">
              <div className="flex-1 min-w-[200px] h-11 bg-[#FAF9F6] rounded-xl border border-stone-200 focus-within:border-[#006a4e] flex items-center px-3 gap-2">
                <Search size={16} className="text-stone-400 shrink-0" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="শিরোনাম, বিষয় বা প্রতিবেদক খুঁজুন..."
                  className="w-full text-xs sm:text-sm font-medium text-stone-800 placeholder:text-stone-400 bg-transparent"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="min-h-0 min-w-0 text-stone-400 hover:text-stone-700 cursor-pointer p-1"
                    title="মুছুন"
                  >
                    <X size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  className={`min-h-[34px] min-w-[34px] rounded-lg cursor-pointer shrink-0 flex items-center justify-center transition-colors ${
                    isListening
                      ? 'bg-rose-600 text-white'
                      : 'bg-emerald-50 text-[#006a4e] hover:bg-emerald-100'
                  }`}
                  title="ভয়েস সার্চ (বাংলায় বলুন)"
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                {/* Area Button */}
                <button
                  type="button"
                  onClick={() => setShowLocationModal(true)}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors ${
                    selectedUnion !== 'all'
                      ? 'bg-[#006a4e] text-white border-[#006a4e]'
                      : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <MapPin size={14} className={selectedUnion !== 'all' ? 'text-white' : 'text-[#006a4e]'} />
                  <span className="truncate max-w-[110px]">
                    {selectedUnion === 'all' ? 'সকল এলাকা' : selectedUnion}
                  </span>
                  <ChevronDown size={13} />
                </button>

                {/* Filter / Sort Modal */}
                <button
                  type="button"
                  onClick={() => setShowFilterModal(true)}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors ${
                    sortBy !== 'newest'
                      ? 'bg-[#006a4e] text-white border-[#006a4e]'
                      : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <Filter size={14} />
                  <span>সাজান</span>
                </button>

                {/* List / Grid Layout Switcher */}
                <div className="hidden sm:flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200">
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                      viewMode === 'list'
                        ? 'bg-white text-[#006a4e] shadow-2xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                    title="তালিকা ভিউ"
                  >
                    <LayoutList size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                      viewMode === 'grid'
                        ? 'bg-white text-[#006a4e] shadow-2xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                    title="ম্যাগাজিন গ্রিড ভিউ"
                  >
                    <LayoutGrid size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* 4. MAIN EDITORIAL CANVAS (FRONT-PAGE HERO + FEED + WP SIDEBAR)        */}
        {/* ===================================================================== */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
          {/* Active Tag / Filter Notice */}
          {hasActiveFilters && (
            <div className="bg-white border border-stone-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-stone-700 font-medium">
                <span>ফিল্টার ফলাফল:</span>
                {activeFilter !== 'all' && (
                  <span className="font-bold text-[#006a4e]">বিভাগ: {activeFilter}</span>
                )}
                {activeTagFilter && (
                  <span className="font-bold text-[#006a4e]">ট্যাগ: #{activeTagFilter}</span>
                )}
                {selectedUnion !== 'all' && (
                  <span className="font-bold text-[#006a4e]">এলাকা: {selectedUnion}</span>
                )}
                {searchTerm && (
                  <span className="font-bold text-[#006a4e]">অনুসন্ধান: "{searchTerm}"</span>
                )}
                <span className="text-stone-400 tabular-nums">
                  ({toBengaliNumber(filteredItems.length)}টি সংবাদ)
                </span>
              </div>
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-0 min-w-0 text-[#006a4e] font-bold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                সব দেখুন
              </button>
            </div>
          )}

          {/* TWO-COLUMN WORDPRESS EDITORIAL GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* LEFT / MAIN EDITORIAL COLUMN (8 Cols) */}
            <div className="lg:col-span-8 space-y-8">
              {/* TIER 1: WORDPRESS LEAD STORY SPLIT HERO (ZERO TEXT ON IMAGES!) */}
              {showSpotlightSection && activeFeatured && (
                <section aria-label="প্রধান সংবাদ">
                  <div className="bg-white border border-stone-200 rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xs group">
                    <div className="grid grid-cols-1 md:grid-cols-12">
                      {/* Clean Unobstructed Image Frame (Zero Overlaid Pills or Text!) */}
                      <div className="md:col-span-7 bg-stone-100 overflow-hidden relative">
                        <Link
                          to={`/news/${activeFeatured.id}`}
                          onClick={(e) => handleNewsLinkClick(e, activeFeatured)}
                          className="block w-full h-full aspect-[16/10] md:aspect-auto md:min-h-[300px]"
                        >
                          {normalizeNewsImage(activeFeatured.image) ? (
                            <img
                              src={normalizeNewsImage(activeFeatured.image)}
                              alt={activeFeatured.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03] block"
                            />
                          ) : (
                            <div className="w-full h-full min-h-[220px] bg-emerald-950/5 flex flex-col items-center justify-center text-[#006a4e]/40 p-6">
                              <Newspaper className="w-12 h-12 mb-2" />
                              <span className="text-xs font-bold">আমাদের পুঠিয়া সংবাদ</span>
                            </div>
                          )}
                        </Link>
                      </div>

                      {/* Clean Editorial Text Column Beside Image */}
                      <div className="md:col-span-5 p-5 sm:p-7 flex flex-col justify-between space-y-4">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[#006a4e]">
                              <span className="uppercase">প্রধান প্রতিবেদন</span>
                              <span className="text-stone-300">·</span>
                              <button
                                type="button"
                                onClick={() => setActiveFilter(activeFeatured.category)}
                                className="min-h-0 min-w-0 hover:underline cursor-pointer"
                              >
                                {activeFeatured.category}
                              </button>
                            </div>

                            {isStaff && (
                              <button
                                type="button"
                                onClick={(e) => handleOpenEdit(activeFeatured, e)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-stone-400 hover:text-[#006a4e] hover:bg-emerald-50 cursor-pointer"
                                title="সম্পাদনা করুন"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          <h2 className="font-editorial-serif text-xl sm:text-2xl font-bold text-stone-950 leading-[1.35] group-hover:text-[#006a4e] transition-colors [text-wrap:balance]">
                            <Link
                              to={`/news/${activeFeatured.id}`}
                              onClick={(e) => handleNewsLinkClick(e, activeFeatured)}
                              className="focus:outline-none"
                            >
                              {activeFeatured.title}
                            </Link>
                          </h2>

                          <p className="text-xs sm:text-sm text-stone-600 line-clamp-3 leading-relaxed">
                            {extractPlainText(
                              activeFeatured.subtitle ||
                                activeFeatured.summary ||
                                activeFeatured.content ||
                                ''
                            )}
                          </p>
                        </div>

                        <div className="space-y-3 pt-3 border-t border-stone-100">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 font-medium tabular-nums">
                            <span>{activeFeatured.date}</span>
                            <span>·</span>
                            <span>
                              {activeFeatured.readingTime ||
                                estimateBengaliReadingTime(activeFeatured.content).label}
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <Eye className="w-3.5 h-3.5 text-stone-400" />
                              {toBengaliNumber(activeFeatured.views || 0)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={`/news/${activeFeatured.id}`}
                              onClick={(e) => handleNewsLinkClick(e, activeFeatured)}
                              className="min-h-0 min-w-0 inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#006a4e] hover:underline"
                            >
                              <span>বিস্তারিত পড়ুন</span>
                              <ChevronRight className="w-4 h-4" />
                            </Link>

                            {featuredNews.length > 1 && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCurrentFeaturedIndex(
                                      (prev) => (prev - 1 + featuredNews.length) % featuredNews.length
                                    )
                                  }
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-600 cursor-pointer"
                                  aria-label="পূর্ববর্তী প্রধান সংবাদ"
                                >
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                                <span className="text-[11px] font-bold text-stone-500 px-1 tabular-nums">
                                  {toBengaliNumber(currentFeaturedIndex + 1)}/
                                  {toBengaliNumber(featuredNews.length)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCurrentFeaturedIndex(
                                      (prev) => (prev + 1) % featuredNews.length
                                    )
                                  }
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-600 cursor-pointer"
                                  aria-label="পরবর্তী প্রধান সংবাদ"
                                >
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* TIER 2: SECONDARY EDITORIAL HIGHLIGHTS (2-Column Cards) */}
                  {secondaryHighlights.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                      {secondaryHighlights.map((item) => {
                        const cleanImg = normalizeNewsImage(item.image);
                        return (
                          <article
                            key={`sec-${item.id}`}
                            onClick={() => handleSelectNews(item)}
                            className="bg-white border border-stone-200 hover:border-[#006a4e]/40 rounded-2xl p-3.5 flex items-center gap-3.5 cursor-pointer group transition-colors"
                          >
                            <div className="w-24 h-20 rounded-xl overflow-hidden bg-stone-100 shrink-0 border border-stone-100">
                              {cleanImg ? (
                                <img
                                  src={cleanImg}
                                  alt={item.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-stone-300">
                                  <Newspaper className="w-6 h-6" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <span className="text-[11px] font-bold text-[#006a4e]">
                                {item.category}
                              </span>
                              <h3 className="font-editorial-serif font-bold text-sm text-stone-900 group-hover:text-[#006a4e] line-clamp-2 leading-snug">
                                {item.title}
                              </h3>
                              <div className="text-[11px] text-stone-400 flex items-center gap-2 tabular-nums">
                                <span>{item.date}</span>
                                <span>·</span>
                                <span>{toBengaliNumber(item.views || 0)} ভিউ</span>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* TIER 3: MAIN WORDPRESS ARCHIVE / LATEST FEED */}
              <section className="space-y-4">
                <div className="flex items-center justify-between pb-2.5 border-b border-stone-200">
                  <h2 className="font-editorial-serif font-bold text-stone-950 text-lg sm:text-xl flex items-center gap-2">
                    <span>
                      {activeTagFilter
                        ? `#${activeTagFilter} সংক্রান্ত সংবাদ`
                        : activeFilter === 'all'
                          ? 'সর্বশেষ সংবাদ ও প্রতিবেদন'
                          : `${activeFilter} বিভাগের সংবাদ`}
                    </span>
                  </h2>
                  <span className="text-xs font-semibold text-stone-500 tabular-nums">
                    মোট {toBengaliNumber(filteredItems.length)}টি
                  </span>
                </div>

                {loading ? (
                  <div className="space-y-4">
                    {[1, 2, 3].map((n) => (
                      <div
                        key={n}
                        className="bg-white rounded-2xl p-4 border border-stone-200 flex flex-col sm:flex-row gap-4 animate-pulse"
                      >
                        <div className="w-full sm:w-52 h-36 bg-stone-200 rounded-xl shrink-0" />
                        <div className="flex-1 space-y-3 py-2">
                          <div className="h-3.5 bg-stone-200 rounded w-1/4" />
                          <div className="h-5 bg-stone-200 rounded w-3/4" />
                          <div className="h-4 bg-stone-200 rounded w-full" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredItems.length === 0 ? (
                  <div className="bg-white rounded-2xl p-10 text-center border border-stone-200">
                    <div className="w-14 h-14 bg-emerald-50 text-[#006a4e] rounded-2xl flex items-center justify-center mx-auto mb-3">
                      <Newspaper className="w-7 h-7" />
                    </div>
                    <h4 className="font-editorial-serif text-lg font-bold text-stone-900 mb-1">
                      কোনো সংবাদ পাওয়া যায়নি
                    </h4>
                    <p className="text-xs sm:text-sm text-stone-500 mb-4 max-w-sm mx-auto">
                      আপনার নির্বাচিত বিভাগ, এলাকা বা অনুসন্ধানে বর্তমানে কোনো প্রতিবেদন নেই।
                    </p>
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="min-h-[44px] px-5 py-2.5 bg-[#006a4e] hover:bg-[#00543e] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      সকল সংবাদ দেখুন
                    </button>
                  </div>
                ) : (
                  <div
                    className={
                      viewMode === 'grid'
                        ? 'grid grid-cols-1 sm:grid-cols-2 gap-5'
                        : 'space-y-4'
                    }
                  >
                    {filteredItems.slice(0, visibleCount).map((item) => {
                      const isBookmarked = bookmarks.includes(item.id);
                      const cleanImg = normalizeNewsImage(item.image);
                      const readLabel =
                        item.readingTime || estimateBengaliReadingTime(item.content).label;
                      const excerpt =
                        extractPlainText(item.subtitle || item.summary || '') ||
                        extractPlainText(item.content || '');

                      return (
                        <article
                          key={item.id}
                          onClick={() => handleSelectNews(item)}
                          className={`group bg-white rounded-2xl border border-stone-200/90 hover:border-[#006a4e]/40 hover:shadow-sm transition-all duration-200 cursor-pointer overflow-hidden ${
                            viewMode === 'grid'
                              ? 'flex flex-col justify-between'
                              : 'p-3.5 sm:p-4 flex flex-col sm:flex-row gap-4'
                          }`}
                        >
                          {/* Unobstructed Thumbnail (NO overlaid corner badges!) */}
                          <div
                            className={`overflow-hidden bg-stone-100 shrink-0 border border-stone-100 ${
                              viewMode === 'grid'
                                ? 'w-full aspect-video'
                                : 'w-full sm:w-52 aspect-[16/10] sm:aspect-auto sm:h-36 rounded-xl'
                            }`}
                          >
                            <Link
                              to={`/news/${item.id}`}
                              onClick={(e) => handleNewsLinkClick(e, item)}
                              tabIndex={-1}
                              aria-hidden="true"
                              className="block w-full h-full"
                            >
                              {cleanImg ? (
                                <img
                                  src={cleanImg}
                                  alt={item.title || 'সংবাদের ছবি'}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 block"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-stone-300 bg-stone-100">
                                  <Newspaper className="w-8 h-8" />
                                </div>
                              )}
                            </Link>
                          </div>

                          {/* Editorial Content Body */}
                          <div
                            className={`flex-1 flex flex-col justify-between ${
                              viewMode === 'grid' ? 'p-4 space-y-3' : 'py-0.5 space-y-2'
                            }`}
                          >
                            <div className="space-y-1.5">
                              {/* Unboxed Category Kicker + Timestamp + Staff Actions */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveFilter(item.category);
                                    }}
                                    className="min-h-0 min-w-0 text-[#006a4e] hover:underline cursor-pointer"
                                  >
                                    {item.category}
                                  </button>
                                  <span className="text-stone-300">·</span>
                                  <span className="text-stone-400 font-medium">{item.date}</span>
                                  <span className="text-stone-300 hidden sm:inline">·</span>
                                  <span className="text-stone-400 font-medium hidden sm:inline">
                                    {readLabel}
                                  </span>
                                </div>

                                {isStaff && (
                                  <div
                                    className="flex items-center gap-1 shrink-0"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      e.preventDefault();
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={(e) => handleOpenEdit(item, e)}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center text-stone-400 hover:text-[#006a4e] hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                      title="সম্পাদনা"
                                      aria-label="সম্পাদনা"
                                    >
                                      <Edit className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => handleDelete(item, e)}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                      title="মুছুন"
                                      aria-label="মুছুন"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Editorial Headline */}
                              <h3 className="font-editorial-serif font-bold text-base sm:text-lg text-stone-950 group-hover:text-[#006a4e] transition-colors leading-snug line-clamp-2">
                                <Link
                                  to={`/news/${item.id}`}
                                  onClick={(e) => handleNewsLinkClick(e, item)}
                                  className="focus:outline-none"
                                >
                                  {item.title}
                                </Link>
                              </h3>

                              {/* Summary Excerpt */}
                              <p className="text-xs sm:text-[13px] text-stone-600 line-clamp-2 leading-relaxed">
                                {excerpt}
                              </p>
                            </div>

                            {/* Footer Meta & Reader Actions */}
                            <div className="flex items-center justify-between pt-2.5 border-t border-stone-100 text-xs text-stone-500">
                              <div className="flex items-center gap-3 tabular-nums font-medium">
                                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-stone-500 truncate max-w-[130px]">
                                  <User className="w-3 h-3 text-stone-400 shrink-0" />
                                  {item.authorName || 'প্রতিনিধি'}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Eye className="w-3.5 h-3.5 text-stone-400" />
                                  {toBengaliNumber(item.views || 0)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Heart
                                    className={`w-3.5 h-3.5 ${
                                      item.likesCount > 0
                                        ? 'text-rose-500 fill-rose-500'
                                        : 'text-stone-400'
                                    }`}
                                  />
                                  {toBengaliNumber(item.likesCount || 0)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <MessageSquare className="w-3.5 h-3.5 text-stone-400" />
                                  {toBengaliNumber(item.commentsCount || 0)}
                                </span>
                              </div>

                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => toggleBookmark(item.id, e)}
                                  className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                                    isBookmarked
                                      ? 'text-[#006a4e] bg-emerald-50'
                                      : 'text-stone-400 hover:text-stone-700 hover:bg-stone-100'
                                  }`}
                                  title={isBookmarked ? 'সংরক্ষিত' : 'বুকমার্ক করুন'}
                                >
                                  <Bookmark
                                    className={`w-4 h-4 ${isBookmarked ? 'fill-[#006a4e]' : ''}`}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleNativeShare(item)}
                                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
                                  title="শেয়ার করুন"
                                >
                                  <Share2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {filteredItems.length > visibleCount && (
                  <div className="text-center pt-3">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + 6)}
                      className="min-h-[44px] px-6 py-2.5 bg-white hover:bg-stone-50 border border-stone-200 text-stone-800 font-bold text-xs sm:text-sm rounded-xl shadow-2xs transition-colors cursor-pointer"
                    >
                      আরও সংবাদ পড়ুন ({toBengaliNumber(filteredItems.length - visibleCount)}টি বাকি)
                    </button>
                  </div>
                )}
              </section>
            </div>

            {/* ================================================================= */}
            {/* RIGHT COLUMN: AUTHENTIC WORDPRESS SIDEBAR WIDGETS (4 Cols)         */}
            {/* ================================================================= */}
            <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-[168px]">
              {/* Widget 1: Citizen Journalist Editorial Callout */}
              <div className="bg-[#006a4e] rounded-2xl p-5 text-white space-y-3.5 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-emerald-100 shrink-0">
                    <Megaphone className="w-5 h-5" />
                  </div>
                  <h3 className="font-editorial-serif text-lg font-bold text-white leading-snug">
                    আপনিও হোন নাগরিক সাংবাদিক
                  </h3>
                </div>
                <p className="text-xs sm:text-[13px] text-emerald-100/90 leading-relaxed">
                  আপনার এলাকার যেকোনো সমস্যা, উন্নয়ন কর্মকাণ্ড বা গুরুত্বপূর্ণ ঘটনার সংবাদ ও ছবি পাঠিয়ে পুঠিয়াবাসীকে জানান।
                </p>
                <button
                  type="button"
                  onClick={handleOpenSendReport}
                  className="min-h-[44px] w-full py-2.5 bg-white hover:bg-emerald-50 text-[#006a4e] rounded-xl font-black text-xs sm:text-sm shadow-2xs transition-all active:scale-95 cursor-pointer"
                >
                  সংবাদ জমা দিন
                </button>
              </div>

              {/* Widget 2: Tabbed Popular / Most Discussed Posts (Classic WP Widget) */}
              <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                <div className="grid grid-cols-2 border-b border-stone-200 bg-stone-50/70">
                  <button
                    type="button"
                    onClick={() => setSidebarTab('popular')}
                    className={`min-h-[44px] py-2.5 text-xs font-bold border-b-2 cursor-pointer transition-colors ${
                      sidebarTab === 'popular'
                        ? 'border-[#006a4e] text-[#006a4e] bg-white'
                        : 'border-transparent text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    সর্বাধিক পঠিত
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('discussed')}
                    className={`min-h-[44px] py-2.5 text-xs font-bold border-b-2 cursor-pointer transition-colors ${
                      sidebarTab === 'discussed'
                        ? 'border-[#006a4e] text-[#006a4e] bg-white'
                        : 'border-transparent text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    আলোচিত সংবাদ
                  </button>
                </div>

                <div className="p-4 divide-y divide-stone-100">
                  {(sidebarTab === 'popular' ? popularNews : discussedNews).map((item, idx) => {
                    const cleanImg = normalizeNewsImage(item.image);
                    return (
                      <div
                        key={`side-${item.id}`}
                        onClick={() => handleSelectNews(item)}
                        className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 group cursor-pointer"
                      >
                        <span className="font-editorial-serif text-lg font-bold text-stone-300 group-hover:text-[#006a4e] tabular-nums w-6 shrink-0 pt-0.5">
                          {toBengaliNumber(String(idx + 1).padStart(2, '0'))}
                        </span>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-editorial-serif text-xs sm:text-[13px] font-bold text-stone-900 group-hover:text-[#006a4e] transition-colors line-clamp-2 leading-snug">
                            <Link
                              to={`/news/${item.id}`}
                              onClick={(e) => handleNewsLinkClick(e, item)}
                              className="focus:outline-none"
                            >
                              {item.title}
                            </Link>
                          </h4>
                          <div className="text-[11px] text-stone-400 mt-1 flex items-center gap-2 tabular-nums">
                            <span>{item.category}</span>
                            <span>·</span>
                            <span>
                              {sidebarTab === 'popular'
                                ? `${toBengaliNumber(item.views || 0)} ভিউ`
                                : `${toBengaliNumber(
                                    (item.commentsCount || 0) + (item.likesCount || 0)
                                  )} প্রতিক্রিয়া`}
                            </span>
                          </div>
                        </div>
                        {cleanImg && (
                          <div className="w-14 h-12 rounded-lg overflow-hidden bg-stone-100 shrink-0 border border-stone-100">
                            <img
                              src={cleanImg}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Widget 3: WordPress Categories Directory with Counts */}
              <div className="bg-white rounded-2xl p-5 border border-stone-200 space-y-3 shadow-2xs">
                <h4 className="font-editorial-serif font-bold text-stone-900 text-base flex items-center gap-2 pb-2 border-b border-stone-100">
                  <FolderOpen className="w-4 h-4 text-[#006a4e]" />
                  <span>বিভাগসমূহ</span>
                </h4>
                <div className="divide-y divide-stone-100">
                  {CATEGORY_MAP.filter((c) => c.id !== 'all').map((cat) => {
                    const count = categoryCounts[cat.id] || 0;
                    const isSelected = activeFilter === cat.id;
                    return (
                      <button
                        key={`wcat-${cat.id}`}
                        type="button"
                        onClick={() => {
                          setActiveFilter(isSelected ? 'all' : cat.id);
                          setVisibleCount(8);
                        }}
                        className={`w-full min-h-[40px] py-2 flex items-center justify-between text-xs sm:text-sm cursor-pointer transition-colors ${
                          isSelected
                            ? 'text-[#006a4e] font-bold'
                            : 'text-stone-700 hover:text-[#006a4e] font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                          <span>{cat.label}</span>
                        </span>
                        <span className="text-xs font-bold text-stone-500 tabular-nums">
                          {toBengaliNumber(count)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Widget 4: WordPress Tag Cloud */}
              {popularTags.length > 0 && (
                <div className="bg-white rounded-2xl p-5 border border-stone-200 space-y-3 shadow-2xs">
                  <h4 className="font-editorial-serif font-bold text-stone-900 text-base flex items-center gap-2 pb-2 border-b border-stone-100">
                    <Tag className="w-4 h-4 text-[#006a4e]" />
                    <span>জনপ্রিয় ট্যাগসমূহ</span>
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {popularTags.map((t) => {
                      const isActive = activeTagFilter.toLowerCase() === t.name.toLowerCase();
                      return (
                        <button
                          key={`wtag-${t.name}`}
                          type="button"
                          onClick={() => setActiveTagFilter(isActive ? '' : t.name)}
                          className={`min-h-[34px] min-w-0 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#006a4e] text-white border-[#006a4e]'
                              : 'bg-[#FAF9F6] text-stone-700 border-stone-200 hover:border-[#006a4e]/50 hover:text-[#006a4e]'
                          }`}
                        >
                          #{t.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Widget 5: Saved Bookmarks Shortcut */}
              {bookmarks.length > 0 && (
                <div className="bg-white rounded-2xl p-4 border border-stone-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Bookmark className="w-4 h-4 text-[#006a4e] fill-[#006a4e]" />
                    <span className="text-xs font-bold text-stone-800">
                      সংরক্ষিত সংবাদ ({toBengaliNumber(bookmarks.length)}টি)
                    </span>
                  </div>
                  <Link
                    to="/bookmarks"
                    className="min-h-0 min-w-0 text-xs font-bold text-[#006a4e] hover:underline"
                  >
                    দেখুন →
                  </Link>
                </div>
              )}
            </aside>
          </div>
        </div>
      </main>

      {/* ===================================================================== */}
      {/* FILTER & SORT MODAL                                                   */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showFilterModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                <div className="flex items-center gap-2">
                  <Filter className="w-5 h-5 text-[#006a4e]" />
                  <h3 className="font-bold text-stone-900 text-base sm:text-lg">
                    সাজানো ও ফিল্টার অপশন
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilterModal(false)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-stone-100 text-stone-500 hover:bg-stone-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-stone-700">সংবাদ সাজানোর ক্রম</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'newest' as const, label: 'সর্বশেষ' },
                    { id: 'popular' as const, label: 'সর্বাধিক পঠিত' },
                    { id: 'discussed' as const, label: 'আলোচিত' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSortBy(opt.id)}
                      className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        sortBy === opt.id
                          ? 'bg-[#006a4e] text-white border-[#006a4e]'
                          : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-stone-700">বিভাগ</label>
                <div className="grid grid-cols-3 gap-2">
                  {CATEGORY_MAP.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveFilter(cat.id)}
                      className={`min-h-[40px] py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer truncate ${
                        activeFilter === cat.id
                          ? 'bg-emerald-50 text-[#006a4e] border-[#006a4e]'
                          : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => {
                    resetAllFilters();
                    setShowFilterModal(false);
                  }}
                  className="min-h-[44px] flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-600 font-bold text-xs hover:bg-stone-50 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  রিসেট
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilterModal(false)}
                  className="min-h-[44px] flex-1 py-2.5 rounded-xl bg-[#006a4e] text-white font-bold text-xs hover:bg-[#00543e] cursor-pointer"
                >
                  প্রয়োগ করুন
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* LOCATION / UNION MODAL                                                */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showLocationModal && (
          <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                <div className="flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-[#006a4e]" />
                  <h3 className="font-bold text-stone-900 text-base sm:text-lg">
                    এলাকা / ইউনিয়ন নির্বাচন করুন
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLocationModal(false)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-stone-100 text-stone-500 hover:bg-stone-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-y-auto space-y-1.5 pr-1 max-h-64">
                {PUTHIA_UNIONS_LIST.map((union) => {
                  const isSelected = selectedUnion === union.id;
                  return (
                    <button
                      key={union.id}
                      type="button"
                      onClick={() => {
                        setSelectedUnion(union.id);
                        setShowLocationModal(false);
                      }}
                      className={`w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold text-left flex items-center justify-between transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-[#006a4e] text-white border-[#006a4e]'
                          : 'bg-stone-50 hover:bg-emerald-50 text-stone-700 border-stone-200/70'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <MapPin
                          className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-[#006a4e]'}`}
                        />
                        {union.label}
                      </span>
                      {isSelected && <CheckCircle2 className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <Footer />
      <BottomNavigation />

      {/* ===================================================================== */}
      {/* 1. WORDPRESS SINGLE POST FULLSCREEN READER                            */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {selectedNews && (
          <WpArticleReader
            article={selectedNews}
            allArticles={publishedNews}
            liveComments={liveComments}
            commentInput={commentInput}
            onCommentInputChange={setCommentInput}
            onAddComment={handleAddComment}
            onDeleteComment={handleDeleteComment}
            isSubmittingComment={isSubmittingComment}
            isLikedLocally={isLikedLocally}
            currentLikesCount={currentLikesCount}
            onToggleLike={handleToggleLike}
            isBookmarked={bookmarks.includes(selectedNews.id)}
            onToggleBookmark={(id) => toggleBookmark(id)}
            onNativeShare={handleNativeShare}
            onClose={handleCloseNews}
            onSelectArticle={handleSelectNews}
            onFilterCategory={(cat) => {
              setActiveFilter(cat);
              setVisibleCount(8);
            }}
            onFilterTag={(tag) => {
              setActiveTagFilter(tag);
              setVisibleCount(8);
            }}
            isStaff={isStaff}
            currentUserId={user?.uid}
            onEdit={handleOpenEdit}
            onDelete={handleDelete}
          />
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* 2. CITIZEN JOURNALIST REPORT FULLSCREEN MODAL                         */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showSendReportModal && user && (
          <motion.div
            initial={{ opacity: 0, y: 25 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 25 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 z-[100] bg-white w-full h-[100dvh] flex flex-col overflow-hidden"
            id="citizen-report-modal-fullscreen"
          >
            <div className="sticky top-0 bg-white/95 backdrop-blur-md px-3.5 sm:px-6 py-2.5 sm:py-3.5 border-b border-stone-200 flex items-center justify-between z-20 shrink-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowSendReportModal(false)}
                  className="min-h-[44px] px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 transition-colors cursor-pointer flex items-center gap-1"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="text-xs font-bold hidden sm:inline">ফিরে যান</span>
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-stone-900 truncate">
                    নাগরিক সংবাদ পাঠান
                  </h3>
                  <p className="text-[11px] text-stone-500 truncate hidden sm:block">
                    আপনার প্রেরিত সংবাদ যাচাইয়ের পর প্রকাশিত হবে
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowSendReportModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto w-full overscroll-contain">
              <div className="max-w-xl mx-auto px-4 sm:px-8 py-6 space-y-5 pb-28">
                {reportSuccess ? (
                  <div className="py-12 text-center space-y-4">
                    <div className="w-16 h-16 rounded-full bg-emerald-100 text-[#006a4e] flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-9 h-9" />
                    </div>
                    <h4 className="font-editorial-serif text-xl font-bold text-stone-900">
                      ধন্যবাদ! সংবাদ জমা হয়েছে
                    </h4>
                    <p className="text-xs sm:text-sm text-stone-500 max-w-sm mx-auto leading-relaxed">
                      আমাদের পুঠিয়া প্রতিনিধি দল আপনার প্রেরিত তথ্য যাচাই করে দ্রুত প্রকাশ করবে।
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setReportSuccess(false);
                        setShowSendReportModal(false);
                      }}
                      className="min-h-[44px] px-6 py-2.5 bg-[#006a4e] hover:bg-[#00543e] text-white rounded-xl font-bold text-xs cursor-pointer"
                    >
                      সংবাদ পাতায় ফিরে যান
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSendReportSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-stone-700">আপনার নাম *</label>
                        <input
                          type="text"
                          required
                          placeholder="নাম লিখুন"
                          value={reporterName}
                          onChange={(e) => setReporterName(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-stone-700">মোবাইল নম্বর *</label>
                        <input
                          type="tel"
                          required
                          placeholder="০১XXXXXXXXX"
                          value={reporterPhone}
                          onChange={(e) => setReporterPhone(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-stone-700">
                        ঘটনার স্থান / এলাকা *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="উদা: পুঠিয়া রাজবাড়ী মোড়, বানেশ্বর বাজার"
                        value={reporterLocation}
                        onChange={(e) => setReporterLocation(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold"
                      />
                    </div>

                    <WordPressRichEditor
                      value={reporterContent}
                      onChange={setReporterContent}
                      label="সংবাদের মূল কনটেন্ট (বিস্তারিত বিবরণ)"
                      required
                      placeholder="কী ঘটেছে, কখন ঘটেছে এবং বিস্তারিত বিবরণ সুন্দরভাবে লিখুন..."
                      userId={user?.uid || 'citizen_reporter'}
                      minHeight="220px"
                    />

                    <div className="space-y-2">
                      <label className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                        <ImageIcon className="w-4 h-4 text-[#006a4e]" />
                        <span>সংবাদের ছবি (ঐচ্ছিক)</span>
                      </label>

                      {reporterImage ? (
                        <div className="relative rounded-2xl overflow-hidden border border-stone-200">
                          <img
                            src={reporterImage}
                            alt="সংবাদের ছবি প্রিভিউ"
                            className="w-full h-44 object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setReporterImage('')}
                            className="min-h-[36px] px-3 py-1 bg-rose-600 text-white rounded-lg text-xs font-bold absolute top-2 right-2 cursor-pointer"
                          >
                            ছবি মুছুন
                          </button>
                        </div>
                      ) : (
                        <div className="border-2 border-dashed border-stone-300 hover:border-[#006a4e] bg-stone-50 rounded-2xl p-4 text-center">
                          <input
                            type="file"
                            id="citizen-reporter-image-input"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleImageFileUpload(e, setReporterImage)}
                            disabled={imageUploading}
                          />
                          <label
                            htmlFor="citizen-reporter-image-input"
                            className="cursor-pointer flex flex-col items-center gap-1.5"
                          >
                            <ImageIcon className="w-6 h-6 text-[#006a4e]" />
                            <span className="text-xs font-bold text-stone-700">
                              {imageUploading ? 'আপলোড হচ্ছে...' : 'গ্যালারি থেকে ছবি নির্বাচন করুন'}
                            </span>
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setShowSendReportModal(false)}
                        className="min-h-[46px] flex-1 py-3 border border-stone-200 text-stone-700 rounded-xl font-bold text-xs sm:text-sm hover:bg-stone-50 cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="submit"
                        disabled={reportSubmitting}
                        className="min-h-[46px] flex-[2] py-3 bg-[#006a4e] hover:bg-[#00543e] disabled:opacity-50 text-white rounded-xl font-bold text-xs sm:text-sm cursor-pointer"
                      >
                        {reportSubmitting ? 'পাঠানো হচ্ছে...' : 'সংবাদ জমা দিন'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* 3. WORDPRESS POST COMPOSER / ADMIN MODAL                              */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showAdminModal && user && (
          <WpPostEditorModal
            isOpen={showAdminModal}
            onClose={() => setShowAdminModal(false)}
            onSubmit={handleAdminFormSubmit}
            editingId={editingId}
            isStaff={isStaff}
            submitting={adminSubmitting}
            userId={user?.uid || 'admin_news'}
            title={formTitle}
            setTitle={setFormTitle}
            subtitle={formSubtitle}
            setSubtitle={setFormSubtitle}
            category={formCategory}
            setCategory={setFormCategory}
            content={formContent}
            setContent={setFormContent}
            image={formImage}
            setImage={setFormImage}
            imageCaption={formImageCaption}
            setImageCaption={setFormImageCaption}
            authorName={formAuthorName}
            setAuthorName={setFormAuthorName}
            authorRole={formAuthorRole}
            setAuthorRole={setFormAuthorRole}
            reporterLocation={formReporterLocation}
            setReporterLocation={setFormReporterLocation}
            tags={formTags}
            setTags={setFormTags}
            featured={formFeatured}
            setFeatured={setFormFeatured}
            isBreaking={formIsBreaking}
            setIsBreaking={setFormIsBreaking}
            status={formStatus}
            setStatus={setFormStatus}
            date={formDate}
            setDate={setFormDate}
            time={formTime}
            setTime={setFormTime}
            imageUploading={imageUploading}
            onImageFileUpload={handleImageFileUpload}
          />
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* NEWS DELETION CONFIRMATION MODAL                                      */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {newsToDelete && (
          <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center border border-stone-200"
            >
              <div className="w-14 h-14 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
                <Trash2 className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h4 className="font-editorial-serif text-lg font-bold text-stone-900">
                  সংবাদটি মুছে ফেলতে চান?
                </h4>
                <p className="text-xs text-stone-500 line-clamp-2 px-2">"{newsToDelete.title}"</p>
                <p className="text-[11px] text-rose-600 font-bold pt-1">
                  নিশ্চিত করুন—মুছে ফেলার পর এটি স্থায়ীভাবে সরিয়ে দেওয়া হবে।
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setNewsToDelete(null)}
                  disabled={isDeleting}
                  className="min-h-[44px] py-2.5 px-4 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs rounded-xl cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => confirmDelete(newsToDelete.id)}
                  disabled={isDeleting}
                  className="min-h-[44px] py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  {isDeleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছুন'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default News;
