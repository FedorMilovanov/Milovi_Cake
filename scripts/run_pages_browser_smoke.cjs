#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'test-results', 'pages-artifact');
const REPORT = path.join(OUTPUT, 'report.json');
// Fixed release inventory: changing the tagged tests requires an explicit review here.
const SHARED = [
  ['back-to-top.spec.js', 'back-to-top avoids the Google Maps contact link on mobile'],
  ['corporate-enquiry.spec.js', 'corporate enquiry keeps formats, invalid inputs and prices in sync'],
  ['corporate-enquiry.spec.js', 'corporate enquiry hands off the same draft without changing contact URLs'],
  ['corporate-enquiry.spec.js', 'corporate guest sizing stays individual outside the calculator and all messengers are in the mobile menu'],
  ['corporate-enquiry.spec.js', 'corporate mobile menu locks the page, exposes all channels and restores focus'],
  ['lcp-consent.spec.js', 'first-visit bento LCP is buffered but sent exactly once only after opt-in'],
  ['analytics-origin.spec.js', 'nonproduction bento with persisted consent never loads providers or starts LCP'],
  ['a11y-catalog-nojs.spec.js', 'catalog remains actionable with JavaScript disabled and real source prices'],
  ['a11y-catalog-nojs.spec.js', 'corporate enquiry explains unavailable builder and keeps direct contact channels with JavaScript disabled'],
  ['cart-pricing.spec.js', 'maxi bento quotes author decor separately in the preview, cart and message'],
  ['cart-pricing.spec.js', 'cart line keeps type, filling, decor, biscuit and quantity of every position'],
  ['cart-pricing.spec.js', 'legacy mixed cart recalculates current prices and the complete WhatsApp quote'],
  ['cart-pricing.spec.js', 'author decor surcharge is charged once and survives quantity changes and reload'],
  ['landing-smoke.spec.js', 'theme choice keeps browser chrome, controls and navigation synchronized'],
  ['lead-handoff.spec.js', 'a contact click is not a lead; only validated, opened homepage/suburb forms count'],
  ['lead-handoff.spec.js', 'wedding date form counts a lead only for a valid WhatsApp handoff'],
  ['lead-handoff.spec.js', 'cart records each validated WhatsApp/Telegram handoff only when the tab opens'],
  ['lead-handoff.spec.js', 'denied consent suppresses lead events even for a real validated handoff'],
  ['protected-interactions.spec.js', 'premium baseline consolidation contracts', 'privacy prompts once on first visit, fails closed, and remains user-configurable'],
  ['protected-interactions.spec.js', 'premium baseline consolidation contracts', 'mobile app bar and sheet preserve closed/open visibility contract'],
  ['service-worker.spec.js', 'service worker script is served correctly and registers on the release origin'],
  ['service-worker.spec.js', 'service worker precaches the current release assets and serves offline navigation'],
  ['video-posters.spec.js', 'gallery lightbox with missing or late CDN assets', 'fallback supports buttons, thumbnails, keyboard and focus return without CDN'],
];
const DESKTOP_ONLY = [
  ['service-worker.spec.js', 'content-bound cache namespace preserves the active offline shell after a failed worker-only update'],
];
const PROJECTS = ['chromium-desktop', 'chromium-mobile'];
const history = ['tablet-header.spec.js', 'homepage header restores visibility after browser Back and reload'];
const EXPECTED = new Set(PROJECTS.flatMap(project => [
  ...SHARED.map(parts => JSON.stringify([parts, project])),
  ...(project === 'chromium-desktop'
    ? DESKTOP_ONLY.map(parts => JSON.stringify([parts, project]))
    : []),
  JSON.stringify([[history[0], history[1] + (project === 'chromium-desktop' ? ' at desktop width' : '')], project]),
]));


function checkRelease() {
  const expected = process.env.RELEASE_SHA;
  if (!/^[0-9a-f]{40}$/.test(expected || '')) throw new Error('test:pages requires an exact RELEASE_SHA');
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, '_site', 'release.json'), 'utf8'));
  if (release.repository !== 'FedorMilovanov/Milovi_Cake' || release.sha !== expected) {
    throw new Error('Pages artifact release identity mismatch');
  }
}

function checkInventory(report, execution = false) {
  const seen = new Set();
  function visit(suite, parents = []) {
    const titles = [...parents, suite.title];
    for (const spec of suite.specs || []) {
      if (titles[0] !== spec.file) throw new Error('Artifact report file mismatch: ' + spec.file);
      for (const test of spec.tests || []) {
        const key = JSON.stringify([[...titles, spec.title], test.projectName]);
        if (!EXPECTED.has(key) || seen.has(key)) throw new Error('Unexpected or duplicate artifact test: ' + key);
        seen.add(key);
        if (test.expectedStatus !== 'passed' || (execution &&
            (test.status !== 'expected' || !Array.isArray(test.results) ||
             test.results.length !== 1 || test.results[0].status !== 'passed'))) {
          throw new Error('Unaccepted artifact test: ' + key);
        }
      }
    }
    for (const child of suite.suites || []) visit(child, titles);
  }
  for (const suite of report.suites || []) visit(suite);
  if (!Array.isArray(report.errors) || report.errors.length || seen.size !== EXPECTED.size) {
    throw new Error('Incomplete artifact inventory: ' + [...EXPECTED].filter(key => !seen.has(key)).join(', '));
  }
}

function checkReport(report) {
  checkInventory(report, true);
  if (!report.stats || report.stats.expected !== EXPECTED.size || report.stats.skipped !== 0 ||
      report.stats.flaky !== 0 || report.stats.unexpected !== 0) {
    throw new Error('Unaccepted Pages execution stats');
  }
  console.log('Pages browser contracts: exact ' + EXPECTED.size + '/' + EXPECTED.size);
}

function main() {
  // Never reuse a previous result, including after a preflight or runner failure.
  fs.rmSync(REPORT, { force: true });
  if (process.env.MILOVI_BROWSER_COMPAT === '1') throw new Error('Pages smoke and compatibility are separate lanes');
  checkRelease();
  const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const env = { ...process.env, MILOVI_PAGES_ARTIFACT: '1' };
  const discovery = spawnSync(process.execPath, [cli, 'test', '--list', '--reporter=json'], {
    cwd: ROOT, env, encoding: 'utf8',
  });
  if (discovery.error) throw discovery.error;
  if (discovery.status !== 0) throw new Error('Pages discovery failed: ' + (discovery.stderr || discovery.signal || discovery.status));
  checkInventory(JSON.parse(discovery.stdout));
  const result = spawnSync(process.execPath, [cli, 'test'], {
    cwd: ROOT, env, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Pages browser runner failed: ' + (result.signal || result.status));
  checkRelease();
  checkReport(JSON.parse(fs.readFileSync(REPORT, 'utf8')));
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { checkRelease, checkInventory, checkReport };
