import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Calendar,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  MapPin,
  Newspaper,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Star,
  Tag,
  Trash2,
  User,
  X,
  Zap
} from 'lucide-react';
import { WordPressRichEditor } from '../editor/WordPressRichEditor';
import { RichTextRenderer } from '../editor/RichTextRenderer';
import { estimateBengaliReadingTime, normalizeNewsImage } from '../../services/newsService';

const QUICK_TAG_SUGGESTIONS = [
  'পুঠিয়া',
  'রাজবাড়ী',
  'উন্নয়ন',
  'বানেশ্বর',
  'ভ্রমণ গাইড',
  'শিক্ষা',
  'খেলা',
  'কৃষি',
  'ঐতিহ্য'
];

export interface WpPostEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  editingId: string | null;
  isStaff: boolean;
  submitting: boolean;
  userId: string;
  // Fields
  title: string;
  setTitle: (v: string) => void;
  subtitle: string;
  setSubtitle: (v: string) => void;
  category: string;
  setCategory: (v: string) => void;
  content: string;
  setContent: (v: string) => void;
  image: string;
  setImage: (v: string) => void;
  imageCaption: string;
  setImageCaption: (v: string) => void;
  authorName: string;
  setAuthorName: (v: string) => void;
  authorRole: string;
  setAuthorRole: (v: string) => void;
  reporterLocation: string;
  setReporterLocation: (v: string) => void;
  tags: string[];
  setTags: (v: string[]) => void;
  featured: boolean;
  setFeatured: (v: boolean) => void;
  isBreaking: boolean;
  setIsBreaking: (v: boolean) => void;
  status: 'published' | 'draft' | 'pending';
  setStatus: (v: 'published' | 'draft' | 'pending') => void;
  date: string;
  setDate: (v: string) => void;
  time: string;
  setTime: (v: string) => void;
  imageUploading: boolean;
  onImageFileUpload: (e: React.ChangeEvent<HTMLInputElement>, setter: (url: string) => void) => void;
}

