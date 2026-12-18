const CACHE_NAME = 'miamusica-pwa-v5';
const MEDIA_CACHE = 'miamusica-offline-media-v1';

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
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== MEDIA_CACHE)
          .map((key) => caches.delete(key))
      );
    }).then(() => clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never intercept or cache live radio streams or dynamic authenticated API calls
  if (url.pathname.startsWith('/api/custom-radios/') || (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/stream/') && !url.pathname.startsWith('/api/covers/'))) {
    return;
  }

  // Audio streams and cover art: check offline cache first
  if (url.pathname.startsWith('/api/stream/') || url.pathname.startsWith('/api/covers/')) {
    event.respondWith(
      caches.match(event.request, { cacheName: MEDIA_CACHE }).then((cachedResponse) => {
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

  // Navigation requests: Stale-while-revalidate / Offline fallback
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
        .catch(() => caches.match(event.request).then((res) => res || caches.match('/')))
    );
    return;
  }

  // General requests: Network first with Cache fallback
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (event.request.method === 'GET' && response.status === 200 && url.origin === self.location.origin) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
