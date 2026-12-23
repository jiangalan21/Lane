import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { userPk } from '../lib/entry.js';
import { HttpError, json, parseJsonBody, withErrors } from '../lib/http.js';
import { pushSk } from '../lib/push.js';

// DELETE /push/subscriptions  { endpoint } — stop prompts on this device.
// Deleting something already gone is fine: the result is the same.
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const { endpoint } = (parseJsonBody(event.body, event.isBase64Encoded) ?? {}) as Record<string, unknown>;
  if (typeof endpoint !== 'string' || !endpoint) throw new HttpError(400, 'endpoint is required');

  await db.send(
    new DeleteCommand({ TableName: tableName(), Key: { PK: userPk(userId), SK: pushSk(endpoint) } }),
  );
  return json(204);
});
