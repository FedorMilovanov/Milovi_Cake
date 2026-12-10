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
  await expect(page.locator('#briefTotalNote')).toContainText('Многоярусная конструкция');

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
  await expect(page.locator('#briefTotalNote')).toContainText('минимум 6 шт одного вкуса');
  await expect(preview).toContainText('Количество: 150 шт');
  await expect(preview).not.toContainText('Вес:');
  await qty.fill('6.5');
  await expect(qty).toHaveAttribute('aria-invalid', 'true');
  await expect(preview).toContainText('Количество: 6,5 шт (уточним');
  await expect(total).not.toContainText(/2\s*450/);
  await expect(page.locator('#briefTotalNote')).toContainText('Укажите количество целым числом');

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
  await expect(page.locator('#briefTotalNote')).toContainText('Число гостей нужно поправить');
  // Document width alone misses overflow clipped by body. Inspect the price,
  // wrapped note and all nonempty text fragments against their card.
  await expect.poll(() => page.locator('#briefSummary').evaluate(card => {
    const b = card.getBoundingClientRect();
    for (const el of card.querySelectorAll('#briefTotal, #briefTotalNote, #briefTotalHint')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        if (r.width && (r.left < b.left - 1 || r.right > b.right + 1)) return false;
      }
    }
    return true;
  })).toBe(true);
  await format(page, 'Десерты и наборы').click();
  await expect(page.locator('#briefTotalNote')).toContainText('Павлова');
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
    const channelColors = await channels.evaluateAll(links =>
      links.map(a => getComputedStyle(a).getPropertyValue('--channel').trim()));
    expect(channelColors).toEqual(['#25d366', '#229ed9', '#7b5ee8']);
    const labelsFit = await channels.evaluateAll(links => links.every(a => {
      const label = a.querySelector('span');
      const icon = a.querySelector('svg');
      const box = a.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      const textRects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
      const iconBox = icon.getBoundingClientRect();
      return label.scrollWidth <= label.clientWidth + 1 &&
        textRects.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
          rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1) &&
        iconBox.left >= box.left - 1 && iconBox.right <= box.right + 1 &&
        iconBox.top >= box.top - 1 && iconBox.bottom <= box.bottom + 1;
    }));
    expect(labelsFit).toBe(true);
    if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
      for (const link of await channels.all()) {
        await link.scrollIntoViewIfNeeded();
        const before = await link.boundingBox();
        const bg = await link.evaluate(a => getComputedStyle(a).backgroundColor);
        await link.hover();
        await expect.poll(() => link.evaluate(a => getComputedStyle(a).backgroundColor)).not.toBe(bg);

        // Let the button's color/background transitions settle before measuring contrast.
        await link.evaluate(async a => {
          const transitions = a.getAnimations().filter(animation => animation.effect?.target === a);
          await Promise.all(transitions.map(animation => animation.finished));
        });

        // Check the actual computed hover surface against WCAG 2.2 AA contrast.
        const contrast = await link.evaluate(a => {
          const channels = value => {
            const values = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
            if (!values || values.length !== 3) throw new Error('Unsupported computed CSS color: ' + value);
            return value.startsWith('color(srgb') ? values.map(v => v * 255) : values;
          };
          const luminance = value => {
            const rgb = Array.isArray(value) ? value : channels(value);
            const [r, g, b] = rgb.map(v => {
              const c = v / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const ratio = (foreground, background) => {
            const a = luminance(foreground);
            const b = luminance(background);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          };
          const style = getComputedStyle(a);
          const icon = getComputedStyle(a.querySelector('svg')).color;
          const background = channels(style.backgroundColor);
          const sheenOpacity = Number(getComputedStyle(a, '::after').opacity);
          const whiteStopAlpha = sheenOpacity * 0.92;
          const worstCaseBackground = background.map(v => 255 * whiteStopAlpha + v * (1 - whiteStopAlpha));
          return {
            text: ratio(style.color, style.backgroundColor),
            icon: ratio(icon, style.backgroundColor),
            worstText: ratio(style.color, worstCaseBackground),
            worstIcon: ratio(icon, worstCaseBackground),
            sheenOpacity,
            foreground: style.color,
            background: style.backgroundColor
          };
        });
        expect(contrast.text, 'hover text contrast: ' + JSON.stringify(contrast)).toBeGreaterThanOrEqual(4.5);
        expect(contrast.icon, 'hover icon contrast: ' + JSON.stringify(contrast)).toBeGreaterThanOrEqual(3);
        expect(contrast.worstText, 'text contrast at brightest sheen stop: ' + JSON.stringify(contrast)).toBeGreaterThanOrEqual(4.5);
        expect(contrast.worstIcon, 'icon contrast at brightest sheen stop: ' + JSON.stringify(contrast)).toBeGreaterThanOrEqual(3);
        await expect.poll(() => link.evaluate(a => getComputedStyle(a, '::after').animationName)).toBe('messenger-shimmer');
        const sheen = await link.evaluate(a => ({
          opacity: getComputedStyle(a, '::after').opacity,
          transform: getComputedStyle(a).transform
        }));
        expect(sheen.opacity).toBe(theme === 'dark' ? '0.16' : '0.88');
        expect(sheen.transform).toBe('none');
        const after = await link.boundingBox();
        expect(Math.abs(after.x - before.x)).toBeLessThan(1);
        expect(Math.abs(after.y - before.y)).toBeLessThan(1);
        expect(Math.abs(after.width - before.width)).toBeLessThan(1);
        expect(Math.abs(after.height - before.height)).toBeLessThan(1);
        await page.mouse.move(1, 1);
      }
      // Safari may skip links in its default Tab sequence unless the user's
      // macOS keyboard preference includes all controls. Preserve keyboard
      // modality, then focus the anchor to verify its :focus-visible treatment.
      await page.locator('#copyBrief').focus();
      await page.keyboard.press('Tab');
      const firstChannel = channels.first();
      if (await firstChannel.evaluate(a => a !== document.activeElement)) {
        await firstChannel.focus();
      }
      await expect(firstChannel).toBeFocused();
      const keyboardFocus = await firstChannel.evaluate(a => ({
        visible: a.matches(':focus-visible'),
        animation: getComputedStyle(a, '::after').animationName,
        outlineStyle: getComputedStyle(a).outlineStyle,
        outlineWidth: getComputedStyle(a).outlineWidth,
      }));
      expect(keyboardFocus).toEqual({
        visible: true,
        animation: 'messenger-shimmer',
        outlineStyle: 'solid',
        outlineWidth: '2px',
      });

      // Clear keyboard focus before the next theme's hover baseline. Hover
      // and focus intentionally share the same channel tint, so leaving this
      // link focused would make the next hover look like a no-op.
      await firstChannel.evaluate(a => a.blur());
      await page.mouse.move(1, 1);
      await firstChannel.evaluate(async a => {
        const transitions = a.getAnimations().filter(animation => animation.effect?.target === a);
        await Promise.all(transitions.map(animation => animation.finished));
      });
      await expect(firstChannel).not.toBeFocused();
    }
    const reducedMotionBaseline = await channels.first().evaluate(a => getComputedStyle(a).backgroundColor);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await channels.first().hover();
    await expect.poll(() => channels.first().evaluate(a =>
      getComputedStyle(a, '::after').display)).toBe('none');

    // The reduced-motion probe deliberately hovers the first channel. Clear
    // that pointer state before the next theme iteration so its hover
    // baseline starts from the idle background, not the previous hover tint.
    await page.mouse.move(1, 1);
    await expect.poll(() => channels.first().evaluate(a => a.matches(':hover'))).toBe(false);
    await expect.poll(() => channels.first().evaluate(a => getComputedStyle(a).backgroundColor)).toBe(reducedMotionBaseline);
    await channels.first().evaluate(async a => {
      const transitions = a.getAnimations().filter(animation => animation.effect?.target === a);
      await Promise.all(transitions.map(animation => animation.finished));
    });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), originalTheme);
  for (const id of ['briefForm', 'briefPreview', 'printBriefBlock']) {
    await expect(page.locator('#' + id)).toHaveClass(/\bym-hide-content\b/);
  }
  for (const id of ['tgLink', 'maxLink', 'waLink']) {
    await expect(page.locator('#' + id)).toHaveClass(/\bym-disable-tracklink\b/);
  }
  for (const id of ['briefQty', 'briefDate', 'briefGuests', 'briefWeight', 'briefCompany', 'briefContact', 'briefComment']) {
    await expect(page.locator('#' + id)).toHaveClass(/\bym-disable-keys\b/);
  }
  await page.locator('#briefContact').fill('SYNTHETIC_CORPORATE_MARKER');
  const text = await page.locator('#briefPreview').textContent();
  expect(text).toContain('SYNTHETIC_CORPORATE_MARKER');
  await page.locator('#copyBrief').click();
  await expect.poll(() => page.evaluate(() => window.__corporateWitness.copies.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__corporateWitness.copies.at(-1))).toBe(text);
  await page.locator('#briefContact').press('Enter');
  await expect.poll(() => page.evaluate(() => window.__corporateWitness.copies.length)).toBe(2);
  await expect.poll(() => page.evaluate(() => window.__corporateWitness.copies.at(-1))).toBe(text);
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

  // Native form submission must be impossible, even with a failed JS request.
  const navigations = [];
  page.on('request', request => {
    if (request.isNavigationRequest()) navigations.push(request.url());
  });
  await page.route(/\/korporativnye-torty\/corporate\.js(?:\?|$)/, r => r.abort());
  await page.goto(route);
  const blockedUrl = page.url();
  await expect(page.locator('#briefForm')).toHaveAttribute('disabled', '');
  await expect(page.locator('#briefContact')).toBeDisabled();
  await expect(page.locator('#copyBrief')).toBeDisabled();
  await expect(page.locator('#printBrief')).toBeDisabled();
  await expect(page.locator('#briefUnavailable')).toBeVisible();
  await expect(page.locator('#briefPreview')).toBeHidden();
  await expect(page.locator('.brief-total')).toBeHidden();
  await expect(page.locator('#briefInline')).toBeHidden();
  expect(await page.locator('#briefForm').evaluate(el => ({
    forms: el.querySelectorAll('form').length,
    owner: el.closest('form') !== null,
    named: el.querySelectorAll('[name]').length
  }))).toEqual({ forms: 0, owner: false, named: 0 });
  await page.locator('#briefContact').evaluate(el => { el.value = 'SYNTHETIC_BLOCKED_MARKER'; });
  await page.locator('#copyBrief').evaluate(el => el.click());
  await page.keyboard.press('Enter');
  expect(page.url()).toBe(blockedUrl);
  expect(navigations.filter(url => url.includes('SYNTHETIC_BLOCKED_MARKER'))).toEqual([]);
  expect(await page.evaluate(() => window.__corporateWitness.copies)).toEqual([]);
  for (const id of ['waLink', 'tgLink', 'maxLink']) {
    await expect(page.locator('#' + id)).toBeEnabled();
  }
});

