const { test, expect } = require('@playwright/test');

/* r35: на 769–1149 px шапка не помещалась в строку: «Заказать», переключатель
   темы и корзина уезжали за правый край (недоступны), а логотип сжимался в
   четыре строки. Проверяем, что все элементы шапки внутри вьюпорта и работают. */

const WIDTHS = [769, 800, 900, 1024, 1149];

for (const width of WIDTHS) {
  test(`tablet header ${width}px keeps every control inside the viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      try { localStorage.setItem('milovicake_cart', JSON.stringify({
        '1:regular:Микс ягод:Базовый декор': { qty: 2, mode: 'regular', fill: 'Микс ягод', decor: 'Базовый декор', decorAdd: 0 },
      })); } catch (e) {}
    });
    await page.goto('/', { waitUntil: 'load' });

    const boxes = await page.evaluate(() => {
      const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
      return {
        vw: window.innerWidth,
        header: box('.site-header'),
        logo: box('.header-logo'),
        nav: box('.header-nav'),
        order: box('.header-nav a.header-order'),
        theme: box('#themeToggleBtn'),
        cart: box('#cartBtn'),
        links: [...document.querySelectorAll('.header-nav > a')].map((a) => { const r = a.getBoundingClientRect(); return { text: a.textContent.trim(), left: r.left, right: r.right }; }),
        docW: document.documentElement.scrollWidth,
      };
    });

    expect(boxes.nav, 'меню существует на планшетной ширине').not.toBeNull();
    for (const [name, b] of Object.entries({ order: boxes.order, theme: boxes.theme, cart: boxes.cart })) {
      expect(b, name + ' присутствует').not.toBeNull();
      expect(b.right, name + ' не выходит за правый край').toBeLessThanOrEqual(boxes.vw + 0.5);
      expect(b.left, name + ' не уходит за левый край').toBeGreaterThanOrEqual(-0.5);
    }
    for (const link of boxes.links) {
      expect(link.right, `${link.text} внутри вьюпорта`).toBeLessThanOrEqual(boxes.vw + 0.5);
      expect(link.left, `${link.text} не перекрыт`).toBeGreaterThanOrEqual(-0.5);
    }
    // Логотип не должен переноситься: две строки (название + подпись) — максимум.
    expect(boxes.logo.h, 'логотип не сжат в несколько строк').toBeLessThanOrEqual(56);
    expect(boxes.docW, 'страница не прокручивается по горизонтали').toBeLessThanOrEqual(boxes.vw);

    // И корзина действительно открывается этой кнопкой.
    await page.locator('#cartBtn').click();
    await expect(page.locator('#cartDrawer .cart-item').first()).toBeVisible();
  });
}

test('desktop 1440 keeps the approved header intact', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  const box = await page.evaluate(() => {
    const b = (sel) => { const el = document.querySelector(sel); const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) }; };
    return { vw: innerWidth, cart: b('#cartBtn'), theme: b('#themeToggleBtn'), trust: b('.header-trust'), navGap: getComputedStyle(document.querySelector('.header-nav')).gap, linkFs: getComputedStyle(document.querySelector('.header-nav a')).fontSize };
  });
  expect(box.cart.right).toBeLessThanOrEqual(box.vw);
  expect(box.theme.right).toBeLessThanOrEqual(box.vw);
  expect(box.trust.w, 'медальон сертификатов на десктопе виден').toBeGreaterThan(100);
  expect(box.navGap, 'десктопный шаг меню не сжат').toBe('32px');
  expect(box.linkFs).toBe('14px');
});

test('mobile 390 keeps the burger instead of the desktop menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.locator('#burgerBtn')).toBeVisible();
  await expect(page.locator('.header-nav')).toBeHidden();
});


// A restored position is a new baseline, not a synthetic downward gesture.
// Instrument only the header controller; unrelated page code keeps native scrollY.
async function installHeaderScrollProbe(page, initialY = 1200) {
  await page.addInitScript((startY) => {
    let owner = window;
    let native;
    while (owner && !(native = Object.getOwnPropertyDescriptor(owner, 'scrollY'))) {
      owner = Object.getPrototypeOf(owner);
    }
    if (!native?.get) throw new Error('Missing native scrollY getter');
    let syntheticY = startY;
    window.__headerScrollProbe = { reads: [], pageshows: 0 };
    window.addEventListener('pageshow', () => { window.__headerScrollProbe.pageshows++; });
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get() {
        const stack = new Error().stack || '';
        const phase = stack.includes('applyHeaderPositionSync')
          ? 'history-sync'
          : stack.includes('updateHeader')
            ? 'scroll-update'
            : document.readyState === 'loading'
              ? 'parser'
              : null;
        if (phase) {
          window.__headerScrollProbe.reads.push({
            phase, readyState: document.readyState, y: syntheticY,
          });
          return syntheticY;
        }
        return native.get.call(window);
      },
    });
    window.__setHeaderSyntheticScrollY = (value) => { syntheticY = value; };
  }, initialY);
}

async function advanceHeaderFrame(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

async function awaitInitialHeaderPageshow(page) {
  // Wait for the real pageshow and its queued frame before asserting absence of sync.
  await expect.poll(() => page.evaluate(() => window.__headerScrollProbe.pageshows)).toBeGreaterThan(0);
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function setHeaderScrollAndDispatch(page, y) {
  await page.evaluate((value) => {
    window.__setHeaderSyntheticScrollY(value);
    window.dispatchEvent(new Event('scroll'));
  }, y);
  await advanceHeaderFrame(page);
}

test('header restored scroll baseline is not counted as mobile movement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installHeaderScrollProbe(page, 0);

  for (const route of ['/', '/prigorody/gatchina/']) {
    await page.goto(route, { waitUntil: 'load' });
    await awaitInitialHeaderPageshow(page);
    const shouldSyncAtFreshTop = route !== '/';

    const initial = await page.evaluate(() => ({
      parserReads: window.__headerScrollProbe.reads.filter((read) => read.phase === 'parser'),
      syncRead: window.__headerScrollProbe.reads.find((read) => read.phase === 'history-sync'),
    }));
    expect(initial.parserReads, 'no synchronous parser-time scrollY read').toEqual([]);
    if (shouldSyncAtFreshTop) {
      expect(initial.syncRead.readyState).not.toBe('loading');
      expect(initial.syncRead.y).toBe(0);
    } else {
      expect(initial.syncRead).toBeUndefined();
    }

    const header = page.locator('#siteHeader');
    await expect(header).not.toHaveClass(/scrolled/);

    // Re-arm the same guard used by reload and BFCache restoration. A tap
    // must not cancel it before WebKit's delayed restored-scroll event.
    const syncCountBeforeRestore = await page.evaluate(() =>
      window.__headerScrollProbe.reads.filter((read) => read.phase === 'history-sync').length
    );
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      window.__setHeaderSyntheticScrollY(0);
    });
    await advanceHeaderFrame(page);
    await expect.poll(() => page.evaluate(() =>
      window.__headerScrollProbe.reads.filter((read) => read.phase === 'history-sync').length
    )).toBeGreaterThan(syncCountBeforeRestore);
    await page.evaluate(() => {
      const touchStart = new Event('touchstart');
      Object.defineProperty(touchStart, 'touches', { value: [{ clientY: 600 }] });
      window.dispatchEvent(touchStart);
      window.dispatchEvent(new Event('touchend'));
    });
    await setHeaderScrollAndDispatch(page, 1200);
    await expect(header).toHaveClass(/scrolled/);
    await expect(header).not.toHaveClass(/header-hidden/);

    await setHeaderScrollAndDispatch(page, 1220);
    await expect(header).not.toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 1250);
    await expect(header).not.toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 1281);
    await expect(header).toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 1277);
    await expect(header).not.toHaveClass(/header-hidden/);

    // BFCache pageshow and same-document history restore must re-seed the baseline.
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      window.__setHeaderSyntheticScrollY(1800);
    });
    await advanceHeaderFrame(page);
    await expect(header).not.toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 1820);
    await expect(header).not.toHaveClass(/header-hidden/);

    await page.evaluate(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      window.__setHeaderSyntheticScrollY(2400);
    });
    await advanceHeaderFrame(page);
    await expect(header).not.toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 2420);
    await expect(header).not.toHaveClass(/header-hidden/);

    // A real vertical touch movement still cancels the guard before scrolling.
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      window.__setHeaderSyntheticScrollY(0);
    });
    await advanceHeaderFrame(page);
    await page.evaluate(() => {
      const touchStart = new Event('touchstart');
      Object.defineProperty(touchStart, 'touches', { value: [{ clientY: 600 }] });
      window.dispatchEvent(touchStart);
      const touchMove = new Event('touchmove');
      Object.defineProperty(touchMove, 'touches', { value: [{ clientY: 580 }] });
      window.dispatchEvent(touchMove);
      window.dispatchEvent(new Event('touchend'));
      window.__setHeaderSyntheticScrollY(81);
      window.dispatchEvent(new Event('scroll'));
    });
    await advanceHeaderFrame(page);
    await expect(header).toHaveClass(/header-hidden/);
  }
});

test('header restored scroll keeps desktop header visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installHeaderScrollProbe(page, 0);
  await page.goto('/', { waitUntil: 'load' });
  await awaitInitialHeaderPageshow(page);
  expect(await page.evaluate(() =>
    window.__headerScrollProbe.reads.filter(read => read.phase === 'history-sync')
  ), 'fresh top navigation does not schedule restoration').toEqual([]);

  // A synthetic scroll value alone does not make a fresh navigation a restore.
  // Exercise the real restoration event contract explicitly.
  await page.evaluate(() => {
    window.__setHeaderSyntheticScrollY(1200);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect.poll(() => page.evaluate(() =>
    window.__headerScrollProbe.reads.some((read) => read.phase === 'history-sync')
  )).toBe(true);
  const parserReads = await page.evaluate(() =>
    window.__headerScrollProbe.reads.filter((read) => read.phase === 'parser')
  );
  expect(parserReads, 'no synchronous parser-time scrollY read').toEqual([]);

  const header = page.locator('#siteHeader');
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);
  await setHeaderScrollAndDispatch(page, 1320);
  await expect(header).not.toHaveClass(/header-hidden/);
});

// Mobile WebKit rejects the mouse-wheel automation API. A real DOM scroll
// still changes the native scroll position and emits a browser scroll event;
// it does not dispatch a synthetic history or scroll event.
async function scrollAfterRestore(page, browserName) {
  const before = await page.evaluate(() => window.scrollY);
  if (browserName === 'webkit') {
    await page.evaluate(() => window.scrollBy({ top: 20, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(before);
    await expect.poll(() => page.evaluate(() => window.scrollY))
      .toBeLessThanOrEqual(before + 21);
  } else {
    await page.mouse.wheel(0, 20);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  }
  // Allow the native scroll event and the header's queued frame to settle.
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('homepage header restores visibility after browser Back and reload', { tag: '@pages-artifact-mobile' }, async ({ page, browserName }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('mobile'), 'native history restoration is exercised in the mobile browser project');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  await page.evaluate(() => {
    history.scrollRestoration = 'auto';
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 1400);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  const header = page.locator('#siteHeader');
  await expect(header).toHaveClass(/header-hidden/);

  await page.goto('/prigorody/gatchina/', { waitUntil: 'load' });
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL('http://127.0.0.1:4173/');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);
  await scrollAfterRestore(page, browserName);
  await expect(header).not.toHaveClass(/header-hidden/);

  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('navigation')[0]?.type)).toBe('reload');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);
  await scrollAfterRestore(page, browserName);
  await expect(header).not.toHaveClass(/header-hidden/);
});

test('homepage header restores visibility after browser Back and reload at desktop width', { tag: '@pages-artifact-desktop' }, async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('desktop'), 'native history restoration is exercised in the desktop browser project');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  await page.evaluate(() => {
    history.scrollRestoration = 'auto';
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 1400);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  const header = page.locator('#siteHeader');
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);

  await page.goto('/prigorody/gatchina/', { waitUntil: 'load' });
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL('http://127.0.0.1:4173/');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);
  const beforeBackScroll = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 20);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeBackScroll);
  await expect(header).not.toHaveClass(/header-hidden/);

  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  await expect(header).toHaveClass(/scrolled/);
  await expect(header).not.toHaveClass(/header-hidden/);
  const beforeReloadScroll = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 20);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeReloadScroll);
  await expect(header).not.toHaveClass(/header-hidden/);
});

test('header restored scroll ignores later layout shifts until the first gesture', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installHeaderScrollProbe(page, 0);
  for (const route of ['/', '/prigorody/gatchina/']) {
    await page.goto(route, { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' });
    await awaitInitialHeaderPageshow(page);
    const header = page.locator('#siteHeader');
    // Chromium can restore first, then anchor again as the page finishes layout.
    await setHeaderScrollAndDispatch(page, 1400);
    await setHeaderScrollAndDispatch(page, 1493);
    await advanceHeaderFrame(page);
    expect(await header.evaluate(el => el.classList.contains('header-hidden')), route).toBe(false);
    await expect(header).toHaveClass(/scrolled/);
    await page.evaluate(() => window.dispatchEvent(new WheelEvent('wheel', { deltaY: 20 })));
    await setHeaderScrollAndDispatch(page, 1513);
    await expect(header).not.toHaveClass(/header-hidden/);
    await setHeaderScrollAndDispatch(page, 1574);
    await expect(header).toHaveClass(/header-hidden/);
  }
});
