import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

export const event = (over: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 =>
  ({
    version: '2.0',
    routeKey: '$default',
    rawPath: '/',
    rawQueryString: '',
    headers: {},
    isBase64Encoded: false,
    requestContext: { requestId: 'test', authorizer: { jwt: { claims: { sub: 'dev' } } } },
    ...over,
  }) as APIGatewayProxyEventV2;

/** An event as if no token had been verified. */
export const anonymous = (over: Partial<APIGatewayProxyEventV2> = {}) => {
  const e = event(over);
  (e.requestContext as { authorizer?: unknown }).authorizer = undefined;
  return e;
};

export const call = async (
  handler: (e: APIGatewayProxyEventV2) => Promise<unknown>,
  e: APIGatewayProxyEventV2,
) => {
  const res = (await handler(e)) as APIGatewayProxyStructuredResultV2;
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body as string) : undefined };
};
