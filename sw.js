/* ═══════════════════════════════════════════════════════════════════════
   MILOVI CAKE — Service Worker v1.8 (V20261108-R114)
   Strategy:
     - HTML (navigate): network-first, fallback to exact cached route, otherwise offline 503
     - Static (CSS/JS/img): stale-while-revalidate; video/range: browser-native
     - released UI styles + consent loader: forced revalidation
     - skipWaiting + clients.claim → обновления подхватываются мгновенно
   ═══════════════════════════════════════════════════════════════════════ */

const CACHE_NAME = 'milovi-cake-v2026.11.16-r196';

const PRECACHE = [
  '/',
  '/css/style.css?v=20261120r34',
  '/css/fonts.css?v=20261102r01',
  '/css/fonts-italic.css?v=20261102r01',
  '/css/mc-2026.css?v=20261120r47',
  '/css/premium-overrides.css?v=20261116r40',
  '/css/v20-dark-and-fixes.css?v=20261120r28',
  '/css/v20-fixes.css?v=20261128r03',
  '/css/final-fixes.css?v=20261128r04',
  '/css/gallery/gallery-2026.css?v=20261127r02',
  '/js/main.js?v=20261204r01',
  '/js/nav.js?v=20261116r27',
  '/js/mc-2026.js?v=20261116r45',
  '/js/v20-faq-fix.js?v=20260728r27',
  '/js/gallery/main.js?v=20261128r01',
  '/js/gallery/data.js?v=20261120r03',
  '/js/consent-analytics.js?v=20261128r01',
  '/img/head_mobile.avif',
  '/img/head_desktop.avif',
  '/img/head_mobile.webp',
  '/img/head_desktop.webp',
  '/manifest.json',
  '/favicon.svg',
  '/gallery/'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      var misses = 0;
      var criticalMisses = 0;
      return Promise.all(PRECACHE.map((url) =>
        cache.add(url).catch(() => {
          misses++;
          const pathname = new URL(url, self.location.origin).pathname;
          if (pathname === '/' || pathname.endsWith('.js') || pathname.endsWith('.css')) criticalMisses++;
          console.warn('SW precache miss:', url);
        })
      )).then(() => {
        if (criticalMisses || misses > 3) {
          console.error('SW: precache incomplete (' + misses + ' misses, ' + criticalMisses + ' critical), not activating');
          return caches.delete(CACHE_NAME).then(() => { throw new Error('precache-failed'); });
        }
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith('/api/') || url.pathname.includes('/mc.yandex.ru')) return;

  // Released UI files must not be served from an obsolete browser/SW cache.
  if (
    url.pathname === '/css/v20-fixes.css' ||
    url.pathname === '/js/consent-analytics.js'
  ) {
    event.respondWith(
      fetch(req, { cache: 'reload' }).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // Large media and Range requests are intentionally not stored in Cache Storage.
  if (
    req.headers.has('range') ||
    req.destination === 'video' ||
    /\.(?:webm|mp4|mov|m4v)$/i.test(url.pathname)
  ) return;

  const acceptHeader = req.headers.get('accept') || '';

  // HTML — network-first → exact cached route → explicit offline response
  if (req.mode === 'navigate' || acceptHeader.indexOf('text/html') !== -1){
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic'){
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then((cached) => cached || new Response(
        '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>Страница недоступна — Milovi Cake</title></head><body><main>' +
        '<h1>Страница недоступна без подключения к интернету</h1>' +
        '<p>Подключитесь к интернету и обновите эту страницу.</p>' +
        '</main></body></html>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
      )))
    );
    return;
  }

  // Static — stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic'){
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || fetched;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});