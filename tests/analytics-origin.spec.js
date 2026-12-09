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
    } else await page.evaluate(() => MiloviConsent.deny());
    await expect.poll(() => page.evaluate(() => window.MiloviConsent?.getChoice())).toBe('denied');
    expect(await disabled()).toBe(true);
    await expect(page.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(0);
    expect(await leads()).toHaveLength(0);
    await handoff();
    expect(await leads()).toHaveLength(0);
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
