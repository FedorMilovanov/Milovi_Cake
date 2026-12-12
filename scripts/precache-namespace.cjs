'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function ensure(condition, message) {
  if (!condition) throw new Error('Precache namespace contract: ' + message);
}

function parseLiteralArray(source) {
  const entries = [];
  let index = 0;
  const whitespace = () => {
    while (index < source.length && /\s/.test(source[index])) index++;
  };
  whitespace();
  while (index < source.length) {
    const quote = source[index];
    ensure(quote === "'" || quote === '"', 'PRECACHE entries must be string literals');
    index++;
    const start = index;
    while (index < source.length && source[index] !== quote) {
      ensure(source[index] !== '\\' && source[index] !== '\r' && source[index] !== '\n',
        'escaped or multiline PRECACHE strings are not permitted');
      index++;
    }
    ensure(index < source.length, 'unterminated PRECACHE string');
    const value = source.slice(start, index);
    ensure(value.length > 0, 'empty PRECACHE URL');
    entries.push(value);
    index++;
    whitespace();
    if (index === source.length) break;
    ensure(source[index] === ',', 'unexpected PRECACHE syntax');
    index++;
    whitespace();
    if (index === source.length) break;
  }
  return entries;
}

function resolvePrecacheEntry(url, artifactRoot) {
  ensure(typeof url === 'string' && url.length > 0, 'invalid PRECACHE URL');
  const queryAt = url.indexOf('?');
  const pathname = queryAt < 0 ? url : url.slice(0, queryAt);
  const query = queryAt < 0 ? '' : url.slice(queryAt + 1);

  ensure(/^\/(?!\/)[A-Za-z0-9_./-]*$/.test(pathname) && !pathname.includes('//'),
    'unsafe PRECACHE path ' + pathname);
  ensure(queryAt < 0 || /^[A-Za-z0-9_.%&=+-]+$/.test(query),
    'unsafe PRECACHE query ' + url);
  ensure(!pathname.split('/').some(part => part === '.' || part === '..'),
    'path traversal in PRECACHE URL ' + url);
  ensure(pathname !== '/sw.js' && pathname !== '/release.json',
    'self-referential or release-witness PRECACHE URL ' + url);

  const parsed = new URL(url, 'https://milovicake.ru');
  ensure(parsed.origin === 'https://milovicake.ru' && parsed.pathname === pathname &&
    parsed.hash === '', 'non-canonical PRECACHE URL ' + url);

  const relative = pathname === '/' ? 'index.html'
    : pathname.endsWith('/') ? pathname.slice(1) + 'index.html'
      : pathname.slice(1);
  const root = path.resolve(artifactRoot);
  const absolute = path.resolve(root, relative);
  const inside = path.relative(root, absolute);
  ensure(inside && inside !== '..' && !inside.startsWith('..' + path.sep) &&
    !path.isAbsolute(inside), 'PRECACHE path escapes artifact root ' + url);

  const rootStat = fs.lstatSync(root);
  ensure(rootStat.isDirectory() && !rootStat.isSymbolicLink(),
    'artifact root is not a real directory');

  // Windows filesystems are case-insensitive by default. Walk each directory
  // entry explicitly so a wrong-case URL cannot pass locally and 404 on Pages.
  // Reject symlinked parents as well as symlinked files; path.resolve alone
  // does not detect a directory link escaping the artifact root.
  let cursor = root;
  const segments = relative.split('/');
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    let entries;
    try {
      entries = fs.readdirSync(cursor);
    } catch {
      throw new Error('Precache namespace contract: inaccessible artifact directory ' + relative);
    }
    ensure(entries.includes(segment), 'missing or case-mismatched artifact resource ' + relative);
    cursor = path.join(cursor, segment);
    let stat;
    try {
      stat = fs.lstatSync(cursor);
    } catch {
      throw new Error('Precache namespace contract: missing artifact resource ' + relative);
    }
    ensure(!stat.isSymbolicLink(), 'PRECACHE path contains a symlink ' + relative);
    if (i < segments.length - 1) {
      ensure(stat.isDirectory(), 'PRECACHE parent is not a directory ' + relative);
    } else {
      ensure(stat.isFile(), 'PRECACHE resource is not a regular file ' + relative);
    }
  }
  const bytes = fs.readFileSync(cursor);
  return { url, relative: relative.split(path.sep).join('/'), digest: sha256(bytes) };
}

/**
 * Bind a prepared (JS/CSS URL-rewritten, but not yet namespaced) worker to
 * its exact ordered precache payload. This function is shared by BUILD and
 * VERIFY; it never mutates the input worker or artifact files.
 */
function derivePrecacheNamespace(worker, artifactRoot) {
  ensure(typeof worker === 'string' && worker.length > 0, 'worker source is empty');
  const cacheMatches = [...worker.matchAll(/(const CACHE_NAME\s*=\s*)(["'])([^"']+)\2/g)];
  ensure(cacheMatches.length === 1, 'worker must declare exactly one CACHE_NAME');
  const cacheMatch = cacheMatches[0];
  const baseName = cacheMatch[3];
  ensure(/^milovi-cake-v[\w.-]+$/.test(baseName) && !baseName.includes('-pch'),
    'invalid or already content-bound base namespace');

  const declarations = [...worker.matchAll(/const\s+PRECACHE\s*=\s*\[([\s\S]*?)\]\s*;/g)];
  ensure(declarations.length === 1, 'worker must declare exactly one literal PRECACHE array');
  const urls = parseLiteralArray(declarations[0][1]);
  ensure(urls.length > 0 && new Set(urls).size === urls.length,
    'PRECACHE must be nonempty and contain no duplicate URLs');

  const root = path.resolve(artifactRoot);
  const manifest = urls.map(url => {
    const entry = resolvePrecacheEntry(url, root);
    return [entry.url, entry.relative, entry.digest];
  });
  const workerDigest = sha256(Buffer.from(worker, 'utf8'));
  const digest = sha256(JSON.stringify({ worker: workerDigest, precache: manifest }));
  const cacheName = baseName + '-pch' + digest.slice(0, 24);
  const finalWorker = worker.replace(
    /const CACHE_NAME(\s*=\s*)(["'])[^"']+\2/,
    (_, assignment, quote) => 'const CACHE_NAME' + assignment + quote + cacheName + quote
  );
  ensure(finalWorker !== worker && finalWorker.includes(cacheName),
    'failed to bind derived cache namespace');
  return { cacheName, digest, workerDigest, manifest, worker: finalWorker };
}

module.exports = { derivePrecacheNamespace };
