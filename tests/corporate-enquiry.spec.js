const { test, expect } = require('@playwright/test');

// The dedicated SW test covers offline transport; these interactions exercise
// source and exact release HTML without a stale cache masking state changes.
test.use({ serviceWorkers: 'block' });

const route = '/korporativnye-torty/';
const format = (page, value) => page.locator('[data-group="format"][data-value="' + value + '"]');

test('corporate enquiry keeps formats, invalid inputs and prices in sync', { tag: '@pages-artifact' }, async ({ page }) => {
  await page.goto(route);
  const preview = page.locator('#briefPreview');
  const total = page.locator('#briefTotal');
  const weight = page.locator('#briefWeight');
  const guests = page.locator('#briefGuests');
  const qty = page.locator('#briefQty');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://milovicake.ru' + route);
  await format(page, 'Торт').click();
  await guests.fill('100');
  await weight.fill('15');
  await expect(total).toContainText(/42\s*000/);
  await format(page, '3D-торт').click();
  await expect(total).toContainText(/75\s*000/);
  await format(page, 'Многоярусный торт').click();
  await expect(total).toContainText('индивидуальный расчёт');

  const pick = page.locator('[data-pick="Капкейки"]');
  const card = page.locator('.format').filter({ has: pick });
  const head = card.locator('.format__head');
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  await pick.click();
  await expect(qty).toBeVisible();
  await expect(weight).toBeHidden();
  await expect(page.locator('[data-group="format"][aria-pressed="true"]')).toHaveCount(1);
  await qty.fill('150');
  await expect(total).toContainText(/52\s*500/);
  await expect(preview).toContainText('Количество: 150 шт');
  await expect(preview).not.toContainText('Вес:');
  await qty.fill('6.5');
  await expect(qty).toHaveAttribute('aria-invalid', 'true');
  await expect(preview).toContainText('Количество: 6,5 шт (уточним');
  await expect(total).not.toContainText(/2\s*450/);

  await format(page, 'Торт').click();
  await expect(qty).toBeHidden();
  await expect(weight).toBeVisible();
  await weight.fill('1');
  await expect(total).toContainText('индивидуальное согласование');
  await expect(page.locator('#briefConflict')).toBeVisible();
  await expect(preview).not.toContainText('Форма торта:');
  await weight.fill('-5');
  await expect(weight).toHaveAttribute('aria-invalid', 'true');
  await expect(total).toContainText('уточним по весу');
  await weight.fill('');
  await guests.fill('2000');
  await expect(total).toContainText('индивидуальный расчёт');
  await expect(total).not.toContainText(/840\s*000/);
  await guests.fill('20.5');
  await expect(guests).toHaveAttribute('aria-invalid', 'true');
  await expect(total).toContainText('уточним по числу гостей');
  await expect(preview).not.toContainText('Форма торта:');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('corporate enquiry hands off the same draft without changing contact URLs', { tag: '@pages-artifact' }, async ({ page }) => {
  // Synthetic witnesses only: intercept contact navigations and clipboard.
  // No real message, chat, or third-party analytics request is sent by this test.
  const analytics = [];
  await page.route(/https:\/\/(?:[^/]+\.)?(?:googletagmanager\.com|google-analytics\.com|yandex\.ru|yandex\.com)\//, r => {
    analytics.push(r.request().url());
    return r.abort();
  });
  await page.addInitScript(() => {
    const witness = window.__corporateWitness = { copies: [], opened: [], allowed: true };
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.href.startsWith('https://wa.me/')) { witness.opened.push(this.href); return; }
      return originalClick.call(this);
    };
    document.execCommand = command => {
      if (command !== 'copy' || !witness.allowed) return false;
      const ta = [...document.querySelectorAll('textarea[readonly]')].pop();
      if (!ta) return false;
      witness.copies.push(ta.value);
      return true;
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => {
        if (!witness.allowed) throw Error('synthetic clipboard denial');
        witness.copies.push(text);
      }
    } });
    document.addEventListener('click', event => {
      const a = event.target.closest('a');
      if (a && (a.id === 'tgLink' || a.id === 'maxLink')) {
        event.preventDefault();
        witness.opened.push(a.href);
      }
    });
  });
  await page.goto(route);
  // Fixed three-channel row; the icon/text orientation follows the card,
  // not viewport assumptions. Verify actual geometry in both themes.
  const channels = page.locator('.brief-actions__row .brief-messenger');
  await expect(channels).toHaveCount(3);
  const originalTheme = await page.locator('html').getAttribute('data-theme');
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
    await expect.poll(() => channels.evaluateAll(links => {
      const row = links[0].parentElement.getBoundingClientRect();
      const bounds = links.map(a => a.getBoundingClientRect());
      return bounds.every(b => b.height >= 44 && b.width >= 44 &&
        Math.abs(b.top - bounds[0].top) < 1 &&
        Math.abs(b.width - bounds[0].width) < 1 &&
        b.left >= row.left - 1 && b.right <= row.right + 1);
    })).toBe(true);
    const colors = await channels.evaluateAll(links => links.map(a => getComputedStyle(a.querySelector('svg')).color));
    expect(new Set(colors).size).toBe(3);
    if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
      for (const link of await channels.all()) {
        await link.scrollIntoViewIfNeeded();
        const before = await link.boundingBox();
        const bg = await link.evaluate(a => getComputedStyle(a).backgroundColor);
        await link.hover();
        await expect.poll(() => link.evaluate(a => getComputedStyle(a).backgroundColor)).not.toBe(bg);
        const after = await link.boundingBox();
        expect(Math.abs(after.y - before.y)).toBeLessThan(1);
        expect(Math.abs(after.width - before.width)).toBeLessThan(1);
        await page.mouse.move(1, 1);
      }
    }
  }
  await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), originalTheme);
  for (const id of ['briefForm', 'briefPreview', 'printBriefBlock']) {
    await expect(page.locator('#' + id)).toHaveClass(/\bym-hide-content\b/);
  }
  for (const id of ['tgLink', 'maxLink', 'waLink']) {
    await expect(page.locator('#' + id)).toHaveClass(/\bym-disable-tracklink\b/);
  }
  await expect(page.locator('#briefContact')).toHaveClass(/\bym-disable-keys\b/);
  await page.locator('#briefContact').fill('SYNTHETIC_CORPORATE_MARKER');
  const text = await page.locator('#briefPreview').textContent();
  expect(text).toContain('SYNTHETIC_CORPORATE_MARKER');
  for (const id of ['tgLink', 'maxLink', 'waLink']) {
    const link = page.locator('#' + id);
    const before = await link.getAttribute('href');
    await link.click();
    await expect.poll(() => page.evaluate(() => window.__corporateWitness.copies.at(-1))).toBe(text);
    await expect(link).toHaveAttribute('href', before);
  }
  const opened = await page.evaluate(() => window.__corporateWitness.opened);
  expect(opened.some(url => url.startsWith('https://t.me/milovi_cake'))).toBe(true);
  expect(opened.some(url => url.startsWith('https://max.ru/u/'))).toBe(true);
  expect(opened.some(url => url.startsWith('https://wa.me/'))).toBe(true);
  expect(await page.locator('a[href*="SYNTHETIC_CORPORATE_MARKER"]').count()).toBe(0);
  expect(analytics).toEqual([]);

  await page.evaluate(() => { window.__corporateWitness.allowed = false; });
  await page.locator('#briefComment').fill('Я'.repeat(300));
  await page.locator('#waLink').click();
  await expect.poll(() => page.evaluate(() => window.__corporateWitness.opened.at(-1))).toBe('https://wa.me/79119038886');
  await expect(page.locator('#briefStatus')).toContainText('скопируйте');
  await page.locator('#maxLink').click();
  await expect(page.locator('#briefStatus')).toContainText('Не удалось скопировать');
  await expect(page.locator('#briefPreview')).toContainText('SYNTHETIC_CORPORATE_MARKER');
});
