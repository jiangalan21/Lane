import { beforeEach, describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DeleteObjectsCommand, NoSuchKey, PutObjectTaggingCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { handler as upload } from '../src/uploads/create.js';
import { handler as create } from '../src/entries/create.js';
import { handler as list } from '../src/entries/list.js';
import { handler as get } from '../src/entries/get.js';
import { handler as update } from '../src/entries/update.js';
import { handler as remove } from '../src/entries/delete.js';
import { readUrl } from '../src/lib/media.js';
import { anonymous, call, event } from './helpers.js';

const ddb = mockClient(DynamoDBDocumentClient);
const s3 = mockClient(S3Client);

const ID = '01JF0000000000000000000000';
const PHOTO = '01JF1111111111111111111111';
const VIDEO = '01JF2222222222222222222222';
const media = [
  { id: PHOTO, type: 'image', contentType: 'image/jpeg', hasThumb: true },
  { id: VIDEO, type: 'video', contentType: 'video/mp4', hasThumb: false },
];
const item = {
  PK: 'USER#dev',
  SK: `ENTRY#${ID}`,
  id: ID,
  title: 'Beach',
  mood: '🌊',
  answers: { q: 'a' },
  media,
  createdAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
};

beforeEach(() => {
  ddb.reset();
  s3.reset();
});

describe('POST /uploads', () => {
  it('returns presigned POST forms under the caller’s folder', async () => {
    const res = await call(upload, event({ body: JSON.stringify({ contentType: 'video/mp4', size: 5_000_000 }) }));

    expect(res.status).toBe(201);
    expect(res.body.type).toBe('video');
    const { original, thumb } = res.body;
    expect(original.url).toContain('lane-media-test');
    expect(original.fields.key).toBe(`users/dev/${res.body.id}/original`);
    expect(original.fields['Content-Type']).toBe('video/mp4');
    expect(original.fields.tagging).toContain('<Value>pending</Value>');
    expect(thumb.fields.key).toBe(`users/dev/${res.body.id}/thumb.jpg`);
    expect(thumb.fields['Content-Type']).toBe('image/jpeg');

    // The signed policy is what S3 checks: the size cap is baked in.
    const policy = JSON.parse(Buffer.from(original.fields.Policy, 'base64').toString());
    expect(policy.conditions).toContainEqual(['content-length-range', 1, 100 * 1024 * 1024]);
    expect(policy.conditions).toContainEqual({ key: original.fields.key });
  });

  it.each([
    [{ contentType: 'application/pdf', size: 10 }, 400],
    [{ contentType: 'image/png' }, 400],
    [{ contentType: 'image/png', size: 16 * 1024 * 1024 }, 400],
    [{ contentType: 'video/quicktime', size: 101 * 1024 * 1024 }, 400],
  ])('rejects %j', async (body, status) => {
    expect((await call(upload, event({ body: JSON.stringify(body) }))).status).toBe(status);
  });

  it('needs sign-in', async () => {
    const res = await call(upload, anonymous({ body: JSON.stringify({ contentType: 'image/png', size: 1 }) }));
    expect(res.status).toBe(401);
  });
});

describe('POST /entries with media', () => {
  it('claims each upload, then stores the entry', async () => {
    s3.on(PutObjectTaggingCommand).resolves({});
    ddb.on(PutCommand).resolves({});
    const body = {
      title: 'Beach',
      mood: '🌊',
      media: [
        { id: PHOTO, contentType: 'image/jpeg', hasThumb: true },
        { id: VIDEO, contentType: 'video/mp4' },
      ],
    };
    const res = await call(create, event({ body: JSON.stringify(body) }));

    expect(res.status).toBe(201);
    const tagged = s3.commandCalls(PutObjectTaggingCommand).map((c) => c.args[0].input.Key);
    expect(tagged.sort()).toEqual(
      [`users/dev/${PHOTO}/original`, `users/dev/${PHOTO}/thumb.jpg`, `users/dev/${VIDEO}/original`].sort(),
    );
    expect(ddb.commandCalls(PutCommand)[0].args[0].input.Item?.media).toEqual(media);
    expect(res.body.media[0].url).toContain(`users/dev/${PHOTO}/original`);
    expect(res.body.media[1].thumbUrl).toBeNull();
  });

  it('refuses media that was never uploaded', async () => {
    s3.on(PutObjectTaggingCommand).rejects(new NoSuchKey({ message: 'missing', $metadata: {} }));
    const body = { title: 't', mood: 'm', media: [{ id: PHOTO, contentType: 'image/png' }] };
    const res = await call(create, event({ body: JSON.stringify(body) }));
    expect(res.status).toBe(400);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('treats AccessDenied on a missing upload as a 400, not a 500', async () => {
    s3.on(PutObjectTaggingCommand).rejects(
      new S3ServiceException({ name: 'AccessDenied', $fault: 'client', message: 'denied', $metadata: {} }),
    );
    const body = { title: 't', mood: 'm', media: [{ id: PHOTO, contentType: 'image/png' }] };
    expect((await call(create, event({ body: JSON.stringify(body) }))).status).toBe(400);
  });

  it.each([
    [[{ id: '../../other', contentType: 'image/png' }], 'Invalid media id'],
    [[{ id: PHOTO, contentType: 'text/html' }], 'Unsupported media type'],
    [[{ id: PHOTO, contentType: 'image/png' }, { id: PHOTO, contentType: 'image/png' }], 'Invalid media id'],
    [Array.from({ length: 5 }, () => ({ id: PHOTO, contentType: 'image/png' })), 'An entry can have at most 4 photos or videos'],
  ])('validates media %#', async (m, error) => {
    const res = await call(create, event({ body: JSON.stringify({ title: 't', mood: 'm', media: m }) }));
    expect(res).toEqual({ status: 400, body: { error } });
    expect(s3.commandCalls(PutObjectTaggingCommand)).toHaveLength(0);
  });

  it("can't change media with PUT yet", async () => {
    const res = await call(update, event({ pathParameters: { id: ID }, body: JSON.stringify({ media: [] }) }));
    expect(res.status).toBe(400);
  });
});

describe('reading entries with media', () => {
  it('lists light summaries with a cover thumbnail', async () => {
    ddb.on(QueryCommand).resolves({ Items: [item, { ...item, id: VIDEO, media: undefined }] });
    const res = await call(list, event());

    const [withPhoto, plain] = res.body.entries;
    expect(withPhoto).not.toHaveProperty('answers');
    expect(withPhoto).toMatchObject({ mediaCount: 2, cover: { type: 'image' } });
    expect(withPhoto.cover.thumbUrl).toContain(`users/dev/${PHOTO}/thumb.jpg`);
    expect(plain).toMatchObject({ mediaCount: 0, cover: null });
    expect(ddb.commandCalls(QueryCommand)[0].args[0].input.ProjectionExpression).not.toContain('answers');
  });

  it('returns every file with a read link on GET /entries/{id}', async () => {
    ddb.on(GetCommand).resolves({ Item: item });
    const res = await call(get, event({ pathParameters: { id: ID } }));
    expect(res.body.answers).toEqual({ q: 'a' });
    expect(res.body.media).toHaveLength(2);
    expect(res.body.media[0]).toMatchObject({ id: PHOTO, type: 'image' });
    expect(res.body.media[0].url).toMatch(/X-Amz-Signature=/);
    expect(res.body).not.toHaveProperty('PK');
  });

  it('gives the same link for the same file within the hour, so browsers can cache it', async () => {
    const t = Date.parse('2026-12-21T10:05:00Z');
    const a = await readUrl('users/dev/x/original', t);
    const b = await readUrl('users/dev/x/original', t + 40 * 60_000);
    const c = await readUrl('users/dev/x/original', t + 60 * 60_000);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toContain('X-Amz-Expires=7200');
  });
});

describe('DELETE /entries/{id} with media', () => {
  it('removes the files too', async () => {
    ddb.on(DeleteCommand).resolves({ Attributes: item });
    s3.on(DeleteObjectsCommand).resolves({});
    const res = await call(remove, event({ pathParameters: { id: ID } }));

    expect(res.status).toBe(204);
    expect(ddb.commandCalls(DeleteCommand)[0].args[0].input.ReturnValues).toBe('ALL_OLD');
    const keys = s3.commandCalls(DeleteObjectsCommand)[0].args[0].input.Delete?.Objects?.map((o) => o.Key);
    expect(keys).toEqual([`users/dev/${PHOTO}/original`, `users/dev/${PHOTO}/thumb.jpg`, `users/dev/${VIDEO}/original`]);
  });

  it('still succeeds if removing files fails', async () => {
    ddb.on(DeleteCommand).resolves({ Attributes: item });
    s3.on(DeleteObjectsCommand).rejects(new Error('s3 down'));
    expect((await call(remove, event({ pathParameters: { id: ID } }))).status).toBe(204);
  });
});
