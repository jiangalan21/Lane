import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { entrySk, parseEntryInput, toEntry, userPk, type EntryItem } from '../lib/entry.js';
import { json, parseJsonBody, withErrors } from '../lib/http.js';
import { claimMedia } from '../lib/media.js';
import { ulid } from '../lib/ulid.js';

// POST /entries
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const input = parseEntryInput(parseJsonBody(event.body, event.isBase64Encoded));

  // Confirm the uploads exist and stop the cleanup rule from deleting them.
  await claimMedia(userId, input.media);

  const now = new Date();
  const id = ulid(now.getTime());
  const item: EntryItem = {
    PK: userPk(userId),
    SK: entrySk(id),
    id,
    ...input,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  await db.send(
    new PutCommand({
      TableName: tableName(),
      Item: item,
      // Never overwrite an existing entry, even on an id collision.
      ConditionExpression: 'attribute_not_exists(PK)',
    }),
  );

  return json(201, await toEntry(userId, item));
});
