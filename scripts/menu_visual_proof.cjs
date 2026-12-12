#!/usr/bin/env node
/** Dev-only comparison of the active mobile app-shell, never shipped. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const args = {};
for (const raw of process.argv.slice(2)) {
  const m = /^--([\w-]+)=(.*)$/.exec(raw);
  if (m) args[m[1]] = m[2];
}
const BASE = (args.base || 'http://127.0.0.1:4173').replace(/\/$/, '');
const OUT = path.resolve(args.out || '_review_screens/menu');
const PREFIX = args.prefix || 'after';
const ONLY = args.only ? args.only.split(',') : null;
const VIEWPORTS = [
  { width: 320, height: 568 }, { width: 360, height: 740 },
  { width: 390, height: 844 }, { width: 430, height: 932 },
  { width: 768, height: 1024 }, { width: 390, height: 420 },
  { width: 667, height: 375 },
];
const THEMES = ['light', 'dark'];
const TIMEOUT = 15000;

async function liveSHA() {
  const url = new URL('/release.json', BASE);
  url.searchParams.set('visual-proof', String(Date.now()));
  const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`release witness HTTP ${response.status}`);
  const data = await response.json();
  if (data.repository !== 'FedorMilovanov/Milovi_Cake' || typeof data.sha !== 'string' || !/^[0-9a-f]{40}$/.test(data.sha)) {
    throw new Error('Invalid live release witness');
  }
  return data.sha;
}

function sourceSHA() {
  // Ordinary local previews may contain uncommitted changes. Never label them exact.
  if (!args.sha) return null;
  if (args.evidence !== 'tracked-source' || process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.CANDIDATE_SHA !== args.sha || BASE !== 'http://127.0.0.1:4173') {
    throw new Error('Exact source evidence requires the hosted tracked-source archive; local previews must omit --sha');
  }
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[0-9a-f]{40}$/.test(args.sha) || head !== args.sha) throw new Error('Candidate checkout SHA mismatch');
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--']);
  return head;
}

async function openMenu(page) {
  const more = page.locator('#mcMoreBtn');
  await more.waitFor({ state: 'attached', timeout: TIMEOUT });
  // The actual mobile bar is intentionally veiled on the first screen.
  await page.evaluate(() => window.scrollTo(0, Math.max(520, Math.round(window.innerHeight * 0.8))));
  await page.waitForFunction(() => {
    const nav = document.getElementById('mcNav');
    return nav && !nav.hasAttribute('inert') && nav.getAttribute('aria-hidden') !== 'true' &&
      !document.body.classList.contains('mc-nav-veiled');
  }, null, { timeout: TIMEOUT });
  await more.click({ timeout: TIMEOUT });
  await page.locator('#mcSheet.mc-open').waitFor({ state: 'visible', timeout: TIMEOUT });
  await page.waitForFunction(() => document.getElementById('mcMoreBtn')?.getAttribute('aria-expanded') === 'true', null, { timeout: TIMEOUT });
  await page.waitForFunction(() => {
    const menu = document.getElementById('mcSheet');
    return menu && menu.getAnimations().every(animation => animation.playState !== 'running');
  }, null, { timeout: TIMEOUT });
  await page.waitForTimeout(40);
}

function measure() {
  const menu = document.getElementById('mcSheet');
  if (!menu) return null;
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const rows = Array.from(menu.querySelectorAll('a[href], button')).filter(el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clipped = rows.filter(el => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; });
  const overflowX = rows.filter(el => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5; });
  const labels = items => items.map(el => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 28));
  const close = menu.querySelector('.mc-sheet-close');
  if (!close) throw new Error('Missing mcSheet close control');
  const closeRest = close.getBoundingClientRect();
  const priorTransition = close.style.transition;
  const wasPressed = close.classList.contains('mc-press');
  close.style.transition = 'none';
  close.classList.add('mc-press');
  void close.offsetWidth;
  const closePressed = close.getBoundingClientRect();
  close.classList.toggle('mc-press', wasPressed);
  close.style.transition = priorTransition;
  const tapTooSmall = labels(clipped);
  if (closePressed.width < 44 || closePressed.height < 44) tapTooSmall.push('Закрыть (pressed)');
  return {
    surface: 'mcSheet', open: menu.classList.contains('mc-open'), vw, vh,
    menu: box(menu), head: box(menu.querySelector('.mc-sheet-head')), foot: box(menu.querySelector('.mc-sheet-safe')),
    bodyScrolls: menu.scrollHeight > menu.clientHeight + 1,
    bodyOverflow: Math.max(0, menu.scrollHeight - menu.clientHeight),
    rows: rows.length, rowsAboveFold: rows.filter(el => el.getBoundingClientRect().bottom <= vh + 0.5).length,
    closeTarget: { rest: { w: Math.round(closeRest.width), h: Math.round(closeRest.height) }, pressed: { w: Math.round(closePressed.width), h: Math.round(closePressed.height) } },
    tapTooSmall, overflowX: labels(overflowX), theme: document.documentElement.getAttribute('data-theme'),
  };
}

async function capture(browser, viewport, theme, route, filename) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: viewport.width <= 430, hasTouch: viewport.width <= 430, locale: 'ru-RU' });
  try {
    await context.addInitScript(themeValue => {
      localStorage.setItem('mc_theme', themeValue);
      localStorage.setItem('milovi_analytics_consent_v1', 'denied');
    }, theme);
    const page = await context.newPage();
    const url = new URL(route, BASE).href;
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    if (!response || !response.ok() || page.url() !== url) throw new Error(`Unexpected navigation: ${route} -> ${page.url()}`);
    await openMenu(page);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(40);
    const stats = await page.evaluate(measure);
    if (!stats || !stats.open || !stats.menu || stats.menu.w <= 0 || stats.menu.h <= 0 || !stats.rows || stats.theme !== theme || stats.vw !== viewport.width || stats.vh !== viewport.height ||
        stats.menu.x >= stats.vw || stats.menu.y >= stats.vh || stats.menu.x + stats.menu.w <= 0 || stats.menu.y + stats.menu.h <= 0) {
      throw new Error(`Incomplete menu evidence: ${route} ${viewport.width}x${viewport.height} ${theme}: ${JSON.stringify(stats)}`);
    }
    await page.screenshot({ path: path.join(OUT, filename), fullPage: false, animations: 'disabled' });
    return { viewport, theme, page: route, ...stats };
  } finally {
    await context.close();
  }
}

async function main() {
  if (!['before', 'after'].includes(PREFIX)) throw new Error('Invalid evidence prefix');
  const sha = PREFIX === 'before' ? await liveSHA() : sourceSHA();
  const selected = VIEWPORTS.filter(v => !ONLY || ONLY.includes(String(v.width)));
  if (!selected.length) throw new Error('No matching viewport');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  try {
    for (const viewport of selected) {
      for (const theme of THEMES) {
        report.push(await capture(browser, viewport, theme, '/', `${PREFIX}-${viewport.width}x${viewport.height}-${theme}.png`));
      }
    }
    for (const theme of THEMES) {
      report.push(await capture(browser, { width: 390, height: 844 }, theme, '/prigorody/pushkin/', `${PREFIX}-390x844-${theme}-suburb.png`));
    }
  } finally {
    await browser.close();
  }
  if (PREFIX === 'before' && await liveSHA() !== sha) throw new Error('Live release changed during capture');
  if (PREFIX === 'after' && sha !== sourceSHA()) throw new Error('Candidate source changed during capture');
  const expected = selected.length * THEMES.length + THEMES.length;
  if (report.length !== expected) throw new Error(`Incomplete inventory ${report.length}/${expected}`);
  fs.writeFileSync(path.join(OUT, `${PREFIX}-report.json`), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(OUT, `${PREFIX}-identity.json`), JSON.stringify({ sha, base: BASE, scope: PREFIX === 'before' ? 'published-release' : sha ? 'tracked-source' : 'preview', surface: 'mcSheet', count: expected, fullMatrix: !ONLY }, null, 2));
  for (const row of report) {
    const flags = [];
    if (row.tapTooSmall.length) flags.push(`tap<44:${row.tapTooSmall.join('|')}`);
    if (row.overflowX.length) flags.push(`overflowX:${row.overflowX.join('|')}`);
    if (row.menu.h > row.vh + 1) flags.push(`menu taller than viewport (${row.menu.h}>${row.vh})`);
    if (PREFIX === 'after' && flags.length) throw new Error(`Candidate menu geometry regression at ${row.vw}x${row.vh} ${row.theme}: ${flags.join('; ')}`);
    console.log(`::notice title=Menu ${PREFIX} ${row.vw}x${row.vh} ${row.theme}::rows=${row.rows} aboveFold=${row.rowsAboveFold} bodyScroll=${row.bodyOverflow}px | ${flags.join(' ') || 'no geometry flags'}`);
  }
  console.log(`Saved ${report.length} menu screenshots to ${OUT}; SHA=${sha || 'unverified working tree'}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
