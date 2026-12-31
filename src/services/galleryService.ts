import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  UploadTask,
} from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { storage } from '../firebaseStorage';
import { Photo, PhotoAlbum } from '../pages/modules/PhotoGallery/types';
import { logAuditActivity } from './auditLogger';
import { compressImage, validateMediaFile } from './firebaseStorageService';

export type BatchUploadStatus =
  | 'queued'
  | 'compressing'
  | 'uploading'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface BatchPhotoMetadata {
  title: string;
  caption: string;
  category: string;
  union: string;
  location: string;
  photographer: string;
  tagsText: string;
  status: 'pending' | 'approved' | 'rejected';
  isFeatured: boolean;
}

export interface BatchUploadItem {
  localId: string;
  file: File;
  previewUrl: string;
  originalSizeBytes: number;
  uploadedSizeBytes?: number;
  width?: number;
  height?: number;
  progress: number;
  bytesTransferred: number;
  totalBytes: number;
  status: BatchUploadStatus;
  error?: string;
  uploadedUrl?: string;
  storagePath?: string;
  usedFallback?: boolean;
  metadata: BatchPhotoMetadata;
}

export interface BatchAlbumDestination {
  targetType: 'existing' | 'new';
  existingAlbumId?: string;
  newAlbum?: {
    title: string;
    description: string;
    category: string;
    union: string;
    year: string;
    photographer: string;
    coverImage?: string;
    status: 'pending' | 'approved' | 'rejected';
  };
  alsoPublishToHomepageGallery?: boolean;
}

export interface BatchActorInfo {
  uid?: string;
  name?: string;
  email?: string | null;
  role?: string;
}

export interface RejectedBatchFile {
  fileName: string;
  reason: string;
}

const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
];

const MAX_IMAGE_SIZE_MB = 10;
const MAX_BATCH_FILE_COUNT = 30;
const FIRESTORE_SAFE_DOC_LIMIT_BYTES = 900_000;
const STORAGE_UPLOAD_TIMEOUT_MS = 20_000;

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function stripExtensionToTitle(fileName: string): string {
  return fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readImageDimensions(previewUrl: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (dims: { width?: number; height?: number }) => {
      if (!settled) {
        settled = true;
        resolve(dims);
      }
    };
    const timer = setTimeout(() => finish({}), 2500);
    const img = new Image();
    img.onload = () => {
      clearTimeout(timer);
      finish({ width: img.naturalWidth || undefined, height: img.naturalHeight || undefined });
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish({});
    };
    img.src = previewUrl;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Data URL রূপান্তর ব্যর্থ হয়েছে'));
    };
    reader.onerror = () => reject(new Error('ফাইল রিড করতে ব্যর্থ হয়েছে'));
    reader.readAsDataURL(blob);
  });
}

