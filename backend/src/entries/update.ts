import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { entrySk, parseEntryPatch, toEntry, userPk, type EntryItem } from '../lib/entry.js';
import { HttpError, json, parseJsonBody, withErrors } from '../lib/http.js';
import { entryIdParam } from '../lib/params.js';

// PUT /entries/{id} — send any of title, mood, answers (media is fixed once saved)
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const id = entryIdParam(event);
  const patch = parseEntryPatch(parseJsonBody(event.body, event.isBase64Encoded));

  const fields = { ...patch, updatedAt: new Date().toISOString() };
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const sets = Object.entries(fields).map(([field, value]) => {
    names[`#${field}`] = field;
    values[`:${field}`] = value;
    return `#${field} = :${field}`;
  });

  try {
    const result = await db.send(
      new UpdateCommand({
        TableName: tableName(),
        Key: { PK: userPk(userId), SK: entrySk(id) },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        // Only edit an entry that exists; otherwise DynamoDB would create one.
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      }),
    );
    return json(200, await toEntry(userId, result.Attributes as EntryItem));
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) throw new HttpError(404, 'Entry not found');
    throw err;
  }
});
