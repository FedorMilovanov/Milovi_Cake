const { test, expect } = require('@playwright/test');
const { productionURL, routeSiteOrigin } = require('./analytics-origin.fixture.cjs');

/* [r38] Корзина проверяется с выключенной регистрацией Service Worker.
   Эти тесты много раз перезагружают страницу и имитируют отказы Storage;
   в этом режиме WebKit иногда сообщает об прерванной на навигации загрузке
   /sw.js как о pageerror («... due to access control checks»), и контракт
   «в корзине нет ошибок страницы» падает не по своей вине. Доставку SW
   проверяет отдельный интеграционный тест tests/service-worker.spec.js,
   поэтому здесь мы не ослабляем проверку, а убираем чужой источник шума. */
test.use({ serviceWorkers: 'block' });

function luminance(rgb) {
  const match = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`Cannot measure color: ${rgb}`);
  const [r, g, b] = match.slice(1, 4).map((value) => {
    const n = Number(value) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function channels(color) {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
  if (!match) throw new Error(`Cannot parse color: ${color}`);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  return { rgb: match.slice(1, 4).map(Number), alpha };
}

function over(foreground, background, alpha) {
  return foreground.map((channel, index) => Math.round(channel * alpha + background[index] * (1 - alpha)));
}

// Замер имеет смысл только после появления элемента. У .hero-actions стоит
// `animation: fadeUp .8s .3s both`, поэтому сразу после domcontentloaded
// прозрачность равна 0 — любой контраст там 1:1 и не значит ничего.
async function waitForPaint(page, selector) {
  await page.locator(selector).first().waitFor({ state: 'visible' });
  await page.waitForFunction((sel) => {
    const element = document.querySelector(sel);
    if (!element) return false;
    // собственную прозрачность элемента не ждём: у подсказок цен это
    // осознанные 0.85, и раскрытие контейнера тут ни при чём
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) < 1) return false;
    }
    // бесконечные анимации (орбиты в hero) не завершатся никогда — их не ждём
    return document.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .every((animation) => animation.playState === 'finished');
  }, selector, { timeout: 8_000 }).catch(() => {});
}

// Контраст обязан учитывать opacity: браузер рисует текст с произведением
// прозрачностей всех предков. Пока хелпер читал только `color`, кнопка с
// `color:#fff; opacity:0.78` на золотом фоне считалась проходной (6.00:1),
// хотя рисуется с 4.38:1 — это и поймал axe на 16 страницах.
async function contrast(page, selector) {
  await waitForPaint(page, selector);
  const { foreground, stops, canvas, elementOpacity, backgroundOpacity } = await page
    .locator(selector).first().evaluate((element) => {
      const chain = [];
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        chain.push({ opacity: Number(style.opacity),
          background: style.backgroundColor, image: style.backgroundImage });
      }
      const elementOpacity = chain.reduce((product, layer) => product * layer.opacity, 1);
      // Подложка под градиентом — реальный фон страницы, а не белый:
      // в тёмной теме белая подложка дала бы завышенную яркость и ложный
      // провал (проверено: 4.36 вместо 5.05).
      const pageLayer = [...chain].reverse().find((layer) =>
        layer.background !== 'rgba(0, 0, 0, 0)' && layer.background !== 'transparent');
      const canvas = pageLayer
        ? (pageLayer.background.match(/\d+/g) || []).slice(0, 3).map(Number)
        : [255, 255, 255];
      const visible = (layer) => (layer.background !== 'rgba(0, 0, 0, 0)' && layer.background !== 'transparent')
        || (layer.image && layer.image !== 'none');
      const index = chain.findIndex(visible);
      if (index === -1) throw new Error('No opaque background found');
      // Градиент не сводится к одному цвету: берём все его стопы и потом
      // считаем контраст по худшему. Иначе хелпер молча измеряет фон далеко
      // вверху и выдаёт несуществующее нарушение (проверено на #guestsPopup).
      const layer = chain[index];
      // Числа берём регуляркой целиком: `split(',')[3]` от «rgba(…, 0.9)»
      // даёт « 0.9)», Number от него — NaN, и дальше весь контраст ломается.
      const numbers = (color) => (color.match(/[\d.]+/g) || []).map(Number);
      const stops = (layer.image && layer.image !== 'none')
        ? (layer.image.match(/rgba?\([^)]+\)/g) || []).map((color) => {
          const parts = numbers(color);
          return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] : 1 };
        })
        : [{ rgb: numbers(layer.background).slice(0, 3),
          alpha: numbers(layer.background).length > 3 ? numbers(layer.background)[3] : 1 }];
      // Слой с фоном и его предки, но не потомки: opacity подписи не делает
      // полупрозрачной кнопку под ней.
      const backgroundOpacity = chain.slice(index)
        .reduce((product, item) => product * item.opacity, 1);
      return { foreground: getComputedStyle(element).color,
        stops: stops.length ? stops : [{ rgb: canvas, alpha: 1 }], canvas, elementOpacity, backgroundOpacity };
    });
  const text = channels(foreground);
  // У кнопок без своей подложки фон приходит из `background` шорткатом —
  // тогда backgroundColor прозрачный, и надо смотреть background-image.
  if (!stops.length || !stops.every((stop) => stop.rgb.length === 3
    && stop.rgb.every((channel) => Number.isFinite(channel)))) {
    throw new Error(`No measurable background for ${selector}`);
  }
  // Худший стоп градиента определяет худший контраст — по нему и судим.
  return Math.min(...stops.map((stop) => {
    const backdrop = over(stop.rgb, canvas, stop.alpha * backgroundOpacity);
    const painted = over(text.rgb, backdrop, text.alpha * elementOpacity);
    const values = [luminance(`rgb(${painted.join(',')})`), luminance(`rgb(${backdrop.join(',')})`)]
      .sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  }));
}

test('home calculator hints retain AA contrast in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ['light', 'dark']) {
    await page.addInitScript((mode) => { localStorage.setItem('mc_theme', mode); }, theme);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    // [2026-11-16r16] С главной CTA убрана подсказка «от 1 600 ₽» — остался
    // только сам текст «Выбрать торт», его и меряем.
    for (const selector of ['.calc-type-card.selected .calc-type-hint',
      '.calc-type-card:not(.selected) .calc-type-hint', '#guestsPopup',
      '.hero .btn-primary--hero', '#calcFill .calc-opt:not(.selected) .opt-label']) {
      expect(await contrast(page, selector), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.locator('.hero .btn-primary--hero').hover();
    await page.waitForTimeout(360); // contrast after its background transition
    expect(await contrast(page, '.hero .btn-primary--hero'), `${theme} CTA hover`).toBeGreaterThanOrEqual(4.5);
  }
});

test('suburb calculator and contact labels retain AA contrast', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ['light', 'dark']) {
    await page.addInitScript((mode) => { localStorage.setItem('mc_theme', mode); }, theme);
    await page.goto('/prigorody/pushkin/', { waitUntil: 'domcontentloaded' });
    for (const selector of ['.calc-type-card.selected .calc-type-hint',
      '.contact-primary-label', '.btn-primary--hero .btn-price-hint']) {
      expect(await contrast(page, selector), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('selected calculator decor retains contrast in both themes', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: testInfo.project.name.endsWith('mobile') ? 390 : 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  for (const route of ['/', '/prigorody/pushkin/']) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((mode) => localStorage.setItem('mc_theme', mode), theme);
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      for (let index = 0; index < 2; index++) {
        const option = page.locator('#calcDecor .calc-opt').nth(index);
        if (index) {
          await option.focus();
          await page.keyboard.press('Enter');
        }
        await expect(option).toHaveClass(/selected/);
        // Measure the settled selected state, not a transient mid-transition color.
        await option.evaluate(async (el) => {
          await new Promise(requestAnimationFrame);
          await Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})));
        });
        // Axe leaves gradient contrast incomplete; evaluate both opaque stops.
        await expect.poll(async () => {
          const sample = await option.evaluate((el) => {
            const background = getComputedStyle(el);
            const label = getComputedStyle(el.querySelector('.opt-label'));
            return { foreground: label.webkitTextFillColor || label.color,
              image: background.backgroundImage, color: background.backgroundColor };
          });
          const colors = sample.image === 'none' ? [sample.color] : (sample.image.match(/rgba?\([^)]*\)/g) || []);
          if (!colors.length || (sample.image !== 'none' && colors.length < 2)) throw new Error('Recheck decor gradient contrast');
          return Math.min(...colors.map((background) => {
            const alpha = background.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/);
            if (alpha && Number(alpha[1]) < 1) throw new Error('Recheck translucent decor contrast');
            const values = [luminance(sample.foreground), luminance(background)].sort((a, b) => b - a);
            return (values[0] + 0.05) / (values[1] + 0.05);
          }));
        }, { message: `${route} ${theme} decor option ${index}` }).toBeGreaterThanOrEqual(4.5);
        if (index) {
          const hint = page.locator('#calcDecorHint');
          await expect(hint).toHaveClass(/visible/);
          await expect.poll(() => hint.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
          expect(await contrast(page, '#calcDecorHint'), `${route} ${theme} decor hint`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  }
});