export async function createBatchItemsFromFiles(
  files: File[],
  defaults: Partial<BatchPhotoMetadata>,
  currentQueueCount = 0
): Promise<{ validItems: BatchUploadItem[]; rejectedFiles: RejectedBatchFile[] }> {
  const validItems: BatchUploadItem[] = [];
  const rejectedFiles: RejectedBatchFile[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (currentQueueCount + validItems.length >= MAX_BATCH_FILE_COUNT) {
      rejectedFiles.push({
        fileName: file.name,
        reason: `একটি ব্যাচে সর্বোচ্চ ${MAX_BATCH_FILE_COUNT}টি ছবি যোগ করা যাবে।`,
      });
      continue;
    }

    const isImageMime =
      ALLOWED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase()) ||
      (!file.type && /\.(jpe?g|png|webp|gif)$/i.test(file.name));

    if (!isImageMime) {
      rejectedFiles.push({
        fileName: file.name,
        reason: 'শুধুমাত্র JPG, PNG, WEBP বা GIF ছবি আপলোড করা যাবে।',
      });
      continue;
    }

    const validation = validateMediaFile(file, {
      allowedTypes: ALLOWED_IMAGE_MIME_TYPES,
      maxSizeMB: MAX_IMAGE_SIZE_MB,
    });

    if (!validation.valid) {
      rejectedFiles.push({
        fileName: file.name,
        reason: validation.error || 'অকার্যকর ফাইল।',
      });
      continue;
    }

    const previewUrl = URL.createObjectURL(file);
    const dims = await readImageDimensions(previewUrl);
    const localId = `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${i}`;

    validItems.push({
      localId,
      file,
      previewUrl,
      originalSizeBytes: file.size,
      width: dims.width,
      height: dims.height,
      progress: 0,
      bytesTransferred: 0,
      totalBytes: file.size,
      status: 'queued',
      metadata: {
        title: stripExtensionToTitle(file.name),
        caption: defaults.caption || '',
        category: defaults.category || 'sights',
        union: defaults.union || 'পুঠিয়া পৌরসভা',
        location: defaults.location || '',
        photographer: defaults.photographer || '',
        tagsText: defaults.tagsText || '',
        status: defaults.status || 'approved',
        isFeatured: false,
      },
    });
  }

  return { validItems, rejectedFiles };
}

