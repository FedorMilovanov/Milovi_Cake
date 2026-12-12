// [r38] Отдельный интеграционный контракт Service Worker.
//
// Зачем: корзина и другие сценарии отказа исторически проверялись вместе с
// живой регистрацией SW. В тестовом окружении WebKit (HTTP на 127.0.0.1,
// многократные reload подряд) прерванная на навигации загрузка /sw.js иногда
// всплывает как pageerror «… due to access control checks» и роняет чужие
// контракты. Поэтому доставка SW проверяется здесь отдельно и по существу:
// заголовки, регистрация, precache и офлайн-навигация.
//
// Chromium-only по построению: compat-лейн запускает фиксированный набор
// grep-паттернов и эти тесты в него не попадают; в Chromium все проверки
// выполняются на реальном SW, без заглушек.
const { test, expect } = require('@playwright/test');

const CACHE_PATTERN = /const CACHE_NAME = '([^']+)'/;

test('service worker script is served correctly and registers on the release origin', { tag: '@pages-artifact' }, async ({ page }) => {
  // In the release lane, prove the server returns the exact transformed bytes,
  // not the similarly named source files. Ordinary source QA is unchanged.
  if (process.env.MILOVI_PAGES_ARTIFACT === '1') {
    const fs = require('node:fs');
    const paths = [
      ['/', 'index.html'], ['/release.json', 'release.json'],
      ['/gallery/', 'gallery/index.html'],
      ['/svadebnye-torty/', 'svadebnye-torty/index.html'],
      ['/meringue-roll/', 'meringue-roll/index.html'],
      ['/prigorody/pushkin/', 'prigorody/pushkin/index.html'],
      ['/js/main.js', 'js/main.js'], ['/js/nav.js', 'js/nav.js'],
      ['/js/consent-analytics.js', 'js/consent-analytics.js'],
      ['/js/gallery/main.js', 'js/gallery/main.js'],
      ['/css/style.css', 'css/style.css'], ['/css/v20-fixes.css', 'css/v20-fixes.css'],
      ['/sw.js', 'sw.js'],
    ];
    for (const [url, file] of paths) {
      const response = await page.request.get(url);
      expect(response.status(), url).toBe(200);
      expect((await response.body()).equals(fs.readFileSync('_site/' + file)), url).toBe(true);
    }
    const identity = await (await page.request.get('/release.json')).json();
    expect(identity).toEqual({ repository: 'FedorMilovanov/Milovi_Cake', sha: process.env.RELEASE_SHA });
  }

  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  const response = await page.request.get('/sw.js');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('javascript');
  expect(await response.text()).toContain("const CACHE_NAME = 'milovi-cake-");

  await page.goto('/', { waitUntil: 'load' });
  const registration = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, active: !!reg.active, scriptURL: reg.active ? reg.active.scriptURL : '' };
  });
  expect(registration.active).toBe(true);
  expect(registration.scope).toBe('http://127.0.0.1:4173/');
  expect(registration.scriptURL).toBe('http://127.0.0.1:4173/sw.js');

  // A controlled navigation proves the worker really owns the page.
  await page.reload({ waitUntil: 'load' });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  expect(errors).toEqual([]);
});

