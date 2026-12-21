import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { entrySk, userPk, type EntryItem } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';
import { entryIdParam } from '../lib/params.js';
import { deleteMedia } from '../lib/media.js';

// DELETE /entries/{id}
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const id = entryIdParam(event);

  let deleted: EntryItem | undefined;
  try {
    const result = await db.send(
      new DeleteCommand({
        TableName: tableName(),
        Key: { PK: userPk(userId), SK: entrySk(id) },
        ConditionExpression: 'attribute_exists(PK)',
        // Hand back what was deleted so we know which files to remove.
        ReturnValues: 'ALL_OLD',
      }),
    );
    deleted = result.Attributes as EntryItem | undefined;
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) throw new HttpError(404, 'Entry not found');
    throw err;
  }
  // The entry is already gone, so a failure here only leaves stray files.
  // Log it rather than fail a delete that worked.
  try {
    await deleteMedia(userId, deleted?.media ?? []);
  } catch (err) {
    console.error('Failed to delete media for entry', id, err);
  }
  return json(204);
});
