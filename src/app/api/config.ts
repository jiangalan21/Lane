/**
 * Where the API lives.
 *
 * On CloudFront, the stack writes /config.json next to index.html with the
 * deployed API URL, so one build works for any deploy. In local dev
 * (`npm run dev`), set VITE_API_URL in a .env.local file instead; production
 * builds ignore it, so a leftover .env.local can't point the live site at
 * the wrong API.
 */
let apiUrl: Promise<string> | undefined;

export const getApiUrl = (): Promise<string> => {
  apiUrl ??= (async () => {
    const fromEnv = import.meta.env.DEV
      ? (import.meta.env.VITE_API_URL as string | undefined)
      : undefined;
    if (fromEnv) return fromEnv.replace(/\/$/, '');
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Missing API config: set VITE_API_URL in .env.local');
    const { apiUrl: url } = (await res.json()) as { apiUrl: string };
    return url.replace(/\/$/, '');
  })();
  return apiUrl;
};