test('service worker precaches the current release assets and serves offline navigation', { tag: '@pages-artifact' }, async ({ page, context }) => {
  const sw = await (await page.request.get('/sw.js')).text();
  const cacheName = sw.match(CACHE_PATTERN)[1];

  await page.goto('/', { waitUntil: 'load' });
  const cached = await page.evaluate(async (name) => {
    await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    if (!keys.includes(name)) return { keys, entries: [] };
    const cache = await caches.open(name);
    const requests = await cache.keys();
    return { keys, entries: requests.map((request) => new URL(request.url).pathname) };
  }, cacheName);

  expect(cached.keys).toContain(cacheName);
  // The shell, the shared CSS/JS and the hero images are part of the precache list.
  for (const path of ['/', '/css/style.css', '/js/main.js', '/manifest.json']) {
    expect(cached.entries).toContain(path);
  }
  expect(cached.entries.length).toBeGreaterThanOrEqual(20);
  expect(cached.entries).toContain('/gallery/');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const uncachedRoutes = ['/certificates/', '/__milovi-offline-missing__/'];
  for (const route of uncachedRoutes) {
    expect(await page.evaluate(async path => !!(await caches.match(path)), route)).toBe(false);
  }

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#heroTitleBrand')).toHaveText('Milovi Cake');
    await expect(page.locator('.header-logo')).toBeVisible();

    const gallery = await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
    expect(gallery.status()).toBe(200);
    await expect(page.locator('h1.gx-heading')).toContainText('Галерея тортов');
    await expect(page).toHaveURL(/\/gallery\/$/);

    for (const route of uncachedRoutes) {
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response.status()).toBe(503);
      expect(response.headers()['cache-control']).toBe('no-store');
      await expect(page.locator('h1')).toHaveText('Страница недоступна без подключения к интернету');
      expect(new URL(page.url()).pathname).toBe(route);
      expect(await page.evaluate(async path => !!(await caches.match(path)), route)).toBe(false);
    }
  } finally {
    await context.setOffline(false);
  }

  // Mobile Chromium can report the offline toggle before its page network
  // stack is ready again. Probe the controlled same-origin route to observe
  // the real network 404 before asserting a navigation response.
  await expect.poll(() => page.evaluate(async () => {
    const response = await fetch(location.href, {
      cache: 'reload',
      headers: { accept: 'text/html' },
    });
    return response.status;
  }), { timeout: 15000 }).toBe(404);

  // Reconnection restores a real 404 and the real previously unavailable route.
  expect((await page.reload({ waitUntil: 'domcontentloaded' })).status()).toBe(404);
  expect((await page.goto('/certificates/', { waitUntil: 'domcontentloaded' })).status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/certificates/');
  await page.goto('/', { waitUntil: 'load' });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

// A dedicated same-origin fixture drives real CacheStorage and the browser's
// install/activate lifecycle. No production network, historical checkout, or
// mocked ServiceWorker API is needed.
for (const missing of ['/js/main.js', '/css/v20-fixes.css', '/', '/img/head_mobile.avif']) {
  test('service worker atomic update with one missing ' + missing, async ({page,context}) => {
    const http = require('node:http');
    const fs = require('node:fs');
    const path = require('node:path');
    const source = fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
    const cacheName = source.match(CACHE_PATTERN)[1];
    const previous = cacheName + '-previous-qa';
    const foreign = 'unrelated-app-qa';
    const foreignRoute = '/foreign-only/';
    const mainPath = source.match(/'([^']*\/js\/main\.js\?v=[^']+)'/)[1];
    const cssPath = source.match(/'([^']*\/css\/v20-fixes\.css\?v=[^']+)'/)[1];
    const critical = missing !== '/img/head_mobile.avif';
    let phase = 'old', fail = false, faultHits = 0;
    const server = http.createServer((req,res) => {
      const url = new URL(req.url,'http://127.0.0.1');
      if (fail && url.pathname === missing) {
        faultHits++; res.writeHead(503); res.end('injected unavailable'); return;
      }
      const isWorker = url.pathname === '/sw.js';
      const isShell = url.pathname === '/' || url.pathname === '/fixture' || url.pathname === '/gallery/';
      const body = isWorker ? (phase === 'old' ? source.replace(CACHE_PATTERN, "const CACHE_NAME = '"+previous+"'") : source)
        : isShell ? '<!doctype html><meta charset=utf-8><p id="phase">'+phase+'</p>'
        : phase + ':' + url.pathname + url.search;
      res.writeHead(200,{'Content-Type':isWorker?'application/javascript':isShell?'text/html':'text/plain','Cache-Control':'no-store'});
      res.end(body);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const keys=()=>page.evaluate(async()=>(await caches.keys()).sort());
    const body=url=>page.evaluate(async url=>{const r=await fetch(url);return r.text();},url);
    try {
      await page.goto(origin+'/fixture');
      await page.evaluate(async ({name, route}) => {
        const cache = await caches.open(name);
        await cache.put(new URL(route, location.origin).href, new Response('<h1>Foreign app</h1>', {
          headers: {'Content-Type': 'text/html'}
        }));
      }, {name: foreign, route: foreignRoute});
      await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
      await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
      await expect.poll(keys).toEqual([previous, foreign].sort());
      phase='new';fail=true;
      const update=()=>page.evaluate(async()=>{
        const reg=await navigator.serviceWorker.getRegistration();
        const completed=new Promise(resolve=>{
          reg.addEventListener('updatefound',()=>{
            const worker=reg.installing;
            const onState=()=>{if(['activated','redundant'].includes(worker.state))resolve(worker.state);};
            worker.addEventListener('statechange',onState);onState();
          },{once:true});
        });
        await reg.update();
        return Promise.race([completed,new Promise(resolve=>setTimeout(()=>resolve('timeout'),15000))]);
      });
      const outcome=await update();
      expect(faultHits).toBeGreaterThan(0);
      if(critical){
        expect(outcome).toBe('redundant');
        await expect.poll(keys).toEqual([previous, foreign].sort());
        await context.setOffline(true);
        expect(await body(mainPath)).toBe('old:'+mainPath);
        await context.setOffline(false);
        fail=false;
        expect(await update()).toBe('activated');
      }else expect(outcome).toBe('activated');
      await expect.poll(keys).toEqual([cacheName, foreign].sort());
      await context.setOffline(true);
      expect(await body(mainPath)).toBe('new:'+mainPath);
      expect(await body(cssPath)).toBe('new:'+cssPath);
      const offlineForeign = await page.goto(origin + foreignRoute, {waitUntil:'domcontentloaded'});
      expect(offlineForeign.status()).toBe(503);
      expect(offlineForeign.headers()['cache-control']).toBe('no-store');
      await expect(page.locator('h1')).toHaveText('Страница недоступна без подключения к интернету');
      expect(await page.evaluate(async ({name, route}) => {
        const cache = await caches.open(name);
        return (await cache.match(new URL(route, location.origin).href)).text();
      }, {name: foreign, route: foreignRoute})).toBe('<h1>Foreign app</h1>');
      await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
      await expect(page.locator('#phase')).toHaveText('new');
    } finally {
      await context.setOffline(false);
      await page.close();
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
  });
}


test('content-bound cache namespace preserves the active offline shell after a failed worker-only update', {
  tag: '@pages-artifact-desktop',
}, async ({ page, context }) => {
  test.skip(process.env.MILOVI_PAGES_ARTIFACT !== '1', 'requires the exact built Pages artifact');
  const fs = require('node:fs');
  const path = require('node:path');
  const http = require('node:http');
  const crypto = require('node:crypto');
  const { derivePrecacheNamespace } = require('../scripts/precache-namespace.cjs');
  const artifactRoot = path.resolve('_site');
  const originalWorker = fs.readFileSync(path.join(artifactRoot, 'sw.js'), 'utf8');
  const cacheMatch = originalWorker.match(/const CACHE_NAME\s*=\s*(['"])([^'"]+)\1/);
  expect(cacheMatch, 'built worker cache namespace').not.toBeNull();
  const originalName = cacheMatch[2];
  const baseName = originalName.replace(/-pch[0-9a-f]{24}$/, '');
  expect(baseName).not.toBe(originalName);
  const preparedWorker = originalWorker.replace(
    cacheMatch[0],
    "const CACHE_NAME = '" + baseName + "'"
  );
  const baseline = derivePrecacheNamespace(preparedWorker, artifactRoot);
  expect(baseline.worker).toBe(originalWorker);
  expect(baseline.manifest.length).toBeGreaterThanOrEqual(20);

  const marker = "console.warn('SW precache miss:', url);";
  expect(preparedWorker.split(marker)).toHaveLength(2);
  const changedPrepared = preparedWorker.replace(
    marker,
    "console.warn('SW precache miss:', url, 'namespace candidate');"
  );
  const candidate = derivePrecacheNamespace(changedPrepared, artifactRoot);
  expect(candidate.cacheName).not.toBe(originalName);
  expect(candidate.manifest).toEqual(baseline.manifest);

  let servedWorker = originalWorker;
  let failCritical = false;
  let faultHits = 0;
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.avif': 'image/avif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.ico': 'image/x-icon',
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/sw.js') {
      const bytes = Buffer.from(servedWorker, 'utf8');
      response.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
        ETag: '"' + crypto.createHash('sha256').update(bytes).digest('hex') + '"',
      });
      response.end(bytes);
      return;
    }
    if (url.pathname === '/fixture') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      response.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SW fixture</title></head><body><h1>SW lifecycle fixture</h1></body></html>');
      return;
    }
    if (failCritical && url.pathname === '/js/main.js') {
      faultHits++;
      response.writeHead(503, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
      response.end('injected critical precache failure');
      return;
    }
    const pathname = url.pathname;
    const relative = pathname === '/' ? 'index.html'
      : pathname.endsWith('/') ? pathname.slice(1) + 'index.html'
        : pathname.slice(1);
    const target = path.resolve(artifactRoot, relative);
    const inside = path.relative(artifactRoot, target);
    if (!inside || inside === '..' || inside.startsWith('..' + path.sep) || path.isAbsolute(inside) ||
      !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      response.writeHead(404, { 'Cache-Control': 'no-store' });
      response.end('not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': mime[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    response.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const keys = () => page.evaluate(async () => (await caches.keys()).sort());
  const update = () => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) throw new Error('service worker registration disappeared');
    const outcome = new Promise(resolve => {
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return resolve('missing-installing-worker');
        const readState = () => {
          if (installing.state === 'activated' || installing.state === 'redundant') {
            resolve(installing.state);
          }
        };
        installing.addEventListener('statechange', readState);
        readState();
      }, { once: true });
    });
    await registration.update();
    return Promise.race([outcome, new Promise(resolve => setTimeout(() => resolve('timeout'), 20000))]);
  });
  try {
    await page.goto(origin + '/fixture', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect.poll(keys).toEqual([originalName]);

    servedWorker = candidate.worker;
    failCritical = true;
    expect(await update()).toBe('redundant');
    expect(faultHits).toBeGreaterThan(0);
    await expect.poll(keys).toEqual([originalName]);

    await context.setOffline(true);
    const oldOffline = await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    expect(oldOffline.status()).toBe(200);
    expect(await oldOffline.text()).toBe(fs.readFileSync(path.join(artifactRoot, 'index.html'), 'utf8'));
    await context.setOffline(false);

    failCritical = false;
    expect(await update()).toBe('activated');
    await expect.poll(keys).toEqual([candidate.cacheName]);
    await context.setOffline(true);
    const newOffline = await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    expect(newOffline.status()).toBe(200);
    expect(await newOffline.text()).toBe(fs.readFileSync(path.join(artifactRoot, 'index.html'), 'utf8'));
  } finally {
    await context.setOffline(false);
    await page.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
