import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { DeleteCommand, DynamoDBDocumentClient, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const sendNotification = vi.fn();
vi.mock('web-push', () => {
  class WebPushError extends Error {
    constructor(public statusCode: number) {
      super(`push failed ${statusCode}`);
    }
  }
  return { default: { sendNotification: (...a: unknown[]) => sendNotification(...a) }, WebPushError };
});
const { WebPushError } = (await import('web-push')) as unknown as { WebPushError: new (s: number) => Error };

const { handler: subscribe } = await import('../src/push/subscribe.js');
const { handler: unsubscribe } = await import('../src/push/unsubscribe.js');
const { handler: test } = await import('../src/push/test.js');
const { handler: sendPrompts } = await import('../src/push/send-prompts.js');
const { localTime, pushSk, shouldSend } = await import('../src/lib/push.js');
const { anonymous, call, event } = await import('./helpers.js');

const ddb = mockClient(DynamoDBDocumentClient);
const ssm = mockClient(SSMClient);

const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  // Obviously fake keys with the right shape (a real p256dh is 87 base64url
  // characters, auth 22), so nothing here looks like a leaked secret.
  keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'test-auth-secret-0000' },
};
const item = (over: Record<string, unknown> = {}) => ({
  PK: 'USER#dev',
  SK: pushSk(sub.endpoint),
  GSI1PK: 'PUSH',
  GSI1SK: 'dev#x',
  ...sub,
  timeZone: 'America/Los_Angeles',
  createdAt: '2026-12-23T00:00:00.000Z',
  ...over,
});

beforeEach(() => {
  ddb.reset();
  ssm.reset();
  sendNotification.mockReset();
  ssm.on(GetParameterCommand).resolves({ Parameter: { Value: 'private-key' } });
  process.env.VAPID_PUBLIC_KEY = 'public-key';
  process.env.VAPID_PRIVATE_KEY_PARAM = '/lane/vapid/private';
  process.env.VAPID_SUBJECT = 'https://lane.example';
});

describe('when to send', () => {
  // 2026-12-23 18:30 UTC = 10:30 in Los Angeles
  const morning = new Date('2026-12-23T18:30:00Z');

  it('reads the local date and hour', () => {
    expect(localTime(morning, 'America/Los_Angeles')).toEqual({ date: '2026-12-23', hour: 10 });
    expect(localTime(morning, 'Asia/Tokyo')).toEqual({ date: '2026-12-24', hour: 3 });
  });

  it('only sends between 9:00 and 21:00 local time', () => {
    expect(shouldSend(morning, 'Asia/Tokyo', undefined, () => 0)).toBe(false); // 3 am
    expect(shouldSend(morning, 'America/Los_Angeles', undefined, () => 0)).toBe(true);
  });

  it('sends at most once per local day', () => {
    expect(shouldSend(morning, 'America/Los_Angeles', '2026-12-23', () => 0)).toBe(false);
    expect(shouldSend(morning, 'America/Los_Angeles', '2026-12-22', () => 0)).toBe(true);
  });

  it('picks each hour with equal chance, and the last hour for certain', () => {
    // 10:00 has 11 hours left in the window: chance 1/11
    expect(shouldSend(morning, 'America/Los_Angeles', undefined, () => 1 / 11 - 0.001)).toBe(true);
    expect(shouldSend(morning, 'America/Los_Angeles', undefined, () => 1 / 11 + 0.001)).toBe(false);
    const lastHour = new Date('2026-12-24T04:30:00Z'); // 20:30 in LA
    expect(shouldSend(lastHour, 'America/Los_Angeles', undefined, () => 0.999)).toBe(true);
  });

  it('spreads prompts evenly across the window', () => {
    // Simulate many days: which hour does the prompt land on?
    const hits = new Array(24).fill(0);
    let last: string | undefined;
    for (let hour = 0; hour < 6000 * 24; hour++) {
      const t = new Date(Date.UTC(2026, 0, 1, 0, 15) + hour * 3_600_000);
      if (shouldSend(t, 'America/Los_Angeles', last)) {
        const local = localTime(t, 'America/Los_Angeles');
        hits[local.hour]++;
        last = local.date;
      }
    }
    const window = hits.slice(9, 21);
    expect(hits.slice(0, 9).concat(hits.slice(21)).every((n) => n === 0)).toBe(true);
    // exactly one a day (give or take the start and end of the run)
    expect(Math.abs(window.reduce((a, b) => a + b) - 6000)).toBeLessThanOrEqual(1);
    for (const n of window) expect(n).toBeGreaterThan(400); // about 500 each
  });
});