export const WpPostEditorModal: React.FC<WpPostEditorModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  editingId,
  isStaff,
  submitting,
  userId,
  title,
  setTitle,
  subtitle,
  setSubtitle,
  category,
  setCategory,
  content,
  setContent,
  image,
  setImage,
  imageCaption,
  setImageCaption,
  authorName,
  setAuthorName,
  authorRole,
  setAuthorRole,
  reporterLocation,
  setReporterLocation,
  tags,
  setTags,
  featured,
  setFeatured,
  isBreaking,
  setIsBreaking,
  status,
  setStatus,
  date,
  setDate,
  time,
  setTime,
  imageUploading,
  onImageFileUpload
}) => {
  const [editorMode, setEditorMode] = useState<'write' | 'preview'>('write');
  const [tagDraft, setTagDraft] = useState('');

  if (!isOpen) return null;

  const cleanImgPreview = normalizeNewsImage(image);
  const readTime = estimateBengaliReadingTime(content).label;

  const addTag = (raw: string) => {
    const cleaned = raw
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);
    if (!cleaned.length) return;
    const next = Array.from(new Set([...tags, ...cleaned]));
    setTags(next);
    setTagDraft('');
  };

  const removeTag = (target: string) => {
    setTags(tags.filter((t) => t !== target));
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="fixed inset-0 z-[100] bg-[#F8F9FA] w-full h-[100dvh] flex flex-col overflow-hidden"
      id="admin-news-modal-fullscreen"
    >
      {/* WordPress Top Studio Header */}
      <header className="sticky top-0 bg-white border-b border-stone-200 px-3.5 sm:px-6 py-2.5 flex items-center justify-between gap-2 z-20 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 transition-colors cursor-pointer flex items-center gap-1.5"
            title="ফিরে যান"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-xs font-bold hidden sm:inline">তালিকায় ফিরুন</span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-[#006a4e] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-stone-900 truncate">
                {editingId
                  ? 'পোস্ট সম্পাদনা (WordPress Studio)'
                  : isStaff
                    ? 'নতুন সংবাদ পোস্ট'
                    : 'নাগরিক প্রতিবেদন লিখুন'}
              </h3>
            </div>
            <p className="text-[11px] text-stone-500 hidden sm:block truncate">
              {isStaff
                ? 'ক্লাসিক/ব্লক এডিটর · পড়ার আনুমানিক সময়: ' + readTime
                : 'জমা দেওয়ার পর অ্যাডমিন যাচাই করে প্রকাশ করবেন'}
            </p>
          </div>
        </div>

        {/* Mode Switcher + Submit */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200">
            <button
              type="button"
              onClick={() => setEditorMode('write')}
              className={`min-h-[34px] min-w-0 px-3 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                editorMode === 'write'
                  ? 'bg-white text-[#006a4e] shadow-2xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>লিখুন</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('preview')}
              className={`min-h-[34px] min-w-0 px-3 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                editorMode === 'preview'
                  ? 'bg-white text-[#006a4e] shadow-2xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>প্রিভিউ</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Scrollable Workspace */}
      <form
        onSubmit={onSubmit}
        className="flex-1 overflow-y-auto w-full overscroll-contain"
      >
        {editorMode === 'preview' ? (
          <div className="max-w-3xl mx-auto px-4 sm:px-8 py-8 space-y-6 pb-28">
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs font-bold text-amber-900 flex items-center justify-between">
              <span>লাইভ ওয়ার্ডপ্রেস পোস্ট প্রিভিউ — প্রকাশের আগে যেমন দেখাবে</span>
              <button
                type="button"
                onClick={() => setEditorMode('write')}
                className="min-h-0 min-w-0 text-[#006a4e] underline cursor-pointer"
              >
                সম্পাদনায় ফিরুন
              </button>
            </div>

            <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-10 space-y-5 shadow-xs">
              <div className="text-xs font-bold text-[#006a4e]">
                {category} · {date || 'আজ'} · {readTime}
              </div>
              <h1 className="font-editorial-serif text-2xl sm:text-4xl font-bold text-stone-950 leading-tight">
                {title || 'এখানে আপনার সংবাদের শিরোনাম দেখাবে'}
              </h1>
              {subtitle && <p className="text-base text-stone-600">{subtitle}</p>}
              {cleanImgPreview && (
                <figure className="space-y-2">
                  <img loading="lazy" decoding="async"
                    src={cleanImgPreview}
                    alt={title || 'প্রিভিউ ছবি'}
                    className="w-full max-h-[420px] object-cover rounded-2xl border border-stone-200"
                  />
                  {imageCaption && (
                    <figcaption className="text-xs text-stone-500 italic text-center">
                      {imageCaption}
                    </figcaption>
                  )}
                </figure>
              )}
              <RichTextRenderer
                content={content || '<p>সংবাদের মূল বিবরণ...</p>'}
                className="wp-news-prose text-base sm:text-lg leading-relaxed"
              />
            </div>
          </div>
        ) : (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-28 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT: Main WordPress Writing Canvas (8 cols) */}
            <div className="lg:col-span-8 space-y-5 bg-white border border-stone-200 rounded-2xl sm:rounded-3xl p-4 sm:p-7 shadow-2xs">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-600 uppercase tracking-wider">
                  সংবাদের শিরোনাম *
                </label>
                <input
                  type="text"
                  required
                  placeholder="আকর্ষণীয় ও তথ্যসমৃদ্ধ শিরোনাম লিখুন..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-4 py-3 bg-stone-50/70 border border-stone-200 focus:border-[#006a4e] rounded-xl font-editorial-serif text-lg sm:text-2xl font-bold text-stone-900 placeholder:text-stone-400"
                />
                <p className="text-[11px] text-stone-400 font-mono truncate">
                  লিঙ্ক: https://ourputhia.com/news/{editingId || 'new-post'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-600 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#006a4e]" />
                  <span>উপ-শিরোনাম / সারসংক্ষেপ (Excerpt — ঐচ্ছিক)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="তালিকায় ও শিরোনামের নিচে সংক্ষিপ্ত সারসংক্ষেপ..."
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-stone-50/70 border border-stone-200 focus:border-[#006a4e] rounded-xl text-xs sm:text-sm font-medium text-stone-800 resize-none"
                />
              </div>

              <WordPressRichEditor
                value={content}
                onChange={setContent}
                label="মূল প্রতিবেদন (ভিজ্যুয়াল ও HTML ব্লক এডিটর)"
                required
                userId={userId}
                placeholder="সংবাদের বিস্তারিত বিবরণ, উপ-শিরোনাম (H2/H3), ছবি, উদ্ধৃতি বা টেবিল যুক্ত করুন..."
                minHeight="320px"
              />
            </div>

            {/* RIGHT: WordPress Post Inspector Sidebar (4 cols) */}
            <aside className="lg:col-span-4 space-y-4">
              {/* 1. Publish Settings Card */}
              <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between pb-2.5 border-b border-stone-100">
                  <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Settings2 className="w-4 h-4 text-[#006a4e]" />
                    <span>প্রকাশনা সেটিংস</span>
                  </h4>
                  <span className="text-[11px] font-bold text-[#006a4e] bg-emerald-50 px-2 py-0.5 rounded-md">
                    {isStaff ? (status === 'draft' ? 'খসড়া (Draft)' : 'প্রকাশের জন্য প্রস্তুত') : 'পর্যালোচনা'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-700">সংবাদের বিভাগ *</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs sm:text-sm font-bold text-stone-800"
                    >
                      <option value="উন্নয়ন">উন্নয়ন</option>
                      <option value="রাজনীতি">রাজনীতি</option>
                      <option value="শিক্ষা">শিক্ষা</option>
                      <option value="খেলা">খেলা</option>
                      <option value="অপরাধ">অপরাধ</option>
                      <option value="সামাজিক">সামাজিক</option>
                      <option value="সংস্কৃতি">সংস্কৃতি</option>
                      <option value="ভ্রমণ গাইড">ভ্রমণ গাইড</option>
                      <option value="অন্যান্য">অন্যান্য</option>
                    </select>
                  </div>

                  {isStaff && (
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-stone-700">পোস্ট স্ট্যাটাস</label>
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as 'published' | 'draft' | 'pending')}
                        className="w-full min-h-[44px] px-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs sm:text-sm font-bold text-stone-800"
                      >
                        <option value="published">সরাসরি প্রকাশিত (Published)</option>
                        <option value="draft">খসড়া (Draft)</option>
                        <option value="pending">অপেক্ষমাণ (Pending)</option>
                      </select>
                    </div>
                  )}

                  {isStaff && (
                    <div className="space-y-2 pt-1">
                      <label className="flex items-center gap-2.5 p-2.5 bg-stone-50 hover:bg-stone-100 rounded-xl border border-stone-200/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={featured}
                          onChange={(e) => setFeatured(e.target.checked)}
                          className="w-4 h-4 text-[#006a4e] rounded cursor-pointer"
                        />
                        <Star className="w-4 h-4 text-amber-500 shrink-0" />
                        <span className="text-xs font-bold text-stone-800">
                          প্রধান সংবাদ (Lead Spotlight)
                        </span>
                      </label>

                      <label className="flex items-center gap-2.5 p-2.5 bg-stone-50 hover:bg-stone-100 rounded-xl border border-stone-200/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isBreaking}
                          onChange={(e) => setIsBreaking(e.target.checked)}
                          className="w-4 h-4 text-rose-600 rounded cursor-pointer"
                        />
                        <Zap className="w-4 h-4 text-rose-600 shrink-0" />
                        <span className="text-xs font-bold text-stone-800">
                          ব্রেকিং নিউজ টিকারে দেখান
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[46px] flex-1 py-2.5 border border-stone-200 text-stone-700 rounded-xl font-bold text-xs sm:text-sm hover:bg-stone-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[46px] flex-[2] py-2.5 bg-[#006a4e] hover:bg-[#00543e] disabled:opacity-50 text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {submitting
                        ? 'সংরক্ষণ হচ্ছে...'
                        : editingId
                          ? 'আপডেট করুন'
                          : isStaff
                            ? 'প্রকাশ করুন'
                            : 'জমা দিন'}
                    </span>
                  </button>
                </div>
              </div>

              {/* 2. Featured Image Card */}
              <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-[#006a4e]" />
                    <span>ফিচার্ড ছবি</span>
                  </h4>
                  {cleanImgPreview && (
                    <button
                      type="button"
                      onClick={() => setImage('')}
                      className="min-h-0 min-w-0 text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      মুছুন
                    </button>
                  )}
                </div>

                {cleanImgPreview ? (
                  <div className="space-y-2.5">
                    <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
                      <img loading="lazy" decoding="async"
                        src={cleanImgPreview}
                        alt="ফিচার্ড ছবি প্রিভিউ"
                        className="w-full aspect-video object-cover block"
                      />
                    </div>
                    <label className="min-h-[40px] w-full px-3 py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-xl text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5">
                      <Edit3 className="w-3.5 h-3.5 text-[#006a4e]" />
                      <span>অন্য ছবি নির্বাচন করুন</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => onImageFileUpload(e, setImage)}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="border-2 border-dashed border-stone-300 hover:border-[#006a4e] bg-stone-50/70 rounded-xl p-4 text-center transition-colors">
                    <input
                      type="file"
                      id="wp-featured-image-input"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => onImageFileUpload(e, setImage)}
                      disabled={imageUploading}
                    />
                    <label
                      htmlFor="wp-featured-image-input"
                      className="cursor-pointer flex flex-col items-center gap-2"
                    >
                      <div className="w-10 h-10 rounded-full bg-emerald-50 text-[#006a4e] flex items-center justify-center">
                        {imageUploading ? (
                          <RefreshCw className="w-5 h-5 animate-spin" />
                        ) : (
                          <ImageIcon className="w-5 h-5" />
                        )}
                      </div>
                      <span className="text-xs font-bold text-stone-700">
                        {imageUploading ? 'আপলোড হচ্ছে...' : 'ছবি আপলোড করুন (JPG, PNG, WEBP)'}
                      </span>
                    </label>
                  </div>
                )}

                <input
                  type="url"
                  placeholder="অথবা ছবির সরাসরি লিঙ্ক (URL) দিন..."
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium text-stone-700"
                />

                <input
                  type="text"
                  placeholder="ছবির ক্যাপশন (ঐচ্ছিক)"
                  value={imageCaption}
                  onChange={(e) => setImageCaption(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium text-stone-700"
                />
              </div>

              {/* 3. Tags Manager Card */}
              <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
                <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-[#006a4e]" />
                  <span>ট্যাগসমূহ</span>
                </h4>

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="নতুন ট্যাগ লিখে এন্টার বা + চাপুন"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag(tagDraft);
                      }
                    }}
                    className="flex-1 min-h-[40px] px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => addTag(tagDraft)}
                    className="min-h-[40px] min-w-[40px] px-3 bg-emerald-50 text-[#006a4e] hover:bg-emerald-100 rounded-xl text-xs font-bold cursor-pointer flex items-center justify-center"
                    title="ট্যাগ যোগ করুন"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-[#006a4e] border border-emerald-200 rounded-lg text-xs font-bold"
                      >
                        #{t}
                        <button
                          type="button"
                          onClick={() => removeTag(t)}
                          className="min-h-0 min-w-0 text-emerald-700 hover:text-rose-600 cursor-pointer"
                          aria-label={`${t} ট্যাগ মুছুন`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="pt-1 border-t border-stone-100">
                  <p className="text-[11px] text-stone-400 mb-1.5">দ্রুত ট্যাগ যোগ করুন:</p>
                  <div className="flex flex-wrap gap-1">
                    {QUICK_TAG_SUGGESTIONS.filter((s) => !tags.includes(s)).map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => addTag(sug)}
                        className="min-h-0 min-w-0 px-2 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-md text-[11px] font-semibold cursor-pointer"
                      >
                        + {sug}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. Byline & Metadata Card */}
              <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
                <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[#006a4e]" />
                  <span>প্রতিবেদক ও এলাকা</span>
                </h4>
                <input
                  type="text"
                  placeholder="প্রতিবেদকের নাম"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-800"
                />
                <input
                  type="text"
                  placeholder="পদবি (যেমন: স্টাফ রিপোর্টার)"
                  value={authorRole}
                  onChange={(e) => setAuthorRole(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium text-stone-700"
                />
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-[#006a4e] absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="স্থান / ইউনিয়ন (যেমন: পুঠিয়া সদর)"
                    value={reporterLocation}
                    onChange={(e) => setReporterLocation(e.target.value)}
                    className="w-full min-h-[40px] pl-8 pr-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-800"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <Calendar className="w-3 h-3 text-stone-400 absolute left-2.5 top-3" />
                    <input
                      type="text"
                      placeholder="তারিখ"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full min-h-[38px] pl-7 pr-2 py-1.5 bg-stone-50 border border-stone-200 rounded-xl text-[11px] font-medium"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="সময়"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-xl text-[11px] font-medium"
                  />
                </div>
              </div>
            </aside>
          </div>
        )}
      </form>
    </motion.div>
  );
};

export default WpPostEditorModal;
