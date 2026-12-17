import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { toEntry, userPk, type EntryItem } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const encodeCursor = (key: Record<string, unknown>) =>
  Buffer.from(JSON.stringify(key)).toString('base64url');

const decodeCursor = (cursor: string, pk: string): Record<string, unknown> => {
  try {
    const key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (key?.PK === pk && typeof key.SK === 'string') return { PK: key.PK, SK: key.SK };
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Invalid cursor');
};

const parseLimit = (raw: string | undefined): number => {
  if (raw === undefined) return DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'limit must be a positive integer');
  return Math.min(n, MAX_LIMIT);
};

// GET /entries?limit=20&cursor=...
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const pk = userPk(getUserId(event));
  const limit = parseLimit(event.queryStringParameters?.limit);
  const cursor = event.queryStringParameters?.cursor;

  const result = await db.send(
    new QueryCommand({
      TableName: tableName(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :entry)',
      ExpressionAttributeValues: { ':pk': pk, ':entry': 'ENTRY#' },
      ScanIndexForward: false, // newest first: ULIDs sort by time
      Limit: limit,
      ExclusiveStartKey: cursor ? decodeCursor(cursor, pk) : undefined,
    }),
  );

  return json(200, {
    entries: ((result.Items ?? []) as EntryItem[]).map(toEntry),
    nextCursor: result.LastEvaluatedKey ? encodeCursor(result.LastEvaluatedKey) : null,
  });
});
