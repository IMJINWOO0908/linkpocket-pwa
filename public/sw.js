const CACHE_VERSION = 'linkpocket-pwa-v1.0.2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/logo.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL.map(path => new Request(path, {cache:'reload'}))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('linkpocket-pwa-') && k !== CACHE_VERSION)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses or user media requests
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for navigation / HTML so updates arrive promptly
  // Only immutable entries from this worker's installation. Never store query strings.
  if (!APP_SHELL.includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE_VERSION).then(async cache =>
    (await cache.match(url.pathname)) || fetch(req)
  ));
});
