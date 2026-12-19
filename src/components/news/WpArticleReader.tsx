import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit,
  Eye,
  Facebook,
  Heart,
  Link as LinkIcon,
  ListTree,
  MapPin,
  MessageCircle,
  MessageSquare,
  Newspaper,
  Printer,
  Send,
  Share2,
  Tag,
  Trash2,
  UserCheck,
  X
} from 'lucide-react';
import {
  NewsComment,
  NewsItem,
  estimateBengaliReadingTime,
  normalizeNewsImage
} from '../../services/newsService';
import { RichTextRenderer } from '../editor/RichTextRenderer';
import { extractPlainText } from '../../utils/sanitizeHtml';

export interface WpArticleReaderProps {
  article: NewsItem;
  allArticles: NewsItem[];
  liveComments: NewsComment[];
  commentInput: string;
  onCommentInputChange: (val: string) => void;
  onAddComment: (e: React.FormEvent) => void;
  onDeleteComment: (commentId: string) => void;
  isSubmittingComment: boolean;
  isLikedLocally: boolean;
  currentLikesCount: number;
  onToggleLike: (item: NewsItem) => void;
  isBookmarked: boolean;
  onToggleBookmark: (id: string) => void;
  onNativeShare: (item: NewsItem) => void;
  onClose: () => void;
  onSelectArticle: (item: NewsItem) => void;
  onFilterCategory: (category: string) => void;
  onFilterTag: (tag: string) => void;
  isStaff: boolean;
  currentUserId?: string;
  onEdit: (item: NewsItem, e: React.MouseEvent) => void;
  onDelete: (item: NewsItem, e: React.MouseEvent) => void;
}

const toBengaliNumber = (num: number | string): string => {
  const map: Record<string, string> = {
    '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
    '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯'
  };
  return String(num).replace(/[0-9]/g, (d) => map[d] || d);
};

interface TocHeading {
  id: string;
  text: string;
  level: number;
}

