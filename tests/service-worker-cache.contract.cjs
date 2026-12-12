// Exercise the actual worker event handlers with controllable CacheStorage/fetch.
// Real registration, update and offline navigation remain in service-worker.spec.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
const current = source.match(/const CACHE_NAME = '([^']+)'/)[1];
const origin = 'https://milovicake.test';
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
}
function reply(body, status = 200, type = 'basic', headers = {}) {
  return { body, status, type, headers: new Headers(headers), clone: () => reply(body, status, type, headers) };
}
function harness({ network = async () => reply('fresh'), write = async () => {}, failRead = false, missing = [] } = {}) {
  const handlers = {}, stores = new Map(), writes = [], deleted = [], calls = [];
  let claimed = 0, skipped = 0;
  const key = req => typeof req === 'string' ? new URL(req, origin).href : req.url;
  const store = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  const seed = (name, url, res) => store(name).set(key(url), res);
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async name => { deleted.push(name); return stores.delete(name); },
    open: async name => {
      const entries = store(name);
      return {
        add: async url => { if (missing.includes(url)) throw Error('missing'); entries.set(key(url), reply('precache')); },
        put: async (req, res) => { writes.push([name, key(req)]); await write(); entries.set(key(req), res); },
        match: async req => entries.get(key(req)),
        delete: async req => entries.delete(key(req)),
      };
    },
    match: async (req, options = {}) => {
      if (failRead) throw Error('storage unavailable');
      const candidates = options.cacheName === undefined ? [...stores.values()] : [stores.get(options.cacheName)];
      for (const entries of candidates) if (entries?.has(key(req))) return entries.get(key(req));
    },
  };
  const self = { location: { origin }, addEventListener: (type, cb) => { handlers[type] = cb; },
    clients: { claim: async () => { claimed++; } }, skipWaiting: async () => { skipped++; } };
  vm.runInNewContext(source, { self, location: self.location, caches, URL, Response,
    console: { warn() {}, error() {} }, fetch: (req, opts) => { calls.push([req, opts]); return network(req, opts); } });
  function event(type, request) {
    let dispatching = true, response;
    const lifetimes = [];
    handlers[type]({ request, waitUntil(p) { assert(dispatching, 'late waitUntil'); lifetimes.push(p); },
      respondWith(p) { assert(dispatching, 'late respondWith'); assert.equal(response, undefined); response = p; } });
    dispatching = false;
    return { response, lifetimes, done: () => Promise.all(lifetimes) };
  }
  function fetchEvent(url, { method = 'GET', mode = 'same-origin', destination = '', headers = {} } = {}) {
    return event('fetch', { url: new URL(url, origin).href, method, mode, destination, headers: new Headers(headers) });
  }
  return { stores, seed, event, fetchEvent, writes, deleted, calls, state: () => ({ claimed, skipped }) };
}
const offline = async () => { throw Error('offline'); };

test('activation removes only obsolete owned caches and claims clients', async () => {
  const h = harness();
  for (const name of [current, 'milovi-cake-vold', 'milovi-cake-vold-jsh123-csh456',
    'milovi-cake-vold-jsh123-csh456-pchabcdef0123456789abcdef01',
    'unrelated-app', 'milovi-cake-other-app']) h.seed(name, '/', reply(name));
  await h.event('activate').done();
  assert.deepEqual([...h.stores.keys()], [current, 'unrelated-app', 'milovi-cake-other-app']);
  assert.equal(h.state().claimed, 1);
});

test('offline navigation ignores foreign and obsolete cache entries and returns true 503', async () => {
  const h = harness({ network: offline });
  h.seed('other', '/missing/', reply('wrong page'));
  h.seed('milovi-cake-vold', '/missing/', reply('old page'));
  const e = h.fetchEvent('/missing/', { mode: 'navigate' });
  const response = await e.response;
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(await response.text(), /Страница недоступна/);
  await e.done();
});

test('offline navigation uses current exact route and does not drop query identity', async () => {
  const h = harness({ network: offline });
  h.seed('other', '/gallery/', reply('foreign'));
  h.seed(current, '/gallery/', reply('gallery'));
  assert.equal((await h.fetchEvent('/gallery/', { mode: 'navigate' }).response).body, 'gallery');
  assert.equal((await h.fetchEvent('/gallery/?other=1', { mode: 'navigate' }).response).status, 503);
});