export function revokeBatchItemPreview(item: BatchUploadItem): void {
  if (item.previewUrl && item.previewUrl.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(item.previewUrl);
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function revokeBatchPreviews(items: BatchUploadItem[]): void {
  items.forEach(revokeBatchItemPreview);
}

export interface UploadSingleOptions {
  folderId: string;
  compressBeforeUpload: boolean;
  maxDimension?: number;
  quality?: number;
}

export interface UploadSingleCallbacks {
  onStatusChange?: (status: BatchUploadStatus) => void;
  onProgress?: (progress: number, bytesTransferred: number, totalBytes: number) => void;
  onTaskCreated?: (task: UploadTask) => void;
  signal?: AbortSignal;
}

export async function uploadSingleGalleryImage(
  item: BatchUploadItem,
  options: UploadSingleOptions,
  callbacks: UploadSingleCallbacks = {}
): Promise<{
  url: string;
  storagePath: string;
  uploadedSizeBytes: number;
  usedFallback: boolean;
}> {
  if (callbacks.signal?.aborted) {
    throw new Error('আপলোড বাতিল করা হয়েছে');
  }

  let uploadBlob: Blob = item.file;
  if (options.compressBeforeUpload && item.file.type !== 'image/gif') {
    callbacks.onStatusChange?.('compressing');
    callbacks.onProgress?.(5, 0, item.file.size);
    try {
      uploadBlob = await compressImage(item.file, {
        maxWidth: options.maxDimension || 1920,
        maxHeight: options.maxDimension || 1080,
        quality: options.quality || 0.85,
      });
    } catch {
      uploadBlob = item.file;
    }
  }

  if (callbacks.signal?.aborted) {
    throw new Error('আপলোড বাতিল করা হয়েছে');
  }

  callbacks.onStatusChange?.('uploading');
  const timestamp = Date.now();
  const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeFolder = options.folderId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'general';
  const storagePath = `gallery/${safeFolder}/${timestamp}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  const attemptResumableUpload = () =>
    new Promise<{ url: string; storagePath: string; uploadedSizeBytes: number }>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, uploadBlob, {
        contentType: uploadBlob.type || item.file.type || 'image/jpeg',
        customMetadata: {
          originalName: item.file.name,
          title: item.metadata.title || '',
          uploadedByUid: auth.currentUser?.uid || 'admin',
        },
      });
      callbacks.onTaskCreated?.(task);

      let settled = false;
      const onAbort = () => {
        try {
          task.cancel();
        } catch {
          // ignore
        }
      };
      callbacks.signal?.addEventListener('abort', onAbort, { once: true });

      const timeoutId = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            task.cancel();
          } catch {
            // ignore
          }
          reject(new Error('STORAGE_TIMEOUT'));
        }
      }, STORAGE_UPLOAD_TIMEOUT_MS);

      task.on(
        'state_changed',
        (snapshot) => {
          if (settled) return;
          const total = snapshot.totalBytes || uploadBlob.size;
          const pct = total > 0 ? Math.min(99, Math.round((snapshot.bytesTransferred / total) * 100)) : 0;
          callbacks.onProgress?.(pct, snapshot.bytesTransferred, total);
        },
        (err: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          callbacks.signal?.removeEventListener('abort', onAbort);
          if (err?.code === 'storage/canceled') {
            reject(new Error('UPLOAD_CANCELLED'));
          } else {
            reject(err);
          }
        },
        async () => {
          if (settled) return;
          clearTimeout(timeoutId);
          callbacks.signal?.removeEventListener('abort', onAbort);
          try {
            const url = await getDownloadURL(task.snapshot.ref);
            settled = true;
            callbacks.onProgress?.(100, uploadBlob.size, uploadBlob.size);
            resolve({
              url,
              storagePath,
              uploadedSizeBytes: uploadBlob.size,
            });
          } catch (downloadErr) {
            settled = true;
            reject(downloadErr);
          }
        }
      );
    });

  try {
    const res = await attemptResumableUpload();
    return { ...res, usedFallback: false };
  } catch (err: any) {
    if (err?.message === 'UPLOAD_CANCELLED' || callbacks.signal?.aborted) {
      throw new Error('আপলোড বাতিল করা হয়েছে');
    }

    // Fallback to compact compressed Data URL if Storage bucket/CORS is unavailable in preview
    const compactBlob =
      item.file.type === 'image/gif'
        ? item.file
        : await compressImage(item.file, {
            maxWidth: 1200,
            maxHeight: 1200,
            quality: 0.72,
          });

    if (compactBlob.size > 350_000) {
      throw new Error(
        'Firebase Storage-এ সংযোগ পাওয়া যায়নি এবং ছবির সাইজ ফলব্যাক সীমার (>350KB) চেয়ে বড়।'
      );
    }

    const dataUrl = await blobToDataUrl(compactBlob);
    callbacks.onProgress?.(100, compactBlob.size, compactBlob.size);
    return {
      url: dataUrl,
      storagePath,
      uploadedSizeBytes: compactBlob.size,
      usedFallback: true,
    };
  }
}

export function buildPhotoObjectsFromBatch(
  completedItems: BatchUploadItem[],
  actor: BatchActorInfo,
  albumId?: string
): Photo[] {
  const today = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();
  const actorName =
    actor.name || auth.currentUser?.displayName || auth.currentUser?.email || 'এডমিন';
  const actorUid = actor.uid || auth.currentUser?.uid || '';

  return completedItems
    .filter((item) => item.status === 'completed' && Boolean(item.uploadedUrl))
    .map((item, idx) => {
      const tags = item.metadata.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const photoObj: Photo = {
        id: `photo_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        title: item.metadata.title.trim() || stripExtensionToTitle(item.file.name),
        caption: item.metadata.caption.trim(),
        category: item.metadata.category || 'sights',
        union: item.metadata.union || 'পুঠিয়া পৌরসভা',
        dateAdded: today,
        url: item.uploadedUrl!,
        thumbnail: item.uploadedUrl!,
        tags,
        privacy: 'public',
        isFeatured: item.metadata.isFeatured,
        status: item.metadata.status || 'approved',
        views: 0,
        likes: 0,
        shareCount: 0,
        createdBy: actorName,
        createdByUid: actorUid,
        lastUpdated: nowIso,
      };

      if (albumId) photoObj.albumId = albumId;
      if (item.metadata.location.trim()) photoObj.location = item.metadata.location.trim();
      if (item.metadata.photographer.trim()) photoObj.photographer = item.metadata.photographer.trim();

      return photoObj;
    });
}