export const WpArticleReader: React.FC<WpArticleReaderProps> = ({
  article,
  allArticles,
  liveComments,
  commentInput,
  onCommentInputChange,
  onAddComment,
  onDeleteComment,
  isSubmittingComment,
  isLikedLocally,
  currentLikesCount,
  onToggleLike,
  isBookmarked,
  onToggleBookmark,
  onNativeShare,
  onClose,
  onSelectArticle,
  onFilterCategory,
  onFilterTag,
  isStaff,
  currentUserId,
  onEdit,
  onDelete
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const articleBodyRef = useRef<HTMLDivElement>(null);
  const [readProgress, setReadProgress] = useState(0);
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [showToc, setShowToc] = useState(true);

  const cleanImage = normalizeNewsImage(article.image);
  const readingInfo = useMemo(
    () => article.readingTime || estimateBengaliReadingTime(article.content).label,
    [article.content, article.readingTime]
  );

  // Extract Table of Contents headings safely from article HTML content
  const tocHeadings = useMemo<TocHeading[]>(() => {
    if (!article.content || !/<h[1-3][^>]*>/i.test(article.content)) return [];
    const results: TocHeading[] = [];
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(article.content, 'text/html');
      const nodes = doc.querySelectorAll('h1, h2, h3');
      nodes.forEach((node, idx) => {
        const text = (node.textContent || '').trim();
        if (text) {
          results.push({
            id: `wp-sec-${idx}`,
            text,
            level: Number(node.tagName.replace('H', '')) || 2
          });
        }
      });
    } catch {
      // ignore parse failure
    }
    return results.length >= 2 ? results : [];
  }, [article.content]);

  // Reset scroll when changing article
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
      setReadProgress(0);
    }
  }, [article.id]);

  // Track reading progress smoothly
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) {
      setReadProgress(100);
      return;
    }
    const pct = Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100)));
    setReadProgress(pct);
  };

  // Scroll to heading inside article body by matching text index
  const scrollToHeading = (idx: number) => {
    if (!articleBodyRef.current) return;
    const headings = articleBodyRef.current.querySelectorAll('h1, h2, h3');
    const target = headings[idx];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Published articles list for Prev / Next & Related
  const publishedArticles = useMemo(
    () => allArticles.filter((n) => !n.status || n.status === 'published'),
    [allArticles]
  );

  const currentIdx = publishedArticles.findIndex((n) => n.id === article.id);
  const prevArticle = currentIdx > 0 ? publishedArticles[currentIdx - 1] : null;
  const nextArticle =
    currentIdx >= 0 && currentIdx < publishedArticles.length - 1
      ? publishedArticles[currentIdx + 1]
      : null;

  const relatedArticles = useMemo(() => {
    const others = publishedArticles.filter((n) => n.id !== article.id);
    const sameCat = others.filter((n) => n.category === article.category);
    const rest = others.filter((n) => n.category !== article.category);
    return [...sameCat, ...rest].slice(0, 3);
  }, [publishedArticles, article.id, article.category]);

  const authorPostCount = useMemo(() => {
    const author = (article.authorName || '').trim().toLowerCase();
    if (!author) return 1;
    return Math.max(
      1,
      publishedArticles.filter((n) => (n.authorName || '').trim().toLowerCase() === author).length
    );
  }, [publishedArticles, article.authorName]);

  const proseScaleClass =
    fontScale === 'sm'
      ? 'text-[15px] sm:text-base'
      : fontScale === 'lg'
        ? 'text-[19px] sm:text-[21px]'
        : 'text-[17px] sm:text-[18px]';

  const handlePrint = () => {
    if (typeof window !== 'undefined' && window.print) {
      window.print();
    }
  };

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
      className="fixed inset-0 z-[9999] bg-[#FAF9F6] w-full h-[100dvh] flex flex-col overflow-hidden"
      id="news-detail-fullscreen"
    >
      {/* Reading Progress Bar */}
      <div className="h-[3px] w-full bg-stone-200/80 shrink-0 z-30">
        <div
          className="h-full bg-[#006a4e] transition-[width] duration-150 ease-out"
          style={{ width: `${readProgress}%` }}
        />
      </div>

      {/* Sticky Editorial Action Bar */}
      <header className="sticky top-0 bg-white/95 backdrop-blur-md px-3.5 sm:px-6 py-2.5 border-b border-stone-200/90 flex items-center justify-between z-20 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 transition-colors cursor-pointer flex items-center gap-1.5 active:scale-95 shrink-0"
            title="ফিরে যান"
            aria-label="সংবাদ তালিকায় ফিরে যান"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-xs font-bold text-stone-800">সব সংবাদ</span>
          </button>

          {/* Clean Breadcrumb (Desktop) */}
          <nav
            aria-label="Breadcrumb"
            className="hidden md:flex items-center gap-1.5 text-xs text-stone-500 min-w-0"
          >
            <button
              type="button"
              onClick={() => {
                onFilterCategory(article.category);
                onClose();
              }}
              className="min-h-0 min-w-0 font-bold text-[#006a4e] hover:underline cursor-pointer truncate"
            >
              {article.category}
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-stone-300 shrink-0" />
            <span className="truncate max-w-[260px] text-stone-500 font-medium">
              {article.title}
            </span>
          </nav>
        </div>

        {/* Reader Toolbar Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Font Size Switcher (WordPress Reader Convenience) */}
          <div className="hidden sm:flex items-center bg-stone-100 rounded-xl p-0.5 border border-stone-200/70 mr-1">
            {(['sm', 'md', 'lg'] as const).map((sz, i) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontScale(sz)}
                className={`min-h-[34px] min-w-[34px] px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  fontScale === sz
                    ? 'bg-white text-[#006a4e] shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
                title={sz === 'sm' ? 'ছোট অক্ষর' : sz === 'md' ? 'মাঝারি অক্ষর' : 'বড় অক্ষর'}
              >
                {i === 0 ? 'অ-' : i === 1 ? 'অ' : 'অ+'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onToggleLike(article)}
            className={`min-h-[44px] px-3 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 text-xs font-bold active:scale-95 border ${
              isLikedLocally
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
            }`}
            title={isLikedLocally ? 'পছন্দ হয়েছে' : 'পছন্দ করুন'}
          >
            <Heart
              className={`w-4 h-4 ${isLikedLocally ? 'fill-rose-600 text-rose-600' : 'text-stone-500'}`}
            />
            <span className="tabular-nums">{toBengaliNumber(currentLikesCount)}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleBookmark(article.id)}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-all cursor-pointer active:scale-95 border ${
              isBookmarked
                ? 'bg-emerald-50 text-[#006a4e] border-emerald-200'
                : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
            }`}
            title={isBookmarked ? 'সংরক্ষিত' : 'বুকমার্ক করুন'}
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-[#006a4e]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => onNativeShare(article)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white border border-stone-200 text-stone-600 hover:bg-stone-50 transition-all cursor-pointer active:scale-95"
            title="শেয়ার করুন"
          >
            <Share2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white border border-stone-200 text-stone-600 hover:bg-stone-50 transition-all cursor-pointer active:scale-95"
            title="প্রিন্ট / PDF সংরক্ষণ"
          >
            <Printer className="w-4 h-4" />
          </button>

          {isStaff && (
            <>
              <button
                type="button"
                onClick={(e) => onEdit(article, e)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-[#006a4e] hover:bg-emerald-100 transition-all cursor-pointer active:scale-95"
                title="সম্পাদনা করুন"
              >
                <Edit className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={(e) => onDelete(article, e)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 transition-all cursor-pointer active:scale-95"
                title="মুছুন"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900 transition-all cursor-pointer active:scale-95"
            aria-label="বন্ধ করুন"
            title="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Scrollable Editorial Reader Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto w-full overscroll-contain"
      >
        <article className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-10 pb-28 space-y-6">
          {/* Editorial Kicker & Publication Breadcrumb */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wide">
            <button
              type="button"
              onClick={() => {
                onFilterCategory(article.category);
                onClose();
              }}
              className="min-h-0 min-w-0 text-[#006a4e] hover:underline uppercase cursor-pointer"
            >
              {article.category}
            </button>
            {article.isBreaking && (
              <>
                <span className="text-stone-300">·</span>
                <span className="text-rose-700 font-black">ব্রেকিং সংবাদ</span>
              </>
            )}
            {article.featured && (
              <>
                <span className="text-stone-300">·</span>
                <span className="text-amber-800 font-bold">সম্পাদকের পছন্দ</span>
              </>
            )}
            <span className="text-stone-300">·</span>
            <span className="text-stone-500 font-medium">{readingInfo}</span>
          </div>

          {/* Editorial Serif Headline */}
          <h1 className="font-editorial-serif text-2xl sm:text-4xl font-bold text-stone-950 leading-[1.3] tracking-tight [text-wrap:balance]">
            {article.title}
          </h1>

          {/* Subtitle / Editorial Deck */}
          {(article.subtitle || (article.summary && article.summary.length > 10 && article.summary !== article.title)) && (
            <p className="text-base sm:text-lg text-stone-600 leading-relaxed font-normal">
              {article.subtitle || extractPlainText(article.summary || '')}
            </p>
          )}

          {/* Author & Metadata Strip (Hairline Dividers, Zero Box Clutter) */}
          <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-y border-stone-200/90 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#006a4e] text-white flex items-center justify-center font-bold text-sm shrink-0">
                {article.authorName?.[0] || 'পু'}
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-stone-900 text-sm">
                    {article.authorName || 'আমাদের পুঠিয়া প্রতিনিধি'}
                  </span>
                  {article.verified && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#006a4e]" aria-label="যাচাইকৃত প্রতিবেদক" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500 mt-0.5">
                  {article.authorRole && <span>{article.authorRole}</span>}
                  {article.reporterLocation && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#006a4e]" />
                        {article.reporterLocation}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600 font-medium tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-stone-400" />
                {article.date} {article.time && `· ${article.time}`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-stone-400" />
                {toBengaliNumber(article.views || 0)} বার পঠিত
              </span>
            </div>
          </div>

          {/* Unobstructed Featured Image + Optional Editorial Caption */}
          {cleanImage ? (
            <figure className="space-y-2">
              <div className="rounded-2xl overflow-hidden border border-stone-200 bg-stone-100">
                <img loading="lazy" decoding="async"
                  src={cleanImage}
                  alt={article.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[520px] object-cover block"
                />
              </div>
              {article.imageCaption && (
                <figcaption className="text-xs text-stone-500 italic text-center px-2">
                  {article.imageCaption}
                </figcaption>
              )}
            </figure>
          ) : null}

          {/* Auto WordPress Table of Contents (When 2+ headings exist) */}
          {tocHeadings.length >= 2 && (
            <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setShowToc((prev) => !prev)}
                className="w-full min-h-0 flex items-center justify-between text-xs sm:text-sm font-bold text-stone-900 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <ListTree className="w-4 h-4 text-[#006a4e]" />
                  <span>এই প্রতিবেদনের সূচিপত্র ({toBengaliNumber(tocHeadings.length)}টি অংশ)</span>
                </span>
                <span className="text-xs text-[#006a4e] font-semibold">
                  {showToc ? 'লুকান' : 'দেখুন'}
                </span>
              </button>
              {showToc && (
                <ol className="mt-3 pt-3 border-t border-stone-100 space-y-1.5 text-xs sm:text-sm">
                  {tocHeadings.map((h, i) => (
                    <li
                      key={h.id}
                      className={h.level === 3 ? 'pl-4' : ''}
                    >
                      <button
                        type="button"
                        onClick={() => scrollToHeading(i)}
                        className="min-h-0 min-w-0 text-left text-stone-700 hover:text-[#006a4e] hover:underline font-medium cursor-pointer flex items-baseline gap-2"
                      >
                        <span className="text-[11px] font-bold text-[#006a4e] tabular-nums">
                          {toBengaliNumber(i + 1)}.
                        </span>
                        <span>{h.text}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Main WordPress Article Body */}
          <div
            ref={articleBodyRef}
            className="bg-white border border-stone-200/80 rounded-2xl sm:rounded-3xl p-5 sm:p-9 shadow-2xs"
          >
            <RichTextRenderer
              content={article.content}
              className={`wp-news-prose ${proseScaleClass} leading-[1.9] text-stone-800`}
            />
          </div>

          {/* Clickable WordPress Tags Bar */}
          {article.tags && article.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="text-xs font-bold text-stone-500 flex items-center gap-1 mr-1">
                <Tag className="w-3.5 h-3.5 text-[#006a4e]" />
                ট্যাগসমূহ:
              </span>
              {article.tags.map((tag, i) => (
                <button
                  key={`${tag}-${i}`}
                  type="button"
                  onClick={() => {
                    onFilterTag(tag);
                    onClose();
                  }}
                  className="min-h-[36px] min-w-0 px-3 py-1 bg-white hover:bg-emerald-50 border border-stone-200 hover:border-[#006a4e]/40 text-stone-700 hover:text-[#006a4e] rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {/* Engagement & Social Share Bar */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleLike(article)}
                className={`min-h-[44px] flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer active:scale-95 border ${
                  isLikedLocally
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLikedLocally ? 'fill-white' : 'text-rose-500'}`} />
                <span>
                  {isLikedLocally ? 'ভালো লেগেছে' : 'ভালো লেগেছে?'} ({toBengaliNumber(currentLikesCount)})
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-stone-500 mr-1 hidden sm:inline">
                শেয়ার করুন:
              </span>
              <button
                type="button"
                onClick={() => {
                  const url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
                    window.location.origin + '/news/' + article.id
                  )}`;
                  window.open(url, '_blank', 'noopener,noreferrer');
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                title="ফেসবুকে শেয়ার"
              >
                <Facebook className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = `${article.title}\n${window.location.origin}/news/${article.id}`;
                  window.open(
                    `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`,
                    '_blank',
                    'noopener,noreferrer'
                  );
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
                title="হোয়াটসঅ্যাপে শেয়ার"
              >
                <MessageCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNativeShare(article)}
                className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl bg-stone-100 text-stone-700 hover:bg-stone-200 text-xs font-bold transition-colors cursor-pointer"
                title="লিঙ্ক কপি / শেয়ার"
              >
                <LinkIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">লিঙ্ক</span>
              </button>
            </div>
          </div>

          {/* WordPress Author Bio Card */}
          <div className="bg-white border border-stone-200 rounded-2xl p-5 flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#006a4e] text-white flex items-center justify-center font-bold text-lg shrink-0">
              {article.authorName?.[0] || 'পু'}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h4 className="font-bold text-stone-900 text-sm sm:text-base">
                    {article.authorName || 'আমাদের পুঠিয়া প্রতিনিধি'}
                  </h4>
                  <UserCheck className="w-4 h-4 text-[#006a4e]" />
                </div>
                <span className="text-xs font-semibold text-stone-500 tabular-nums">
                  মোট {toBengaliNumber(authorPostCount)}টি প্রতিবেদন
                </span>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                {article.authorRole || 'সংবাদ প্রতিনিধি'} · {article.reporterLocation || 'পুঠিয়া, রাজশাহী'}। পুঠিয়া উপজেলার স্থানীয় সংবাদ, উন্নয়ন ও ঐতিহ্য বিষয়ক নির্ভরযোগ্য প্রতিবেদন প্রকাশে নিয়োজিত।
              </p>
            </div>
          </div>

          {/* WordPress Prev / Next Post Navigation */}
          {(prevArticle || nextArticle) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {prevArticle ? (
                <button
                  type="button"
                  onClick={() => onSelectArticle(prevArticle)}
                  className="text-left p-4 bg-white border border-stone-200 hover:border-[#006a4e]/50 rounded-2xl transition-colors cursor-pointer group"
                >
                  <span className="text-[11px] font-bold text-stone-400 flex items-center gap-1">
                    <ArrowLeft className="w-3 h-3" />
                    পূর্ববর্তী সংবাদ
                  </span>
                  <p className="font-editorial-serif font-bold text-sm text-stone-900 group-hover:text-[#006a4e] line-clamp-2 mt-1">
                    {prevArticle.title}
                  </p>
                </button>
              ) : (
                <div className="hidden sm:block" />
              )}

              {nextArticle && (
                <button
                  type="button"
                  onClick={() => onSelectArticle(nextArticle)}
                  className="text-right p-4 bg-white border border-stone-200 hover:border-[#006a4e]/50 rounded-2xl transition-colors cursor-pointer group"
                >
                  <span className="text-[11px] font-bold text-stone-400 inline-flex items-center gap-1">
                    পরবর্তী সংবাদ
                    <ArrowRight className="w-3 h-3" />
                  </span>
                  <p className="font-editorial-serif font-bold text-sm text-stone-900 group-hover:text-[#006a4e] line-clamp-2 mt-1">
                    {nextArticle.title}
                  </p>
                </button>
              )}
            </div>
          )}

          {/* Related News Grid (আরও পড়ুন) */}
          {relatedArticles.length > 0 && (
            <section className="pt-4 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                <h3 className="font-editorial-serif text-lg font-bold text-stone-900">
                  আরও পড়ুন
                </h3>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-0 min-w-0 text-xs font-bold text-[#006a4e] hover:underline cursor-pointer"
                >
                  সব সংবাদ দেখুন →
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {relatedArticles.map((rel) => {
                  const relImg = normalizeNewsImage(rel.image);
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectArticle(rel)}
                      className="text-left bg-white border border-stone-200 hover:border-[#006a4e]/50 rounded-2xl overflow-hidden transition-all cursor-pointer group flex flex-col"
                    >
                      <div className="aspect-video w-full bg-stone-100 overflow-hidden">
                        {relImg ? (
                          <img loading="lazy" decoding="async"
                            src={relImg}
                            alt={rel.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-stone-300">
                            <Newspaper className="w-7 h-7" />
                          </div>
                        )}
                      </div>
                      <div className="p-3.5 space-y-1.5 flex-1">
                        <span className="text-[11px] font-bold text-[#006a4e]">
                          {rel.category}
                        </span>
                        <h4 className="font-editorial-serif font-bold text-sm text-stone-900 group-hover:text-[#006a4e] line-clamp-2 leading-snug">
                          {rel.title}
                        </h4>
                        <div className="text-[11px] text-stone-400 pt-1 flex items-center gap-2 tabular-nums">
                          <span>{rel.date}</span>
                          <span>·</span>
                          <span>{toBengaliNumber(rel.views || 0)} ভিউ</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Real-Time WordPress Reader Discussion / Comments */}
          <section className="pt-4 border-t border-stone-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-editorial-serif font-bold text-lg text-stone-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#006a4e]" />
                <span>পাঠকের মতামত ({toBengaliNumber(liveComments.length)})</span>
              </h3>
              <span className="text-xs text-stone-400 font-medium">লাইভ সিঙ্ক</span>
            </div>

            <form onSubmit={onAddComment} className="flex gap-2">
              <input
                type="text"
                placeholder="এই সংবাদ সম্পর্কে আপনার গঠনমূলক মতামত লিখুন..."
                value={commentInput}
                onChange={(e) => onCommentInputChange(e.target.value)}
                className="flex-1 min-h-[46px] px-4 py-2.5 bg-white border border-stone-200 focus:border-[#006a4e] rounded-xl text-xs sm:text-sm font-medium text-stone-800 placeholder-stone-400"
              />
              <button
                type="submit"
                disabled={isSubmittingComment || !commentInput.trim()}
                className="min-h-[46px] px-4 sm:px-5 bg-[#006a4e] hover:bg-[#00543e] disabled:opacity-50 text-white rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>মতামত দিন</span>
              </button>
            </form>

            <div className="space-y-3">
              {liveComments.length === 0 ? (
                <p className="text-xs sm:text-sm text-stone-500 text-center py-6 bg-white rounded-2xl border border-stone-200">
                  এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্যটি আপনিই করুন!
                </p>
              ) : (
                liveComments.map((cmt) => (
                  <div
                    key={cmt.id}
                    className="bg-white rounded-2xl p-4 border border-stone-200/80 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-emerald-100 text-[#006a4e] font-bold text-xs flex items-center justify-center shrink-0">
                          {cmt.userName?.[0] || 'পা'}
                        </div>
                        <div>
                          <h6 className="text-xs sm:text-sm font-bold text-stone-900">
                            {cmt.userName}
                          </h6>
                          <span className="text-[11px] text-stone-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {cmt.createdAt?.seconds
                              ? new Date(cmt.createdAt.seconds * 1000).toLocaleTimeString('bn-BD', {
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                              : 'এই মাত্র'}
                          </span>
                        </div>
                      </div>

                      {(isStaff || (currentUserId && currentUserId === cmt.userId)) && (
                        <button
                          type="button"
                          onClick={() => onDeleteComment(cmt.id)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-stone-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                          title="মন্তব্য মুছুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-stone-700 font-normal pl-10 leading-relaxed">
                      {cmt.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </article>
      </div>
    </motion.div>
  );
};

export default WpArticleReader;