for (const url of ['/css/v20-fixes.css?v=1', '/js/consent-analytics.js?v=1', '/img/test.webp']) {
  test('offline cache miss never borrows foreign entry: ' + url, async () => {
    const h = harness({ network: offline });
    h.seed('other', url, reply('foreign'));
    h.seed('milovi-cake-vold', url, reply('obsolete'));
    const e = h.fetchEvent(url);
    assert.equal((await e.response).type, 'error');
    await e.done();
  });
}

for (const [url, options] of [['/gallery/', { mode: 'navigate' }], ['/css/v20-fixes.css?v=1', {}], ['/img/test.webp', {}]]) {
  test('response is not delayed by write but event lifetime covers it: ' + url, async () => {
    const pending = deferred();
    const h = harness({ write: () => pending.promise });
    const e = h.fetchEvent(url, options);
    assert.equal(e.lifetimes.length, 1, 'lifetime must be registered synchronously');
    assert.equal((await e.response).body, 'fresh');
    let finished = false;
    const done = e.done().then(() => { finished = true; });
    await turn();
    assert.equal(finished, false);
    assert.equal(h.writes.length, 1);
    pending.resolve(); await done;
    assert.equal(h.stores.get(current).get(origin + url).body, 'fresh');
  });
}

test('stale hit returns immediately and keeps background refresh alive', async () => {
  const download = deferred(), write = deferred();
  const h = harness({ network: () => download.promise, write: () => write.promise });
  h.seed('other', '/a.js', reply('foreign'));
  h.seed(current, '/a.js', reply('stale'));
  const e = h.fetchEvent('/a.js');
  assert.equal(e.lifetimes.length, 1);
  assert.equal((await e.response).body, 'stale');
  let finished = false;
  const done = e.done().then(() => { finished = true; });
  await turn(); assert.equal(finished, false);
  download.resolve(reply('fresh')); await turn(); assert.equal(finished, false);
  write.resolve(); await done;
  assert.equal(h.stores.get(current).get(origin + '/a.js').body, 'fresh');
});

test('failed cache write never turns successful network response into an error', async () => {
  const h = harness({ write: async () => { throw Error('quota'); } });
  const e = h.fetchEvent('/gallery/', { mode: 'navigate' });
  assert.equal(e.lifetimes.length, 1);
  assert.equal((await e.response).body, 'fresh');
  await e.done();
});

test('failed cache lookup degrades to network, offline navigation still returns 503', async () => {
  const online = harness({ failRead: true });
  const e = online.fetchEvent('/a.js');
  assert.equal((await e.response).body, 'fresh'); await e.done();
  const h = harness({ failRead: true, network: offline });
  assert.equal((await h.fetchEvent('/missing/', { mode: 'navigate' }).response).status, 503);
});

test('HTTP 404 and non-basic response pass through and are not cached', async () => {
  for (const res of [reply('not found', 404), reply('opaque', 200, 'opaque')]) {
    const h = harness({ network: async () => res });
    const e = h.fetchEvent('/missing/', { mode: 'navigate' });
    assert.equal(await e.response, res); await e.done(); assert.equal(h.writes.length, 0);
  }
});

test('forced reload bypasses current stale cache online and falls back to current cache offline', async () => {
  for (const url of ['/css/v20-fixes.css?v=1', '/js/consent-analytics.js']) {
    const h = harness(); h.seed(current, url, reply('stale'));
    const e = h.fetchEvent(url);
    assert.equal((await e.response).body, 'fresh'); assert.equal(h.calls[0][1].cache, 'reload'); await e.done();
    const f = harness({ network: offline }); f.seed('other', url, reply('foreign')); f.seed(current, url, reply('current'));
    assert.equal((await f.fetchEvent(url).response).body, 'current');
  }
});

test('non-GET, cross-origin, API, analytics, media and range stay native', () => {
  const h = harness();
  for (const [url, opt] of [['/a.js', {method:'POST'}], ['https://other.test/a.js', {}], ['/api/a', {}], ['/mc.yandex.ru/tag', {}], ['/a.mp4', {}], ['/a', {destination:'video'}], ['/a.js', {headers:{range:'bytes=0-2'}}], ['/css/v20-fixes.css', {headers:{range:'bytes=0-2'}}]]) {
    const e = h.fetchEvent(url, opt); assert.equal(e.response, undefined, url); assert.equal(e.lifetimes.length, 0, url);
  }
  assert.equal(h.calls.length, 0);
});

