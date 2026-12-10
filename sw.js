/* ═══════════════════════════════════════════════════════════════════════
   MILOVI CAKE — Service Worker v1.8 (V20261108-R114)
   Strategy:
     - HTML (navigate): network-first, fallback to exact cached route, otherwise offline 503
     - Static (CSS/JS/img): stale-while-revalidate; video/range: browser-native
     - released UI styles + consent loader: forced revalidation
     - skipWaiting + clients.claim → обновления подхватываются мгновенно
   ═══════════════════════════════════════════════════════════════════════ */

const CACHE_NAME = 'milovi-cake-v2026.11.16-r213';
const CACHE_PREFIX = 'milovi-cake-v';

const PRECACHE = [
  '/',
  '/css/style.css?v=20261120r34',
  '/css/fonts.css?v=20261102r01',
  '/css/fonts-italic.css?v=20261102r01',
  '/css/mc-2026.css?v=20261205r01',
  '/css/premium-overrides.css?v=20261116r40',
  '/css/v20-dark-and-fixes.css?v=20261120r28',
  '/css/v20-fixes.css?v=20261205r01',
  '/css/final-fixes.css?v=20261128r04',
  '/css/gallery/gallery-2026.css?v=20261127r02',
  '/js/main.js?v=20261209r01',
  '/js/nav.js?v=20261116r27',
  '/js/mc-2026.js?v=20261116r45',
  '/js/v20-faq-fix.js?v=20260728r27',
  '/js/gallery/main.js?v=20261205r01',
  '/js/gallery/data.js?v=20261120r03',
  '/js/consent-analytics.js?v=20261205r04',
  '/img/head_mobile.avif',
  '/img/head_desktop.avif',
  '/img/head_mobile.webp',
  '/img/head_desktop.webp',
  '/manifest.json',
  '/favicon.svg',
  '/gallery/',
  '/korporativnye-torty/',
  '/korporativnye-torty/corporate.css?v=20261210r02',
  '/korporativnye-torty/corporate.js?v=20261210r01'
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
      Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Match only the active release, including the full request URL and query.
function matchCurrent(req) {
  return caches.match(req, { cacheName: CACHE_NAME }).catch((error) => {
    console.warn('SW cache lookup failed:', error);
    return undefined;
  });
}

function forbidsStorage(res) {
  // Match a directive, not text inside an unrelated quoted extension value.
  const directives = (res.headers.get('cache-control') || '').match(/(?:[^",]|"(?:\\.|[^"\\])*")+/g) || [];
  return directives.some((directive) => directive.trim().toLowerCase() === 'no-store');
}

// Serialize mutations for the exact URL in response-observation order.
// A pending earlier put must not undo a subsequently observed eviction.
const cacheMutations = new Map();
function queueCacheMutation(req, operation) {
  const key = req.url;
  const previous = cacheMutations.get(key) || Promise.resolve();
  const pending = previous.catch(() => {}).then(() => caches.open(CACHE_NAME)).then(operation);
  cacheMutations.set(key, pending);
  return pending.finally(() => {
    if (cacheMutations.get(key) === pending) cacheMutations.delete(key);
  });
}

// Register the complete background write while the fetch event is dispatching.
// Return the network response independently of CacheStorage latency or failure.
function trackCacheWrite(event, req, network) {
  event.waitUntil(network.then((res) => {
    if (!res || res.type !== 'basic') return;
    if (res.status === 404 || res.status === 410 || (res.status === 200 && forbidsStorage(res))) {
      return queueCacheMutation(req, (cache) => cache.delete(req));
    }
    if (res.status === 200) {
      const copy = res.clone();
      return queueCacheMutation(req, (cache) => cache.put(req, copy));
    }
  }, () => { /* Network failure is handled by the response strategy. */ }).catch((error) => {
    console.warn('SW cache write failed:', error);
  }));
  return network;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith('/api/') || url.pathname.includes('/mc.yandex.ru')) return;

  // Large media and Range requests are intentionally not stored in Cache Storage.
  if (
    req.headers.has('range') ||
    req.destination === 'video' ||
    /\.(?:webm|mp4|mov|m4v)$/i.test(url.pathname)
  ) return;

  // Released UI files must not be served from an obsolete browser/SW cache.
  if (
    url.pathname === '/css/v20-fixes.css' ||
    url.pathname === '/js/consent-analytics.js'
  ) {
    const network = trackCacheWrite(event, req, fetch(req, { cache: 'reload' }));
    event.respondWith(network.catch(() => matchCurrent(req).then((cached) => cached || Response.error())));
    return;
  }

  const acceptHeader = req.headers.get('accept') || '';

  // HTML — network-first → exact cached route → explicit offline response
  if (req.mode === 'navigate' || acceptHeader.indexOf('text/html') !== -1){
    const network = trackCacheWrite(event, req, fetch(req));
    event.respondWith(
      network.catch(() => matchCurrent(req).then((cached) => cached || new Response(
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

  // Static — stale-while-revalidate. The cached response need not wait for
  // refresh, but waitUntil keeps both network and cache write alive.
  const cached = matchCurrent(req);
  const network = trackCacheWrite(event, req, cached.then(() => fetch(req)));
  event.respondWith(cached.then((hit) => hit || network.catch(() => Response.error())));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});