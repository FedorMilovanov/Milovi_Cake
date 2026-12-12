'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { derivePrecacheNamespace } = require('../scripts/precache-namespace.cjs');

const worker = [
  "const CACHE_NAME = 'milovi-cake-v2026.11.16-r223-jsh1234567890ab-csh1234567890ab';",
  'const PRECACHE = [',
  "  '/',",
  "  '/css/style.css?v=20261210r06&csh=1234567890ab',",
  "  '/gallery/',",
  "  '/korporativnye-torty/',",
  "  '/img/head_mobile.avif',",
  "  '/js/main.js?v=20261210r06&jsh=1234567890ab',",
  "  '/korporativnye-torty/corporate.css?v=20261211r02',",
  "  '/korporativnye-torty/corporate.js?v=20261210r01',",
  "  '/js/gallery/main.js?v=20261205r01',",
  "  '/favicon.svg',",
  "  '/manifest.json',",
  '];',
  "self.addEventListener('install', () => {});",
  ''
].join('\n');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milovi-precache-contract-'));
  const files = {
    'index.html': '<h1>home</h1>',
    'css/style.css': 'body{color:black}',
    'gallery/index.html': '<h1>gallery</h1>',
    'korporativnye-torty/index.html': '<h1>corporate</h1>',
    'img/head_mobile.avif': 'image-bytes',
    'js/main.js': 'window.Milovi = true;',
    'korporativnye-torty/corporate.css': '.corporate{}',
    'korporativnye-torty/corporate.js': 'window.Corporate = true;',
    'js/gallery/main.js': 'window.Gallery = true;',
    'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    'manifest.json': '{"name":"Milovi"}',
  };
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, files };
}

test('content-bound namespace is deterministic and only replaces CACHE_NAME', t => {
  const { root } = fixture(t);
  const first = derivePrecacheNamespace(worker, root);
  const second = derivePrecacheNamespace(worker, root);
  assert.equal(first.cacheName, second.cacheName);
  assert.equal(first.digest, second.digest);
  assert.deepEqual(first.manifest, second.manifest);
  assert.equal(first.worker, worker.replace(
    "const CACHE_NAME = 'milovi-cake-v2026.11.16-r223-jsh1234567890ab-csh1234567890ab'",
    "const CACHE_NAME = '" + first.cacheName + "'"
  ));
});

test('worker-only logic changes produce a distinct namespace', t => {
  const { root } = fixture(t);
  const first = derivePrecacheNamespace(worker, root);
  const changed = derivePrecacheNamespace(worker.replace(
    "self.addEventListener('install', () => {});",
    "self.addEventListener('install', event => { void event; });"
  ), root);
  assert.notEqual(first.cacheName, changed.cacheName);
  assert.deepEqual(first.manifest, changed.manifest);
});

test('every exact precache payload byte change produces a distinct namespace', t => {
  const { root, files } = fixture(t);
  const original = derivePrecacheNamespace(worker, root).cacheName;
  for (const relative of Object.keys(files)) {
    const target = path.join(root, relative);
    const before = fs.readFileSync(target);
    fs.writeFileSync(target, Buffer.concat([before, Buffer.from('\nchanged')]));
    const changed = derivePrecacheNamespace(worker, root).cacheName;
    assert.notEqual(changed, original, relative);
    fs.writeFileSync(target, before);
    assert.equal(derivePrecacheNamespace(worker, root).cacheName, original, relative + ' restore');
  }
});

test('manifest order is part of the namespace', t => {
  const { root } = fixture(t);
  const reordered = worker.replace("  '/gallery/',\n  '/korporativnye-torty/',",
    "  '/korporativnye-torty/',\n  '/gallery/',");
  assert.notEqual(derivePrecacheNamespace(worker, root).cacheName,
    derivePrecacheNamespace(reordered, root).cacheName);
});

test('the exact precache URL and query are part of the namespace', t => {
  const { root } = fixture(t);
  const changedUrl = worker.replace('v=20261210r06&csh=1234567890ab',
    'v=20261210r07&csh=1234567890ab');
  assert.notEqual(derivePrecacheNamespace(worker, root).cacheName,
    derivePrecacheNamespace(changedUrl, root).cacheName);
});

test('missing files, duplicate URLs, unsafe paths and dynamic entries fail closed', t => {
  const { root } = fixture(t);
  const missing = worker.replace("  '/gallery/',", "  '/missing/',");
  assert.throws(() => derivePrecacheNamespace(missing, root), /missing or case-mismatched artifact resource/);
  const duplicate = worker.replace("  '/gallery/',",
    "  '/css/style.css?v=20261210r06&csh=1234567890ab',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(duplicate, root), /duplicate URLs/);
  const unsafe = worker.replace("  '/gallery/',", "  '/../secret',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(unsafe, root), /unsafe PRECACHE path|path traversal/);
  const dynamic = worker.replace("  '/gallery/',", "  getGalleryPath(),\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(dynamic, root), /string literals/);
  const self = worker.replace("  '/gallery/',", "  '/sw.js',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(self, root), /self-referential/);
  const external = worker.replace("  '/gallery/',", "  'https://evil.example/asset',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(external, root), /unsafe PRECACHE path/);
  const fragment = worker.replace("  '/gallery/',", "  '/gallery/#section',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(fragment, root), /unsafe PRECACHE path/);
  const encodedTraversal = worker.replace("  '/gallery/',", "  '/%2e%2e/secret',\n  '/gallery/',");
  assert.throws(() => derivePrecacheNamespace(encodedTraversal, root), /unsafe PRECACHE path/);
});

test('already namespaced workers and duplicate declarations are rejected', t => {
  const { root } = fixture(t);
  const derived = derivePrecacheNamespace(worker, root);
  assert.throws(() => derivePrecacheNamespace(derived.worker, root), /already content-bound/);
  const duplicate = worker + "\nconst PRECACHE = ['/'];\n";
  assert.throws(() => derivePrecacheNamespace(duplicate, root), /exactly one literal PRECACHE/);
});


test('artifact path lookup is case-sensitive even on Windows', t => {
  const { root } = fixture(t);
  const wrongCase = worker.replace("  '/gallery/',", "  '/Gallery/',");
  assert.throws(() => derivePrecacheNamespace(wrongCase, root), /case-mismatched artifact resource/);
});

test('symlinked artifact parents fail closed', t => {
  const { root } = fixture(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'milovi-precache-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const linked = path.join(root, 'linked');
  try {
    fs.symlinkSync(outside, linked, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'UNKNOWN'].includes(error.code)) return;
    throw error;
  }
  const linkedWorker = worker.replace("  '/gallery/',", "  '/linked/',");
  assert.throws(() => derivePrecacheNamespace(linkedWorker, root), /symlink/);
});
