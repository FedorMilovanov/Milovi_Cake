'use strict';
const { test } = require('@playwright/test');

const PRODUCTION = 'https://milovicake.ru';
const LOCAL = 'http://127.0.0.1:4173';
const productionURL = path => new URL(path, PRODUCTION).href;

// Serve exact source or built Pages bytes using the existing local QA server.
// The browser sees the actual tested origin. No environment override or
// production-server access: all unmatched network requests fail closed.
// Keep service workers blocked for the tests that install this fixture.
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
    const response = await route.fetch({
      url: local.href, maxRedirects: 0,
      headers: { ...request.headers(), 'accept-encoding': 'identity' },
    });
    return route.fulfill({ response });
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
