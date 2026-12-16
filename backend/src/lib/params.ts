import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { HttpError } from './http.js';
import { isUlid } from './ulid.js';

/** Reads and checks the `{id}` path parameter. */
export const entryIdParam = (event: APIGatewayProxyEventV2): string => {
  const id = event.pathParameters?.id;
  if (!id || !isUlid(id)) throw new HttpError(404, 'Entry not found');
  return id;
};
