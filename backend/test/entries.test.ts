import { beforeEach, describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { handler as create } from '../src/entries/create.js';
import { handler as list } from '../src/entries/list.js';
import { handler as get } from '../src/entries/get.js';
import { handler as update } from '../src/entries/update.js';
import { handler as remove } from '../src/entries/delete.js';
import { anonymous, call, event } from './helpers.js';

const ddb = mockClient(DynamoDBDocumentClient);
const ID = '01JF0000000000000000000000';
const item = {
  PK: 'USER#dev',
  SK: `ENTRY#${ID}`,
  id: ID,
  title: 'Late study session',
  mood: 'tired',
  answers: { 'What did you notice?': 'The library lights' },
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
};
const conditionFailed = () =>
  new ConditionalCheckFailedException({ message: 'failed', $metadata: {} });

beforeEach(() => {
  ddb.reset();
  process.env.TABLE_NAME = 'Entries';
});

describe('POST /entries', () => {
  it('stores the entry under the caller and returns it without keys', async () => {
    ddb.on(PutCommand).resolves({});
    const res = await call(
      create,
      event({ body: JSON.stringify({ title: ' Walk ', mood: '🙂', answers: { q: 'a', empty: ' ' } }) }),
    );

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: 'Walk', mood: '🙂', answers: { q: 'a' } });
    expect(res.body.PK).toBeUndefined();
    const put = ddb.commandCalls(PutCommand)[0].args[0].input;
    expect(put.Item).toMatchObject({ PK: 'USER#dev', SK: `ENTRY#${res.body.id}` });
    expect(put.ConditionExpression).toBe('attribute_not_exists(PK)');
  });

  it('ignores a userId in the body', async () => {
    ddb.on(PutCommand).resolves({});
    await call(create, event({ body: JSON.stringify({ title: 't', mood: 'm', userId: 'someone' }) }));
    expect(ddb.commandCalls(PutCommand)[0].args[0].input.Item?.PK).toBe('USER#dev');
  });

  it('uses the JWT sub when present', async () => {
    ddb.on(PutCommand).resolves({});
    const e = event({ body: JSON.stringify({ title: 't', mood: 'm' }) });
    (e.requestContext as any).authorizer.jwt.claims.sub = 'abc';
    await call(create, e);
    expect(ddb.commandCalls(PutCommand)[0].args[0].input.Item?.PK).toBe('USER#abc');
  });

  it.each([
    [undefined, 'Request body is required'],
    ['not json', 'Request body must be valid JSON'],
    [JSON.stringify({ mood: 'm' }), 'title is required'],
    [JSON.stringify({ title: 't' }), 'mood is required'],
    [JSON.stringify({ title: 'x'.repeat(201), mood: 'm' }), 'title must be at most 200 characters'],
    [JSON.stringify({ title: 't', mood: 'm', answers: [] }), 'answers must be an object of prompt to answer'],
  ])('rejects bad input %#', async (body, error) => {
    const res = await call(create, event({ body }));
    expect(res).toEqual({ status: 400, body: { error } });
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('returns 401 when there is no verified user', async () => {
    const res = await call(create, anonymous({ body: JSON.stringify({ title: 't', mood: 'm' }) }));
    expect(res.status).toBe(401);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('ignores DEV_USER_ID now that sign-in exists', async () => {
    process.env.DEV_USER_ID = 'dev';
    const res = await call(list, anonymous());
    expect(res.status).toBe(401);
    delete process.env.DEV_USER_ID;
  });

  it('hides unexpected errors behind a 500', async () => {
    ddb.on(PutCommand).rejects(new Error('boom'));
    const res = await call(create, event({ body: JSON.stringify({ title: 't', mood: 'm' }) }));
    expect(res).toEqual({ status: 500, body: { error: 'Internal server error' } });
  });
});

describe('GET /entries', () => {
  it('queries newest first and pages with a cursor', async () => {
    ddb.on(QueryCommand).resolves({ Items: [item], LastEvaluatedKey: { PK: item.PK, SK: item.SK } });
    const first = await call(list, event({ queryStringParameters: { limit: '1' } }));

    expect(first.status).toBe(200);
    expect(first.body.entries).toEqual([expect.objectContaining({ id: ID, title: item.title })]);
    const q = ddb.commandCalls(QueryCommand)[0].args[0].input;
    expect(q).toMatchObject({ ScanIndexForward: false, Limit: 1 });
    expect(q.ExpressionAttributeValues).toMatchObject({ ':pk': 'USER#dev' });

    ddb.on(QueryCommand).resolves({ Items: [] });
    const next = await call(list, event({ queryStringParameters: { cursor: first.body.nextCursor } }));
    expect(next.body).toEqual({ entries: [], nextCursor: null });
    expect(ddb.commandCalls(QueryCommand)[1].args[0].input.ExclusiveStartKey).toEqual({
      PK: item.PK,
      SK: item.SK,
    });
  });

  it("rejects a cursor from another user's partition", async () => {
    const cursor = Buffer.from(JSON.stringify({ PK: 'USER#other', SK: 'ENTRY#x' })).toString('base64url');
    const res = await call(list, event({ queryStringParameters: { cursor } }));
    expect(res).toEqual({ status: 400, body: { error: 'Invalid cursor' } });
  });

  it('caps limit at 50', async () => {
    ddb.on(QueryCommand).resolves({ Items: [] });
    await call(list, event({ queryStringParameters: { limit: '500' } }));
    expect(ddb.commandCalls(QueryCommand)[0].args[0].input.Limit).toBe(50);
  });
});

describe('GET /entries/{id}', () => {
  it('returns the entry', async () => {
    ddb.on(GetCommand).resolves({ Item: item });
    const res = await call(get, event({ pathParameters: { id: ID } }));
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(ID);
    expect(ddb.commandCalls(GetCommand)[0].args[0].input.Key).toEqual({ PK: 'USER#dev', SK: `ENTRY#${ID}` });
  });

  it('returns 404 when missing or the id is malformed', async () => {
    ddb.on(GetCommand).resolves({});
    expect((await call(get, event({ pathParameters: { id: ID } }))).status).toBe(404);
    expect((await call(get, event({ pathParameters: { id: '../x' } }))).status).toBe(404);
  });
});

describe('PUT /entries/{id}', () => {
  it('updates only the fields sent', async () => {
    ddb.on(UpdateCommand).resolves({ Attributes: { ...item, mood: 'calm' } });
    const res = await call(update, event({ pathParameters: { id: ID }, body: JSON.stringify({ mood: 'calm' }) }));

    expect(res.status).toBe(200);
    expect(res.body.mood).toBe('calm');
    const u = ddb.commandCalls(UpdateCommand)[0].args[0].input;
    expect(u.UpdateExpression).toBe('SET #mood = :mood, #updatedAt = :updatedAt');
    expect(u.ConditionExpression).toBe('attribute_exists(PK)');
  });

  it('returns 404 for a missing entry and 400 for an empty edit', async () => {
    ddb.on(UpdateCommand).rejects(conditionFailed());
    const missing = await call(update, event({ pathParameters: { id: ID }, body: JSON.stringify({ mood: 'x' }) }));
    expect(missing.status).toBe(404);
    const empty = await call(update, event({ pathParameters: { id: ID }, body: '{}' }));
    expect(empty.status).toBe(400);
  });
});

describe('DELETE /entries/{id}', () => {
  it('deletes and returns 204', async () => {
    ddb.on(DeleteCommand).resolves({});
    const res = await call(remove, event({ pathParameters: { id: ID } }));
    expect(res.status).toBe(204);
  });

  it('returns 404 for a missing entry', async () => {
    ddb.on(DeleteCommand).rejects(conditionFailed());
    expect((await call(remove, event({ pathParameters: { id: ID } }))).status).toBe(404);
  });
});
