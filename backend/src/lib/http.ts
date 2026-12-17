import type { APIGatewayProxyResultV2 } from 'aws-lambda';

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (statusCode: number, body?: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? '' : JSON.stringify(body),
});

/** Parses a JSON request body, decoding base64 if API Gateway encoded it. */
export const parseJsonBody = (body: string | undefined, isBase64Encoded?: boolean): unknown => {
  if (!body) throw new HttpError(400, 'Request body is required');
  const text = isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
};

/**
 * Wraps a handler so thrown HttpErrors become clean responses and anything
 * unexpected is logged (to CloudWatch) and returned as a generic 500.
 */
export const withErrors =
  <E>(fn: (event: E) => Promise<APIGatewayProxyResultV2>) =>
  async (event: E): Promise<APIGatewayProxyResultV2> => {
    try {
      return await fn(event);
    } catch (err) {
      if (err instanceof HttpError) return json(err.statusCode, { error: err.message });
      console.error('Unhandled error', err);
      return json(500, { error: 'Internal server error' });
    }
  };