test('critical install failure removes only failed candidate and does not activate', async () => {
  const h = harness({ missing: ['/'] });
  h.seed('milovi-cake-vold', '/', reply('old')); h.seed('other', '/', reply('foreign'));
  await assert.rejects(h.event('install').done(), /precache-failed/);
  assert.deepEqual([...h.stores.keys()], ['milovi-cake-vold', 'other']);
  assert.equal(h.state().skipped, 0);
});

test('one optional precache miss remains permitted', async () => {
  const h = harness({ missing: ['/img/head_mobile.avif'] });
  await h.event('install').done(); assert.equal(h.state().skipped, 1); assert(h.stores.has(current));
});

// R5: an observed removal or explicit no-store must not resurrect stale content.
for (const status of [404, 410]) {
  test('authoritative ' + status + ' removes current exact cached route', async () => {
    let next = reply('old');
    const h = harness({ network: async () => { if (!next) throw Error('offline'); return next; } });
    const route = '/removed/?v=1';
    const options = { mode: 'navigate' };
    h.seed('other', route, reply('foreign'));
    h.seed(current, '/removed/?v=2', reply('other query'));
    const initial = h.fetchEvent(route, options); await initial.response; await initial.done();
    next = reply('removed', status);
    const gone = h.fetchEvent(route, options);
    assert.equal((await gone.response).status, status); await gone.done();
    next = null;
    assert.equal((await h.fetchEvent(route, options).response).status, 503);
    assert.equal(h.stores.get('other').get(origin + route).body, 'foreign');
    assert.equal(h.stores.get(current).get(origin + '/removed/?v=2').body, 'other query');
  });
}

for (const [url, options] of [['/private/', {mode:'navigate'}], ['/css/v20-fixes.css?v=1', {}], ['/img/test.webp', {}]]) {
  test('no-store evicts earlier entry and never stores fresh response: ' + url, async () => {
    let next = reply('sensitive', 200, 'basic', {'cache-control':'private, NO-STORE'});
    const h = harness({ network: async () => { if (!next) throw Error('offline'); return next; } });
    h.seed(current, url, reply('old'));
    const e = h.fetchEvent(url, options);
    await e.response; await e.done();
    assert.equal(h.writes.length, 0);
    assert.equal(h.stores.get(current).has(origin + url), false);
    next = null;
    const f = await h.fetchEvent(url, options).response;
    if (options.mode === 'navigate') assert.equal(f.status, 503);
    else assert.equal(f.type, 'error');
  });
}

test('transient 503 or network failure preserves the previous cached route', async () => {
  let next = reply('unavailable', 503, 'basic', {'cache-control':'no-store'});
  const h = harness({ network: async () => { if (!next) throw Error('offline'); return next; } });
  h.seed(current, '/gallery/', reply('known good'));
  const e = h.fetchEvent('/gallery/', { mode: 'navigate' });
  assert.equal((await e.response).status, 503); await e.done();
  next = null;
  assert.equal((await h.fetchEvent('/gallery/', { mode: 'navigate' }).response).body, 'known good');
});

test('ordinary cache-control without no-store remains cacheable', async () => {
  for (const header of ['no-cache, max-age=0', 'x-note="alpha, no-store, omega"']) {
    const h = harness({ network: async () => reply('fresh', 200, 'basic', {'cache-control':header}) });
    const e = h.fetchEvent('/gallery/', {mode:'navigate'}); await e.response; await e.done();
    assert.equal(h.writes.length, 1, header);
  }
});

test('observed removal cannot be overtaken by an already pending cache write', async () => {
  const pending = deferred();
  let next = reply('old');
  const h = harness({ network: async () => next, write: () => pending.promise });
  const a = h.fetchEvent('/removed/', {mode:'navigate'});
  await a.response; await turn(); assert.equal(h.writes.length, 1);
  next = reply('gone', 410);
  const b = h.fetchEvent('/removed/', {mode:'navigate'});
  assert.equal((await b.response).status, 410); await turn();
  pending.resolve(); await Promise.all([a.done(), b.done()]);
  assert.equal(h.stores.get(current).has(origin + '/removed/'), false);
});