export function estimateFirestorePayloadBytes(payload: Record<string, any>): number {
  const json = JSON.stringify(payload);
  return new TextEncoder().encode(json).length;
}

export async function saveBatchPhotosToAlbum(
  completedItems: BatchUploadItem[],
  destination: BatchAlbumDestination,
  existingAlbums: PhotoAlbum[],
  actor: BatchActorInfo
): Promise<{ albumId: string; albumTitle: string; addedCount: number }> {
  const readyItems = completedItems.filter(
    (item) => item.status === 'completed' && Boolean(item.uploadedUrl)
  );
  if (readyItems.length === 0) {
    throw new Error('সংরক্ষণ করার জন্য কোনো আপলোড সম্পন্ন হওয়া ছবি নেই।');
  }

  let savedAlbumId = '';
  let savedAlbumTitle = '';

  if (destination.targetType === 'existing') {
    const targetAlbum = existingAlbums.find((a) => a.id === destination.existingAlbumId);
    if (!targetAlbum || !targetAlbum.id) {
      throw new Error('নির্বাচিত অ্যালবামটি পাওয়া যায়নি।');
    }

    const newPhotos = buildPhotoObjectsFromBatch(readyItems, actor, targetAlbum.id);
    const mergedPhotos = [...(targetAlbum.photos || []), ...newPhotos];
    const featuredNew = newPhotos.find((p) => p.isFeatured);
    const nextCover =
      targetAlbum.coverImage?.trim() || featuredNew?.url || newPhotos[0]?.url || '';

    const updatePayload = {
      photos: mergedPhotos,
      coverImage: nextCover,
      updatedAt: serverTimestamp(),
    };

    const estimatedBytes = estimateFirestorePayloadBytes({
      ...targetAlbum,
      photos: mergedPhotos,
      coverImage: nextCover,
    });
    if (estimatedBytes > FIRESTORE_SAFE_DOC_LIMIT_BYTES) {
      throw new Error(
        'অ্যালবামের মোট ডেটা Firestore-এর ১ MB সীমার কাছাকাছি পৌঁছেছে। অনুগ্রহ করে একটি নতুন অ্যালবাম তৈরি করুন বা কম ছবি যুক্ত করুন।'
      );
    }

    const albumPath = `photo_albums/${targetAlbum.id}`;
    try {
      await updateDoc(doc(db, 'photo_albums', targetAlbum.id), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, albumPath);
      throw err;
    }

    savedAlbumId = targetAlbum.id;
    savedAlbumTitle = targetAlbum.title;
  } else {
    const newAlbum = destination.newAlbum;
    if (!newAlbum || !newAlbum.title.trim()) {
      throw new Error('নতুন অ্যালবামের শিরোনাম দিন।');
    }

    const newPhotos = buildPhotoObjectsFromBatch(readyItems, actor);
    const featuredPhoto = newPhotos.find((p) => p.isFeatured);
    const coverImage =
      newAlbum.coverImage?.trim() || featuredPhoto?.url || newPhotos[0]?.url || '';

    if (!coverImage) {
      throw new Error('অ্যালবামের কভার ছবি নির্বাচন করা যায়নি।');
    }

    const albumPayload = {
      title: newAlbum.title.trim(),
      description: newAlbum.description.trim(),
      category: newAlbum.category || 'sights',
      union: newAlbum.union || 'পুঠিয়া পৌরসভা',
      year: newAlbum.year || String(new Date().getFullYear()),
      coverImage,
      photographer: newAlbum.photographer.trim(),
      status: newAlbum.status || 'approved',
      photos: newPhotos,
      uploadDate: new Date().toISOString().split('T')[0],
      views: 0,
      likes: 0,
      comments: [],
      createdByUid: actor.uid || auth.currentUser?.uid || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const estimatedBytes = estimateFirestorePayloadBytes({
      ...albumPayload,
      createdAt: '',
      updatedAt: '',
    });
    if (estimatedBytes > FIRESTORE_SAFE_DOC_LIMIT_BYTES) {
      throw new Error(
        'মোট ছবির ডেটা Firestore ডকুমেন্টের ১ MB সীমা অতিক্রম করেছে। অনুগ্রহ করে ছবি সংখ্যা কমিয়ে দুটি অ্যালবামে আপলোড করুন।'
      );
    }

    try {
      const docRef = await addDoc(collection(db, 'photo_albums'), albumPayload);
      savedAlbumId = docRef.id;
      savedAlbumTitle = newAlbum.title.trim();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'photo_albums');
      throw err;
    }
  }

  if (destination.alsoPublishToHomepageGallery) {
    const newPhotos = buildPhotoObjectsFromBatch(readyItems, actor, savedAlbumId);
    for (const p of newPhotos) {
      try {
        await addDoc(collection(db, 'gallery_items'), {
          type: 'photo',
          title: p.title || p.caption || savedAlbumTitle,
          url: p.url,
          isActive: (p.status || 'approved') === 'approved',
          albumId: savedAlbumId,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'gallery_items');
      }
    }
  }

  await logAuditActivity({
    action: 'BATCH_UPLOAD_GALLERY_IMAGES',
    details: `${savedAlbumTitle} অ্যালবামে ব্যাচ আপলোডের মাধ্যমে ${readyItems.length}টি ছবি সংযুক্ত করা হয়েছে`,
    category: 'content',
    severity: 'info',
    targetType: 'photo_album',
    targetId: savedAlbumId,
    targetName: savedAlbumTitle,
    actorUid: actor.uid || auth.currentUser?.uid,
    customUser: actor.name || null,
    customEmail: actor.email || null,
    actorRole: actor.role,
    newState: {
      addedCount: readyItems.length,
      destinationType: destination.targetType,
      alsoPublishedToHomepage: Boolean(destination.alsoPublishToHomepageGallery),
    },
  });

  return {
    albumId: savedAlbumId,
    albumTitle: savedAlbumTitle,
    addedCount: readyItems.length,
  };
}

export async function saveAlbumRecord(
  editingAlbum: PhotoAlbum | null,
  albumData: Omit<PhotoAlbum, 'id' | 'uploadDate' | 'views' | 'likes' | 'comments'> & {
    photos: Photo[];
  },
  actor: BatchActorInfo
): Promise<string> {
  const payload = {
    ...albumData,
    uploadDate: editingAlbum ? editingAlbum.uploadDate : new Date().toISOString().split('T')[0],
    views: editingAlbum ? editingAlbum.views : 0,
    likes: editingAlbum ? editingAlbum.likes || 0 : 0,
    comments: editingAlbum ? editingAlbum.comments || [] : [],
    updatedAt: serverTimestamp(),
  };

  const estimatedBytes = estimateFirestorePayloadBytes({
    ...payload,
    updatedAt: '',
  });
  if (estimatedBytes > FIRESTORE_SAFE_DOC_LIMIT_BYTES) {
    throw new Error(
      'অ্যালবামের ডেটা সাইজ ১ MB সীমা ছাড়িয়ে গেছে। অনুগ্রহ করে কিছু ছবি সরান বা ছোট সাইজের ছবি ব্যবহার করুন।'
    );
  }

  if (editingAlbum && editingAlbum.id) {
    const path = `photo_albums/${editingAlbum.id}`;
    try {
      await updateDoc(doc(db, 'photo_albums', editingAlbum.id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
      throw err;
    }

    await logAuditActivity({
      action: 'UPDATE_GALLERY_ALBUM',
      details: `অ্যালবাম "${albumData.title}" আপডেট করা হয়েছে (${albumData.photos.length}টি ছবি)`,
      category: 'content',
      targetType: 'photo_album',
      targetId: editingAlbum.id,
      targetName: albumData.title,
      actorUid: actor.uid || auth.currentUser?.uid,
      actorRole: actor.role,
    });
    return editingAlbum.id;
  }

  try {
    const docRef = await addDoc(collection(db, 'photo_albums'), {
      ...payload,
      createdByUid: actor.uid || auth.currentUser?.uid || '',
      createdAt: serverTimestamp(),
    });

    await logAuditActivity({
      action: 'CREATE_GALLERY_ALBUM',
      details: `নতুন অ্যালবাম "${albumData.title}" তৈরি করা হয়েছে (${albumData.photos.length}টি ছবি)`,
      category: 'content',
      targetType: 'photo_album',
      targetId: docRef.id,
      targetName: albumData.title,
      actorUid: actor.uid || auth.currentUser?.uid,
      actorRole: actor.role,
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'photo_albums');
    throw err;
  }
}

export async function deleteAlbumRecord(
  album: PhotoAlbum,
  actor: BatchActorInfo
): Promise<void> {
  if (!album.id) return;
  const path = `photo_albums/${album.id}`;
  try {
    await deleteDoc(doc(db, 'photo_albums', album.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }

  await logAuditActivity({
    action: 'DELETE_GALLERY_ALBUM',
    details: `অ্যালবাম "${album.title}" মুছে ফেলা হয়েছে`,
    category: 'content',
    severity: 'warning',
    targetType: 'photo_album',
    targetId: album.id,
    targetName: album.title,
    actorUid: actor.uid || auth.currentUser?.uid,
    actorRole: actor.role,
  });
}

export async function saveVideoRecord(
  editingVideo: any | null,
  videoData: Record<string, any>,
  actor: BatchActorInfo
): Promise<void> {
  if (editingVideo && editingVideo.id) {
    const path = `videos/${editingVideo.id}`;
    try {
      await updateDoc(doc(db, 'videos', editingVideo.id), {
        ...videoData,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
      throw err;
    }
    await logAuditActivity({
      action: 'UPDATE_GALLERY_VIDEO',
      details: `ভিডিও "${videoData.title}" আপডেট করা হয়েছে`,
      category: 'content',
      targetType: 'video',
      targetId: editingVideo.id,
      targetName: videoData.title,
      actorUid: actor.uid || auth.currentUser?.uid,
      actorRole: actor.role,
    });
    return;
  }

  try {
    const docRef = await addDoc(collection(db, 'videos'), {
      ...videoData,
      views: 0,
      likes: 0,
      shares: 0,
      createdBy: actor.name || 'এডমিন',
      createdByUid: actor.uid || auth.currentUser?.uid || '',
      isFeatured: false,
      createdAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    await logAuditActivity({
      action: 'CREATE_GALLERY_VIDEO',
      details: `নতুন ভিডিও "${videoData.title}" যুক্ত করা হয়েছে`,
      category: 'content',
      targetType: 'video',
      targetId: docRef.id,
      targetName: videoData.title,
      actorUid: actor.uid || auth.currentUser?.uid,
      actorRole: actor.role,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'videos');
    throw err;
  }
}

export async function deleteVideoRecord(
  video: any,
  actor: BatchActorInfo
): Promise<void> {
  if (!video?.id) return;
  const path = `videos/${video.id}`;
  try {
    await deleteDoc(doc(db, 'videos', video.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
  await logAuditActivity({
    action: 'DELETE_GALLERY_VIDEO',
    details: `ভিডিও "${video.title || video.id}" মুছে ফেলা হয়েছে`,
    category: 'content',
    severity: 'warning',
    targetType: 'video',
    targetId: video.id,
    targetName: video.title,
    actorUid: actor.uid || auth.currentUser?.uid,
    actorRole: actor.role,
  });
}

export async function toggleVideoApprovalRecord(
  videoId: string,
  currentStatus: string
): Promise<'approved' | 'pending'> {
  const nextStatus = currentStatus === 'approved' ? 'pending' : 'approved';
  const path = `videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      isApproved: nextStatus,
      updatedAt: serverTimestamp(),
    });
    return nextStatus;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    throw err;
  }
}