describe('POST /push/subscriptions', () => {
  it('saves the device under the caller and in the push index', async () => {
    ddb.on(UpdateCommand).resolves({});
    const res = await call(subscribe, event({ body: JSON.stringify({ ...sub, timeZone: 'America/Los_Angeles' }) }));
    expect(res).toEqual({ status: 201, body: { subscribed: true, timeZone: 'America/Los_Angeles' } });
    const u = ddb.commandCalls(UpdateCommand)[0].args[0].input;
    expect(u.Key).toEqual({ PK: 'USER#dev', SK: pushSk(sub.endpoint) });
    expect(u.ExpressionAttributeValues).toMatchObject({ ':gsi': 'PUSH', ':endpoint': sub.endpoint });
    expect(u.UpdateExpression).not.toContain('lastSentOn');
  });

  it('never names a DynamoDB reserved word bare in the update', async () => {
    // The mock accepts anything, so check the words ourselves. timeZone and
    // keys are reserved; the real table rejected a bare timeZone (Dec 26).
    ddb.on(UpdateCommand).resolves({});
    await call(subscribe, event({ body: JSON.stringify({ ...sub, timeZone: 'America/Los_Angeles' }) }));
    const u = ddb.commandCalls(UpdateCommand)[0].args[0].input;
    const bare = (u.UpdateExpression ?? '').match(/(?<![#:\w])[A-Za-z]\w*(?= =)/g) ?? [];
    expect(bare.map((w) => w.toUpperCase())).not.toContain('TIMEZONE');
    expect(bare.map((w) => w.toUpperCase())).not.toContain('KEYS');
    expect(u.ExpressionAttributeNames).toMatchObject({ '#tz': 'timeZone', '#keys': 'keys' });
  });

  it('falls back to UTC for an unknown time zone', async () => {
    ddb.on(UpdateCommand).resolves({});
    const res = await call(subscribe, event({ body: JSON.stringify({ ...sub, timeZone: 'Mars/Olympus' }) }));
    expect(res.body.timeZone).toBe('UTC');
  });

  it.each([
    [{ ...sub, endpoint: 'http://insecure.example/x' }],
    [{ ...sub, endpoint: 'not a url' }],
    [{ endpoint: sub.endpoint }],
    [{ ...sub, keys: { p256dh: '<script>', auth: 'x' } }],
  ])('rejects a bad subscription %#', async (body) => {
    expect((await call(subscribe, event({ body: JSON.stringify(body) }))).status).toBe(400);
    expect(ddb.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it('needs sign-in', async () => {
    expect((await call(subscribe, anonymous({ body: JSON.stringify(sub) }))).status).toBe(401);
  });
});

describe('DELETE /push/subscriptions', () => {
  it("removes only the caller's device", async () => {
    ddb.on(DeleteCommand).resolves({});
    const res = await call(unsubscribe, event({ body: JSON.stringify({ endpoint: sub.endpoint }) }));
    expect(res.status).toBe(204);
    expect(ddb.commandCalls(DeleteCommand)[0].args[0].input.Key).toEqual({ PK: 'USER#dev', SK: pushSk(sub.endpoint) });
  });
});

describe('POST /push/test', () => {
  it('sends to each device and cleans up dead ones', async () => {
    const dead = item({ endpoint: 'https://fcm.googleapis.com/fcm/send/dead', SK: 'PUSH#dead' });
    ddb.on(QueryCommand).resolves({ Items: [item(), dead] });
    ddb.on(DeleteCommand).resolves({});
    sendNotification.mockResolvedValueOnce({}).mockRejectedValueOnce(new WebPushError(410));

    const res = await call(test, event());
    expect(res).toEqual({ status: 200, body: { sent: 1, removed: 1 } });
    const [target, payload, options] = sendNotification.mock.calls[0];
    expect(target).toMatchObject({ endpoint: sub.endpoint, keys: sub.keys });
    expect(JSON.parse(payload)).toMatchObject({ title: 'Lane', url: expect.stringMatching(/^\/create\?prompt=/) });
    expect(options.vapidDetails).toEqual({ subject: 'https://lane.example', publicKey: 'public-key', privateKey: 'private-key' });
    expect(ssm.commandCalls(GetParameterCommand)[0].args[0].input).toEqual({ Name: '/lane/vapid/private', WithDecryption: true });
    expect(ddb.commandCalls(DeleteCommand)[0].args[0].input.Key).toEqual({ PK: 'USER#dev', SK: 'PUSH#dead' });
  });

  it('says so when no device is subscribed', async () => {
    ddb.on(QueryCommand).resolves({ Items: [] });
    expect((await call(test, event())).status).toBe(404);
  });
});

describe('hourly sender', () => {
  it('sends to due subscriptions, records the day, and keeps going after a failure', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T04:30:00Z'), toFake: ['Date'] }); // 20:30 LA: last hour
    try {
      const fresh = item();
      const already = item({ SK: 'PUSH#done', lastSentOn: '2026-12-23' });
      const broken = item({ SK: 'PUSH#broken', endpoint: 'https://fcm.googleapis.com/fcm/send/broken' });
      ddb.on(QueryCommand).resolvesOnce({ Items: [fresh, already], LastEvaluatedKey: { k: 1 } }).resolvesOnce({ Items: [broken] });
      ddb.on(UpdateCommand).resolves({});
      sendNotification.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('network'));

      const counts = await sendPrompts();
      expect(counts).toEqual({ checked: 3, sent: 1, removed: 0, failed: 1 });
      expect(ddb.commandCalls(QueryCommand)[0].args[0].input).toMatchObject({ IndexName: 'GSI1' });
      expect(ddb.commandCalls(QueryCommand)[1].args[0].input.ExclusiveStartKey).toEqual({ k: 1 });
      const u = ddb.commandCalls(UpdateCommand)[0].args[0].input;
      expect(u.Key?.SK).toBe(fresh.SK);
      expect(u.ExpressionAttributeValues).toEqual({ ':d': '2026-12-23' });
    } finally {
      vi.useRealTimers();
    }
  });
});