test('cart opening does not steal focus from a quick interaction', async ({ page }) => {
  for (const route of ['/', '/prigorody/pushkin/']) {
    for (const confirm of [false, true]) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      const focus = await page.evaluate(async (showConfirm) => {
        addToCart(2);
        openCart();
        const clear = document.getElementById('cartClearBtn');
        clear.focus({ preventScroll: true });
        if (showConfirm) clear.click();
        const before = document.activeElement.id;
        // The drawer's initial focus task is scheduled for 100 ms; let it run.
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { before, after: document.activeElement.id };
      }, confirm);
      const expected = confirm ? 'cartClearNo' : 'cartClearBtn';
      expect(focus, `${route}, confirmation=${confirm}`).toEqual({ before: expected, after: expected });
    }
  }
});

test('clear-cart confirmation is themed, labelled and keyboard-contained', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark']) {
    await page.addInitScript((mode) => { localStorage.setItem('mc_theme', mode); }, theme);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => addToCart(2));
    if (testInfo.project.name === 'chromium-mobile') await revealMobileAppBar(page); // [r39]
    const trigger = page.locator(testInfo.project.name === 'chromium-mobile'
      ? '#mcNav .mc-btn--order' : '#cartBtn');
    await trigger.click();
    await page.locator('#cartClearBtn').click();
    const confirm = page.locator('#cartClearConfirm');
    await expect(confirm).toHaveAttribute('role', 'alertdialog');
    await expect(confirm).toHaveAccessibleName('Очистить корзину?');
    await expect(confirm.locator('svg')).toHaveCount(1);
    await expect(confirm.locator('#cartClearNo')).toBeFocused();
    for (const selector of ['#cartClearNo', '#cartClearYes']) {
      expect(await contrast(page, selector), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(confirm.locator('#cartClearYes')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm.locator('#cartClearNo')).toBeFocused();
    await confirm.locator('#cartClearNo').click();
    await expect(confirm).toHaveCount(0);
    await expect(page.locator('#cartClearBtn')).toBeFocused();
    await page.locator('#cartClearBtn').click();
    await confirm.locator('#cartClearYes').click();
    await expect(page.locator('#cartDrawer .cart-empty-cta')).toBeFocused();
    await expect(page.locator('#cartClearBtn')).toBeHidden();
    await page.locator('#cartDrawer .cart-close').click();
  }
});

test('cart quantity and remove controls fit at narrow and desktop widths', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { addToCart(2); openCart(); });
    const drawer = page.locator('#cartDrawer');
    const card = page.locator('#cartDrawer .cart-item');
    await expect(card).toBeVisible();
    // The drawer animates in with `transform: translateX(<viewport width>)` and stays
    // offset for ~100ms after openCart(). Two separate boundingBox() calls can then
    // straddle that transition and be reported in different coordinate spaces, which
    // looked like an overflowing control. Wait for the transform to settle and read
    // both boxes in one frame so the containment check stays atomic.
    await expect(drawer).toHaveClass(/open/);
    await drawer.evaluate((element) => new Promise((resolve, reject) => {
      let frames = 0;
      const settled = () => {
        const value = getComputedStyle(element).transform;
        if (value === 'none') return resolve(true);
        const matrix = new DOMMatrixReadOnly(value);
        if (Math.abs(matrix.m41) < 0.5 && Math.abs(matrix.m42) < 0.5) return resolve(true);
        if ((frames += 1) > 180) return reject(new Error('cart drawer never settled its transform'));
        return requestAnimationFrame(settled);
      };
      settled();
    }));
    for (const selector of ['.qty-ctrl .qty-btn:last-child', '.cart-item-right .del-btn']) {
      // Read both real elements in the same frame after the drawer settles.
      const { control, bounds } = await card.evaluate((element, target) => {
        const rect = (node) => { const { x, width } = node.getBoundingClientRect(); return { x, width }; };
        return { control: rect(element.querySelector(target)), bounds: rect(element) };
      }, selector);
      expect(control.x, `${width}px ${selector} left`).toBeGreaterThanOrEqual(bounds.x - 1);
      expect(control.x + control.width, `${width}px ${selector} right`).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    }
    await card.locator('.qty-ctrl .qty-btn:last-child').click();
    await expect(card.locator('.qty-val')).toHaveText('2 шт.');
    await card.locator('.del-btn').click();
    await expect(page.locator('#cartDrawer .cart-empty')).toBeVisible();
  }
});

for (const theme of ['light', 'dark']) {
  for (const route of ['/', '/prigorody/pushkin/']) {
    test(`${route} ${theme}: cart keeps focus outside when closed and AA copy when open`, async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript((mode) => { localStorage.setItem('mc_theme', mode); }, theme);
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      const drawer = page.locator('#cartDrawer');
      const mobile = testInfo.project.name === 'chromium-mobile';
      const trigger = page.locator(mobile ? '#mcNav .mc-btn--order' : '#cartBtn');
      if (route !== '/') await expect(page.locator('.cart-btn')).toHaveCount(0);
      let scrollBefore = 0;
      if (mobile) {
        await page.locator('#catalog').scrollIntoViewIfNeeded();
        await revealMobileAppBar(page); // [r39] бар появляется после прокрутки
        scrollBefore = await page.evaluate(() => window.scrollY);
        expect(scrollBefore).toBeGreaterThan(0);
      }
      await expect(trigger).toBeVisible();
      await expect(drawer).toHaveAttribute('inert', '');
      await expect(drawer).toHaveAttribute('aria-hidden', 'true');
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(drawer).toHaveAttribute('aria-hidden', 'false');
      await expect(drawer).not.toHaveAttribute('inert', '');
      await expect(drawer).toHaveAttribute('aria-labelledby', 'cartDrawerTitle');
      await expect(drawer.locator('.cart-close')).toBeFocused();
      const visibleBox = await drawer.boundingBox();
      expect(visibleBox.y, `${route} drawer must stay on screen after scroll`).toBeGreaterThanOrEqual(-1);
      expect(visibleBox.y).toBeLessThan(mobile ? 20 : 200);
      if (mobile) {
        expect(await page.evaluate(() => document.body.style.position)).toBe('fixed');
        expect(await page.evaluate(() => document.body.dataset.lockCount)).toBe('1');
      }

      for (const selector of ['#step1 span', '#step2 span', '#step3 span', '.cart-empty-message', '.cart-empty-cta']) {
        expect(await contrast(page, selector), `${route} ${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
      }

      await page.evaluate(() => addToCart(2));
      await expect(drawer.locator('select')).toHaveAccessibleName('Начинка:');
      for (const selector of [
        '.cart-item-info button', '.cart-item-info .item-price',
        '#cartStep1Footer button', '#cartStep1Footer p',
      ]) {
        expect(await contrast(page, selector), `${route} ${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
      }

      await drawer.locator('.cart-close').click();
      await expect(drawer).toHaveAttribute('aria-hidden', 'true');
      await expect(drawer).toHaveAttribute('inert', '');
      await expect(trigger).toBeFocused();
      expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(false);
      await page.keyboard.press('Enter'); // reopen before the closing animation timer fires
      await expect(drawer).toHaveAttribute('aria-hidden', 'false');
      await expect(drawer).not.toHaveAttribute('inert', '');
      await expect(drawer.locator('.cart-close')).toBeFocused();
      await drawer.locator('.cart-close').click();
      await expect(trigger).toBeFocused();
      await expect(drawer).toHaveAttribute('inert', '');
      if (mobile) {
        expect(await page.evaluate(() => document.body.dataset.lockCount)).toBe('0');
        expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollBefore, 0);
      }
    });
  }
}

