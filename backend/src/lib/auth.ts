import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { HttpError } from './http.js';

type EventWithJwt = APIGatewayProxyEventV2 & {
  requestContext: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } };
};

/**
 * Who is calling. After Day 4 this is the Cognito user id (`sub`) from the
 * verified JWT. Until sign-in exists, every request is the single dev user
 * named by DEV_USER_ID. The user id never comes from the request body.
 */
export const getUserId = (event: APIGatewayProxyEventV2): string => {
  const sub = (event as EventWithJwt).requestContext.authorizer?.jwt?.claims?.sub;
  if (typeof sub === 'string' && sub) return sub;
  const devUser = process.env.DEV_USER_ID;
  if (devUser) return devUser;
  throw new HttpError(401, 'Unauthorized');
};
