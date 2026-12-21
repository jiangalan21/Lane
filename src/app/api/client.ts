import { getApiUrl } from './config';
import { getAccessToken, handleUnauthorized } from '../auth/session';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the Lane API and returns parsed JSON, throwing ApiError on 4xx/5xx. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const [base, token] = await Promise.all([getApiUrl(), getAccessToken()]);
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (res.status === 401) handleUnauthorized();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (body as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