test('cart restoration rejects corrupt entries and preserves valid quantities', async ({ page }) => {
  const errors = [];
  const pending = new Map();
  const failed = [];
  const requestLabel = (request) => {
    const url = new URL(request.url());
    return `${request.resourceType()} ${url.origin}${url.pathname}`;
  };
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => pending.set(request, requestLabel(request)));
  page.on('requestfinished', (request) => pending.delete(request));
  page.on('requestfailed', (request) => {
    pending.delete(request);
    failed.push(`${requestLabel(request)}: ${request.failure()?.errorText || 'unknown'}`);
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const reloadCart = async (saved, scenario) => {
    await page.evaluate((value) => localStorage.setItem('milovicake_cart', value), saved);
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
    } catch (error) {
      const diagnostic = { scenario, url: page.url(), pending: [...pending.values()].slice(0, 20), pendingCount: pending.size, failed: failed.slice(-10), errors };
      throw new Error(`${error.message}\nCart reload diagnostics: ${JSON.stringify(diagnostic)}`, { cause: error });
    }
  };
  const scenarios = [
    { saved: '{broken', quantities: [] },
    { saved: 'null', quantities: [] },
    { saved: '[]', quantities: [] },
    { saved: JSON.stringify({ '2': null, '4': { qty: 'oops' } }), quantities: [] },
    { saved: JSON.stringify({ '2': { qty: -3 }, '4': { qty: 0 }, '5': { qty: 2.5 }, '3': { qty: 3.25 }, '6': { qty: {} } }), quantities: [] },
    { saved: JSON.stringify({ '2': { qty: 1, fill: {} }, '4': { qty: 1e100 } }), quantities: [] },
    { saved: JSON.stringify({ '2:regular': { qty: 21 }, '1:regular': { qty: 2.5 }, '4': { qty: -1 } }), quantities: ['21 шт.', '2.5 кг'] },
    { saved: JSON.stringify({ '2:maxi': { qty: 3 } }), quantities: ['3 шт.'] },
  ];
  for (const [index, { saved, quantities }] of scenarios.entries()) {
    await reloadCart(saved, `scenario ${index + 1}/${scenarios.length}`);
    await page.evaluate(() => openCart());
    await expect(page.locator('#cartDrawer .qty-val')).toHaveText(quantities);
    if (!quantities.length) await expect(page.locator('#cartDrawer .cart-empty')).toBeVisible();
    await expect(page.locator('#cartDrawer')).not.toContainText(/NaN|не число/);
  }
  // Legacy persisted quantities above the new maximum must remain recoverable
  // without permitting further increase. This regression verifies that we do
  // not silently lose existing order data and that the customer sees the cap.
  await reloadCart(JSON.stringify({ '2:regular': { qty: 21 } }), 'stepper');
  await page.evaluate(() => openCart());
  const item = page.locator('#cartDrawer .cart-item');
  await expect(item.locator('.qty-val')).toHaveText('21 шт.');
  await expect(item.locator('.cart-qty-limit')).toContainText('Максимум: 20 шт.');
  await expect(item.locator('.qty-btn:last-child')).toHaveAttribute('aria-disabled', 'true');
  await item.locator('.qty-btn:first-child').click();
  await expect(item.locator('.qty-val')).toHaveText('20 шт.');
  await expect(item.locator('.qty-btn:last-child')).toHaveAttribute('aria-disabled', 'true');
  // The actual state transition must still be bounded, even if invoked from JS.
  await page.evaluate(() => changeQty('2:regular', 1));
  await expect(item.locator('.qty-val')).toHaveText('20 шт.');
  await item.locator('.qty-btn:first-child').click();
  await expect(item.locator('.qty-val')).toHaveText('19 шт.');
  await expect(item.locator('.qty-btn:last-child')).toHaveAttribute('aria-disabled','false');
  expect(errors).toEqual([]);
});

// [r30] Владелец видел 9 в баре и 4 на кнопке калькулятора: бар считал позиции
// (Object.keys()), калькулятор — сумму qty, то есть килограммы. Контракт один:
// количество изделий. Этот тест держит счётчики согласованными.
test('all cart counters show the same item count, not the weight sum', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // 1 — весовой торт: qty 2.5 кг — это одно изделие, а не 2.5 штуки.
  // 2 — штучный: qty 2 — это два изделия.
  await page.evaluate(() => localStorage.setItem('milovicake_cart', JSON.stringify({
    '1:regular': { qty: 2.5 },
    '2:regular': { qty: 2 },
  })));
  await page.reload({ waitUntil: 'domcontentloaded' });

  const counters = () => page.evaluate(() => ({
    contract: typeof window.cartItemCount === 'function' ? window.cartItemCount() : null,
    header: document.getElementById('cartBadge')?.textContent.trim() ?? null,
    nav: document.querySelector('#mcNav [data-cart-badge]')?.textContent.trim() ?? null,
    cartCount: document.getElementById('cartCountBadge')?.textContent.trim() ?? null,
    calc: document.getElementById('calcCartBadge')?.textContent.trim() ?? null,
  }));

  await expect.poll(async () => (await counters()).nav).toBe('3');
  const values = await counters();
  expect(values.contract).toBe(3);
  for (const key of ['header', 'nav', 'cartCount', 'calc']) {
    // счётчик может отсутствовать на конкретной раскладке, но если он есть —
    // обязан показывать то же число
    if (values[key] !== null) expect({ key, value: values[key] }).toEqual({ key, value: '3' });
  }
  // сумма веса (2.5 + 2 = 4.5) не должна всплывать ни в одном счётчике
  expect(Object.values(values).join(' ')).not.toMatch(/4\.5|2\.5/);
  expect(errors).toEqual([]);
});

test('cart restores unusual labels as text and keeps their controls functional', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const entry = { qty: 1, fill: `Начинка'\");window.__cartXss=1;//`, decor: '<img src=x onerror="window.__cartXss=2">' };
  await page.evaluate((value) => localStorage.setItem('milovicake_cart', JSON.stringify({ '2:regular': value })), entry);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => openCart());
  const item = page.locator('#cartDrawer .cart-item');
  await expect(item).toContainText(entry.decor);
  await expect(item.locator('.cart-item-info img')).toHaveCount(0);
  // Playwright click verifies visible, stable and enabled before a trusted action.
  await item.locator('.qty-btn:last-child').click();
  await expect(item.locator('.qty-val')).toHaveText('2 шт.');
  expect(await page.evaluate(() => window.__cartXss)).toBeUndefined();
  expect(errors).toEqual([]);
});

