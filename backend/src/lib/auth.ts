import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { HttpError } from './http.js';

type EventWithJwt = APIGatewayProxyEventV2 & {
  requestContext: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } };
};

/**
 * Who is calling: the Cognito user id (`sub`) from the JWT that API Gateway
 * already verified. It never comes from the request body or query, so one
 * user can't read or write another's entries.
 */
export const getUserId = (event: APIGatewayProxyEventV2): string => {
  const sub = (event as EventWithJwt).requestContext.authorizer?.jwt?.claims?.sub;
  if (typeof sub === 'string' && sub) return sub;
  throw new HttpError(401, 'Unauthorized');
};
