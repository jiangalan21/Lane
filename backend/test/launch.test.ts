import { beforeEach, describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { BatchWriteCommand, DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { DeleteObjectsCommand, ListObjectVersionsCommand, S3Client } from '@aws-sdk/client-s3';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import {
  AdminDeleteUserCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider';

const { handler: feedback } = await import('../src/feedback/create.js');
const { handler: deleteAccount } = await import('../src/account/delete.js');
const { anonymous, call, event } = await import('./helpers.js');

const ddb = mockClient(DynamoDBDocumentClient);
const s3 = mockClient(S3Client);
const sns = mockClient(SNSClient);
const cognito = mockClient(CognitoIdentityProviderClient);

const withUsername = (over = {}) => {
  const e = event(over);
  (e.requestContext as unknown as { authorizer: { jwt: { claims: Record<string, string> } } }).authorizer.jwt.claims.username = 'uuid-dev';
  return e;
};

beforeEach(() => {
  ddb.reset();
  s3.reset();
  sns.reset();
  cognito.reset();
  process.env.TABLE_NAME = 'entries';
  process.env.MEDIA_BUCKET = 'media';
  process.env.FEEDBACK_TOPIC_ARN = 'arn:aws:sns:us-east-2:123:alerts';
  process.env.USER_POOL_ID = 'pool';
});

describe('POST /feedback', () => {
  it('saves it apart from entries and emails it', async () => {
    ddb.on(PutCommand).resolves({});
    sns.on(PublishCommand).resolves({});
    const res = await call(feedback, event({ body: JSON.stringify({ message: '  Albums please  ' }) }));
    expect(res.status).toBe(201);
    const item = ddb.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item).toMatchObject({ PK: 'FEEDBACK', userId: 'dev', message: 'Albums please' });
    expect(item.SK).toMatch(/^FB#/);
    expect(sns.commandCalls(PublishCommand)[0].args[0].input).toMatchObject({
      TopicArn: 'arn:aws:sns:us-east-2:123:alerts',
      Subject: 'New Lane feedback',
    });
  });

  it('still succeeds if the email fails', async () => {
    ddb.on(PutCommand).resolves({});
    sns.on(PublishCommand).rejects(new Error('sns down'));
    expect((await call(feedback, event({ body: JSON.stringify({ message: 'hi' }) }))).status).toBe(201);
  });

  it.each([[{}], [{ message: '   ' }], [{ message: 'x'.repeat(2001) }], [{ message: 5 }]])('rejects %j', async (body) => {
    expect((await call(feedback, event({ body: JSON.stringify(body) }))).status).toBe(400);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('needs sign-in', async () => {
    expect((await call(feedback, anonymous({ body: JSON.stringify({ message: 'hi' }) }))).status).toBe(401);
  });
});

describe('DELETE /account', () => {
  it('deletes every file version, every item, then the sign-in', async () => {
    s3.on(ListObjectVersionsCommand)
      .resolvesOnce({
        Versions: [{ Key: 'users/dev/a/original', VersionId: 'v1' }],
        DeleteMarkers: [{ Key: 'users/dev/b/original', VersionId: 'm1' }],
        IsTruncated: true,
        NextKeyMarker: 'k',
        NextVersionIdMarker: 'vm',
      })
      .resolvesOnce({ Versions: [{ Key: 'users/dev/a/thumb.jpg', VersionId: 'v2' }], IsTruncated: false });
    s3.on(DeleteObjectsCommand).resolves({});
    const keys = Array.from({ length: 30 }, (_, i) => ({ PK: 'USER#dev', SK: `ENTRY#${i}` }));
    ddb.on(QueryCommand).resolves({ Items: keys });
    ddb
      .on(BatchWriteCommand)
      .resolvesOnce({ UnprocessedItems: { entries: [{ DeleteRequest: { Key: keys[0] } }] } })
      .resolves({});
    cognito.on(AdminDeleteUserCommand).resolves({});

    const res = await call(deleteAccount, withUsername());
    expect(res).toEqual({ status: 200, body: { deleted: true } });

    const lists = s3.commandCalls(ListObjectVersionsCommand).map((c) => c.args[0].input);
    expect(lists[0]).toMatchObject({ Bucket: 'media', Prefix: 'users/dev/' });
    expect(lists[1]).toMatchObject({ KeyMarker: 'k', VersionIdMarker: 'vm' });
    expect(s3.commandCalls(DeleteObjectsCommand)[0].args[0].input.Delete?.Objects).toEqual([
      { Key: 'users/dev/a/original', VersionId: 'v1' },
      { Key: 'users/dev/b/original', VersionId: 'm1' },
    ]);

    expect(ddb.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toEqual({ ':pk': 'USER#dev' });
    // 25 + 5, plus one retry for the item DynamoDB handed back.
    const batches = ddb.commandCalls(BatchWriteCommand).map((c) => c.args[0].input.RequestItems!.entries.length);
    expect(batches).toEqual([25, 1, 5]);

    expect(cognito.commandCalls(AdminDeleteUserCommand)[0].args[0].input).toEqual({ UserPoolId: 'pool', Username: 'uuid-dev' });
  });

  it('is fine if the sign-in is already gone', async () => {
    s3.on(ListObjectVersionsCommand).resolves({ IsTruncated: false });
    ddb.on(QueryCommand).resolves({ Items: [] });
    cognito.on(AdminDeleteUserCommand).rejects(new UserNotFoundException({ message: 'gone', $metadata: {} }));
    expect((await call(deleteAccount, withUsername())).status).toBe(200);
  });

  it('keeps the sign-in if deleting data fails, so it can be retried', async () => {
    s3.on(ListObjectVersionsCommand).rejects(new Error('s3 down'));
    expect((await call(deleteAccount, withUsername())).status).toBe(500);
    expect(cognito.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
  });

  it('needs sign-in', async () => {
    expect((await call(deleteAccount, anonymous())).status).toBe(401);
  });
});
