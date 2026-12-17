import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { entrySk, userPk } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';
import { entryIdParam } from '../lib/params.js';

// DELETE /entries/{id}
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const id = entryIdParam(event);

  try {
    await db.send(
      new DeleteCommand({
        TableName: tableName(),
        Key: { PK: userPk(userId), SK: entrySk(id) },
        ConditionExpression: 'attribute_exists(PK)',
      }),
    );
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) throw new HttpError(404, 'Entry not found');
    throw err;
  }
  return json(204);
});
