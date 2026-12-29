import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { getUserId } from '../lib/auth.js';
import { db, tableName } from '../lib/db.js';
import { HttpError, json, parseJsonBody, withErrors } from '../lib/http.js';
import { ulid } from '../lib/ulid.js';

export const MAX_FEEDBACK = 2000;
const sns = new SNSClient({});

/**
 * POST /feedback { message } — a suggestion from the Profile page.
 * Kept in the table (PK = FEEDBACK, so it never mixes with anyone's entries)
 * and emailed to the owner through the alerts topic.
 */
export const handler = withErrors(async (event: APIGatewayProxyEventV2) => {
  const userId = getUserId(event);
  const body = parseJsonBody(event.body, event.isBase64Encoded);
  const raw = (body as { message?: unknown } | null)?.message;
  if (typeof raw !== 'string' || !raw.trim()) throw new HttpError(400, 'Write something first');
  const message = raw.trim();
  if (message.length > MAX_FEEDBACK) throw new HttpError(400, `Keep it under ${MAX_FEEDBACK} characters`);

  const id = ulid();
  const createdAt = new Date().toISOString();
  await db.send(
    new PutCommand({
      TableName: tableName(),
      Item: { PK: 'FEEDBACK', SK: `FB#${id}`, id, userId, message, createdAt },
    }),
  );

  const topicArn = process.env.FEEDBACK_TOPIC_ARN;
  if (topicArn) {
    // Best effort: the feedback is already saved, so a failed email
    // shouldn't turn into an error for the person who wrote it.
    await sns
      .send(
        new PublishCommand({
          TopicArn: topicArn,
          Subject: 'New Lane feedback',
          Message: `${message}\n\n(from user ${userId}, ${createdAt}, id ${id})`,
        }),
      )
      .catch((err) => console.error('Feedback email failed', err));
  }
  return json(201, { id });
});
