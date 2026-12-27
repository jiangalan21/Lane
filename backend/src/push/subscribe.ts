import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { userPk } from '../lib/entry.js';
import { json, parseJsonBody, withErrors } from '../lib/http.js';
import { parseSubscription, pushSk } from '../lib/push.js';

// POST /push/subscriptions — the browser's PushSubscription + its time zone.
// Saving the same device again just refreshes it (and keeps lastSentOn, so
// re-enabling doesn't trigger a second prompt the same day).
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const sub = parseSubscription(parseJsonBody(event.body, event.isBase64Encoded));
  const sk = pushSk(sub.endpoint);

  await db.send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { PK: userPk(userId), SK: sk },
      UpdateExpression:
        'SET GSI1PK = :gsi, GSI1SK = :gsisk, endpoint = :endpoint, #keys = :keys, #tz = :tz, createdAt = if_not_exists(createdAt, :now)',
      // keys and timeZone are DynamoDB reserved words, so they go through #names.
      ExpressionAttributeNames: { '#keys': 'keys', '#tz': 'timeZone' },
      ExpressionAttributeValues: {
        ':gsi': 'PUSH',
        ':gsisk': `${userId}#${sk.slice('PUSH#'.length)}`,
        ':endpoint': sub.endpoint,
        ':keys': sub.keys,
        ':tz': sub.timeZone,
        ':now': new Date().toISOString(),
      },
    }),
  );
  return json(201, { subscribed: true, timeZone: sub.timeZone });
});
