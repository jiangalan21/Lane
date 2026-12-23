// Lane's service worker: a small script the browser keeps running in the
// background for this site, even when no tab is open. It does two jobs:
//   1. Offline shell: the app opens without a network (entries still need it).
//   2. Push: shows the prompt notifications the backend sends.
// Bump CACHE when the caching rules below change; old caches are deleted.
const CACHE = 'lane-shell-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/badge-96.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  // Take over as soon as installed, instead of waiting for every tab to close.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const putInCache = async (request, response) => {
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only this site's own GETs. API calls and S3 photos go straight to the
  // network: entries are private and must never be served stale from here.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Pages: network first so a deploy shows up at once; offline, the cached
  // app shell (every route is the same index.html).
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => putInCache('/', res))
        .catch(() => caches.match('/')),
    );
    return;
  }

  // Hashed build files never change: serve from cache, fetch once if missing.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request).then((res) => putInCache(request, res))),
    );
    return;
  }

  // config.json and icons: network first, cached copy when offline.
  event.respondWith(
    fetch(request)
      .then((res) => putInCache(request, res))
      .catch(() => caches.match(request)),
  );
});

// A push arrives: the backend encrypted it for this browser; the browser has
// already decrypted it. Every push must show a notification (browsers
// require it, so sites can't wake up silently).
self.addEventListener('push', (event) => {
  let data = { title: 'Lane', body: 'What small moment do you want to remember?', url: '/create' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // keep the default
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: 'lane-prompt', // a new prompt replaces an unread one
      data: { url: data.url },
    }),
  );
});

// Tapping the notification opens New Entry with that prompt, reusing an open
// Lane window if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? '/create', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => w.navigate(target));
      return self.clients.openWindow(target);
    }),
  );
});