for (const failure of ['QuotaExceededError', 'SecurityError']) {
  test(`cart stays usable and warns when storage throws ${failure}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Соседние контракты этой же корзины гоняются с reduced-motion: тест про
    // обработку отказа Storage ничего не утверждает про анимации, а живой
    // WebKit под ними падал (см. комментарий ниже).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((name) => {
      const write = Storage.prototype.setItem;
      window.__cartFaultAttempts = 0;
      window.__cartFaultClicks = 0;
      /* [r40] Здесь раньше висели пять capturing-слушателей
         (pointerdown/mousedown/pointerup/mouseup/click), и на каждом событии
         они читали getBoundingClientRect, getComputedStyle(card/button) и
         document.fonts.status — то есть заставляли движок пересчитывать стиль
         и раскладку на каждое движение мыши, поверх бегущей ленты каталога.
         На WebKit (образ playwright:v1.64.1-noble) это совпадало с падением
         web-процесса ровно на клике «+» в открытой корзине: Playwright
         получал «Target page, context or browser has been closed» вместо
         результата действия. Для контракта нужны только два счётчика,
         поэтому геометрия из слушателя убрана совсем, а сам слушатель один
         и ничего не измеряет. */
      document.addEventListener('click', (event) => {
        if (!event.target.closest) return;
        if (event.target.closest('#card-2 .btn-add')) window.__cartFaultClicks++;
      }, true);
      Storage.prototype.setItem = function(key, value) {
        if (key === 'milovicake_cart') {
          window.__cartFaultAttempts++;
          throw new DOMException('Storage unavailable', name);
        }
        return write.call(this, key, value);
      };
    }, failure);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#card-2 .btn-add').click();
    try {
      await expect(page.locator('#cartBadge')).toHaveText('1');
      await expect(page.locator('#toast')).toBeVisible();
      await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
      await expect(page.locator('#toast')).toContainText('Корзина не сохранится при обновлении');
    } catch (error) {
      const state = await page.evaluate(() => ({
        clicks: window.__cartFaultClicks, writes: window.__cartFaultAttempts,
        focused: document.hasFocus(), pageOpen: true,
        badge: document.querySelector('#cartBadge')?.textContent,
        toast: document.querySelector('#toast')?.outerHTML,
      })).catch(() => ({ pageOpen: false, closedReason: 'web process gone' }));
      throw new Error(`${error.message}\nStorage fault diagnostics: ${JSON.stringify({ ...state, errors })}`);
    }
    const bounds = await page.locator('#toast').boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    await page.evaluate(() => openCart());
    await expect(page.locator('#cartDrawer .qty-val')).toHaveText('1 шт.');
    // One real click is the contract; no redundant geometry polling that can
    // hang after the DOM is already verified and the cart is open.
    await page.locator('#cartDrawer .qty-btn:last-child').click();
    await expect(page.locator('#cartDrawer .qty-val')).toHaveText('2 шт.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => openCart());
    await expect(page.locator('#cartDrawer .cart-empty')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

/* [r38] Ждём, пока контрол перестанет двигаться: drawer выезжает за .4 s,
   и клик, начатый в середине въезда, на медленном движке (WebKit + 4×CPU)
   может так и не получить подтверждение «стабилен». Это не повышение
   таймаута: ожидание заканчивается, как только прямоугольник совпал на трёх
   кадрах подряд, и ограничено 90 кадрами. */
/* [r39] Нижний бар появляется после начала прокрутки: на первом экране его нет,
   поэтому перед кликом по бару страницу надо прокрутить — как живой пользователь. */
async function revealMobileAppBar(page) {
  if (await page.evaluate(() => window.innerWidth > 768)) return;
  if (!(await page.evaluate(() => document.body.classList.contains('mc-nav-veiled')))) return;
  // domcontentloaded may precede the page's first layout, making scrollTo
  // clamp to zero on a fresh reload; wait until the requested scroll is valid.
  await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 520);
  await page.evaluate(async () => {
    // Global smooth scrolling can leave programmatic scrollTo mid-flight while
    // the cart test is waiting for the nav state. Make this test's user-like
    // reveal deterministic, then explicitly sync the nav's scroll observer.
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, Math.max(520, Math.round(window.innerHeight * 0.8)));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (typeof window._mcNavSync === 'function') window._mcNavSync();
  });
  try {
    await page.waitForFunction(() => {
      if (!document.body.classList.contains('mc-nav-veiled')) return true;
      // After a reload the browser may restore scroll 0 on top of ours; scroll again like a person would.
      if (window.scrollY === 0) {
        window.scrollTo(0, Math.max(520, Math.round(window.innerHeight * 0.8)));
        if (typeof window._mcNavSync === 'function') window._mcNavSync();
      }
      return false;
    }, null, { timeout: 15000, polling: 100 });
  } catch (error) {
    const state = await page.evaluate(() => ({
      scrollY: window.scrollY,
      threshold: Math.min(Math.max(window.innerHeight * 0.5, 200), 480),
      bodyClass: document.body.className,
      bodyPosition: document.body.style.position,
      navSync: typeof window._mcNavSync,
    }));
    throw new Error(`${error.message}; mobile-nav state: ${JSON.stringify(state)}`);
  }
}

async function settleElement(page, selector) {
  await page.evaluate((sel) => new Promise((resolve) => {
    const element = document.querySelector(sel);
    if (!element) return resolve();
    let previous = null;
    let stable = 0;
    let frames = 0;
    const tick = () => {
      const box = element.getBoundingClientRect();
      const key = [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 10) / 10).join(',');
      if (key === previous) stable += 1; else { previous = key; stable = 0; }
      frames += 1;
      if (stable >= 3 || frames > 90) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), selector);
}

async function openCartByUser(page, testInfo) {
  const mobile = testInfo.project.name.endsWith('-mobile');
  if (mobile) await revealMobileAppBar(page); // [r39]
  const trigger = page.locator(mobile ? '#mcNav .mc-btn--order' : '#cartBtn');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.locator('#cartDrawer')).toHaveAttribute('aria-hidden', 'false');
}

test('cart merges matching fillings without losing quantity or the checkout total', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { window.__cartHandoffs = []; window.open = (url) => { window.__cartHandoffs.push(url); return {}; }; });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#card-2 .btn-add').click();
  await openCartByUser(page, testInfo);
  await page.locator('#cartDrawer .cart-item select').selectOption({ label: 'Малина' });
  for (let i = 0; i < 19; i++) await page.locator('#cartDrawer .cart-item .qty-btn:last-child').click();
  await page.locator('#cartDrawer .cart-close').click();
  await page.locator('#card-2 .btn-add').click();
  await openCartByUser(page, testInfo);
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['20 шт.', '1 шт.']);
  await page.locator('#cartDrawer .cart-item').last().locator('select').selectOption({ label: 'Малина' });
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['21 шт.']);
  await expect(page.locator('#cartDrawer .cart-inline-total')).toContainText(/37\s?800\s*₽/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['21 шт.']);
  await page.locator('#cartStep1Footer button').click();
  await page.locator('#cphone').fill('+7 911 555 44 33');
  await page.locator('#btnWA').click();
  const url = await page.evaluate(() => window.__cartHandoffs[0]);
  const message = new URL(url).searchParams.get('text');
  expect(message).toContain('21 шт.');
  expect(message).toContain('начинка: Малина');
  expect(message).toMatch(/37\s?800\s*₽/);
  expect(errors).toEqual([]);
});

test('cart preserves different dessert types when fillings would collide', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#card-2 .btn-add').click();
  await openCartByUser(page, testInfo);
  await page.locator('#cartDrawer .cart-item select').selectOption({ label: 'Малина' });
  await page.locator('#cartDrawer .cart-item').getByRole('button', { name: 'Авторский' }).click();
  await page.locator('#cartDrawer .cart-close').click();
  await page.locator('#card-2 .btn-add').click();
  await openCartByUser(page, testInfo);
  const items = page.locator('#cartDrawer .cart-item');
  const select = items.last().locator('select');
  await select.focus();
  await select.selectOption({ label: 'Малина' });
  await expect(items).toHaveCount(2);
  await expect(items.locator('.qty-val')).toHaveText(['1 шт.', '1 шт.']);
  await expect(select).toHaveValue('');
  await expect(select).toBeFocused();
  await expect(page.locator('#toast')).toContainText('одинаковый тип десерта');
  await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
  await items.last().getByRole('button', { name: 'Авторский' }).click();
  await items.last().locator('select').selectOption({ label: 'Малина' });
  await expect(items.locator('.qty-val')).toHaveText(['2 шт.']);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(Object.values(stored)[0]).toMatchObject({ qty: 2, dessertType: 'author', fill: 'Малина' });
  expect(errors).toEqual([]);
});

test('cart keeps repeated calculator additions instead of silently truncating them', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (testInfo.project.name.endsWith('-mobile')) {
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    // Wait for the lazy catalog to settle before tapping the fixed price panel.
    await expect(page.locator('#card-2 .btn-add')).toBeAttached();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await page.locator('#calcType .calc-type-card.selected').click(); // dock spec 2026-11-16: first real choice reveals the price strip
    await page.locator('#calcCollapsedBar').click();
    await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
  }
  for (let i = 0; i < 6; i++) await page.locator('.calc-add-btn').click();
  await page.locator('#calcOpenCartBtn').click();
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['12 кг']);
  await expect(page.locator('#cartDrawer .cart-inline-total')).toContainText(/36\s?000\s*₽/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['12 кг']);
  expect(errors).toEqual([]);
});

test('cart restores legacy conflicts without merging types or dropping valid quantities', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const restore = async (entries) => {
    await page.evaluate((value) => localStorage.setItem('milovicake_cart', JSON.stringify(value)), entries);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openCartByUser(page, testInfo);
  };

  await restore({
    '2': { qty: 1, fill: 'Малина', dessertType: 'author' },
    '2:regular:Малина': { qty: 1, fill: 'Малина', dessertType: 'base' },
  });
  let items = page.locator('#cartDrawer .cart-item');
  await expect(items).toHaveCount(2);
  await expect(items.locator('.qty-val')).toHaveText(['1 шт.', '1 шт.']);
  await expect(items.first().locator('select')).toHaveValue('Малина');
  await items.first().locator('select').selectOption({ label: 'Малина' });
  await expect(page.locator('#toast')).toContainText('Выберите одинаковый тип');
  await expect(items.first().locator('select')).toHaveValue('Малина');
  await items.first().locator('select').selectOption({ label: 'Вишня' });
  let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(stored['2:regular:Вишня']).toMatchObject({ qty: 1, dessertType: 'author', fill: 'Вишня' });
  expect(stored['2:regular:Малина']).toMatchObject({ qty: 1, dessertType: 'base', fill: 'Малина' });

  const max = Math.floor(Number.MAX_SAFE_INTEGER / 1800);
  await restore({ '2': { qty: max }, '2:regular': { qty: 1 } });
  items = page.locator('#cartDrawer .cart-item');
  await expect(items).toHaveCount(2);
  await expect(page.locator('.cart-inline-total')).toHaveText('Цена уточняется');
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(Object.values(stored).map(({ qty }) => qty)).toEqual([max, 1]);

  await restore({
    '2': { qty: 1, dessertType: 'author' },
    '2:regular': { qty: 2, dessertType: 'author' },
    '2:regular:': { qty: 3, dessertType: 'base' },
  });
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['1 шт.', '2 шт.', '3 шт.']);

  await restore({
    '2': { qty: 1, mode: 'maxi', fill: 'Малина', decor: 'Бант', dessertType: 'author' },
    '2:maxi:Малина:Бант': { qty: 1, mode: 'maxi', fill: 'Малина', decor: 'Бант', dessertType: 'base' },
  });
  items = page.locator('#cartDrawer .cart-item');
  await expect(items).toHaveCount(2);
  await items.first().locator('select').selectOption({ label: 'Вишня' });
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(stored['2:maxi:Вишня:Бант']).toMatchObject({ qty: 1, mode: 'maxi', decor: 'Бант', dessertType: 'author' });
  expect(stored['2:maxi:Малина:Бант']).toMatchObject({ qty: 1, mode: 'maxi', decor: 'Бант', dessertType: 'base' });

  await restore({ '2': { qty: 1, dessertType: {} }, '2:regular': { qty: 2 } });
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText(['3 шт.']);
  await expect(page.locator('#cartDrawer .cart-item').getByRole('button', { name: 'Базовый' }))
    .toHaveAttribute('style', /background:var\(--gold\)/);
});

test('cart refuses incompatible decor charges without losing saved quantities', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const key = '1:regular:Микс ягод:Авторский декор';
  const legacy = '1:regular:Микс ягод 🍓:Авторский декор';
  const entry = (qty, fill, decorAdd) => ({ qty, fill, decor: 'Авторский декор', decorAdd, mode: 'regular' });
  const entries = { [key]: entry(2, 'Микс ягод', 1500), [legacy]: entry(3, 'Микс ягод 🍓', 1000) };
  await page.evaluate(value => localStorage.setItem('milovicake_cart', JSON.stringify(value)), entries);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  const items = page.locator('#cartDrawer .cart-item');
  await expect(items.locator('.qty-val')).toHaveText(['2 кг', '3 кг']);
  await expect(page.locator('.cart-inline-total')).toContainText(/17\s?500\s*₽/);
  const readStored = () => page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  const before = await readStored();
  expect(Object.values(before).map(x => x.decorAdd)).toEqual([1500, 1000]);
  const select = items.last().locator('select');
  await select.selectOption({ label: 'Ванильная вишня' });
  const changed = await readStored();
  await items.last().locator('select').selectOption({ label: 'Микс ягод' });
  await expect(page.locator('#toast')).toContainText('Разная стоимость декора');
  await expect(items.last().locator('select')).toHaveValue('Ванильная вишня');
  expect(await readStored()).toEqual(changed);
  await page.locator('#cartDrawer .cart-close').click();
  const added = await page.evaluate(() => {
    const decor = document.querySelector('#calcDecor .calc-opt[data-price="1000"]');
    if (!decor) throw new Error('Missing author decor option');
    document.querySelectorAll('#calcDecor .calc-opt').forEach(el => el.classList.toggle('selected', el === decor));
    return addCalcToCart();
  });
  expect(added).toBe(false);
  expect(await readStored()).toEqual(changed);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  await expect(items.locator('.qty-val')).toHaveText(['2 кг', '3 кг']);
  await expect(page.locator('.cart-inline-total')).toContainText(/17\s?500\s*₽/);
  expect(await readStored()).toEqual(changed);
});

test('cart keeps bulk quantities and checkout total without a 20-piece ceiling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('milovi_analytics_consent_v1', 'denied');
    window.__cartHandoffs = [];
    window.open = url => { window.__cartHandoffs.push(url); return {}; };
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { addToCart(6); addToCart(5); openCart(); });
  const items = page.locator('#cartDrawer .cart-item');
  const cupcakes = items.filter({ hasText: 'Капкейки' });
  const pavlova = items.filter({ hasText: 'Павлова' });
  const input = cupcakes.getByRole('spinbutton', { name: 'Количество, шт.' });
  await expect(input).toHaveValue('6');
  await input.fill('150');
  await expect(cupcakes.locator('.cart-line-total')).toContainText(/52\s?500\s*₽/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart'))['6:regular'].qty)).toBe(150);
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(input).toHaveValue('150');
  await expect(input).toBeFocused();
  await expect(cupcakes.locator('.cart-line-total')).toContainText(/52\s?500\s*₽/);
  const other = pavlova.getByRole('spinbutton', { name: 'Количество, шт.' });
  await other.fill('1');
  await page.locator('#cartStep1Footer button').click();
  await expect(other).toBeFocused();
  await expect(page.locator('#cartBody')).toBeVisible();
  await other.fill('40');
  await page.locator('#cartStep1Footer button').click();
  await expect(page.locator('#cartFooter')).toBeVisible();
  await expect(page.locator('#cartTotal')).toContainText(/66\s?500\s*₽/);
  await page.locator('#cphone').fill('+7 911 555 44 33');
  await page.locator('#btnWA').click();
  const url = await page.evaluate(() => window.__cartHandoffs[0]);
  const message = new URL(url).searchParams.get('text');
  expect(message).toContain('150 шт.');
  expect(message).toContain('40 шт.');
  expect(message).toMatch(/66\s?500\s*₽/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(saved['6:regular'].qty).toBe(150);
  expect(saved['5:regular'].qty).toBe(40);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => openCart());
  await expect(input).toHaveValue('150');
  await expect(other).toHaveValue('40');
  await input.fill('160');
  await page.evaluate(() => addToCart(2));
  await expect(input).toHaveValue('160');
  await page.locator('[data-cart-id="2:regular"] .qty-btn').last().click();
  await expect(input).toHaveValue('160');
  await page.locator('[data-cart-id="2:regular"] .del-btn').click();
  await expect(page.locator('[data-cart-id="2:regular"]')).toHaveCount(0);
  await expect(input).toHaveValue('160');
  await page.evaluate(() => { closeCart(); openCart(); });
  await expect(input).toHaveValue('160');
  await expect(page.locator('.cart-inline-total')).toContainText(/70\s?000\s*₽/);
});

test('cart keeps the total honest when several safe item prices overflow the precise range', async ({ page }, testInfo) => {
  const safeQty = (price) => Math.floor(Number.MAX_SAFE_INTEGER / price);
  const entries = {
    '5:regular': { qty: safeQty(350), fill: '' },
    '2:regular': { qty: safeQty(1800), fill: '' },
    '4:regular': { qty: safeQty(2800), fill: '' },
    '1:regular': { qty: safeQty(3000), fill: '' },
    '2:maxi': { qty: safeQty(3000), fill: '' },
    '3:regular': { qty: safeQty(5000), fill: '' },
  };
  await page.addInitScript((saved) => localStorage.setItem('milovicake_cart', JSON.stringify(saved)), entries);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  await expect(page.locator('.cart-item')).toHaveCount(6);
  await expect(page.locator('.cart-inline-total')).toHaveText('Цена уточняется');
  await page.locator('#cartStep1Footer button').click();
  await page.locator('#cphone').fill('+7 911 555 44 33');
  await page.evaluate(() => {
    window.__totalHandoff = '';
    window.open = (url) => { window.__totalHandoff = url; return {}; };
  });
  await page.locator('#btnWA').click();
  const handoff = await page.evaluate(() => window.__totalHandoff);
  expect(new URL(handoff).searchParams.get('text')).toContain('Итого (предварительно): Цена уточняется');
});

test('cart rejects a quantity merge that would overflow safe prices without losing either entry', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const max = Math.floor(Number.MAX_SAFE_INTEGER / 1800);
  await page.evaluate((qty) => localStorage.setItem('milovicake_cart', JSON.stringify({
    '2:regular:Малина': { qty, fill: 'Малина', mode: 'regular', dessertType: 'base' },
    '2:regular': { qty: 1, mode: 'regular', dessertType: 'base' },
  })), max);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openCartByUser(page, testInfo);
  const items = page.locator('#cartDrawer .cart-item');
  const select = items.last().locator('select');
  await select.selectOption({ label: 'Малина' });
  await expect(items).toHaveCount(2);
  await expect(select).toHaveValue('');
  await expect(page.locator('#toast')).toContainText('Слишком большое количество');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(Object.values(stored).map((entry) => entry.qty)).toEqual([max, 1]);

  await page.evaluate((qty) => localStorage.setItem('milovicake_cart', JSON.stringify({ '2:regular': { qty, mode: 'regular' } })), max);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#card-2 .btn-add').click();
  await expect(page.locator('#toast')).toContainText('Слишком большое количество');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart'))['2:regular'].qty)).toBe(max);

  const cakeMax = Math.floor(Number.MAX_SAFE_INTEGER / 3000);
  const cakeKey = '1:regular:Микс ягод:Базовый декор';
  await page.evaluate(({ qty, key }) => localStorage.setItem('milovicake_cart', JSON.stringify({
    [key]: { qty, fill: 'Микс ягод', decor: 'Базовый декор', mode: 'regular' },
  })), { qty: cakeMax, key: cakeKey });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#card-2 .btn-add').waitFor({ state: 'visible' });
  await page.locator('#fillings').scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('mobile')) {
    await page.locator('#calcType .calc-type-card.selected').click();
    await page.locator('#calcCollapsedBar').click();
  }
  await page.locator('.calc-add-btn').click();
  await expect(page.locator('#toast')).toContainText('Слишком большое количество');
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem('milovicake_cart'))[key].qty, cakeKey)).toBe(cakeMax);
});

// [r29] Док «примерная стоимость» — продолжение нижнего бара, а не отдельная
// карточка над ним: та же полоса по ширине (--mc-nav-side), низ уходит под бар
// на --mc-dock-overlap, бара это не двигает.
async function expectDockGrownOutOfNav(page, label) {
  const geometry = await page.evaluate(() => {
    const dock = document.getElementById('calcRightCol').getBoundingClientRect();
    const nav = document.getElementById('mcNav').getBoundingClientRect();
    const root = getComputedStyle(document.documentElement);
    return {
      dock: { left: dock.left, right: dock.right, top: dock.top, bottom: dock.bottom },
      nav: { left: nav.left, right: nav.right, top: nav.top, bottom: nav.bottom },
      side: parseFloat(root.getPropertyValue('--mc-nav-side')) || 12,
      overlap: parseFloat(root.getPropertyValue('--mc-dock-overlap')) || 22,
      viewport: window.innerHeight,
    };
  });
  expect(Math.abs(geometry.dock.left - geometry.nav.left), `${label}: dock and bar share the left edge`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.dock.right - geometry.nav.right), `${label}: dock and bar share the right edge`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.dock.left - geometry.side), `${label}: dock keeps --mc-nav-side air`).toBeLessThanOrEqual(1);
  expect(
    Math.abs((geometry.nav.top - geometry.dock.bottom) + geometry.overlap),
    `${label}: dock tucks under the bar by --mc-dock-overlap`,
  ).toBeLessThanOrEqual(1.5);
  expect(geometry.dock.top, `${label}: dock body stays above the bar`).toBeLessThan(geometry.nav.top - geometry.overlap + 1);
  return geometry;
}

async function traceCalculatorEvents(page) {
  await page.addInitScript(() => {
    window.__calcTrace = [];
    const record = (event) => {
      const target = event.target;
      window.__calcTrace.push({
        type: event.type, key: event.key || '', time: Math.round(performance.now()),
        target: target?.id || (typeof target?.className === 'string' ? target.className : target?.nodeName) || '',
        related: event.relatedTarget?.id || (typeof event.relatedTarget?.className === 'string' ? event.relatedTarget.className : event.relatedTarget?.nodeName) || '',
        active: document.activeElement?.id || (typeof document.activeElement?.className === 'string' ? document.activeElement.className : document.activeElement?.nodeName) || '',
        expanded: document.querySelector('#calcCollapsedBar')?.getAttribute('aria-expanded'),
        scrollY: window.scrollY,
      });
      if (window.__calcTrace.length > 80) window.__calcTrace.shift();
    };
    for (const type of ['focusin', 'focusout', 'keydown', 'click']) document.addEventListener(type, record, true);
    window.addEventListener('scroll', record, { passive: true });
  });
}

async function calculatorDiagnostics(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('#calcCollapsedBar');
    const panel = document.querySelector('#calcRightCol');
    const region = document.querySelector('#calcExpandable');
    const active = document.activeElement;
    const style = region && getComputedStyle(region);
    return {
      active: active?.id || active?.className || active?.nodeName, documentHasFocus: document.hasFocus(),
      expanded: bar?.getAttribute('aria-expanded'), panel: panel?.className,
      barDisplay: bar && getComputedStyle(bar).display,
      region: region && { tabIndex: region.tabIndex, display: style.display, visibility: style.visibility,
        overflowY: style.overflowY, clientHeight: region.clientHeight, scrollHeight: region.scrollHeight },
      scrollY: window.scrollY,
      trace: window.__calcTrace?.filter((event) => event.type !== 'scroll').slice(-12),
      recentScroll: window.__calcTrace?.filter((event) => event.type === 'scroll').slice(-3),
    };
  });
}

async function expectCalculatorFocus(page, locator, investigateTabOrder = false) {
  try { await expect(locator).toBeFocused(); }
  catch (error) {
    const before = await calculatorDiagnostics(page);
    const subsequentTabs = [];
    if (investigateTabOrder) {
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
        subsequentTabs.push(await page.evaluate(() => ({
          active: document.activeElement?.id || document.activeElement?.className || document.activeElement?.nodeName,
          expanded: document.querySelector('#calcCollapsedBar')?.getAttribute('aria-expanded'),
          scrollY: window.scrollY,
        })));
      }
    }
    throw new Error(`${error.message}\nCalculator focus diagnostics: ${JSON.stringify({ subsequentTabs, before })}`, { cause: error });
  }
}

test('mobile calculator panel stays reachable and restores keyboard focus', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await traceCalculatorEvents(page);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const route of ['/', '/prigorody/pushkin/']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    // A real navigation click releases the deferred catalog before scrolling.
    await revealMobileAppBar(page); // [r39]
  await page.locator('#mcNav [data-section="catalog"]').click();
    await expect(page.locator('#card-2 .btn-add')).toBeVisible();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    // Dock spec 2026-11-16: the price strip stays idle until the first real
    // choice — then it is revealed for good.
    await expect(page.locator('body')).toHaveClass(/mc-dock-idle/);
    await page.locator('#calcType .calc-type-card.selected').click();
    await expect(page.locator('body')).toHaveClass(/mc-dock-shown/);
    const bar = page.locator('#calcCollapsedBar');
    const region = page.locator('#calcExpandable');
    const add = page.locator('.calc-add-btn');
    // <section aria-label> получает роль region неявно; явный атрибут даёт
    // «redundant role» в html-validate.
    await expect(region).toHaveRole('region');
    await expect(bar).toHaveRole('button');
    expect(await bar.evaluate(el => el.tagName)).toBe('BUTTON');
    await expect(bar).toHaveAttribute('type', 'button');
    await expect(bar).toHaveAttribute('aria-controls', 'calcExpandable');
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
    await expect(add).toBeHidden();
    await expectDockGrownOutOfNav(page, `${route} closed price dock`);
    await bar.focus();
    await page.keyboard.press('Enter');
    try { await expect(bar).toHaveAttribute('aria-expanded', 'true'); }
    catch (error) {
      throw new Error(`${error.message}\nCalculator open diagnostics: ${JSON.stringify(await calculatorDiagnostics(page))}`, { cause: error });
    }
    await expect(add).toBeVisible();
    await expect(region).toHaveAccessibleName('Итог расчёта торта');
    await page.keyboard.press('Tab');
    await expectCalculatorFocus(page, region, true);
    expect(await region.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Tab');
    await expectCalculatorFocus(page, add, true);
    await page.keyboard.press('Escape');
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
    await expectCalculatorFocus(page, bar);
    await expect(add).toBeHidden();
    await page.keyboard.press('Space');
    await expect(bar).toHaveAttribute('aria-expanded', 'true');
    await expect(add).toBeVisible();
    await page.keyboard.press('Space');
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
    await expect(add).toBeHidden();
    await bar.click();
    await add.click();
    await page.locator('#calcOpenCartBtn').click();
    await expect(page.locator('#cartDrawer .cart-item')).toHaveCount(1);
    await page.locator('#cartDrawer .cart-close').click();
  }
  expect(errors).toEqual([]);
});

test('mobile calculator resize clears observer delivery before updating dock height', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const NativeResizeObserver = window.ResizeObserver;
    window.__dockResizeProbe = {
      deliveries: 0,
      synchronousWrites: [],
      deferredRectReads: 0,
      trackDeferredRectReads: false,
      frameDepth: 0,
    };
    const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => nativeRequestAnimationFrame(timestamp => {
      const probe = window.__dockResizeProbe;
      if (probe) probe.frameDepth++;
      try { callback.call(window, timestamp); } finally { if (probe) probe.frameDepth--; }
    });
    const nativeGetBoundingClientRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const probe = window.__dockResizeProbe;
      if (probe && probe.trackDeferredRectReads && probe.frameDepth > 0 && this.id === 'calcRightCol') {
        probe.deferredRectReads++;
      }
      return nativeGetBoundingClientRect.call(this);
    };
    window.ResizeObserver = class extends NativeResizeObserver {
      constructor(callback) {
        super((entries, observer) => {
          const isDock = entries.some(entry => entry.target.id === 'calcRightCol');
          if (!isDock) return callback(entries, observer);
          const before = document.body.style.getPropertyValue('--mc-dock-h');
          callback(entries, observer);
          const after = document.body.style.getPropertyValue('--mc-dock-h');
          window.__dockResizeProbe.deliveries++;
          if (before !== after) window.__dockResizeProbe.synchronousWrites.push({ before, after });
        });
      }
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const route of ['/', '/prigorody/pushkin/']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await revealMobileAppBar(page);
    await page.locator('#mcNav [data-section="catalog"]').click();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await page.locator('#calcType .calc-type-card.selected').click();
    await expect(page.locator('body')).toHaveClass(/mc-dock-shown/);
    const dock = page.locator('#calcRightCol');
    await expect.poll(() => dock.evaluate(el => {
      const expected = Math.round(el.getBoundingClientRect().height);
      return expected > 0 && document.body.style.getPropertyValue('--mc-dock-h') === expected + 'px';
    })).toBe(true);
    // Force a real size change without dispatching a window resize or a click.
    const before = await dock.evaluate(el => {
      const probe = window.__dockResizeProbe;
      const height = Math.round(el.getBoundingClientRect().height);
      probe.synchronousWrites.length = 0;
      probe.deferredRectReads = 0;
      probe.trackDeferredRectReads = true;
      const deliveries = probe.deliveries;
      el.style.minHeight = (height + 40) + 'px';
      return { deliveries, height };
    });
    await expect.poll(() => page.evaluate(() => window.__dockResizeProbe.deliveries)).toBeGreaterThan(before.deliveries);
    await expect.poll(() => dock.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBeGreaterThan(before.height);
    await expect.poll(() => dock.evaluate(el =>
      document.body.style.getPropertyValue('--mc-dock-h') === Math.round(el.getBoundingClientRect().height) + 'px'
    )).toBe(true);
    const deferredRectReads = await page.evaluate(() => {
      const probe = window.__dockResizeProbe;
      probe.trackDeferredRectReads = false;
      return probe.deferredRectReads;
    });
    expect(deferredRectReads, route).toBe(0);
    expect(await page.evaluate(() => window.__dockResizeProbe.synchronousWrites), route).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('mobile calculator fast Tab keeps actions available with reduced motion', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const route of ['/', '/prigorody/pushkin/']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await revealMobileAppBar(page); // [r39]
  await page.locator('#mcNav [data-section="catalog"]').click();
    await expect(page.locator('#card-2 .btn-add')).toBeVisible();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await page.locator('#calcType .calc-type-card.selected').click(); // dock spec 2026-11-16: first real choice reveals the price strip
    const bar = page.locator('#calcCollapsedBar');
    await bar.focus();
    await page.keyboard.press('Enter');
    await expect(bar).toHaveAttribute('aria-expanded', 'true');
    // Do not wait for the button to become visible before tabbing to it.
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement.id);
    await page.keyboard.press('Tab');
    const second = await page.evaluate(() => document.activeElement.className);
    expect({ first, second }, route).toEqual({ first: 'calcExpandable', second: 'calc-add-btn' });
    await expect(page.locator('.calc-add-btn')).toBeVisible();
    await expect(bar).toHaveAttribute('aria-expanded', 'true');
  }
});

test('wider calculator result keeps its labelled keyboard focus visible', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [561, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/', '/prigorody/pushkin/']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      const region = page.locator('#calcExpandable');
      await expect(page.locator('#calcCollapsedBar')).toBeHidden();
      await expect(region).toHaveCSS('display', 'flex');
      await expect(region).toHaveAccessibleName('Итог расчёта торта');
      await page.locator('#calcDecor .calc-opt').last().focus();
      await page.keyboard.press('Tab');
      await expectCalculatorFocus(page, region, true);
      expect(await region.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
      expect((await region.boundingBox()).height).toBeGreaterThan(0);
      await page.keyboard.press('Tab');
      await expectCalculatorFocus(page, page.locator('.calc-add-btn'), true);
      if (width <= 768) {
        // Native focus scrolling must leave the button above the fixed app bar.
        await expect.poll(() => page.evaluate(() =>
          document.querySelector('#mcNav').getBoundingClientRect().top -
          document.querySelector('.calc-add-btn').getBoundingClientRect().bottom),
        { message: `${route} ${width}px focused add button vs. navigation` }).toBeGreaterThanOrEqual(0);
      }
      await page.keyboard.press('Tab');
      await expectCalculatorFocus(page, page.locator('#calcOpenCartBtn'), true);
    }
  }
});

test('mobile calculator ignores a stale scroll event but closes on a real scroll', async ({ page, browserName }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await revealMobileAppBar(page); // [r39]
  await page.locator('#mcNav [data-section="catalog"]').click();
  await page.locator('#fillings').scrollIntoViewIfNeeded();
  await page.locator('#calcType .calc-type-card.selected').click();
  const bar = page.locator('#calcCollapsedBar');
  await bar.click();
  await expect(bar).toHaveAttribute('aria-expanded', 'true');
  const before = await page.evaluate(() => window.scrollY);
  // Model a previously queued scroll event without changing the page position.
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  await expect(bar).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  if (browserName === 'webkit' && testInfo.project.name.endsWith('-mobile')) {
    await page.evaluate(() => window.scrollBy(0, 500));
  } else {
    await page.mouse.move(20, 200);
    await page.mouse.wheel(0, 500);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  await expect(bar).toHaveAttribute('aria-expanded', 'false');
});

test('light calculator summary colors contrast with their desktop panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('mc_theme', 'light'));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const samples = await page.evaluate(() => {
    const panel = document.querySelector('#calcResultBox');
    const panelStyle = getComputedStyle(panel);
    if (panelStyle.backgroundImage !== 'none') throw new Error('Recheck summary contrast for the new background');
    const parse = (value) => {
      const parts = value.match(/[\d.]+/g).map(Number);
      return [parts[0], parts[1], parts[2], parts[3] === undefined ? 1 : parts[3]];
    };
    const blend = (front, back) => front.slice(0, 3).map((value, i) => value * front[3] + back[i] * (1 - front[3]));
    const base = parse(panelStyle.backgroundColor);
    if (base[3] !== 1) throw new Error('Recheck summary contrast for a translucent background');
    return ['.calc-result-price', '.calc-summary-chip .chip-val', '.calc-result-label', '#calcNote'].map((selector) => {
      const element = panel.querySelector(selector);
      const chip = element.closest('.calc-summary-chip');
      const background = chip ? blend(parse(getComputedStyle(chip).backgroundColor), base) : base.slice(0, 3);
      const foreground = blend(parse(getComputedStyle(element).color), background);
      return { selector, foreground: `rgb(${foreground.map(Math.round).join(', ')})`, background: `rgb(${background.map(Math.round).join(', ')})` };
    });
  });
  for (const sample of samples) {
    const values = [luminance(sample.foreground), luminance(sample.background)].sort((a, b) => b - a);
    const ratio = (values[0] + 0.05) / (values[1] + 0.05);
    expect(ratio, sample.selector).toBeGreaterThanOrEqual(4.5);
  }
});

test('mobile calculator clears the navigation above a safe-area inset', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium' || testInfo.project.name !== 'chromium-mobile', 'Chromium safe-area emulation');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 44, bottom: 34, left: 0, right: 0 } });
  try {
    for (const route of ['/', '/prigorody/pushkin/']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await revealMobileAppBar(page); // [r39]
  await page.locator('#mcNav [data-section="catalog"]').click();
      await expect(page.locator('#card-2 .btn-add')).toBeVisible();
      await page.locator('#fillings').scrollIntoViewIfNeeded();
      await page.locator('#calcType .calc-type-card.selected').click();
      await expectDockGrownOutOfNav(page, `${route} closed price dock with safe area`);
      const navTopBefore = await page.locator('#mcNav').evaluate((nav) => nav.getBoundingClientRect().top);
      await page.locator('#calcCollapsedBar').click();
      await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
      // [r29] Бар — неподвижное основание сметы: он не уезжает за экран, а
      // смета растёт из-под него. Кнопка заказа обязана остаться над баром.
      await expect.poll(() => page.evaluate(() => {
        const nav = document.getElementById('mcNav').getBoundingClientRect();
        const add = document.querySelector('.calc-add-btn')?.getBoundingClientRect();
        return add ? Math.round(nav.top - add.bottom) : -9999;
      }), { message: `${route} open panel keeps the order button above the bar`, timeout: 5000 }).toBeGreaterThanOrEqual(0);
      const opened = await page.evaluate(() => ({
        navTop: document.getElementById('mcNav').getBoundingClientRect().top,
        navBottom: document.getElementById('mcNav').getBoundingClientRect().bottom,
        dockLeft: document.getElementById('calcRightCol').getBoundingClientRect().left,
        dockRight: document.getElementById('calcRightCol').getBoundingClientRect().right,
        addBottom: document.querySelector('.calc-add-btn').getBoundingClientRect().bottom,
        viewport: window.innerHeight,
      }));
      expect(Math.abs(opened.navTop - navTopBefore), `${route}: the bar does not move when the panel opens`).toBeLessThanOrEqual(1);
      expect(opened.navBottom, `${route}: the bar stays inside the viewport`).toBeLessThanOrEqual(opened.viewport);
      await expectDockGrownOutOfNav(page, `${route} open price dock with safe area`);
      expect(opened.addBottom, `${route}: order button clears the bar`).toBeLessThanOrEqual(opened.navTop - 0.5);
      expect(opened.addBottom, `${route}: order button clears the home indicator`).toBeLessThanOrEqual(opened.viewport - 34);
    }
  } finally {
    await cdp.detach();
  }
});

test('cart refuses incompatible catalog and calculator additions without changing author items', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const cardAdd = page.locator('#card-2 .btn-add');
  await cardAdd.click();
  await openCartByUser(page, testInfo);
  await page.locator('#cartDrawer .cart-item').getByRole('button', { name: 'Авторский' }).click();
  await page.locator('#cartDrawer .cart-close').click();
  await cardAdd.click();
  await expect(page.locator('#toast')).toContainText('одинаковый тип десерта');
  await openCartByUser(page, testInfo);
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText('1 шт.');
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(Object.values(saved)[0]).toMatchObject({ qty: 1, dessertType: 'author' });
  await page.locator('#cartDrawer .del-btn').click();
  await expect(page.locator('#cartDrawer .cart-item')).toHaveCount(0);
  await page.locator('#cartDrawer .cart-close').click();

  await page.locator('#fillings').scrollIntoViewIfNeeded();
  if (testInfo.project.name.endsWith('-mobile')) {
    await page.locator('#calcType .calc-type-card.selected').click();
    await page.locator('#calcCollapsedBar').click();
  }
  await page.locator('.calc-add-btn').click();
  await page.locator('#calcOpenCartBtn').click();
  await page.locator('#cartDrawer .cart-item').getByRole('button', { name: 'Авторский' }).click();
  await page.locator('#cartDrawer .cart-close').click();
  if (testInfo.project.name.endsWith('-mobile')) await page.locator('#calcCollapsedBar').click();
  await page.locator('.calc-add-btn').click();
  await expect(page.locator('#toast')).toContainText('одинаковый тип десерта');
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(Object.values(saved)[0]).toMatchObject({ qty: 2, dessertType: 'author' });
  expect(errors).toEqual([]);
});

test('mobile calculator after fast scroll keeps its panel open when catalog hydrates', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // Playwright cannot issue mouse.wheel in a mobile WebKit context. The native
  // scrolling API still emits the browser's real scroll event; it does not
  // manipulate the catalog or the panel under test.
  if (testInfo.project.name === 'webkit-mobile') await page.evaluate(() => window.scrollBy(0, 4500));
  else await page.mouse.wheel(0, 4500);
  // A real scroll must release the lazy catalog even when it skips the section.
  await expect(page.locator('#card-2 .btn-add')).toBeAttached();
  await page.locator('#fillings').scrollIntoViewIfNeeded();
  await page.locator('#calcType .calc-type-card.selected').click(); // dock spec 2026-11-16: first real choice reveals the price strip
  await page.locator('#calcCollapsedBar').click();
  await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(500);
  await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.calc-add-btn').click();
  await page.locator('#calcOpenCartBtn').click();
  await expect(page.locator('#cartDrawer .qty-val')).toHaveText('2 кг');
});

test('mobile calculator resize clears its backdrop before desktop and on return', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await traceCalculatorEvents(page);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const route of ['/', '/prigorody/pushkin/']) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await revealMobileAppBar(page); // [r39]
  await page.locator('#mcNav [data-section="catalog"]').click();
    await expect(page.locator('#card-2 .btn-add')).toBeVisible();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await page.locator('#calcType .calc-type-card.selected').click();
    await page.locator('#calcCollapsedBar').click();
    await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#calcPanelBackdrop')).not.toHaveClass(/\bvisible\b/);
    await page.locator('#cartBtn').click();
    await expect(page.locator('#cartDrawer')).toHaveAttribute('aria-hidden', 'false');
    await page.locator('#cartDrawer .cart-close').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#calcPanelBackdrop')).toBeHidden();
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await page.locator('#calcCollapsedBar').click();
    await page.locator('.calc-add-btn').click();
    try { await page.locator('#calcOpenCartBtn').click({ timeout: 10_000 }); }
    catch (error) {
      throw new Error(`${error.message}\nCalculator resize diagnostics: ${JSON.stringify(await calculatorDiagnostics(page))}`, { cause: error });
    }
    await expect(page.locator('#cartDrawer .cart-item')).toHaveCount(1);
    await page.locator('#cartDrawer .cart-close').click();
  }
  expect(errors).toEqual([]);
});

/* [r40] Раньше Enter в поле телефона молчал: в форме на главной не было
   default submit, а на страницах пригородов формы не было вовсе. Теперь Enter
   запускает ровно ту же проверенную процедуру, что и кнопка WhatsApp
   (buildWA → buildMessage → валидация телефона → открытие wa.me), и записывает
   один handoff. Открытие вкладки WhatsApp по-прежнему не считается отправкой
   заказа: событие называется generate_lead с lead_source=cart. */
test.describe('cart phone field: Enter prepares the order', () => {
  async function prepareCartFormStep(page, testInfo) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem('milovi_analytics_consent_v1', 'granted');
      window.__goals = [];
      window.__opened = [];
      window.gtag = (...args) => window.__goals.push(args);
      window.ym = () => {};
      window.open = (url) => { window.__opened.push(url); return {}; };
    });
    await routeSiteOrigin(page);
    await page.route(/(googletagmanager\.com|mc\.yandex\.ru)/, (route) => route.abort());
    await page.goto(productionURL('/'), { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => addToCart(2));
    if (testInfo.project.name.endsWith('-mobile')) await revealMobileAppBar(page);
    const trigger = page.locator(testInfo.project.name.endsWith('-mobile') ? '#mcNav .mc-btn--order' : '#cartBtn');
    await trigger.click();
    await page.locator('#cartStep1Footer button').click();
    await expect(page.locator('#cartFooter')).toBeVisible();
  }

  const goals = (page) => page.evaluate(() => window.__goals
    .filter(([type, name]) => type === 'event' && name === 'generate_lead')
    .map(([, , params]) => params));

  test('Enter in #cphone sends the same validated WhatsApp handoff as the button', async ({ page }, testInfo) => {
    await prepareCartFormStep(page, testInfo);
    await page.locator('#cname').fill('Виктория');
    await page.locator('#cphone').fill('+7 911 555 44 33');
    await page.locator('#ccomment').fill('2 кг, авторский декор');

    // Именно Enter внутри поля — без клика по кнопке WhatsApp.
    await page.locator('#cphone').press('Enter');

    await expect.poll(() => page.evaluate(() => window.__opened.length)).toBe(1);
    const [url] = await page.evaluate(() => window.__opened);
    expect(url.startsWith('https://wa.me/79119038886?text=')).toBe(true);
    const text = decodeURIComponent(url.split('?text=')[1]);
    expect(text).toContain('Виктория');
    expect(text).toContain('+7 911 555 44 33');
    expect(text).toContain('2 кг, авторский декор');
    expect(text).toContain('Итого (предварительно)');

    // Порядок шагов тот же, что у кнопки: шаг 3 «Отправка» активен.
    await expect(page.locator('#step3')).toHaveClass(/active/);

    // Ровно один handoff и ни одного «заказ отправлен».
    expect(await goals(page)).toEqual([{ path: '/', lead_channel: 'whatsapp', lead_source: 'cart' }]);
    const events = await page.evaluate(() => window.__goals.filter(([type]) => type === 'event').map(([, name]) => name));
    expect(events).not.toContain('purchase');
    expect(events).not.toContain('order_sent');
  });

  test('Enter with an incomplete phone keeps step 2, shows the toast and records nothing', async ({ page }, testInfo) => {
    await prepareCartFormStep(page, testInfo);
    await page.locator('#cphone').fill('123');
    await page.locator('#cphone').press('Enter');

    await expect(page.locator('#toast')).toHaveClass(/show/);
    await expect(page.locator('#toast')).toHaveText('Введите корректный номер телефона');
    await expect(page.locator('#cphone')).toBeFocused();
    await expect(page.locator('#step2')).toHaveClass(/active/);
    await expect(page.locator('#step3')).not.toHaveClass(/active/);
    expect(await page.evaluate(() => window.__opened)).toEqual([]);
    expect(await goals(page)).toEqual([]);
    // Корзина и состав заказа на месте.
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('milovicake_cart') || '{}')).length)).toBeGreaterThan(0);
  });

  test('the form does not hijack Telegram, and the cart survives a reload after Enter', async ({ page }, testInfo) => {
    await prepareCartFormStep(page, testInfo);
    await page.locator('#cname').fill('Алиса');
    await page.locator('#cphone').fill('+7 911 555 44 33');
    await page.locator('#cphone').press('Enter');
    await expect.poll(() => page.evaluate(() => window.__opened.length)).toBe(1);

    await page.evaluate(() => { window.__opened.length = 0; });
    await page.locator('#btnTG').click();
    await expect.poll(() => page.evaluate(() => window.__opened.length)).toBe(1);
    expect(await page.evaluate(() => window.__opened[0])).toBe('https://t.me/milovi_cake');
    expect(await goals(page)).toEqual([
      { path: '/', lead_channel: 'whatsapp', lead_source: 'cart' },
      { path: '/', lead_channel: 'telegram', lead_source: 'cart' },
    ]);

    await page.reload({ waitUntil: 'domcontentloaded' });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart') || '{}'));
    expect(Object.keys(stored).length).toBeGreaterThan(0);
  });
});

test('cart quantity keyboard focus survives rerender and maximum is explicit', async ({page}) => {
  await page.addInitScript(()=>{
    localStorage.clear();
    localStorage.setItem('milovi_analytics_consent_v1','denied');
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>{addToCart(2);addToCart(1);openCart();});
  const card=page.locator('#cartBody .cart-item').filter({hasText:'Бенто торт'});
  await expect(card).toBeVisible();
  const plus=card.locator('.qty-ctrl .qty-btn').last();
  const before=await card.locator('.qty-val').textContent();
  await plus.focus();
  await page.keyboard.press('Space');
  await expect(plus).toBeFocused();
  await expect(card.locator('.qty-val')).not.toHaveText(before);
  const once=await card.locator('.qty-val').textContent();
  await page.keyboard.press('Space');
  await expect(plus).toBeFocused();
  await expect(card.locator('.qty-val')).not.toHaveText(once);
  await page.keyboard.press('Shift+Tab');
  await expect(card.locator('.qty-ctrl .qty-btn').first()).toBeFocused();
  const key=await card.getAttribute('data-cart-id');
  await page.evaluate(key=>{
    for(let i=0;i<24;i++){
      const same=[...document.querySelectorAll('#cartBody .cart-item')]
        .find(e=>e.dataset.cartId===key);
      same.querySelector('.qty-ctrl .qty-btn:last-child').click();
    }
  },key);
  await expect(card.locator('.qty-ctrl .qty-btn').last()).toHaveAttribute('aria-disabled','true');
  await expect(card.locator('.cart-qty-limit')).toContainText('Максимум: 20 шт.');
  await expect(card.locator('.qty-val')).toContainText('20');
  const quantity=await card.locator('.qty-val').textContent();
  await plus.focus();
  await page.keyboard.press('Space');
  await expect(plus).toBeFocused();
  await expect(card.locator('.qty-val')).toHaveText(quantity);
  await expect(card.locator('.qty-ctrl .qty-btn').last()).toHaveAttribute('title','Максимум: 20 шт. при изменении кнопками');
});

test('catalog additions preserve large compatible orders independently of the stepper range', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('milovicake_cart', JSON.stringify({
      '1:regular': { qty: 20, mode: 'regular' },
      '2:regular': { qty: 20, mode: 'regular' },
      '6:regular': { qty: 149, mode: 'regular' },
    }));
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.addToCart(1); window.addToCart(2); window.addToCart(6); window.openCart(); });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('milovicake_cart')));
  expect(stored['1:regular'].qty).toBe(20.5);
  expect(stored['2:regular'].qty).toBe(21);
  expect(stored['6:regular'].qty).toBe(150);
  await expect(page.locator('#cartDrawer .cart-item')).toHaveCount(3);
  await expect(page.locator('#cartDrawer .cart-inline-total')).toContainText(/151\s?800\s*₽/);
});
