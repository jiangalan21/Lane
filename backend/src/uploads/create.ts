import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { getUserId } from '../lib/auth.js';
import { HttpError, json, parseJsonBody, withErrors } from '../lib/http.js';
import { CONTENT_TYPES, MAX_BYTES, createUploadTicket } from '../lib/media.js';
import { ulid } from '../lib/ulid.js';

// POST /uploads  { contentType, size }
// Returns two presigned POST forms (the file and its thumbnail). The browser
// sends the bytes straight to S3; they never pass through Lambda or API
// Gateway, which cap request bodies at a few MB.
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const body = parseJsonBody(event.body, event.isBase64Encoded) as Record<string, unknown>;
  const { contentType, size } = body ?? {};

  if (typeof contentType !== 'string' || !CONTENT_TYPES[contentType]) {
    throw new HttpError(400, 'Only photos (JPEG, PNG, WebP, GIF, HEIC) and videos (MP4, MOV, WebM) can be uploaded');
  }
  const type = CONTENT_TYPES[contentType];
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1) {
    throw new HttpError(400, 'size must be the file size in bytes');
  }
  // S3 enforces this limit too; checking here just gives a friendlier error.
  if (size > MAX_BYTES[type]) {
    throw new HttpError(400, `${type === 'image' ? 'Photos' : 'Videos'} can be at most ${MAX_BYTES[type] / 1024 / 1024} MB`);
  }

  return json(201, await createUploadTicket(userId, ulid(), contentType));
});