test('corporate guest sizing stays individual outside the calculator and all messengers are in the mobile menu', { tag: '@pages-artifact' }, async ({ page }) => {
  await page.goto(route);
  const publicCopy = [
    ...(await page.locator('.faq-grid').allTextContents()),
    ...(await page.locator('.reference__body').allTextContents())
  ].join(' ');
  expect(publicCopy).not.toMatch(/150\s*[–-]\s*180\s*г|15\s*[–-]\s*18\s*кг|100\s*человек|для\s+100/iu);
  await expect(page.locator('.faq-item summary').filter({
    hasText: 'Как рассчитать количество торта для гостей?'
  })).toHaveCount(1);

  const links = page.locator('#mobileMenu .mobile-menu__links a');
  await expect(links).toHaveCount(3);
  await expect(links.nth(0)).toHaveAttribute('href', 'https://wa.me/79119038886');
  await expect(links.nth(1)).toHaveAttribute('href', 'https://t.me/milovi_cake');
  await expect(links.nth(2)).toHaveAttribute('href',
    'https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs');
});

test('corporate mobile menu locks the page, exposes all channels and restores focus', { tag: '@pages-artifact' }, async ({ page }) => {
  for (const width of [1440, 1024, 961, 960, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (page.url() === 'about:blank') await page.goto(route);
    const trigger = page.locator('#menuBtn');
    const nav = page.locator('.nav');
    if (width > 960) {
      await expect(nav).toBeVisible();
      await expect(trigger).toBeHidden();
      const brandBox = await page.locator('.brand').boundingBox();
      const navBox = await nav.boundingBox();
      const actionsBox = await page.locator('.masthead__actions').boundingBox();
      expect(brandBox).not.toBeNull();
      expect(navBox).not.toBeNull();
      expect(actionsBox).not.toBeNull();
      expect(brandBox.x + brandBox.width).toBeLessThanOrEqual(navBox.x + 1);
      expect(navBox.x + navBox.width).toBeLessThanOrEqual(actionsBox.x + 1);
      expect(actionsBox.x + actionsBox.width).toBeLessThanOrEqual(width + 1);
      continue;
    }
    await expect(nav).toBeHidden();
    await expect(trigger).toBeVisible();
    await trigger.click();
    const menu = page.locator('#mobileMenu');
    await expect(menu).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('main')).toHaveAttribute('inert', '');
    await expect(page.locator('.footer')).toHaveAttribute('inert', '');
    await expect(page.locator('html')).toHaveClass(/\bmenu-open\b/);
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    await expect(menu.locator('nav a').first()).toBeFocused();
    const geometry = await menu.evaluate(el => ({
      width: el.clientWidth,
      scrollWidth: el.scrollWidth,
      links: [...el.querySelectorAll('.mobile-menu__links a')].map(a => {
        const r = a.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, text: a.textContent.trim() };
      })
    }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect(geometry.links).toHaveLength(3);
    for (const link of geometry.links) {
      expect(link.width).toBeGreaterThan(0);
      expect(link.left).toBeGreaterThanOrEqual(0);
      expect(link.right).toBeLessThanOrEqual(width + 1);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await expect(page.locator('main')).not.toHaveAttribute('inert');
    await expect(page.locator('.footer')).not.toHaveAttribute('inert');
  }
});

test('@layout-matrix corporate page keeps section geometry inside every desktop and mobile viewport', async ({ page }) => {
  const widths = [320, 360, 390, 414, 430, 561, 600, 768, 900, 961, 1024, 1280, 1440, 1920];
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts.ready);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const report = await page.evaluate(() => {
        const visible = el => el.getClientRects().length > 0;
        const outside = [];
        const selectors = [
          'main .section', 'main .container', '.hero__figure', '.hero__actions',
          '.format', '.work', '.faq-item', '.reference__body', '.brief-grid', '.footer'
        ];
        for (const selector of selectors) {
          for (const el of document.querySelectorAll(selector)) {
            if (!visible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.left < -1 || r.right > innerWidth + 1) {
              outside.push({ selector, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) });
            }
          }
        }
        const textOverflow = [];
        for (const selector of ['.format__head', '.faq-item summary', '.brief-actions__row', '.brief-messenger', '.hero__actions', '.hero__actions .btn']) {
          for (const el of document.querySelectorAll(selector)) {
            if (!visible(el)) continue;
            const box = el.getBoundingClientRect();
            // Inspect text nodes only: transformed SVG controls (the open
            // accordion's rotated plus/minus) are not text overflow.
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const node = walker.currentNode;
              if (!node.textContent.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              for (const r of range.getClientRects()) {
                if (r.width && (r.left < box.left - 1 || r.right > box.right + 1)) {
                  textOverflow.push({ selector, left: Math.round(r.left), right: Math.round(r.right), boxLeft: Math.round(box.left), boxRight: Math.round(box.right) });
                }
              }
            }
          }
        }
        const iconOverflow = [];
        for (const el of document.querySelectorAll('.brief-messenger')) {
          if (!visible(el)) continue;
          const box = el.getBoundingClientRect();
          const icon = el.querySelector('svg');
          if (!icon) continue;
          const r = icon.getBoundingClientRect();
          if (r.left < box.left - 1 || r.right > box.right + 1 ||
              r.top < box.top - 1 || r.bottom > box.bottom + 1) {
            iconOverflow.push({
              left: Math.round(r.left), right: Math.round(r.right),
              top: Math.round(r.top), bottom: Math.round(r.bottom),
              boxLeft: Math.round(box.left), boxRight: Math.round(box.right),
              boxTop: Math.round(box.top), boxBottom: Math.round(box.bottom)
            });
          }
        }
        return {
          viewport: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          outside,
          textOverflow,
          iconOverflow
        };
      });
      expect(report.scrollWidth - width, width + 'px ' + theme + ': document overflow').toBeLessThanOrEqual(1);
      expect(report.outside, width + 'px ' + theme + ': elements outside viewport').toEqual([]);
      expect(report.textOverflow, width + 'px ' + theme + ': text outside its component').toEqual([]);
      expect(report.iconOverflow, width + 'px ' + theme + ': messenger icon outside its button').toEqual([]);
    }
  }
});
