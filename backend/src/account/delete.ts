import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { BatchWriteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { DeleteObjectsCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import { AdminDeleteUserCommand, CognitoIdentityProviderClient, UserNotFoundException } from '@aws-sdk/client-cognito-identity-provider';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { userPk } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';
import { bucketName, s3 } from '../lib/media.js';

const cognito = new CognitoIdentityProviderClient({});

type Claims = Record<string, unknown>;
const claimsOf = (event: APIGatewayProxyEventV2) =>
  ((event.requestContext as { authorizer?: { jwt?: { claims?: Claims } } }).authorizer?.jwt?.claims ?? {}) as Claims;

/** Every table item under the user: entries and push subscriptions. */
async function deleteItems(userId: string) {
  let removed = 0;
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName: tableName(),
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': userPk(userId) },
        ProjectionExpression: 'PK, SK',
        ExclusiveStartKey: cursor,
      }),
    );
    cursor = page.LastEvaluatedKey;
    const keys = (page.Items ?? []) as { PK: string; SK: string }[];
    // BatchWrite takes 25 at a time and may hand some back to retry.
    for (let i = 0; i < keys.length; i += 25) {
      let requests = keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } }));
      for (let attempt = 0; requests.length > 0; attempt++) {
        if (attempt > 5) throw new Error('DynamoDB kept returning unprocessed deletes');
        if (attempt > 0) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
        const res = await db.send(new BatchWriteCommand({ RequestItems: { [tableName()]: requests } }));
        requests = (res.UnprocessedItems?.[tableName()] ?? []) as typeof requests;
      }
    }
    removed += keys.length;
  } while (cursor);
  return removed;
}

/**
 * Every version of every file under users/<sub>/. The bucket is versioned,
 * so a plain delete would only hide files for 30 days; deleting each version
 * (and the delete markers) removes them for good, right away.
 */
async function deleteFiles(userId: string) {
  let removed = 0;
  let keyMarker: string | undefined;
  let versionMarker: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectVersionsCommand({
        Bucket: bucketName(),
        Prefix: `users/${userId}/`,
        KeyMarker: keyMarker,
        VersionIdMarker: versionMarker,
      }),
    );
    const objects = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]
      .filter((v) => v.Key)
      .map((v) => ({ Key: v.Key!, VersionId: v.VersionId }));
    if (objects.length > 0) {
      const res = await s3.send(
        new DeleteObjectsCommand({ Bucket: bucketName(), Delete: { Objects: objects, Quiet: true } }),
      );
      if (res.Errors?.length) throw new Error(`Could not delete ${res.Errors.length} files`);
      removed += objects.length;
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker);
  return removed;
}

/**
 * DELETE /account — erases the caller: their entries, photos, push
 * subscriptions, and finally their sign-in. The account goes last, so if
 * anything fails midway the person can sign in and try again.
 */
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  // Cognito's own name for the user (for email sign-in pools, a UUID).
  const username = claimsOf(event).username;
  if (typeof username !== 'string' || !username) throw new HttpError(401, 'Unauthorized');

  const files = await deleteFiles(userId);
  const items = await deleteItems(userId);
  try {
    await cognito.send(new AdminDeleteUserCommand({ UserPoolId: process.env.USER_POOL_ID, Username: username }));
  } catch (err) {
    if (!(err instanceof UserNotFoundException)) throw err;
  }
  console.log(JSON.stringify({ msg: 'account deleted', userId, items, files }));
  return json(200, { deleted: true });
});
