const CACHE_NAME = 'miamusica-pwa-v6';
const OFFLINE_CACHE = 'miamusica-offline-v2';
const LEGACY_MEDIA_CACHE = 'miamusica-offline-media-v1';
const PRESERVED_CACHES = new Set([CACHE_NAME, OFFLINE_CACHE, LEGACY_MEDIA_CACHE]);

const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('Failed to cache initial static assets during install:', err);
      });
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        return Promise.all(
          keys
            .filter((key) => !PRESERVED_CACHES.has(key))
            .map((key) => caches.delete(key))
        );
      })
      .then(() => clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept or cache live radio streams or dynamic authenticated API calls
  if (
    url.pathname.startsWith('/api/custom-radios/') ||
    (url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/api/stream/') &&
      !url.pathname.startsWith('/api/covers/'))
  ) {
    return;
  }

  // Audio streams and cover art: check user offline cache ('miamusica-offline-v2') first
  if (url.pathname.startsWith('/api/stream/') || url.pathname.startsWith('/api/covers/')) {
    event.respondWith(
      caches.match(event.request, { cacheName: OFFLINE_CACHE }).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(event.request).catch((err) => {
          console.warn('Network fetch failed for media resource', err);
          return new Response('Offline resource not available', { status: 503 });
        });
      })
    );
    return;
  }

  // Navigation requests: Network first with offline fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone);
            });
          }
          return response;
        })
        .catch(() =>
          caches
            .match(event.request)
            .then((res) => res || caches.match('/'))
            .then((res) => res || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } }))
        )
    );
    return;
  }

  // General same-origin static assets: Network first with Cache fallback
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.status === 200 && response.type === 'basic') {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() =>
        caches
          .match(event.request)
          .then((res) => res || new Response('', { status: 503 }))
      )
  );
});
