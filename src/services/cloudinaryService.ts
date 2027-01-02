/**
 * Cloudinary Direct Upload Service (Free Tier, No Billing Card Required)
 *
 * Uses an unsigned upload preset for direct browser-to-Cloudinary uploads
 * with real-time progress tracking via XMLHttpRequest.
 * Never store or expose a Cloudinary API Secret in frontend code.
 */

export const DEFAULT_CLOUDINARY_CLOUD_NAME = 'qkhjh9ym';
export const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'ourputhia_reels';

export function getCloudinaryConfig(): { cloudName: string; uploadPreset: string } {
  const env = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
  return {
    cloudName: String(env.VITE_CLOUDINARY_CLOUD_NAME || DEFAULT_CLOUDINARY_CLOUD_NAME).trim(),
    uploadPreset: String(env.VITE_CLOUDINARY_UPLOAD_PRESET || DEFAULT_CLOUDINARY_UPLOAD_PRESET).trim(),
  };
}

export interface CloudinaryUploadOptions {
  resourceType?: 'video' | 'image' | 'auto';
  maxSizeMB?: number;
  maxDurationSeconds?: number;
  onProgress?: (progressPercent: number, bytesTransferred: number, totalBytes: number) => void;
}

export interface CloudinaryUploadResult {
  downloadUrl: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
}

function mapCloudinaryErrorMessage(rawMessage: string, status: number): string {
  const msg = String(rawMessage || '');
  if (/upload preset not found/i.test(msg)) {
    return 'Cloudinary Upload Preset পাওয়া যায়নি (ourputhia_reels)। Cloudinary Settings → Upload presets থেকে preset টি Unsigned হিসেবে Save করা আছে কি না যাচাই করুন।';
  }
  if (/must be whitelisted for unsigned uploads|unsigned/i.test(msg)) {
    return 'Cloudinary Upload Preset টি এখনো Unsigned মোডে নেই। Signing mode পরিবর্তন করে Unsigned দিয়ে Save করুন।';
  }
  if (/file size too large|too large/i.test(msg) || status === 413) {
    return 'ভিডিওটির সাইজ অনুমোদিত সীমার চেয়ে বড়। অনুগ্রহ করে ছোট সাইজের ভিডিও আপলোড করুন।';
  }
  if (/invalid cloud name|unknown api key/i.test(msg)) {
    return 'Cloudinary Cloud Name সঠিক নয়।';
  }
  if (/unsupported|invalid video|invalid image/i.test(msg)) {
    return 'এই ভিডিও ফরম্যাটটি সাপোর্ট করছে না। অনুগ্রহ করে MP4 বা WEBM ভিডিও নির্বাচন করুন।';
  }
  if (status === 429) {
    return 'অতিরিক্ত অনুরোধের কারণে আপলোড সাময়িকভাবে বন্ধ আছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  if (msg) {
    return `ভিডিও আপলোড ব্যর্থ হয়েছে: ${msg}`;
  }
  return 'সার্ভারে ভিডিও আপলোড করা সম্ভব হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।';
}

function buildCloudinaryVideoThumbnailUrl(cloudName: string, publicId: string, version?: number): string {
  const encodedId = publicId
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const versionPart = version ? `v${version}/` : '';
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/video/upload/so_1,w_480,h_854,c_fill,q_auto,f_jpg/${versionPart}${encodedId}.jpg`;
}

export function uploadToCloudinary(
  file: File | Blob,
  options: CloudinaryUploadOptions = {}
): Promise<CloudinaryUploadResult> {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  const isVideo = options.resourceType === 'video' || (file.type && file.type.startsWith('video/'));
  const resourceType = options.resourceType || (isVideo ? 'video' : 'auto');
  const maxSizeMB = options.maxSizeMB ?? (isVideo ? 60 : 10);

  if (!cloudName || !uploadPreset) {
    return Promise.reject(new Error('Cloudinary কনফিগারেশন পাওয়া যায়নি।'));
  }

  if (file.size > maxSizeMB * 1024 * 1024) {
    const sizeInMb = (file.size / (1024 * 1024)).toFixed(1);
    return Promise.reject(
      new Error(`ফাইলটির সাইজ (${sizeInMb}MB) অনুমোদিত সীমা (${maxSizeMB}MB) অতিক্রম করেছে।`)
    );
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);

  return new Promise<CloudinaryUploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.timeout = 600000; // 10 minutes for mobile data video uploads

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && options.onProgress) {
        const percent = event.total > 0 ? Math.round((event.loaded / event.total) * 100) : 0;
        options.onProgress(percent, event.loaded, event.total);
      }
    };

    xhr.onload = () => {
      let data: any = null;
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && data?.secure_url) {
        const publicId = String(data.public_id || '');
        const durationSeconds =
          typeof data.duration === 'number' && Number.isFinite(data.duration)
            ? Math.round(data.duration)
            : undefined;

        if (
          isVideo &&
          options.maxDurationSeconds &&
          durationSeconds &&
          durationSeconds > options.maxDurationSeconds
        ) {
          reject(
            new Error(
              `শর্ট ভিডিও/রিল সর্বোচ্চ ${options.maxDurationSeconds} সেকেন্ডের হতে পারবে (আপনার ভিডিও: ${durationSeconds} সে.)`
            )
          );
          return;
        }

        const thumbnailUrl =
          isVideo && publicId
            ? buildCloudinaryVideoThumbnailUrl(cloudName, publicId, data.version)
            : undefined;

        const originalName = (file as File).name || `${publicId || 'upload'}.${data.format || (isVideo ? 'mp4' : 'jpg')}`;

        resolve({
          downloadUrl: String(data.secure_url),
          storagePath: `cloudinary:${publicId}`,
          fileName: originalName,
          contentType: file.type || (isVideo ? `video/${data.format || 'mp4'}` : `image/${data.format || 'jpeg'}`),
          fileSizeBytes: Number(data.bytes) || file.size,
          uploadedAt: new Date().toISOString(),
          thumbnailUrl,
          durationSeconds,
          width: typeof data.width === 'number' ? data.width : undefined,
          height: typeof data.height === 'number' ? data.height : undefined,
        });
      } else {
        const serverMsg = data?.error?.message || '';
        console.error('Cloudinary upload error:', xhr.status, serverMsg || xhr.responseText);
        reject(new Error(mapCloudinaryErrorMessage(serverMsg, xhr.status)));
      }
    };

    xhr.onerror = () => {
      reject(
        new Error('Cloudinary সার্ভারে সংযোগ করা যায়নি। অনুগ্রহ করে ইন্টারনেট কানেকশন চেক করে আবার চেষ্টা করুন।')
      );
    };

    xhr.ontimeout = () => {
      reject(new Error('ভিডিও আপলোড সময়সীমা অতিক্রম করেছে (Timeout)। অনুগ্রহ করে ছোট ভিডিও দিয়ে চেষ্টা করুন।'));
    };

    xhr.onabort = () => {
      reject(new Error('ভিডিও আপলোড বাতিল করা হয়েছে।'));
    };

    xhr.send(formData);
  });
}
