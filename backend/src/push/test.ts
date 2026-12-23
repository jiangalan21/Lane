import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { userPk } from '../lib/entry.js';
import { HttpError, json, withErrors } from '../lib/http.js';
import { pickPrompt } from '../lib/prompts.js';
import { sendPush, type SubscriptionItem } from '../lib/push.js';

// POST /push/test — send a prompt to all of your devices right now.
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const result = await db.send(
    new QueryCommand({
      TableName: tableName(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :push)',
      ExpressionAttributeValues: { ':pk': userPk(userId), ':push': 'PUSH#' },
    }),
  );
  const subs = (result.Items ?? []) as SubscriptionItem[];
  if (subs.length === 0) throw new HttpError(404, 'No devices have prompts turned on');

  const prompt = pickPrompt();
  let sent = 0;
  let removed = 0;
  for (const sub of subs) {
    const outcome = await sendPush(sub, {
      title: 'Lane',
      body: prompt,
      url: `/create?prompt=${encodeURIComponent(prompt)}`,
    });
    if (outcome === 'sent') sent++;
    else {
      removed++;
      await db.send(new DeleteCommand({ TableName: tableName(), Key: { PK: sub.PK, SK: sub.SK } }));
    }
  }
  return json(200, { sent, removed });
});
