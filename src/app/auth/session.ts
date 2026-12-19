import { getConfig } from '../api/config';

/**
 * Talks to Cognito directly over HTTPS (no SDK): InitiateAuth for sign-in and
 * refresh, RespondToAuthChallenge for the first-login "set a new password"
 * step, RevokeToken for sign-out.
 *
 * Tokens are kept in localStorage so you stay signed in across reloads. The
 * access token (1 hour) goes on every API call; the refresh token (30 days)
 * quietly gets a new one when it expires.
 */

const STORAGE_KEY = 'lane.session';

interface Session {
  accessToken: string;
  refreshToken: string;
  /** ms since epoch */
  expiresAt: number;
  email: string;
}

export type SignInResult =
  | { kind: 'signedIn' }
  | { kind: 'newPasswordRequired'; session: string; email: string };

export class AuthError extends Error {}

type Listener = (signedIn: boolean) => void;
const listeners = new Set<Listener>();
export const onAuthChange = (fn: Listener) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const emit = () => listeners.forEach((fn) => fn(isSignedIn()));

const load = (): Session | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
};
const save = (s: Session | null) => {
  if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  else localStorage.removeItem(STORAGE_KEY);
  emit();
};

export const isSignedIn = () => load() !== null;
export const currentEmail = () => load()?.email ?? null;

async function cognito<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const { region } = await getConfig();
  const res = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-amz-json-1.1',
      'x-amz-target': `AWSCognitoIdentityProviderService.${action}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const type = String((data as { __type?: string }).__type ?? '');
    const message = String((data as { message?: string }).message ?? 'Sign-in failed');
    if (type.includes('NotAuthorized') || type.includes('UserNotFound')) {
      throw new AuthError('Incorrect email or password.');
    }
    if (type.includes('InvalidPassword')) throw new AuthError(message);
    throw new AuthError(message);
  }
  return data as T;
}

interface AuthResult {
  AuthenticationResult?: { AccessToken: string; RefreshToken?: string; ExpiresIn: number };
  ChallengeName?: string;
  Session?: string;
}

const storeResult = (email: string, r: NonNullable<AuthResult['AuthenticationResult']>, refreshToken?: string) =>
  save({
    email,
    accessToken: r.AccessToken,
    refreshToken: r.RefreshToken ?? refreshToken ?? '',
    expiresAt: Date.now() + r.ExpiresIn * 1000,
  });

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const { userPoolClientId } = await getConfig();
  const r = await cognito<AuthResult>('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: userPoolClientId,
    AuthParameters: { USERNAME: email, PASSWORD: password },
  });
  if (r.ChallengeName === 'NEW_PASSWORD_REQUIRED' && r.Session) {
    return { kind: 'newPasswordRequired', session: r.Session, email };
  }
  if (!r.AuthenticationResult) throw new AuthError(`Unsupported sign-in step: ${r.ChallengeName}`);
  storeResult(email, r.AuthenticationResult);
  return { kind: 'signedIn' };
}

/** First sign-in with a temporary password: choose a permanent one. */
export async function completeNewPassword(email: string, session: string, newPassword: string) {
  const { userPoolClientId } = await getConfig();
  const r = await cognito<AuthResult>('RespondToAuthChallenge', {
    ChallengeName: 'NEW_PASSWORD_REQUIRED',
    ClientId: userPoolClientId,
    Session: session,
    ChallengeResponses: { USERNAME: email, NEW_PASSWORD: newPassword },
  });
  if (!r.AuthenticationResult) throw new AuthError('Could not set the new password.');
  storeResult(email, r.AuthenticationResult);
}

let refreshing: Promise<string | null> | null = null;

/** A valid access token, refreshing it if it expires within a minute. */
export async function getAccessToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (s.expiresAt - Date.now() > 60_000) return s.accessToken;
  refreshing ??= (async () => {
    try {
      const { userPoolClientId } = await getConfig();
      const r = await cognito<AuthResult>('InitiateAuth', {
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        ClientId: userPoolClientId,
        AuthParameters: { REFRESH_TOKEN: s.refreshToken },
      });
      if (!r.AuthenticationResult) throw new AuthError('Refresh failed');
      storeResult(s.email, r.AuthenticationResult, s.refreshToken);
      return r.AuthenticationResult.AccessToken;
    } catch {
      save(null); // refresh token expired or revoked: sign in again
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function signOut() {
  const s = load();
  save(null);
  if (s?.refreshToken) {
    try {
      const { userPoolClientId } = await getConfig();
      await cognito('RevokeToken', { ClientId: userPoolClientId, Token: s.refreshToken });
    } catch {
      // Already signed out locally; revocation is best effort.
    }
  }
}

/** Called when the API says 401: the token is no good, so sign out. */
export const handleUnauthorized = () => save(null);
