'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkInventory, checkReport } = require('../scripts/run_pages_browser_smoke.cjs');
const root = path.resolve(__dirname, '..');

test('real pinned Playwright inventory and same-count negative controls', () => {
  const result = spawnSync(process.execPath, [
    path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'),
    'test', '--list', '--reporter=json',
  ], { cwd: root, env: { ...process.env, MILOVI_PAGES_ARTIFACT: '1', MILOVI_BROWSER_COMPAT: '0' }, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const discovered = JSON.parse(result.stdout);
  checkInventory(discovered);
  const report = structuredClone(discovered);
  function specs(suites) {
    return suites.flatMap(s => [...(s.specs || []), ...specs(s.suites || [])]);
  }
  for (const spec of specs(report.suites)) for (const entry of spec.tests) {
    entry.status = 'expected';
    entry.results = [{ status: 'passed' }];
  }
  const expectedCases = specs(report.suites).reduce((total, spec) => total + spec.tests.length, 0);
  report.stats = { expected: expectedCases, skipped: 0, flaky: 0, unexpected: 0 };
  // This is a status fixture, not evidence that the site ran in a browser.
  checkReport(report);
  const cases = [
    r => { specs(r.suites)[0].title += ' replacement'; },
    r => { const s = specs(r.suites)[0]; s.tests[1] = structuredClone(s.tests[0]); },
    r => { specs(r.suites)[0].file = 'replacement.spec.js'; },
    r => { specs(r.suites)[0].tests[0].status = 'skipped'; },
    r => { specs(r.suites)[0].tests[0].results.push({ status: 'passed' }); },
    r => { r.stats.flaky = 1; },
    r => { r.stats.expected += 1; },
  ];
  for (const mutate of cases) {
    const bad = structuredClone(report);
    mutate(bad);
    assert.throws(() => checkReport(bad));
  }
  const badList = structuredClone(discovered);
  specs(badList.suites)[0].title += ' replacement';
  assert.throws(() => checkInventory(badList));
});
