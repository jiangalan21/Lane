import { createHash } from 'node:crypto';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import webpush, { WebPushError } from 'web-push';
import { HttpError } from './http.js';

/**
 * One browser or phone that agreed to receive prompts. Stored in the entries
 * table under the user, plus a sparse index (GSI1) holding only these items,
 * so the hourly sender can find every subscription without scanning entries.
 */
export interface SubscriptionItem {
  PK: string; // USER#<sub>
  SK: string; // PUSH#<hash of endpoint>
  GSI1PK: 'PUSH';
  GSI1SK: string; // <sub>#<hash>
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
  createdAt: string;
  /** The local date (YYYY-MM-DD) of the last prompt, so it's one a day. */
  lastSentOn?: string;
}

export interface SubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
}

// An endpoint is a long URL; hash it to get a short, stable sort key.
export const pushSk = (endpoint: string) =>
  `PUSH#${createHash('sha256').update(endpoint).digest('hex').slice(0, 32)}`;

export const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const checkKey = (v: unknown, name: string) => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_\-=]{8,200}$/.test(v)) {
    throw new HttpError(400, `Invalid subscription key ${name}`);
  }
  return v;
};

/** Validates what the browser's PushSubscription.toJSON() gives us. */
export const parseSubscription = (body: unknown): SubscriptionInput => {
  if (typeof body !== 'object' || body === null) throw new HttpError(400, 'Request body must be a JSON object');
  const { endpoint, keys, timeZone } = body as Record<string, unknown>;
  if (typeof endpoint !== 'string' || endpoint.length > 1000) throw new HttpError(400, 'Invalid endpoint');
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new HttpError(400, 'Invalid endpoint');
  }
  // Push services are always HTTPS; anything else is not a real subscription.
  if (url.protocol !== 'https:') throw new HttpError(400, 'Invalid endpoint');
  if (typeof keys !== 'object' || keys === null) throw new HttpError(400, 'Missing subscription keys');
  const k = keys as Record<string, unknown>;
  return {
    endpoint,
    keys: { p256dh: checkKey(k.p256dh, 'p256dh'), auth: checkKey(k.auth, 'auth') },
    timeZone: typeof timeZone === 'string' && isTimeZone(timeZone) ? timeZone : 'UTC',
  };
};

/** The date and hour it is right now in a time zone. */
const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterFor = (timeZone: string) => {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
};

export const localTime = (now: Date, timeZone: string) => {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
};

/** Prompts go out between 9:00 and 21:00 local time. */
export const WINDOW = { start: 9, end: 21 } as const;

/**
 * Called every hour for each subscription. Sends at most one prompt per local
 * day, at a random hour: at each hour in the window the chance is
 * 1 / (hours left), so every hour is equally likely and the last one is
 * certain. Random timing is the point: a prompt you can't predict catches a
 * real moment instead of becoming a routine.
 */
export const shouldSend = (
  now: Date,
  timeZone: string,
  lastSentOn: string | undefined,
  rand: () => number = Math.random,
) => {
  const { date, hour } = localTime(now, timeZone);
  if (hour < WINDOW.start || hour >= WINDOW.end) return false;
  if (lastSentOn === date) return false;
  return rand() < 1 / (WINDOW.end - hour);
};

// VAPID: the key pair that proves to Apple, Google and Mozilla's push
// services that a push really comes from Lane. The public key is in the
// browser's subscription; the private key stays in SSM Parameter Store as a
// SecureString and is read once per Lambda container.
const ssm = new SSMClient({});
let vapidPrivateKey: Promise<string> | undefined;

const getVapidDetails = async () => {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const paramName = process.env.VAPID_PRIVATE_KEY_PARAM;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !paramName || !subject) throw new Error('VAPID settings are missing');
  vapidPrivateKey ??= ssm
    .send(new GetParameterCommand({ Name: paramName, WithDecryption: true }))
    .then((r) => {
      if (!r.Parameter?.Value) throw new Error(`${paramName} is empty`);
      return r.Parameter.Value;
    })
    .catch((err) => {
      vapidPrivateKey = undefined; // retry on the next call
      throw err;
    });
  return { subject, publicKey, privateKey: await vapidPrivateKey };
};

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

/**
 * Encrypts and sends one notification. Returns 'gone' when the push service
 * says the subscription no longer exists (the user revoked permission or
 * uninstalled), so the caller can delete it.
 */
export const sendPush = async (
  sub: Pick<SubscriptionItem, 'endpoint' | 'keys'>,
  payload: PushPayload,
): Promise<'sent' | 'gone'> => {
  try {
    await webpush.sendNotification(sub, JSON.stringify(payload), {
      vapidDetails: await getVapidDetails(),
      TTL: 4 * 60 * 60, // drop it if the phone is offline for over 4 hours
      urgency: 'normal',
    });
    return 'sent';
  } catch (err) {
    if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) return 'gone';
    throw err;
  }
};
