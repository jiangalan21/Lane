import { DeleteCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { db, tableName } from '../lib/db.js';
import { pickPrompt } from '../lib/prompts.js';
import { localTime, sendPush, shouldSend, type SubscriptionItem } from '../lib/push.js';

/** Sends at a time; each waits on the push service, so overlap them. */
const PARALLEL = 10;

/**
 * Runs every hour from EventBridge Scheduler (not through API Gateway, so
 * there's no user and no HTTP). Walks every subscription in the sparse push
 * index and sends today's prompt to the ones whose random hour has come.
 */
export const handler = async () => {
  const now = new Date();
  const counts = { checked: 0, sent: 0, removed: 0, failed: 0 };

  const sendOne = async (sub: SubscriptionItem) => {
    const prompt = pickPrompt();
    try {
      const outcome = await sendPush(sub, {
        title: 'Lane',
        body: prompt,
        url: `/create?prompt=${encodeURIComponent(prompt)}`,
      });
      if (outcome === 'gone') {
        counts.removed++;
        await db.send(new DeleteCommand({ TableName: tableName(), Key: { PK: sub.PK, SK: sub.SK } }));
      } else {
        counts.sent++;
        await db.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: { PK: sub.PK, SK: sub.SK },
            UpdateExpression: 'SET lastSentOn = :d',
            ExpressionAttributeValues: { ':d': localTime(now, sub.timeZone).date },
          }),
        );
      }
    } catch (err) {
      // One bad subscription shouldn't stop everyone else's prompt.
      counts.failed++;
      console.error('Push failed', sub.SK, err);
    }
  };
  let cursor: Record<string, unknown> | undefined;

  do {
    const page = await db.send(
      new QueryCommand({
        TableName: tableName(),
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :push',
        ExpressionAttributeValues: { ':push': 'PUSH' },
        ExclusiveStartKey: cursor,
      }),
    );
    cursor = page.LastEvaluatedKey;

    const due = ((page.Items ?? []) as SubscriptionItem[]).filter((sub) => {
      counts.checked++;
      return shouldSend(now, sub.timeZone, sub.lastSentOn);
    });
    // Ten at a time: one by one, a few hundred phones would hit the timeout.
    for (let i = 0; i < due.length; i += PARALLEL) {
      await Promise.all(due.slice(i, i + PARALLEL).map((sub) => sendOne(sub)));
    }
  } while (cursor);

  console.log(JSON.stringify({ msg: 'send-prompts done', ...counts }));
  return counts;
};
