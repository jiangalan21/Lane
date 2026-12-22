import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { entrySk, toEntry, userPk, type EntryItem } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';
import { entryIdParam } from '../lib/params.js';

// GET /entries/{id}
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const id = entryIdParam(event);

  const result = await db.send(
    new GetCommand({ TableName: tableName(), Key: { PK: userPk(userId), SK: entrySk(id) } }),
  );
  if (!result.Item) throw new HttpError(404, 'Entry not found');

  return json(200, await toEntry(userId, result.Item as EntryItem));
});
