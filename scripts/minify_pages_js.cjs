'use strict';

// Deterministic release artifact minification. Never change source JavaScript.
// Version the five classic script URLs and SW precache by their actual content.
// --verify recomputes and audits the existing artifact without writing files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {minify} = require('terser');
const {transformSync: transformCss} = require('esbuild');
const {derivePrecacheNamespace} = require('./precache-namespace.cjs');

const root = path.resolve(__dirname, '..');
const artifact = path.join(root, '_site');
const names = Object.freeze([
  'main.js', 'nav.js', 'mc-2026.js', 'v20-faq-fix.js', 'consent-analytics.js',
]);
const nameSet = new Set(names);
const cssNames = Object.freeze([
  'style.css', 'fonts.css', 'fonts-italic.css', 'mc-2026.css',
  'premium-overrides.css', 'v20-dark-and-fixes.css',
  'v20-fixes.css', 'final-fixes.css', 'gallery/gallery-2026.css',
]);
const cssNameSet = new Set(cssNames);
// Minify only the six verified runtime stylesheets. Preserve their link order,
// non-target font/gallery stylesheets and all original readable source CSS.
const minifiedCssNames = new Set([
  'style.css', 'mc-2026.css', 'premium-overrides.css',
  'v20-dark-and-fixes.css', 'v20-fixes.css', 'final-fixes.css',
]);
const verify = process.argv.slice(2).includes('--verify');
if (process.argv.slice(2).some(arg => arg !== '--verify')) {
  throw new Error('Usage: node scripts/minify_pages_js.cjs [--verify]');
}
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
function ensure(condition, message) {
  if (!condition) throw new Error('Pages JS build contract: ' + message);
}
function allHtml(dir) {
  const result = [];
  for (const item of fs.readdirSync(dir, {withFileTypes:true})) {
    const p = path.join(dir, item.name);
    if (item.isDirectory()) result.push(...allHtml(p));
    else if (item.isFile() && item.name.endsWith('.html')) result.push(p);
  }
  return result.sort();
}
function parseCandidateName(url) {
  const pathname = url.split('?')[0].split('#')[0];
  const match = pathname.match(/(?:^|\/)js\/([^/]+\.js)$/);
  return match && nameSet.has(match[1]) ? match[1] : null;
}
function addContentVersion(url, shortHash, key = 'jsh') {
  const u = url.split('#');
  ensure(u.length <= 2, 'unexpected fragment ' + url);
  const hash = u.length === 2 ? '#' + u[1] : '';
  const parts = u[0].split('?');
  ensure(parts.length <= 2, 'unexpected query string ' + url);
  const query = new URLSearchParams(parts[1] || '');
  ensure(!query.has(key), 'already contains artifact hash '+key+': ' + url);
  query.set(key, shortHash);
  return parts[0] + '?' + query.toString() + hash;
}
function matchVersions(url, expectedHash, key = 'jsh') {
  const q = url.split('?');
  if (q.length !== 2) return false;
  const params = new URLSearchParams(q[1]);
  return params.getAll(key).length === 1 && params.get(key) === expectedHash;
}
function updateHtml(html, digests) {
  let count = 0;
  const output = html.replace(/(<script\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2/gi,
    (original, prefix, quote, src) => {
      const name = parseCandidateName(src);
      if (!name) return original;
      count += 1;
      return prefix + quote + addContentVersion(src, digests[name]) + quote;
    });
  return {output, count};
}
function auditHtml(html, digests, page) {
  let count = 0;
  html.replace(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']+)\1/gi, (_, q, src) => {
    const name = parseCandidateName(src);
    if (name) {
      count++;
      ensure(matchVersions(src, digests[name]), page + ' incorrect JS hash for ' + name);
    }
    return _;
  });
  return count;
}
// Keep readable source and every external stylesheet link intact. Only the
// existing main inline block on the roll landing is transformed in Pages.
function minifyRollInlineCss(html) {
  const blocks = [...html.matchAll(/<style>([\s\S]*?)<\/style>/gi)]
    .filter(match => match[1].trimStart().startsWith('*, *::before, *::after {'));
  ensure(blocks.length === 1, 'roll main inline CSS block must be unique');
  const match = blocks[0];
  const result = transformCss(match[1], {
    loader:'css', minify:true, charset:'utf8', sourcefile:'meringue-roll-inline.css',
    target:['chrome100', 'firefox100', 'safari15'], legalComments:'none',
  });
  ensure(!result.warnings.length, 'roll inline CSS minification warning');
  const bytes = Buffer.from(result.code, 'utf8');
  ensure(bytes.length > 1000 && bytes.length < Buffer.byteLength(match[1]),
    'invalid roll inline CSS minifier output');
  const countBackdrop = value =>
    (value.match(/(?<!-webkit-)backdrop-filter\s*:/g) || []).length;
  ensure(countBackdrop(result.code) >= countBackdrop(match[1]),
    'roll inline minification removed standard backdrop-filter');
  ensure(!/<\/style/i.test(result.code), 'roll inline CSS would close style element');
  const start = match.index + '<style>'.length;
  return html.slice(0, start) + result.code + html.slice(start + match[1].length);
}
function parseCssCandidateName(url) {
  const pathname = url.split('?')[0].split('#')[0];
  const match = pathname.match(/(?:^|\/)css\/([^?#]+\.css)$/i);
  return match && cssNameSet.has(match[1]) ? match[1] : null;
}
function updateCssHtml(html, digests) {
  let count = 0;
  const output = html.replace(/(<link\b[^>]*\bhref\s*=\s*)(["'])([^"']+)\2/gi,
    (original, prefix, quote, href) => {
      const name = parseCssCandidateName(href);
      if (!name) return original;
      count++;
      return prefix + quote + addContentVersion(href, digests[name], 'csh') + quote;
    });
  return {output, count};
}
function auditCssHtml(html, digests, page) {
  let count = 0;
  html.replace(/<link\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/gi,
    (original, quote, href) => {
      const name = parseCssCandidateName(href);
      if (name) {
        count++;
        ensure(matchVersions(href, digests[name], 'csh'),
          page + ' incorrect CSS hash for ' + name);
      }
      return original;
    });
  return count;
}
function cssLinkSequence(html) {
  return [...html.matchAll(/<link\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/gi)]
    .map(match => parseCssCandidateName(match[2])).filter(Boolean);
}
function classicScriptSequence(html) {
  const sequence = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*(["'])([^"']+)\1/gi)) {
    const name = parseCandidateName(match[2]);
    if (name) sequence.push(name);
  }
  return sequence;
}
function transformSw(text, digests, aggregateHash, cssDigests, cssAggregateHash) {
  const occurrences = {};
  for (const name of names) occurrences[name] = 0;
  let output = text.replace(/(["'])(\/js\/([^"'/?]+\.js)\?[^"']+)\1/g,
    (original, quote, url, filename) => {
      if (!nameSet.has(filename)) return original;
      occurrences[filename]++;
      return quote + addContentVersion(url, digests[filename]) + quote;
    });
  for (const name of names) {
    ensure(occurrences[name] === 1, 'SW precache must list exactly one ' + name);
  }
  const cssOccurrences = {};
  for (const name of cssNames) cssOccurrences[name] = 0;
  output = output.replace(/(["'])(\/css\/([^"'?]+\.css)\?[^"']+)\1/g,
    (original, quote, url, filename) => {
      if (!cssNameSet.has(filename)) return original;
      cssOccurrences[filename]++;
      return quote + addContentVersion(url, cssDigests[filename], 'csh') + quote;
    });
  for (const name of cssNames) {
    ensure(cssOccurrences[name] === 1,
      'SW precache must list exactly one CSS file ' + name);
  }
  const cacheRegex = /(const CACHE_NAME\s*=\s*)(["'])([^"']+)\2/;
  const match = output.match(cacheRegex);
  ensure(match && match[3] && !match[3].includes('-jsh'),
    'SW cache version has unexpected syntax');
  const cacheName = match[3] + '-jsh' + aggregateHash + '-csh' + cssAggregateHash;
  const prepared = output.replace(cacheRegex,
    (_, prefix, quote) => prefix + quote + cacheName + quote);
  ensure(prepared.includes(cacheName), 'SW base cache name missing');
  return {prepared, cacheName};
}
function auditSw(sw, digests, cssDigests, cacheName) {
  const match = sw.match(/const CACHE_NAME\s*=\s*(["'])([^"']+)\1/);
  ensure(match && match[2] === cacheName, 'SW cache namespace mismatch');
  for (const name of names) {
    const re = new RegExp('/js/' + name.replaceAll('.', '\\.') + '\\?[^\\x27"\\s]+', 'g');
    const urls = sw.match(re) || [];
    ensure(urls.length === 1 && matchVersions(urls[0], digests[name]),
      'SW stale/missing JS precache version for ' + name);
  }
  for (const name of cssNames) {
    const re = new RegExp('/css/' + name.replaceAll('.', '\\.') + '\\?[^\\x27"\\s]+', 'g');
    const urls = sw.match(re) || [];
    ensure(urls.length === 1 && matchVersions(urls[0], cssDigests[name], 'csh'),
      'SW stale/missing CSS precache version for ' + name);
  }
}
(async function main() {
  ensure(fs.existsSync(path.join(artifact, 'index.html')), '_site absent');
  const digests = {};
  const output = {};
  for (const name of names) {
    const sourcePath = path.join(root, 'js', name);
    const targetPath = path.join(artifact, 'js', name);
    ensure(fs.existsSync(sourcePath) && fs.existsSync(targetPath), 'missing ' + name);
    const code = fs.readFileSync(sourcePath, 'utf8');
    const result = await minify({[name]:code}, {
      ecma:2020, module:false, toplevel:false,
      compress:{defaults:true,passes:1},
      mangle:{toplevel:false,keep_fnames:true,keep_classnames:true},
      keep_fnames:true,keep_classnames:true,
      format:{comments:/^!/},
    });
    ensure(result.code && result.code.length > 100, 'invalid minifier output for '+name);
    const bytes = Buffer.from(result.code + '\n', 'utf8');
    const digest = sha256(bytes).slice(0, 12);
    digests[name] = digest;
    output[name] = bytes;
    if (verify) ensure(fs.readFileSync(targetPath).equals(bytes), 'byte mismatch for '+name);
    else fs.writeFileSync(targetPath, bytes);
  }
  const aggregateHash = sha256(Buffer.from(names.map(name => name + ':' + digests[name]).join('\n'))).slice(0, 12);
  // Bind deployed CSS URLs to the exact transformed artifact bytes. The same
  // deterministic transform must pass verification without rewriting files.
  const cssDigests = {};
  for (const name of cssNames) {
    const sourcePath = path.join(root, 'css', name);
    const targetPath = path.join(artifact, 'css', name);
    ensure(fs.existsSync(sourcePath) && fs.existsSync(targetPath),
      'missing CSS source or artifact ' + name);
    const sourceBytes = fs.readFileSync(sourcePath);
    let bytes = sourceBytes;
    if (minifiedCssNames.has(name)) {
      const result = transformCss(sourceBytes.toString('utf8'), {
        loader:'css', minify:true, charset:'utf8', sourcefile:name,
        target:['chrome100', 'firefox100', 'safari15'], legalComments:'none',
      });
      ensure(!result.warnings.length, 'CSS minification warning in ' + name);
      bytes = Buffer.from(result.code, 'utf8');
      ensure(bytes.length > 100, 'invalid CSS minifier output for ' + name);
      // Standard backdrop-filter is required for Chrome/Firefox. A previous
      // Lightning CSS experiment removed it and visibly changed the header.
      const countBackdrop = value =>
        (value.toString('utf8').match(/(?<!-webkit-)backdrop-filter\s*:/g) || []).length;
      ensure(countBackdrop(bytes) >= countBackdrop(sourceBytes),
        'CSS minification removed standard backdrop-filter in ' + name);
    }
    if (verify) ensure(fs.readFileSync(targetPath).equals(bytes),
      'CSS artifact byte mismatch for ' + name);
    else fs.writeFileSync(targetPath, bytes);
    cssDigests[name] = sha256(bytes).slice(0, 12);
  }
  const cssAggregateHash = sha256(Buffer.from(cssNames.map(name =>
    name + ':' + cssDigests[name]).join('\n'))).slice(0, 12);
  const swPath = path.join(artifact, 'sw.js');
  const sourceSw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const {prepared:preparedSw} = transformSw(sourceSw, digests, aggregateHash, cssDigests, cssAggregateHash);

  let pages = 0, references = 0, cssReferences = 0;
  for (const f of allHtml(artifact)) {
    const current = fs.readFileSync(f, 'utf8');
    const relative = path.relative(artifact, f);
    const sourcePage = path.join(root, relative);
    ensure(fs.existsSync(sourcePage), relative + ' has no matching source');
    const sourceHtml = fs.readFileSync(sourcePage, 'utf8');
    const isRoll = relative.split(path.sep).join('/') === 'meringue-roll/index.html';
    // Derive the entire expected roll document from source in both build and
    // verify. Fail closed on any other HTML mutation, not just CSS/link drift.
    const expectedRoll = isRoll ? minifyRollInlineCss(
      updateCssHtml(updateHtml(sourceHtml, digests).output, cssDigests).output
    ) : null;
    if (!verify) {
      const jsResult = updateHtml(current, digests);
      const cssResult = updateCssHtml(jsResult.output, cssDigests);
      if (isRoll) {
        const output = minifyRollInlineCss(cssResult.output);
        ensure(output === expectedRoll, relative + ' unexpected pre-minification HTML drift');
        fs.writeFileSync(f, output, 'utf8');
      } else if (jsResult.count || cssResult.count) {
        fs.writeFileSync(f, cssResult.output, 'utf8');
      }
    }
    const content = fs.readFileSync(f, 'utf8');
    if (isRoll) ensure(content === expectedRoll, relative + ' exact inline CSS/HTML byte mismatch');
    const count = auditHtml(content, digests, relative);
    const cssCount = auditCssHtml(content, cssDigests, relative);
    ensure(JSON.stringify(cssLinkSequence(content)) ===
      JSON.stringify(cssLinkSequence(sourceHtml)),
      relative + ' CSS link list differs from source');
    ensure(JSON.stringify(classicScriptSequence(content)) ===
      JSON.stringify(classicScriptSequence(sourceHtml)),
      relative + ' classic script tag list differs from source');
    pages++;
    references += count;
    cssReferences += cssCount;
  }
  ensure(references >= 5, 'no HTML script URL updates found');
  ensure(cssReferences >= cssNames.length, 'no HTML CSS URL updates found');

  // HTML is now final: the release witness, JS/CSS revisions and roll inline
  // minification are all reflected in the exact bytes that the SW will cache.
  // Derive one namespace from the prepared worker plus its ordered full payload.
  const namespace = derivePrecacheNamespace(preparedSw, artifact);
  if (verify) ensure(fs.readFileSync(swPath, 'utf8') === namespace.worker,
    'SW artifact bytes differ from the content-bound worker');
  else fs.writeFileSync(swPath, namespace.worker, 'utf8');
  auditSw(fs.readFileSync(swPath, 'utf8'), digests, cssDigests, namespace.cacheName);

  console.log('Pages JS artifact ' + (verify ? 'VERIFY OK' : 'BUILD OK') +
    ': '+ names.length +' JS files; '+references+' HTML refs; '+pages+
    ' HTML pages; '+cssReferences+' CSS refs; SW cache '+namespace.cacheName+
    '; precache '+namespace.manifest.length+' resources; pch '+namespace.digest.slice(0,24)+
    '; sha256-12 JS '+JSON.stringify(digests)+
    '; CSS '+JSON.stringify(cssDigests));
})().catch(error => {console.error(error.stack || String(error));process.exitCode = 1});
