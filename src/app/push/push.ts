import { api } from '../api/client';
import { getConfig } from '../api/config';

/**
 * Web Push, browser side. Turning prompts on:
 *   1. ask permission to show notifications,
 *   2. ask the browser's push service (Apple, Google or Mozilla) for a
 *      subscription tied to Lane's VAPID public key, which returns a private
 *      endpoint URL plus encryption keys for this device,
 *   3. send that subscription to the API, which stores it for the scheduler.
 * The service worker (public/sw.js) shows each push as a notification.
 */

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Registers the service worker in production builds. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker failed', err));
  });
}

const registration = async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('Reload the page and try again (the app is still installing).');
  return reg;
};

export async function getPushState(): Promise<PushState> {
  // On iPhone, web push only works for a site added to the Home Screen.
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

// The VAPID key is base64url text; the browser wants raw bytes.
const keyBytes = (base64url: string) => {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

const saveSubscription = (sub: PushSubscription) =>
  api('/push/subscriptions', {
    method: 'POST',
    body: JSON.stringify({ ...sub.toJSON(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  });

export async function enablePrompts() {
  const { vapidPublicKey } = await getConfig();
  if (!vapidPublicKey) throw new Error('Prompts are not set up on the server yet');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked for this site');
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) }));
  await saveSubscription(sub);
}

export async function disablePrompts() {
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(
    () => undefined, // the subscription below is what really stops pushes
  );
  await sub.unsubscribe();
}

/**
 * Re-sends this device's subscription, so the server has the current time
 * zone and gets the subscription back if it was cleaned up.
 */
export async function refreshSubscription() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await saveSubscription(sub);
}

export const sendTestPrompt = () => api<{ sent: number; removed: number }>('/push/test', { method: 'POST' });
