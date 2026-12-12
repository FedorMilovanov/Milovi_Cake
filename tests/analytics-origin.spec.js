const { test, expect } = require('@playwright/test');
const { routeSiteOrigin, PRODUCTION } = require('./analytics-origin.fixture.cjs');

test.use({ serviceWorkers: 'block' });

for (const origin of [
  PRODUCTION,
  'http://127.0.0.1:4173',
  'http://localhost:4173',
  'https://fixture-preview.vercel.app',
  'https://milovicake.ru.example.invalid',
  'https://milovicake.ru:8443',
  'https://www.milovicake.ru',
]) {
  test('analytics origin boundary: ' + origin, async ({ page }) => {
    await routeSiteOrigin(page, origin);
    const vendorRequests = [];
    await page.route(/(?:googletagmanager\.com|google-analytics\.com|mc\.yandex\.ru|mc\.yandex\.com)/, route => {
      vendorRequests.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('analytics-origin-test-seeded')) {
        localStorage.setItem('milovi_analytics_consent_v1', 'granted');
        sessionStorage.setItem('analytics-origin-test-seeded', '1');
      }
      window.__providerCalls = [];
      window.gtag = (...args) => window.__providerCalls.push(['ga', ...args]);
      window.ym = (...args) => window.__providerCalls.push(['ym', ...args]);
    });
    const leads = () => page.evaluate(() => window.__providerCalls.filter(
      x => (x[0] === 'ga' && x[1] === 'event' && x[2] === 'generate_lead') ||
        (x[0] === 'ym' && x[2] === 'reachGoal' && x[3] === 'generate_lead')));
    const handoff = () => page.evaluate(() => MiloviConsent.leadHandoff('telegram', 'contact_form'));
    const disabled = () => page.evaluate(() => window['ga-disable-G-94ZZ5B8YNY']);
    await page.goto(origin + '/privacy/', { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => location.origin)).toBe(origin);
    await expect.poll(() => page.evaluate(() => window.MiloviConsent?.getChoice())).toBe('granted');
    await handoff();
    const prod = origin === PRODUCTION;
    await expect(page.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(prod ? 2 : 0);
    expect(await leads()).toHaveLength(prod ? 2 : 0);
    expect(await disabled()).toBe(!prod);
    if (prod) await expect.poll(() => vendorRequests.length).toBe(2);
    else expect(vendorRequests).toEqual([]);

    // A real revocation reloads the production document. Persist the choice,
    // verify the new page has no loaders, then grant again on this origin.
    if (prod) {
      const loaded = page.waitForEvent('load');
      await page.evaluate(() => MiloviConsent.deny());
      await loaded;
      // Revocation must not trigger another GA/GTM or Yandex provider request.
      expect(vendorRequests).toHaveLength(2);
    } else await page.evaluate(() => MiloviConsent.deny());
    await expect.poll(() => page.evaluate(() => window.MiloviConsent?.getChoice())).toBe('denied');
    expect(await disabled()).toBe(true);
    await expect(page.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(0);
    expect(await leads()).toHaveLength(0);
    await handoff();
    expect(await leads()).toHaveLength(0);
    if (prod) expect(vendorRequests).toHaveLength(2);
    else expect(vendorRequests).toEqual([]);
    const before = vendorRequests.length;
    await page.evaluate(() => MiloviConsent.grant());
    await handoff();
    await expect(page.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(prod ? 2 : 0);
    expect(await leads()).toHaveLength(prod ? 2 : 0);
    expect(await disabled()).toBe(!prod);
    if (prod) await expect.poll(() => vendorRequests.length).toBe(before + 2);
    else expect(vendorRequests).toEqual([]);
  });
}

test('nonproduction bento with persisted consent never loads providers or starts LCP', { tag: '@pages-artifact' }, async ({ page }) => {
  const origin = 'https://fixture-preview.vercel.app';
  await routeSiteOrigin(page, origin);
  const vendorRequests = [];
  await page.route(/(?:googletagmanager\.com|google-analytics\.com|mc\.yandex\.ru|mc\.yandex\.com)/, route => {
    vendorRequests.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('milovi_analytics_consent_v1', 'granted');
    window.__providerCalls = [];
    window.gtag = (...args) => window.__providerCalls.push(['ga', ...args]);
    window.ym = (...args) => window.__providerCalls.push(['ym', ...args]);
    window.__lcpObserverStarts = 0;
    const NativeObserver = window.PerformanceObserver;
    if (NativeObserver) {
      window.PerformanceObserver = class extends NativeObserver {
        observe(options) {
          const types = options && (options.entryTypes || [options.type]);
          if (types && types.includes('largest-contentful-paint')) {
            window.__lcpObserverStarts += 1;
          }
          return super.observe(options);
        }
      };
    }
  });
  await page.goto(origin + '/bento-torty/', { waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => window.MiloviConsent?.getChoice())).toBe('granted');
  expect(await page.evaluate(() => location.origin)).toBe(origin);
  await expect(page.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(0);
  expect(await page.evaluate(() => window['ga-disable-G-94ZZ5B8YNY'])).toBe(true);
  expect(await page.evaluate(() => window.__lcpObserverStarts)).toBe(0);
  await page.evaluate(() => {
    window.MiloviConsent.leadHandoff('telegram', 'contact_form');
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(await page.evaluate(() => window.__providerCalls)).toEqual([]);
  expect(vendorRequests).toEqual([]);
});
