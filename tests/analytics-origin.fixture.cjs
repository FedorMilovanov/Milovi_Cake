'use strict';
const { test } = require('@playwright/test');

const PRODUCTION = 'https://milovicake.ru';
const LOCAL = 'http://127.0.0.1:4173';
const productionURL = path => new URL(path, PRODUCTION).href;

// Serve exact source or built Pages bytes using the existing local QA server.
// The browser sees the actual tested origin. No environment override or
// production-server access: all unmatched network requests fail closed.
// Keep service workers blocked for the tests that install this fixture.
// A test may finish while the page is still loading fonts or images through the
// proxy below. Playwright then rejects the pending route.fetch() with "Test
// ended", and the unhandled rejection is charged to the NEXT test in the worker.
// Nobody is waiting for that response any more, so only that case is dropped;
// every failure during a running test still surfaces.
const endedWithTest = error => /Test ended|has been closed|has been disposed/.test(String(error && error.message));

async function routeSiteOrigin(page, origin = PRODUCTION) {
  await page.context().route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method())) {
      return route.abort();
    }
    const local = new URL(LOCAL);
    local.pathname = url.pathname;
    local.search = url.search;
    try {
      const response = await route.fetch({
        url: local.href, maxRedirects: 0,
        headers: { ...request.headers(), 'accept-encoding': 'identity' },
      });
      await route.fulfill({ response });
    } catch (error) {
      if (!endedWithTest(error)) throw error;
    }
  });
}

const productionTest = test.extend({
  serviceWorkers: 'block',
  page: async ({ page }, use) => {
    await routeSiteOrigin(page);
    await use(page);
  },
});

module.exports = { productionTest, productionURL, routeSiteOrigin, PRODUCTION };
