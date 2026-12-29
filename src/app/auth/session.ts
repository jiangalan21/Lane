import { getConfig } from '../api/config';

/**
 * Talks to Cognito directly over HTTPS (no SDK): SignUp + ConfirmSignUp for
 * new accounts, InitiateAuth for sign-in and refresh, ForgotPassword +
 * ConfirmForgotPassword to reset, RespondToAuthChallenge for the first-login
 * "set a new password" step, RevokeToken for sign-out.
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

export class AuthError extends Error {
  constructor(
    message: string,
    /** Cognito's error type, such as UserNotConfirmedException. */
    public readonly code = '',
  ) {
    super(message);
  }
}

/** Friendlier words for the errors people actually hit. */
const FRIENDLY: Record<string, string> = {
  NotAuthorizedException: 'Incorrect email or password.',
  UserNotFoundException: 'Incorrect email or password.',
  UsernameExistsException: 'An account with this email already exists. Try signing in.',
  CodeMismatchException: "That code doesn't match. Check the latest email.",
  ExpiredCodeException: 'That code has expired. Send a new one.',
  LimitExceededException: 'Too many tries. Wait a few minutes and try again.',
  TooManyRequestsException: 'Too many tries. Wait a few minutes and try again.',
  // Cognito's built-in email sender allows 50 emails a day per account.
  CodeDeliveryFailureException: "Couldn't send the email right now. Please try again later.",
};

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
    // __type can look like "com.amazonaws...#CodeMismatchException".
    const code = String((data as { __type?: string }).__type ?? '').split('#').pop() ?? '';
    const message = String((data as { message?: string }).message ?? 'Something went wrong');
    throw new AuthError(FRIENDLY[code] ?? message, code);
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

/** Creates an account; Cognito emails a 6-digit code to confirm the address. */
export async function signUp(email: string, password: string) {
  const { userPoolClientId } = await getConfig();
  await cognito('SignUp', {
    ClientId: userPoolClientId,
    Username: email,
    Password: password,
    UserAttributes: [{ Name: 'email', Value: email }],
  });
}

export async function confirmSignUp(email: string, code: string) {
  const { userPoolClientId } = await getConfig();
  await cognito('ConfirmSignUp', { ClientId: userPoolClientId, Username: email, ConfirmationCode: code });
}

export async function resendSignUpCode(email: string) {
  const { userPoolClientId } = await getConfig();
  await cognito('ResendConfirmationCode', { ClientId: userPoolClientId, Username: email });
}

/** Emails a reset code (silently does nothing for unknown emails). */
export async function forgotPassword(email: string) {
  const { userPoolClientId } = await getConfig();
  await cognito('ForgotPassword', { ClientId: userPoolClientId, Username: email });
}

export async function resetPassword(email: string, code: string, newPassword: string) {
  const { userPoolClientId } = await getConfig();
  await cognito('ConfirmForgotPassword', {
    ClientId: userPoolClientId,
    Username: email,
    ConfirmationCode: code,
    Password: newPassword,
  });
}

/** After deleting the account: forget the session without calling Cognito. */
export const forgetSession = () => save(null);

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
