const SHELL_CACHE = 'krikbuzz-shell-v1';
const DATA_CACHE = 'krikbuzz-data-v1';

const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg'];
const SCOREBOARD_PATH = '/api/matches/demo/scoreboard';
const BALLS_PATH = '/api/matches/demo/balls';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableMatchData(url) {
  return url.pathname === SCOREBOARD_PATH || url.pathname === BALLS_PATH;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache WebSocket upgrades or auth endpoints
  if (url.pathname.startsWith('/ws') || url.pathname.startsWith('/api/auth')) {
    return;
  }

  // Network-first for demo scoreboard and balls, falling back to last cached response
  if (isCacheableMatchData(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            const fallbackKey = url.pathname;
            caches.open(DATA_CACHE).then((cache) => {
              cache.put(request, copy.clone());
              cache.put(fallbackKey, copy);
            });
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(DATA_CACHE);
          const exact = await cache.match(request);
          if (exact) return exact;
          const fallback = await cache.match(url.pathname);
          if (fallback) return fallback;
          return new Response(
            JSON.stringify({ error: { code: 'OFFLINE', message: 'Offline with no cached data' } }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }),
    );
    return;
  }

  // Never cache other API routes
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Network-first with shell cache fallback for app shell & static assets
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const index = await cache.match('/index.html');
          if (index) return index;
        }
        return Response.error();
      }),
  );
});
