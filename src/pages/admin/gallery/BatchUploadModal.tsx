import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UploadTask } from 'firebase/storage';
import {
  AlertCircle,
  CheckCircle2,
  CopyCheck,
  FolderPlus,
  ImagePlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { GALLERY_CATEGORIES, UNIONS } from '../../modules/PhotoGallery/constants';
import { Photo, PhotoAlbum } from '../../modules/PhotoGallery/types';
import {
  BatchActorInfo,
  BatchAlbumDestination,
  BatchPhotoMetadata,
  BatchUploadItem,
  buildPhotoObjectsFromBatch,
  createBatchItemsFromFiles,
  formatFileSize,
  RejectedBatchFile,
  revokeBatchItemPreview,
  revokeBatchPreviews,
  saveBatchPhotosToAlbum,
  uploadSingleGalleryImage,
} from '../../../services/galleryService';

interface BatchUploadModalProps {
  isOpen: boolean;
  mode: 'standalone' | 'album-form';
  albums: PhotoAlbum[];
  defaultAlbumCategory?: string;
  defaultAlbumUnion?: string;
  defaultAlbumPhotographer?: string;
  actor: BatchActorInfo;
  onClose: () => void;
  onStandaloneSuccess?: (result: { albumId: string; albumTitle: string; addedCount: number }) => void;
  onAlbumPhotosReady?: (photos: Photo[], suggestedCoverImage?: string) => void;
}

const CONCURRENCY_LIMIT = 3;

const DEFAULT_META: BatchPhotoMetadata = {
  title: '',
  caption: '',
  category: 'sights',
  union: 'পুঠিয়া পৌরসভা',
  location: '',
  photographer: '',
  tagsText: '',
  status: 'approved',
  isFeatured: false,
};

const BatchUploadModal: React.FC<BatchUploadModalProps> = ({
  isOpen,
  mode,
  albums,
  defaultAlbumCategory,
  defaultAlbumUnion,
  defaultAlbumPhotographer,
  actor,
  onClose,
  onStandaloneSuccess,
  onAlbumPhotosReady,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<BatchUploadItem[]>([]);
  const activeTasksRef = useRef<Map<string, UploadTask>>(new Map());
  const itemAbortControllersRef = useRef<Map<string, AbortController>>(new Map());

  const [items, setItems] = useState<BatchUploadItem[]>([]);
  const [rejectedFiles, setRejectedFiles] = useState<RejectedBatchFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [compressEnabled, setCompressEnabled] = useState(true);
  const [isUploadingBatch, setIsUploadingBatch] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Global defaults ("Apply to All")
  const [bulkDefaults, setBulkDefaults] = useState<BatchPhotoMetadata>({
    ...DEFAULT_META,
    category: defaultAlbumCategory || 'sights',
    union: defaultAlbumUnion || 'পুঠিয়া পৌরসভা',
    photographer: defaultAlbumPhotographer || '',
  });

  // Standalone destination controls
  const [targetType, setTargetType] = useState<'existing' | 'new'>(
    albums.length > 0 ? 'existing' : 'new'
  );
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(albums[0]?.id || '');
  const [alsoPublishHomepage, setAlsoPublishHomepage] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [newAlbumDescription, setNewAlbumDescription] = useState('');
  const [newAlbumCategory, setNewAlbumCategory] = useState(defaultAlbumCategory || 'sights');
  const [newAlbumUnion, setNewAlbumUnion] = useState(defaultAlbumUnion || 'পুঠিয়া পৌরসভা');
  const [newAlbumYear, setNewAlbumYear] = useState(String(new Date().getFullYear()));
  const [newAlbumPhotographer, setNewAlbumPhotographer] = useState(defaultAlbumPhotographer || '');
  const [newAlbumStatus, setNewAlbumStatus] = useState<'pending' | 'approved' | 'rejected'>('approved');

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (isOpen) {
      setBulkDefaults((prev) => ({
        ...prev,
        category: defaultAlbumCategory || prev.category || 'sights',
        union: defaultAlbumUnion || prev.union || 'পুঠিয়া পৌরসভা',
        photographer: defaultAlbumPhotographer || prev.photographer || '',
      }));
      if (albums.length > 0 && !selectedAlbumId) {
        setSelectedAlbumId(albums[0].id || '');
      }
      if (albums.length === 0) {
        setTargetType('new');
      }
    }
  }, [isOpen, albums, defaultAlbumCategory, defaultAlbumUnion, defaultAlbumPhotographer, selectedAlbumId]);

  // Clean up object URLs & active tasks on unmount
  useEffect(() => {
    return () => {
      activeTasksRef.current.forEach((task) => {
        try {
          task.cancel();
        } catch {
          // ignore
        }
      });
      itemAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
      revokeBatchPreviews(itemsRef.current);
    };
  }, []);

  const stats = useMemo(() => {
    const total = items.length;
    const completed = items.filter((i) => i.status === 'completed').length;
    const uploading = items.filter((i) => i.status === 'uploading' || i.status === 'compressing').length;
    const errored = items.filter((i) => i.status === 'error').length;
    const pendingOrRetryable = items.filter(
      (i) => i.status === 'queued' || i.status === 'error' || i.status === 'cancelled'
    ).length;

    const overallProgress =
      total === 0
        ? 0
        : Math.round(items.reduce((sum, item) => sum + item.progress, 0) / total);

    return { total, completed, uploading, errored, pendingOrRetryable, overallProgress };
  }, [items]);

  if (!isOpen) return null;

  const handleCloseSafely = () => {
    if (isSaving) return;
    activeTasksRef.current.forEach((task) => {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    });
    activeTasksRef.current.clear();
    itemAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
    itemAbortControllersRef.current.clear();
    revokeBatchPreviews(itemsRef.current);
    setItems([]);
    setRejectedFiles([]);
    setIsUploadingBatch(false);
    onClose();
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const filesArray = Array.from(fileList);
    if (filesArray.length === 0) return;

    const { validItems, rejectedFiles: rejected } = await createBatchItemsFromFiles(
      filesArray,
      bulkDefaults,
      itemsRef.current.length
    );

    if (rejected.length > 0) {
      setRejectedFiles((prev) => [...rejected, ...prev].slice(0, 8));
      toast.error(`${rejected.length}টি ফাইল গ্রহণ করা যায়নি। বিস্তারিত নিচে দেখুন।`);
    }

    if (validItems.length > 0) {
      setItems((prev) => [...prev, ...validItems]);
      toast.success(`${validItems.length}টি ছবি আপলোড তালিকায় যুক্ত হয়েছে।`);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFilesSelected(e.dataTransfer.files);
    }
  };

  const updateItemMeta = <K extends keyof BatchPhotoMetadata>(
    localId: string,
    field: K,
    value: BatchPhotoMetadata[K]
  ) => {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? {
              ...item,
              metadata: {
                ...item.metadata,
                [field]: value,
              },
            }
          : item
      )
    );
  };

  const handleApplyDefaultsToAll = () => {
    if (items.length === 0) return;
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        metadata: {
          ...item.metadata,
          category: bulkDefaults.category,
          union: bulkDefaults.union,
          location: bulkDefaults.location || item.metadata.location,
          photographer: bulkDefaults.photographer || item.metadata.photographer,
          tagsText: bulkDefaults.tagsText || item.metadata.tagsText,
          status: bulkDefaults.status,
        },
      }))
    );
    toast.success('সব ছবিতে সাধারণ মেটাডাটা প্রয়োগ করা হয়েছে।');
  };

  const handleRemoveOrCancelItem = (localId: string) => {
    const task = activeTasksRef.current.get(localId);
    if (task) {
      try {
        task.cancel();
      } catch {
        // ignore
      }
      activeTasksRef.current.delete(localId);
    }
    const ctrl = itemAbortControllersRef.current.get(localId);
    if (ctrl) {
      ctrl.abort();
      itemAbortControllersRef.current.delete(localId);
    }

    setItems((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target) revokeBatchItemPreview(target);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const uploadOneItem = async (targetItem: BatchUploadItem): Promise<boolean> => {
    const controller = new AbortController();
    itemAbortControllersRef.current.set(targetItem.localId, controller);

    const folderId =
      mode === 'standalone' && targetType === 'existing' && selectedAlbumId
        ? selectedAlbumId
        : 'batch_albums';

    try {
      const result = await uploadSingleGalleryImage(
        targetItem,
        {
          folderId,
          compressBeforeUpload: compressEnabled,
          maxDimension: 1920,
          quality: 0.85,
        },
        {
          signal: controller.signal,
          onTaskCreated: (task) => {
            activeTasksRef.current.set(targetItem.localId, task);
          },
          onStatusChange: (status) => {
            setItems((prev) =>
              prev.map((it) => (it.localId === targetItem.localId ? { ...it, status, error: undefined } : it))
            );
          },
          onProgress: (progress, bytesTransferred, totalBytes) => {
            setItems((prev) =>
              prev.map((it) =>
                it.localId === targetItem.localId
                  ? { ...it, progress, bytesTransferred, totalBytes }
                  : it
              )
            );
          },
        }
      );

      activeTasksRef.current.delete(targetItem.localId);
      itemAbortControllersRef.current.delete(targetItem.localId);

      setItems((prev) =>
        prev.map((it) =>
          it.localId === targetItem.localId
            ? {
                ...it,
                status: 'completed',
                progress: 100,
                uploadedUrl: result.url,
                storagePath: result.storagePath,
                uploadedSizeBytes: result.uploadedSizeBytes,
                usedFallback: result.usedFallback,
                error: undefined,
              }
            : it
        )
      );
      return true;
    } catch (err: any) {
      activeTasksRef.current.delete(targetItem.localId);
      itemAbortControllersRef.current.delete(targetItem.localId);
      const isCancelled = controller.signal.aborted || String(err?.message || '').includes('বাতিল');

      setItems((prev) =>
        prev.map((it) =>
          it.localId === targetItem.localId
            ? {
                ...it,
                status: isCancelled ? 'cancelled' : 'error',
                error: isCancelled ? 'আপলোড বাতিল করা হয়েছে' : err?.message || 'আপলোড ব্যর্থ হয়েছে',
              }
            : it
        )
      );
      return false;
    }
  };

  const handleStartBatchUpload = async () => {
    const queue = itemsRef.current.filter(
      (i) => i.status === 'queued' || i.status === 'error' || i.status === 'cancelled'
    );
    if (queue.length === 0) {
      toast.info('আপলোড করার জন্য কোনো অপেক্ষমাণ ছবি নেই।');
      return;
    }

    setIsUploadingBatch(true);
    let cursor = 0;
    let successCount = 0;

    const runWorker = async () => {
      while (cursor < queue.length) {
        const nextIndex = cursor++;
        const nextItem = queue[nextIndex];
        const liveItem = itemsRef.current.find((i) => i.localId === nextItem.localId);
        if (!liveItem || liveItem.status === 'completed') continue;
        const ok = await uploadOneItem(liveItem);
        if (ok) successCount++;
      }
    };

    const workers = Array.from(
      { length: Math.min(CONCURRENCY_LIMIT, queue.length) },
      () => runWorker()
    );
    await Promise.all(workers);
    setIsUploadingBatch(false);

    if (successCount > 0) {
      toast.success(`${successCount}টি ছবি সফলভাবে আপলোড হয়েছে।`);
    }
  };

  const handleRetrySingleItem = async (item: BatchUploadItem) => {
    await uploadOneItem(item);
  };

  const handleCancelAllActive = () => {
    itemAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
    activeTasksRef.current.forEach((task) => {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    });
    setIsUploadingBatch(false);
    toast.info('চলমান আপলোড বাতিল করা হয়েছে।');
  };

  const handleSaveCompletedToDestination = async () => {
    const readyCount = items.filter((i) => i.status === 'completed' && i.uploadedUrl).length;
    if (readyCount === 0) {
      toast.error('প্রথমে অন্তত একটি ছবি আপলোড সম্পন্ন করুন।');
      return;
    }

    if (mode === 'album-form') {
      const photos = buildPhotoObjectsFromBatch(items, actor);
      const featured = photos.find((p) => p.isFeatured);
      onAlbumPhotosReady?.(photos, featured?.url || photos[0]?.url);
      toast.success(`${photos.length}টি ছবি অ্যালবাম ফর্মে যুক্ত হয়েছে।`);
      handleCloseSafely();
      return;
    }

    if (targetType === 'existing' && !selectedAlbumId) {
      toast.error('দয়া করে একটি অ্যালবাম নির্বাচন করুন।');
      return;
    }
    if (targetType === 'new' && !newAlbumTitle.trim()) {
      toast.error('নতুন অ্যালবামের নাম লিখুন।');
      return;
    }

    setIsSaving(true);
    try {
      const destination: BatchAlbumDestination =
        targetType === 'existing'
          ? {
              targetType: 'existing',
              existingAlbumId: selectedAlbumId,
              alsoPublishToHomepageGallery: alsoPublishHomepage,
            }
          : {
              targetType: 'new',
              newAlbum: {
                title: newAlbumTitle,
                description: newAlbumDescription,
                category: newAlbumCategory,
                union: newAlbumUnion,
                year: newAlbumYear,
                photographer: newAlbumPhotographer || bulkDefaults.photographer,
                status: newAlbumStatus,
              },
              alsoPublishToHomepageGallery: alsoPublishHomepage,
            };

      const result = await saveBatchPhotosToAlbum(items, destination, albums, actor);
      toast.success(`"${result.albumTitle}" অ্যালবামে ${result.addedCount}টি ছবি সংরক্ষিত হয়েছে!`);
      onStandaloneSuccess?.(result);
      handleCloseSafely();
    } catch (err: any) {
      toast.error(err?.message || 'অ্যালবামে সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setIsSaving(false);
    }
  };

  const renderStatusIndicator = (item: BatchUploadItem) => {
    switch (item.status) {
      case 'queued':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
            <Sparkles size={13} className="text-slate-400" />
            অপেক্ষমাণ
          </span>
        );
      case 'compressing':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
            <Loader2 size={13} className="animate-spin text-amber-600" />
            অপ্টিমাইজ হচ্ছে...
          </span>
        );
      case 'uploading':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 tabular-nums">
            <Loader2 size={13} className="animate-spin text-blue-600" />
            আপলোড হচ্ছে {item.progress}%
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 tabular-nums">
            <CheckCircle2 size={14} className="text-emerald-600" />
            সম্পন্ন (100%)
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
            <XCircle size={14} className="text-slate-500" />
            বাতিল হয়েছে
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
            <AlertCircle size={14} className="text-rose-600" />
            ব্যর্থ হয়েছে
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-upload-modal-title"
    >
      <div className="bg-white rounded-[24px] w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
              <UploadCloud size={20} />
            </div>
            <div className="min-w-0">
              <h2
                id="batch-upload-modal-title"
                className="text-lg sm:text-xl font-black text-slate-900 truncate"
              >
                ব্যাচ ইমেজ আপলোড ও মেটাডাটা এডিটর
              </h2>
              <p className="text-xs sm:text-sm font-medium text-slate-500 truncate">
                {mode === 'standalone'
                  ? 'একাধিক ছবি আপলোড করে সরাসরি অ্যালবামে প্রকাশ করুন'
                  : 'ফাইল আপলোড করে প্রতিটি ছবির মেটাডাটা সহ অ্যালবাম ফর্মে যুক্ত করুন'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseSafely}
            disabled={isSaving}
            aria-label="মোডাল বন্ধ করুন"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 bg-slate-50/50">
          {/* Standalone Destination Picker */}
          {mode === 'standalone' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-slate-800">গন্তব্য অ্যালবাম নির্বাচন করুন</h3>
                  <p className="text-xs text-slate-500">ছবিগুলো কোন অ্যালবামে সংরক্ষিত হবে তা নির্ধারণ করুন</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetType('existing')}
                    disabled={albums.length === 0}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                      targetType === 'existing'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 disabled:opacity-50'
                    }`}
                  >
                    বিদ্যমান অ্যালবাম
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetType('new')}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                      targetType === 'new'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <FolderPlus size={15} />
                    নতুন অ্যালবাম তৈরি করুন
                  </button>
                </div>
              </div>

              {targetType === 'existing' ? (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    অ্যালবাম বাছাই করুন *
                  </label>
                  <select
                    value={selectedAlbumId}
                    onChange={(e) => setSelectedAlbumId(e.target.value)}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {albums.map((album) => (
                      <option key={album.id} value={album.id}>
                        {album.title} ({album.photos?.length || 0} টি ছবি • {album.year})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs font-bold text-slate-500">নতুন অ্যালবামের নাম *</label>
                    <input
                      value={newAlbumTitle}
                      onChange={(e) => setNewAlbumTitle(e.target.value)}
                      placeholder="যেমন: পুঠিয়া রাজবাড়ি বসন্ত উৎসব ২০২৬"
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500">বছর</label>
                    <input
                      value={newAlbumYear}
                      onChange={(e) => setNewAlbumYear(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500">ক্যাটাগরি</label>
                    <select
                      value={newAlbumCategory}
                      onChange={(e) => setNewAlbumCategory(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {GALLERY_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500">ইউনিয়ন</label>
                    <select
                      value={newAlbumUnion}
                      onChange={(e) => setNewAlbumUnion(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="পুঠিয়া পৌরসভা">পুঠিয়া পৌরসভা</option>
                      {UNIONS.filter((u) => u !== 'সকল' && u !== 'পুঠিয়া পৌরসভা').map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500">স্ট্যাটাস</label>
                    <select
                      value={newAlbumStatus}
                      onChange={(e) => setNewAlbumStatus(e.target.value as any)}
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="approved">অনুমোদিত (Approved)</option>
                      <option value="pending">অপেক্ষমাণ (Pending)</option>
                      <option value="rejected">বাতিল (Rejected)</option>
                    </select>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs font-bold text-slate-500">সংক্ষিপ্ত বিবরণ</label>
                    <input
                      value={newAlbumDescription}
                      onChange={(e) => setNewAlbumDescription(e.target.value)}
                      placeholder="অ্যালবাম সম্পর্কে সংক্ষিপ্ত তথ্য..."
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500">অ্যালবাম ফটোগ্রাফার</label>
                    <input
                      value={newAlbumPhotographer}
                      onChange={(e) => setNewAlbumPhotographer(e.target.value)}
                      placeholder="ফটোগ্রাফারের নাম"
                      className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={alsoPublishHomepage}
                  onChange={(e) => setAlsoPublishHomepage(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                হোমপেজ ফটো গ্যালারিতেও (gallery_items) ছবিগুলো প্রকাশ করুন
              </label>
            </div>
          )}

          {/* Drag & Drop Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50/70'
                : 'border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50/20'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => {
                if (e.target.files) {
                  handleFilesSelected(e.target.files);
                }
                e.target.value = '';
              }}
              className="hidden"
              data-testid="batch-file-input"
            />
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <ImagePlus size={24} />
            </div>
            <p className="text-sm sm:text-base font-black text-slate-800">
              একাধিক ছবি ড্র্যাগ করে ছাড়ুন অথবা ক্লিক করে নির্বাচন করুন
            </p>
            <p className="text-xs font-medium text-slate-500 mt-1">
              অনুমোদিত ফরম্যাট: JPG, PNG, WEBP, GIF • প্রতিটি ফাইল সর্বোচ্চ ১০ MB • একসাথে সর্বোচ্চ ৩০টি ছবি
            </p>
            <div
              className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                id="batch-compress-toggle"
                type="checkbox"
                checked={compressEnabled}
                onChange={(e) => setCompressEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <label htmlFor="batch-compress-toggle" className="cursor-pointer">
                স্বয়ংক্রিয় ইমেজ কম্প্রেশন (দ্রুত আপলোড ও কম ডেটা খরচ)
              </label>
            </div>
          </div>

          {/* Validation Rejections Alert */}
          {rejectedFiles.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-rose-800 flex items-center gap-1.5">
                  <AlertCircle size={15} />
                  কিছু ফাইল যোগ করা যায়নি ({rejectedFiles.length})
                </span>
                <button
                  type="button"
                  onClick={() => setRejectedFiles([])}
                  className="text-xs font-bold text-rose-700 hover:underline"
                >
                  পরিষ্কার করুন
                </button>
              </div>
              <ul className="space-y-1 text-xs text-rose-700">
                {rejectedFiles.map((rf, idx) => (
                  <li key={`${rf.fileName}-${idx}`}>
                    <span className="font-bold">{rf.fileName}:</span> {rf.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Global Metadata Defaults ("Apply to All") */}
          {items.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-800">সাধারণ মেটাডাটা (সব ফাইলের জন্য প্রযোজ্য)</h3>
                  <p className="text-xs text-slate-500">
                    নিচের তথ্যগুলো পূরণ করে সব ছবিতে একসাথে প্রয়োগ করুন, এবং প্রয়োজনে প্রতিটি ছবির কার্ড থেকে আলাদাভাবে পরিবর্তন করুন
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleApplyDefaultsToAll}
                  className="min-h-[44px] px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <CopyCheck size={15} />
                  সব ফাইলে প্রয়োগ করুন
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">ক্যাটাগরি</label>
                  <select
                    value={bulkDefaults.category}
                    onChange={(e) => setBulkDefaults({ ...bulkDefaults, category: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {GALLERY_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">ইউনিয়ন</label>
                  <select
                    value={bulkDefaults.union}
                    onChange={(e) => setBulkDefaults({ ...bulkDefaults, union: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="পুঠিয়া পৌরসভা">পুঠিয়া পৌরসভা</option>
                    {UNIONS.filter((u) => u !== 'সকল' && u !== 'পুঠিয়া পৌরসভা').map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">স্ট্যাটাস</label>
                  <select
                    value={bulkDefaults.status}
                    onChange={(e) =>
                      setBulkDefaults({ ...bulkDefaults, status: e.target.value as any })
                    }
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="approved">অনুমোদিত (Approved)</option>
                    <option value="pending">অপেক্ষমাণ (Pending)</option>
                    <option value="rejected">বাতিল (Rejected)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">ফটোগ্রাফার</label>
                  <input
                    value={bulkDefaults.photographer}
                    onChange={(e) =>
                      setBulkDefaults({ ...bulkDefaults, photographer: e.target.value })
                    }
                    placeholder="ফটোগ্রাফারের নাম"
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">লোকেশন / স্থান</label>
                  <input
                    value={bulkDefaults.location}
                    onChange={(e) => setBulkDefaults({ ...bulkDefaults, location: e.target.value })}
                    placeholder="যেমন: পুঠিয়া শিবমন্দির"
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">ট্যাগস (কমা দিয়ে)</label>
                  <input
                    value={bulkDefaults.tagsText}
                    onChange={(e) => setBulkDefaults({ ...bulkDefaults, tagsText: e.target.value })}
                    placeholder="পুঠিয়া, ঐতিহ্য, রাজবাড়ী"
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Overall Batch Progress Bar */}
          {items.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="font-black text-slate-800 flex items-center gap-2">
                  <span>সামগ্রিক ব্যাচ প্রগতি</span>
                  <span className="text-slate-500 font-bold tabular-nums">
                    ({stats.completed}/{stats.total} সম্পন্ন)
                  </span>
                </div>
                <div className="flex items-center gap-3 tabular-nums font-black text-emerald-700">
                  {stats.errored > 0 && (
                    <span className="text-rose-600">{stats.errored}টি ব্যর্থ</span>
                  )}
                  <span>{stats.overallProgress}%</span>
                </div>
              </div>
              <div
                className="w-full h-3 bg-slate-100 rounded-full overflow-hidden border border-slate-200"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={stats.overallProgress}
              >
                <div
                  className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
                  style={{ width: `${stats.overallProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Per-File Upload & Metadata Queue */}
          {items.length > 0 && (
            <div className="space-y-4">
              {items.map((item, idx) => (
                <div
                  key={item.localId}
                  data-testid={`batch-file-card-${idx}`}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row gap-4"
                >
                  {/* Left: Thumbnail + File Progress */}
                  <div className="w-full lg:w-64 shrink-0 flex flex-col gap-2.5">
                    <div className="relative aspect-video lg:aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                      <img
                        src={item.previewUrl}
                        alt={item.metadata.title || item.file.name}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 px-2 py-0.5 bg-slate-900/75 text-white text-[10px] font-bold rounded-md tabular-nums">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateItemMeta(item.localId, 'isFeatured', !item.metadata.isFeatured)}
                        title="ফিচার্ড / কভার হিসেবে অগ্রাধিকার দিন"
                        className={`absolute top-2 right-2 px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shadow-sm transition-colors ${
                          item.metadata.isFeatured
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/90 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <Star size={11} className={item.metadata.isFeatured ? 'fill-white' : ''} />
                        ফিচার্ড
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-slate-800 truncate" title={item.file.name}>
                        {item.file.name}
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                        <span>{formatFileSize(item.originalSizeBytes)}</span>
                        <span>
                          {item.width && item.height ? `${item.width}×${item.height}` : 'ইমেজ'}
                        </span>
                      </div>

                      {/* Individual Progress Bar */}
                      <div className="space-y-1 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          {renderStatusIndicator(item)}
                          <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                            {item.progress}%
                          </span>
                        </div>
                        <div
                          className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={item.progress}
                        >
                          <div
                            className={`h-full transition-all duration-200 rounded-full ${
                              item.status === 'error'
                                ? 'bg-rose-500'
                                : item.status === 'completed'
                                  ? 'bg-emerald-600'
                                  : item.status === 'cancelled'
                                    ? 'bg-slate-400'
                                    : 'bg-blue-600'
                            }`}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        {item.error && (
                          <p className="text-[11px] font-semibold text-rose-600 leading-snug">
                            {item.error}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        {(item.status === 'error' || item.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => handleRetrySingleItem(item)}
                            className="flex-1 min-h-[40px] px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold hover:bg-amber-100 flex items-center justify-center gap-1.5 whitespace-nowrap"
                          >
                            <RefreshCw size={13} />
                            পুনরায় চেষ্টা
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveOrCancelItem(item.localId)}
                          className="flex-1 min-h-[40px] px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold hover:bg-rose-100 flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Trash2 size={13} />
                          {item.status === 'uploading' || item.status === 'compressing'
                            ? 'বাতিল করুন'
                            : 'সরান'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Right: Per-File Metadata Form */}
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 content-start">
                    <div className="space-y-1 sm:col-span-2 lg:col-span-2">
                      <label className="text-[11px] font-bold text-slate-500">ছবির শিরোনাম</label>
                      <input
                        value={item.metadata.title}
                        onChange={(e) => updateItemMeta(item.localId, 'title', e.target.value)}
                        placeholder="ছবির শিরোনাম লিখুন"
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500">স্ট্যাটাস</label>
                      <select
                        value={item.metadata.status}
                        onChange={(e) =>
                          updateItemMeta(item.localId, 'status', e.target.value as any)
                        }
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="approved">অনুমোদিত (Approved)</option>
                        <option value="pending">অপেক্ষমাণ (Pending)</option>
                        <option value="rejected">বাতিল (Rejected)</option>
                      </select>
                    </div>
                    <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                      <label className="text-[11px] font-bold text-slate-500">ক্যাপশন / বিবরণ</label>
                      <input
                        value={item.metadata.caption}
                        onChange={(e) => updateItemMeta(item.localId, 'caption', e.target.value)}
                        placeholder="এই ছবির ক্যাপশন লিখুন..."
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500">ক্যাটাগরি</label>
                      <select
                        value={item.metadata.category}
                        onChange={(e) => updateItemMeta(item.localId, 'category', e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        {GALLERY_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500">ইউনিয়ন</label>
                      <select
                        value={item.metadata.union}
                        onChange={(e) => updateItemMeta(item.localId, 'union', e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="পুঠিয়া পৌরসভা">পুঠিয়া পৌরসভা</option>
                        {UNIONS.filter((u) => u !== 'সকল' && u !== 'পুঠিয়া পৌরসভা').map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500">ফটোগ্রাফার</label>
                      <input
                        value={item.metadata.photographer}
                        onChange={(e) =>
                          updateItemMeta(item.localId, 'photographer', e.target.value)
                        }
                        placeholder="কপিরাইট / ফটোগ্রাফার"
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-500">লোকেশন</label>
                      <input
                        value={item.metadata.location}
                        onChange={(e) => updateItemMeta(item.localId, 'location', e.target.value)}
                        placeholder="সঠিক স্থান"
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-1 lg:col-span-2">
                      <label className="text-[11px] font-bold text-slate-500">ট্যাগস (কমা দিয়ে)</label>
                      <input
                        value={item.metadata.tagsText}
                        onChange={(e) => updateItemMeta(item.localId, 'tagsText', e.target.value)}
                        placeholder="যেমন: পুঠিয়া, মন্দির, প্রকৃতি"
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-500 tabular-nums">
            মোট নির্বাচিত: {stats.total}টি • আপলোড সম্পন্ন: {stats.completed}টি
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleCloseSafely}
              disabled={isSaving}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs sm:text-sm font-bold hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              বন্ধ করুন
            </button>

            {isUploadingBatch ? (
              <button
                type="button"
                onClick={handleCancelAllActive}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 text-white text-xs sm:text-sm font-bold hover:bg-rose-700 transition-colors whitespace-nowrap"
              >
                সব আপলোড বাতিল করুন
              </button>
            ) : (
              stats.pendingOrRetryable > 0 && (
                <button
                  type="button"
                  onClick={handleStartBatchUpload}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-bold hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <UploadCloud size={17} />
                  {stats.completed > 0
                    ? `বাকি ${stats.pendingOrRetryable}টি আপলোড করুন`
                    : `সবগুলো আপলোড শুরু করুন (${stats.pendingOrRetryable})`}
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleSaveCompletedToDestination}
              disabled={stats.completed === 0 || isUploadingBatch || isSaving}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {isSaving ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  সংরক্ষণ হচ্ছে...
                </>
              ) : mode === 'standalone' ? (
                <>
                  <CheckCircle2 size={17} />
                  অ্যালবামে সংরক্ষণ করুন ({stats.completed})
                </>
              ) : (
                <>
                  <CheckCircle2 size={17} />
                  অ্যালবাম ফর্মে যুক্ত করুন ({stats.completed})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BatchUploadModal;
