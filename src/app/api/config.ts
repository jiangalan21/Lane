/**
 * Runtime settings: the API URL and the Cognito user pool.
 *
 * On CloudFront, the stack writes /config.json next to index.html on every
 * deploy, so one build works for any stack. In local dev (`npm run dev`),
 * set the VITE_* values in .env.local instead; production builds ignore
 * them, so a leftover .env.local can't point the live site at the wrong
 * backend.
 */
export interface AppConfig {
  apiUrl: string;
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  /** Public half of the VAPID key pair; browsers tie push subscriptions to it. */
  vapidPublicKey?: string;
}

let config: Promise<AppConfig> | undefined;

export const getConfig = (): Promise<AppConfig> => {
  config ??= (async () => {
    const env = import.meta.env;
    if (env.DEV && env.VITE_API_URL) {
      return {
        apiUrl: String(env.VITE_API_URL),
        region: String(env.VITE_REGION ?? 'us-east-2'),
        userPoolId: String(env.VITE_USER_POOL_ID ?? ''),
        userPoolClientId: String(env.VITE_USER_POOL_CLIENT_ID ?? ''),
        vapidPublicKey: env.VITE_VAPID_PUBLIC_KEY ? String(env.VITE_VAPID_PUBLIC_KEY) : undefined,
      };
    }
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Missing app config: set the VITE_* values in .env.local');
    return (await res.json()) as AppConfig;
  })().then((c) => ({ ...c, apiUrl: c.apiUrl.replace(/\/$/, '') }));
  return config;
};

export const getApiUrl = async (): Promise<string> => (await getConfig()).apiUrl;
