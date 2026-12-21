import { api } from './client';

export type MediaType = 'image' | 'video';

/** What the app can upload. Must match backend/src/lib/media.ts. */
export const CONTENT_TYPES: Record<string, MediaType> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
  'image/heic': 'image',
  'image/heif': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
};
const MB = 1024 * 1024;
export const MAX_BYTES: Record<MediaType, number> = { image: 15 * MB, video: 100 * MB };
export const MAX_MEDIA = 4;
const THUMB_SIZE = 640;

/** Sent with a new entry once its files are uploaded. */
export interface MediaInput {
  id: string;
  contentType: string;
  hasThumb: boolean;
}

interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

interface UploadTicket {
  id: string;
  type: MediaType;
  original: PresignedPost;
  thumb: PresignedPost;
}

/** Some systems leave file.type empty for HEIC; fall back to the extension. */
export function contentTypeOf(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext === 'heic' ? 'image/heic' : ext === 'heif' ? 'image/heif' : ext === 'mov' ? 'video/quicktime' : '';
}

/** Returns why a file can't be added, or null if it's fine. */
export function checkFile(file: File): string | null {
  const type = CONTENT_TYPES[contentTypeOf(file)];
  if (!type) return `${file.name}: only photos and videos can be added`;
  if (file.size > MAX_BYTES[type]) {
    return `${file.name}: ${type === 'image' ? 'photos' : 'videos'} can be at most ${MAX_BYTES[type] / MB} MB`;
  }
  return null;
}

const canvasToJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));

const drawScaled = (source: CanvasImageSource, width: number, height: number) => {
  const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvasToJpeg(canvas);
};

/** A frame from about a second in, drawn small. */
const videoThumbnail = (file: File) =>
  new Promise<Blob | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (blob: Blob | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    const timer = setTimeout(() => done(null), 8000);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, (video.duration || 0) / 2);
    };
    video.onseeked = () => {
      drawScaled(video, video.videoWidth, video.videoHeight).then(done, () => done(null));
    };
    video.onerror = () => done(null);
    video.src = url;
  });

/**
 * Makes a small JPEG for the feed, in the browser, so the server never has
 * to resize anything. Returns null when the browser can't decode the file
 * (for example HEIC outside Safari); the app then shows the original.
 */
export async function makeThumbnail(file: File): Promise<Blob | null> {
  try {
    if (CONTENT_TYPES[contentTypeOf(file)] === 'video') return await videoThumbnail(file);
    const bitmap = await createImageBitmap(file);
    const blob = await drawScaled(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    return blob;
  } catch {
    return null;
  }
}

/** Sends a file to S3 with a presigned POST form, reporting progress. */
function postToS3(post: PresignedPost, file: Blob, onProgress?: (fraction: number) => void) {
  const form = new FormData();
  for (const [k, v] of Object.entries(post.fields)) form.append(k, v);
  form.append('file', file); // S3 requires the file to be the last field
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', post.url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(xhr.status === 400 ? 'The file was refused by storage' : `Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error('Upload failed: check your connection'));
    xhr.send(form);
  });
}

/**
 * Uploads one photo or video: ask the API for a presigned form, then send
 * the bytes straight to S3. They never pass through Lambda.
 */
export async function uploadMedia(file: File, onProgress?: (fraction: number) => void): Promise<MediaInput> {
  const contentType = contentTypeOf(file);
  const [ticket, thumb] = await Promise.all([
    api<UploadTicket>('/uploads', { method: 'POST', body: JSON.stringify({ contentType, size: file.size }) }),
    makeThumbnail(file),
  ]);
  await postToS3(ticket.original, file, onProgress);
  if (thumb) await postToS3(ticket.thumb, thumb);
  return { id: ticket.id, contentType, hasThumb: thumb !== null };
}
