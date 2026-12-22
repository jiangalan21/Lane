import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createPresignedPost, type PresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { HttpError } from './http.js';
import { isUlid } from './ulid.js';

export const s3 = new S3Client({});

export const bucketName = () => {
  const name = process.env.MEDIA_BUCKET;
  if (!name) throw new Error('MEDIA_BUCKET is not set');
  return name;
};

export type MediaType = 'image' | 'video';

/** What the browser can upload, and what kind of media each one is. */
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
export const MAX_THUMB_BYTES = 512 * 1024;
export const MAX_MEDIA = 4;

/** How long an upload form stays usable. */
export const UPLOAD_TTL_SECONDS = 15 * 60;

/** Stored on the entry. Keys are derived from these, never sent by the client. */
export interface Media {
  id: string;
  type: MediaType;
  contentType: string;
  hasThumb: boolean;
}

/** Returned by the API: the stored media plus short-lived read links. */
export interface MediaView extends Media {
  url: string;
  thumbUrl: string | null;
}

// Every key lives under the owner's folder. The user id comes from the
// verified token, so nobody can read or attach another person's files.
export const originalKey = (userId: string, id: string) => `users/${userId}/${id}/original`;
export const thumbKey = (userId: string, id: string) => `users/${userId}/${id}/thumb.jpg`;
export const mediaKeys = (userId: string, m: Media) =>
  m.hasThumb ? [originalKey(userId, m.id), thumbKey(userId, m.id)] : [originalKey(userId, m.id)];

// New uploads are tagged pending. A lifecycle rule deletes pending objects
// after a day, so files from an entry you never saved clean themselves up.
// Saving the entry removes the tag.
export const PENDING_TAGGING =
  '<Tagging><TagSet><Tag><Key>state</Key><Value>pending</Value></Tag></TagSet></Tagging>';

// Keys never change contents (a new upload gets a new id), so browsers can
// cache them for good.
const OBJECT_CACHE_CONTROL = 'private, max-age=31536000, immutable';

const presignPost = (key: string, contentType: string, maxBytes: number): Promise<PresignedPost> =>
  createPresignedPost(s3, {
    Bucket: bucketName(),
    Key: key,
    // A presigned POST lets S3 itself enforce these: the wrong type or a
    // file over the limit is refused before it's stored.
    Conditions: [['content-length-range', 1, maxBytes]],
    Fields: {
      'Content-Type': contentType,
      'Cache-Control': OBJECT_CACHE_CONTROL,
      tagging: PENDING_TAGGING,
    },
    Expires: UPLOAD_TTL_SECONDS,
  });

export interface UploadTicket {
  id: string;
  type: MediaType;
  original: PresignedPost;
  thumb: PresignedPost;
}

export const createUploadTicket = async (
  userId: string,
  id: string,
  contentType: string,
): Promise<UploadTicket> => {
  const type = CONTENT_TYPES[contentType];
  const [original, thumb] = await Promise.all([
    presignPost(originalKey(userId, id), contentType, MAX_BYTES[type]),
    presignPost(thumbKey(userId, id), 'image/jpeg', MAX_THUMB_BYTES),
  ]);
  return { id, type, original, thumb };
};

/** Validates the media list on a new entry. */
export const parseMedia = (value: unknown): Media[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'media must be a list');
  if (value.length > MAX_MEDIA) throw new HttpError(400, `An entry can have at most ${MAX_MEDIA} photos or videos`);
  const seen = new Set<string>();
  return value.map((m) => {
    if (typeof m !== 'object' || m === null) throw new HttpError(400, 'Each media item must be an object');
    const { id, contentType, hasThumb } = m as Record<string, unknown>;
    if (typeof id !== 'string' || !isUlid(id) || seen.has(id)) throw new HttpError(400, 'Invalid media id');
    if (typeof contentType !== 'string' || !CONTENT_TYPES[contentType]) {
      throw new HttpError(400, 'Unsupported media type');
    }
    seen.add(id);
    return { id, type: CONTENT_TYPES[contentType], contentType, hasThumb: hasThumb === true };
  });
};

/**
 * Marks uploads as belonging to a saved entry by clearing the pending tag.
 * This also proves each file was really uploaded: S3 answers NoSuchKey if not.
 */
export const claimMedia = async (userId: string, media: Media[]) => {
  const keys = media.flatMap((m) => mediaKeys(userId, m));
  try {
    await Promise.all(
      keys.map((Key) =>
        s3.send(
          new PutObjectTaggingCommand({ Bucket: bucketName(), Key, Tagging: { TagSet: [] } }),
        ),
      ),
    );
  } catch (err) {
    // NoSuchKey: the file was never uploaded (or its pending copy expired).
    // AccessDenied is how S3 reports the same thing if the role can't list
    // the bucket; treat it alike rather than as a server error.
    if (err instanceof S3ServiceException && (err.name === 'NoSuchKey' || err.name === 'AccessDenied')) {
      if (err.name === 'AccessDenied') console.warn('AccessDenied claiming media; treating as missing', keys);
      throw new HttpError(400, 'A photo or video was not uploaded. Try adding it again.');
    }
    throw err;
  }
};

/** Deletes an entry's files. Versioning keeps a copy for 30 days. */
export const deleteMedia = async (userId: string, media: Media[]) => {
  const keys = media.flatMap((m) => mediaKeys(userId, m));
  if (keys.length === 0) return;
  await s3.send(
    new DeleteObjectsCommand({
      Bucket: bucketName(),
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }),
  );
};

export const READ_URL_TTL_SECONDS = 2 * 60 * 60;
const HOUR_MS = 60 * 60 * 1000;

/**
 * A short-lived read link. Signing is local math, not a call to S3.
 * The signing time is rounded down to the hour, so the same file gets the
 * same URL for an hour and the browser's cache keeps working across
 * refetches. Every link stays valid for at least another hour.
 */
export const readUrl = (key: string, now = Date.now()) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: bucketName(), Key: key }), {
    expiresIn: READ_URL_TTL_SECONDS,
    signingDate: new Date(Math.floor(now / HOUR_MS) * HOUR_MS),
  });

export const toMediaView = async (userId: string, m: Media): Promise<MediaView> => {
  const [url, thumbUrl] = await Promise.all([
    readUrl(originalKey(userId, m.id)),
    m.hasThumb ? readUrl(thumbKey(userId, m.id)) : Promise.resolve(null),
  ]);
  return { ...m, url, thumbUrl };
};
