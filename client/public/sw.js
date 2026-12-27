const CACHE_NAME = 'krikbuzz-live-v8';
const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.svg', '/icon-512.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Background Web Push (VAPID) notification handler — fires even when tab is closed
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Krikbuzz Live — WICKET!',
    body: 'A wicket just fell in the live match.',
    url: '/?tab=live',
    seq: Date.now()
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon-192.svg',
      badge: '/icon-192.svg',
      tag: `wicket-${payload.seq}`,
      renotify: true,
      data: { url: payload.url || '/?tab=live' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first with cache fallback ONLY for match list & match scorecard snapshots
  // Never cache /balls?since=, /predictions, /chat, /ask, /auth, or /push endpoints
  const isCacheableScorecard =
    (url.pathname === '/api/matches' || /^\/api\/matches\/[^/]+$/.test(url.pathname)) &&
    !url.search;
  if (isCacheableScorecard) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              new Response(JSON.stringify({ error: 'Offline and no cached scorecard yet' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' }
              })
          )
        )
    );
    return;
  }

  // Never cache any other /api/* GET responses (e.g. /auth/me, /balls?since=, /chat, /leaderboard)
  if (url.pathname.startsWith('/api/')) return;

  // App shell & static assets: network-first, fallback to cache (or index.html for navigation)
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match('/index.html');
          }
          return new Response('', { status: 504 });
        })
      )
  );
});
