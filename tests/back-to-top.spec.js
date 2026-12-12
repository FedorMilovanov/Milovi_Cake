// Регрессия «наверх» (r32): уход от интерактива FAQ, одно сглаживание кольца,
// восстановление прогресса без ручного скролла, матовое наведение в тёмной теме.
const { test, expect } = require('@playwright/test');

/* Прокрутка без плавной анимации: иначе замер кольца ловит середину
   инерционного скролла и расхождение с ожидаемым прогрессом — это шум,
   а не дефект. */
async function jumpTo(page, y) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/* [r38] Высота документа на главной растёт после первого скролла: каталог и
   соседние секции гидрируются по видимости, плюс scroll anchoring сдвигает
   позицию на ту же величину. Из-за этого замер «до/после перезагрузки» ловил
   разное состояние загрузки и сравнивал проценты от разных высот. Ждём, пока
   высота перестанет меняться, — это делает замер детерминированным, но не
   ослабляет проверку прогресса. */
async function settleLayout(page) {
  await page.evaluate(() => new Promise((resolve) => {
    let last = -1;
    let stable = 0;
    let frames = 0;
    const tick = () => {
      const height = document.documentElement.scrollHeight;
      if (height === last) stable += 1;
      else { last = height; stable = 0; }
      frames += 1;
      if (stable >= 4 || frames > 60) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}

async function openHome(page, width, height, theme) {
  await page.setViewportSize({ width, height });
  if (theme) {
    await page.addInitScript((t) => {
      try { localStorage.setItem('mc_theme', t); } catch (e) {}
    }, theme);
  }
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#backToTop')).toHaveCount(1);
  await page.waitForTimeout(400);
}

test('back-to-top steps aside from FAQ rows and never takes the plus tap', async ({ page }) => {
  await openHome(page, 390, 780);

  // Совмещаем «+» второго вопроса с кнопкой — раньше рамка кнопки и знак
  // расходились на 4 px, теперь кнопка обязана уйти минимум на 12 px.
  const placed = await page.evaluate(() => {
    const btt = document.getElementById('backToTop').getBoundingClientRect();
    const icon = document.querySelectorAll('.cb-faq-ico')[1];
    const r = icon.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + (r.top - (btt.top + btt.height / 2)), behavior: 'instant' });
    return true;
  });
  expect(placed).toBe(true);
  await expect(page.locator('#backToTop')).toHaveClass(/btt-obstructed/);

  const state = await page.evaluate(() => {
    const btt = document.getElementById('backToTop');
    const css = getComputedStyle(btt);
    const icons = [...document.querySelectorAll('.cb-faq-ico')];
    const hits = icons.map((el) => {
      const r = el.getBoundingClientRect();
      if (!r.height || r.bottom < 0 || r.top > innerHeight) return 'offscreen';
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit ? (hit.closest('#backToTop') ? 'BTT' : 'FAQ') : 'none';
    });
    return { opacity: css.opacity, pointerEvents: css.pointerEvents, hits };
  });
  expect(state.opacity).toBe('0');
  expect(state.pointerEvents).toBe('none');
  expect(state.hits).not.toContain('BTT');

  // Leave the FAQ/contact-control area entirely; the button must resume
  // once no interactive target is within the 24 px hysteresis return distance.
  await page.locator('#about').scrollIntoViewIfNeeded();
  await expect(page.locator('#backToTop')).not.toHaveClass(/btt-obstructed/);
  await expect(page.locator('#backToTop')).toHaveClass(/visible/);
});

test('back-to-top restores progress and visibility without any scroll', async ({ page }) => {
  await openHome(page, 390, 780);
  await jumpTo(page, await page.evaluate(() => Math.round(document.documentElement.scrollHeight * 0.5)));
  await expect(page.locator('#backToTop')).toHaveClass(/visible/);
  await page.waitForTimeout(300);
  await settleLayout(page);

  const read = () => page.evaluate(() => {
    const fill = document.querySelector('.btt-ring-fill');
    const total = document.documentElement.scrollHeight - window.innerHeight;
    return {
      total, y: window.scrollY,
      offset: Number(fill.style.strokeDashoffset),
      expected: Number(((1 - window.scrollY / total) * 100).toFixed(2)),
      visible: document.getElementById('backToTop').classList.contains('visible'),
      bar: document.getElementById('scroll-progress').style.width,
    };
  });

  const before = await read();
  expect(before.visible).toBe(true);
  expect(before.y).toBeGreaterThan(600);
  expect(Math.abs(before.offset - before.expected)).toBeLessThan(0.6);
  expect(Math.abs(parseFloat(before.bar) - (100 - before.expected))).toBeLessThan(0.6);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  await settleLayout(page);
  const after = await read();

  // После перезагрузки браузер восстанавливает позицию: до первого скролла
  // кольцо и кнопка должны сразу отражать её, а не вчерашнее значение.
  expect(after.visible).toBe(true);
  expect(Math.abs(after.offset - after.expected)).toBeLessThan(0.6);
  expect(after.y).toBeGreaterThan(600);
  expect(after.bar).toMatch(/%$/);
  expect(Math.abs(parseFloat(after.bar) - (100 - after.expected))).toBeLessThan(0.6);
  // A reload can rehydrate lazy content and move the native scroll anchor.
  // Only identical geometry entails an identical progress percentage.
  if (after.total === before.total && after.y === before.y) {
    expect(after.offset).toBeCloseTo(before.offset, 0);
  }

  // Force a real change in document height below the viewport while keeping
  // the restored scroll position fixed. The previous percentage is now
  // provably wrong. No manual scroll is allowed to rescue stale UI.
  const grown = await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    spacer.style.cssText = 'height:1800px;overflow-anchor:none';
    document.body.append(spacer);
    return { y: window.scrollY, total: document.documentElement.scrollHeight - innerHeight };
  });
  expect(grown.total - after.total).toBeGreaterThanOrEqual(1700);
  expect(grown.y).toBe(after.y);
  await expect.poll(async () => {
    const s = await read();
    return Math.max(Math.abs(s.offset - s.expected), Math.abs(parseFloat(s.bar) - (100 - s.expected)));
  }).toBeLessThan(0.6);
  const expanded = await read();
  expect(expanded.y).toBe(after.y);
  expect(expanded.visible).toBe(true);
  expect(Math.abs(expanded.offset - after.offset)).toBeGreaterThan(1);

  // The lifecycle path must restore visibility even without a scroll event.
  await page.evaluate(() => {
    document.getElementById('backToTop').classList.remove('visible');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(page.locator('#backToTop')).toHaveClass(/visible/);
  const resumed = await read();
  expect(resumed.y).toBe(expanded.y);
  expect(Math.abs(resumed.offset - resumed.expected)).toBeLessThan(0.6);
  expect(Math.abs(parseFloat(resumed.bar) - (100 - resumed.expected))).toBeLessThan(0.6);
});

test('scroll progress avoids document-height reads at the top and refreshes on demand', async ({ page }) => {
  await openHome(page, 390, 780);
  await jumpTo(page, 0);
  await settleLayout(page);

  await page.evaluate(() => {
    const native = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
    if (!native?.get) throw new Error('Missing native scrollHeight getter');
    window.__scrollTotalReads = 0;
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get() {
        if (new Error().stack?.includes('_syncScrollTotal')) window.__scrollTotalReads++;
        return native.get.call(this);
      },
    });
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    spacer.style.cssText = 'height:1800px;overflow-anchor:none';
    document.body.append(spacer);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await settleLayout(page);
  const top = await page.evaluate(() => ({
    y: window.scrollY,
    reads: window.__scrollTotalReads,
    width: document.getElementById('scroll-progress').style.width,
    offset: Number(document.querySelector('.btt-ring-fill').style.strokeDashoffset),
  }));
  expect(top).toEqual({ y: 0, reads: 0, width: '0%', offset: 100 });

  await jumpTo(page, 1800);
  await settleLayout(page);
  await expect.poll(() => page.evaluate(() => {
    const total = document.documentElement.scrollHeight - window.innerHeight;
    const percent = window.scrollY / total * 100;
    return Math.max(
      Math.abs(parseFloat(document.getElementById('scroll-progress').style.width) - percent),
      Math.abs(Number(document.querySelector('.btt-ring-fill').style.strokeDashoffset) - (100 - percent))
    );
  })).toBeLessThan(0.6);
  expect(await page.evaluate(() => window.__scrollTotalReads)).toBeGreaterThan(0);
});

test('scroll progress skips geometry-only frames at the top without losing restored progress', async ({ page }) => {
  await openHome(page, 390, 780);
  await page.waitForLoadState('load');
  await jumpTo(page, 0);
  await settleLayout(page);

  const observed = await page.evaluate(async () => {
    let owner = window;
    let native;
    while (owner && !(native = Object.getOwnPropertyDescriptor(owner, 'scrollY'))) {
      owner = Object.getPrototypeOf(owner);
    }
    if (!native?.get) throw new Error('Missing native scrollY getter');
    window.__scrollPositionReads = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get() {
        if (new Error().stack?.includes('_syncScrollUi')) window.__scrollPositionReads++;
        return native.get.call(window);
      },
    });
    let initialHeight;
    let deliveries = 0;
    await new Promise(resolve => {
      const observer = new ResizeObserver(entries => {
        deliveries++;
        const height = entries[0].contentRect.height;
        if (initialHeight === undefined) {
          initialHeight = height;
          window.__scrollPositionReads = 0;
          const spacer = document.createElement('div');
          spacer.setAttribute('aria-hidden', 'true');
          spacer.style.cssText = 'height:1800px;overflow-anchor:none';
          document.body.append(spacer);
        } else if (height >= initialHeight + 1700) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(document.documentElement);
    });
    return deliveries;
  });
  expect(observed).toBeGreaterThanOrEqual(2);
  await settleLayout(page);
  await expect.poll(() => page.evaluate(() => ({
    y: window.scrollY,
    reads: window.__scrollPositionReads,
    width: document.getElementById('scroll-progress').style.width,
    visible: document.getElementById('backToTop').classList.contains('visible'),
  }))).toEqual({ y: 0, reads: 0, width: '0%', visible: false });

  await jumpTo(page, 1800);
  await settleLayout(page);
  await expect.poll(() => page.evaluate(() => {
    const total = document.documentElement.scrollHeight - window.innerHeight;
    const percent = window.scrollY / total * 100;
    return Math.max(
      Math.abs(parseFloat(document.getElementById('scroll-progress').style.width) - percent),
      Math.abs(Number(document.querySelector('.btt-ring-fill').style.strokeDashoffset) - (100 - percent))
    );
  })).toBeLessThan(0.6);
  expect(await page.evaluate(() => window.__scrollPositionReads)).toBeGreaterThan(0);
});

test('back-to-top ring has a single smoothing source (no CSS catch-up)', async ({ page }) => {
  await openHome(page, 390, 780);
  await jumpTo(page, 1800);

  const ring = await page.evaluate(() => {
    const fill = document.querySelector('.btt-ring-fill');
    const css = getComputedStyle(fill);
    return { transitionProperty: css.transitionProperty, transitionDuration: css.transitionDuration };
  });
  // Сглаживание пишет rAF в main.js; CSS-transition на dashoffset давала
  // второе, запаздывающее сглаживание и кольцо отставало от страницы.
  // Длительность 0s = анимации нет («all 0s» — начальное значение, не правило).
  expect(ring.transitionProperty).not.toMatch(/stroke-dashoffset/);
  expect(ring.transitionDuration).toBe('0s');

  const immediate = await page.evaluate(async () => {
    window.scrollTo({ top: window.scrollY + 900, behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const fill = document.querySelector('.btt-ring-fill');
    const total = document.documentElement.scrollHeight - window.innerHeight;
    return { offset: Number(fill.style.strokeDashoffset), expected: Number(((1 - window.scrollY / total) * 100).toFixed(2)) };
  });
  expect(Math.abs(immediate.offset - immediate.expected)).toBeLessThan(0.6);
});

test('dark theme keeps the back-to-top hover matte', async ({ page }) => {
  await openHome(page, 1440, 900, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await jumpTo(page, 1800);
  await expect(page.locator('#backToTop')).toHaveClass(/visible/);

  const rest = await page.locator('#backToTop').evaluate((el) => {
    const css = getComputedStyle(el);
    return { background: css.backgroundColor, image: css.backgroundImage };
  });
  expect(rest.background).toBe('rgb(59, 40, 29)');
  expect(rest.image).toBe('none');

  // [r32] Золотой градиент до-r30 убран: наведение — тот же бронзовый квадрат
  // на полтона светлее, без градиента и ореола.
  const canHover = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches);
  if (canHover) {
    await page.locator('#backToTop').hover();
    await page.waitForTimeout(350);
    const hovered = await page.locator('#backToTop').evaluate((el) => {
      const css = getComputedStyle(el);
      return { background: css.backgroundColor, image: css.backgroundImage, color: css.color };
    });
    expect(hovered.image).toBe('none');
    expect(hovered.background).toBe('rgb(71, 48, 31)');
    expect(hovered.color).toBe('rgb(247, 226, 187)');
  } else {
    /* Тач: hover-состояние не должно залипать после тапа — кнопка остаётся
       матовой и после нажатия (иначе она «загоралась» бы золотом на ночной
       странице до следующего касания). */
    const box = await page.locator('#backToTop').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
    await page.waitForTimeout(500);
    const tapped = await page.locator('#backToTop').evaluate((el) => {
      const css = getComputedStyle(el);
      return { background: css.backgroundColor, image: css.backgroundImage };
    });
    expect(tapped.image).toBe('none');
    expect(tapped.background).toBe('rgb(59, 40, 29)');
  }
});

/* r34: «Наверх» уступает видеоленте «Наши работы · в движении».
   Плитки ленты — ссылки на видео с кнопкой Play; пока кнопка стоит на ленте,
   она не должна ни закрывать плитку, ни перехватывать тап. Геометрия берётся
   по статическому контейнеру #mcVideoStrip, поэтому движущийся трек на
   результат не влияет. */
async function frame(page, times = 2) {
  await page.evaluate((n) => new Promise((resolve) => {
    let i = 0;
    const step = () => (++i >= n ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), times);
}

/* Доводим скролл до нужного положения ленты итеративно: страница догружается
   (картинки, секции), и одиночный scrollTo промахивается на десятки пикселей. */
async function settle(page, gap) {
  for (let i = 0; i < 8; i++) {
    const delta = await page.evaluate((g) => {
      const strip = document.getElementById('mcVideoStrip').getBoundingClientRect();
      const btt = document.getElementById('backToTop').getBoundingClientRect();
      if (g === 'center') return (strip.top + strip.height / 2) - (btt.top + btt.height / 2);
      return (strip.bottom + g) - btt.top;
    }, gap);
    if (i > 0 && Math.abs(delta) < 5) break;
    await page.evaluate((d) => window.scrollTo({ top: Math.max(0, window.scrollY + d), behavior: 'instant' }), Math.round(delta));
    await frame(page, 2);
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(450); // даём переходам доиграть
}

async function tapPoint(page, x, y) {
  const touch = await page.evaluate(() => ('ontouchstart' in window) || navigator.maxTouchPoints > 0);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test('back-to-top steps aside from the video strip and lets tiles be tapped', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await openHome(page, width, 800);
    await settle(page, 'center');

    const state = await page.evaluate(() => {
      const btt = document.getElementById('backToTop');
      const strip = document.getElementById('mcVideoStrip');
      const b = btt.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      const overlap = !(b.right < s.left || b.left > s.right || b.bottom < s.top || b.top > s.bottom);
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return {
        overlap,
        obstructed: btt.classList.contains('btt-obstructed'),
        pointerEvents: getComputedStyle(btt).pointerEvents,
        hitIsBtt: !!(hit && hit.closest && hit.closest('#backToTop')),
        point: { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) },
      };
    });

    expect(state.overlap, `кнопка стоит на ленте при ${width}px`).toBe(true);
    expect(state.obstructed, `кнопка обязана уйти с ленты при ${width}px`).toBe(true);
    expect(state.pointerEvents).toBe('none');
    expect(state.hitIsBtt).toBe(false);
    await expect(page.locator('#backToTop')).toHaveCSS('opacity', '0');
  }
});

test('a tap on the video strip under the hidden back-to-top opens the video', async ({ page }) => {
  for (const width of [390, 768]) {
    await openHome(page, width, 800);
    await settle(page, 'center');

    const point = await page.evaluate(() => {
      const btt = document.getElementById('backToTop').getBoundingClientRect();
      let best = null;
      // Pick the deepest point in the overlap, not the first edge pixel:
      // the marquee keeps moving between hit-testing and a trusted touch.
      for (const tile of document.querySelectorAll('#mcVideoStrip .vtile')) {
        const rect = tile.getBoundingClientRect();
        const left = Math.max(0, btt.left, rect.left);
        const right = Math.min(innerWidth, btt.right, rect.right);
        const top = Math.max(0, btt.top, rect.top);
        const bottom = Math.min(innerHeight, btt.bottom, rect.bottom);
        if (right - left < 12 || bottom - top < 12) continue;
        const x = Math.round((left + right) / 2);
        const y = Math.round((top + bottom) / 2);
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit.closest('.vtile') !== tile) continue;
        const margin = Math.min(x - left, right - x, y - top, bottom - y);
        if (!best || margin > best.margin) {
          best = { found: true, x, y, margin, hitIsBtt: !!hit.closest('#backToTop') };
        }
      }
      return best || { found: false };
    });
    expect(point.found, 'no stable overlap between hidden back-to-top and video tile at ' + width + 'px').toBe(true);
    expect(point.margin).toBeGreaterThanOrEqual(6);
    expect(point.hitIsBtt).toBe(false);

    // Trusted tap on a real video-tile pixel within the hidden BTT's bounds:
    // transparent controls must never consume the video gesture.
    await tapPoint(page, point.x, point.y);
    await expect(page.locator('body')).toHaveClass(/vview-open/, { timeout: 5_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(/vview-open/, { timeout: 5_000 });
    await expect(page.locator('#backToTop')).toHaveCSS('opacity', '0');
  }
});

test('back-to-top keeps a 12/24 px hysteresis on the video strip and never flickers', async ({ page }) => {
  await openHome(page, 390, 800);

  // 8 px от ленты — внутри зоны срабатывания (12): кнопка обязана уйти.
  await settle(page, 8);
  await expect(page.locator('#backToTop')).toHaveClass(/btt-obstructed/);
  const gapNow = await page.evaluate(() => {
    const s = document.getElementById('mcVideoStrip').getBoundingClientRect();
    const b = document.getElementById('backToTop').getBoundingClientRect();
    return Math.round(b.top - s.bottom);
  });
  expect(gapNow).toBeLessThan(12);

  // 16 px — между порогами: состояние удерживается, кнопка не возвращается.
  await settle(page, 16);
  const held = await page.evaluate(() => {
    const s = document.getElementById('mcVideoStrip').getBoundingClientRect();
    const b = document.getElementById('backToTop').getBoundingClientRect();
    return { gap: Math.round(b.top - s.bottom), obstructed: document.getElementById('backToTop').classList.contains('btt-obstructed') };
  });
  expect(held.gap).toBeGreaterThanOrEqual(12);
  expect(held.gap).toBeLessThan(24);
  expect(held.obstructed).toBe(true);

  // 30 px — за порогом возврата: кнопка появляется снова.
  await settle(page, 30);
  await expect(page.locator('#backToTop')).not.toHaveClass(/btt-obstructed/);

  // Быстрые проходы вверх/вниз через ленту: состояние каждый раз совпадает
  // с геометрией, «залипания» и мерцания нет.
  for (let i = 0; i < 3; i++) {
    await settle(page, 30);
    expect(await page.locator('#backToTop').evaluate((el) => el.classList.contains('btt-obstructed'))).toBe(false);
    await settle(page, 'center');
    expect(await page.locator('#backToTop').evaluate((el) => el.classList.contains('btt-obstructed'))).toBe(true);
  }

  // Возврат после последнего ухода с ленты.
  await settle(page, 30);
  await expect(page.locator('#backToTop')).not.toHaveClass(/btt-obstructed/);
  await expect(page.locator('#backToTop')).toHaveClass(/visible/);
  await expect(page.locator('#backToTop')).toHaveCSS('opacity', '1');
});


test('back-to-top avoids the Google Maps contact link on mobile', { tag: '@pages-artifact' }, async ({ page }) => {
  for (const width of [320, 390]) {
    await openHome(page, width, 780);
    const google = page.locator('#contacts .social-link.google');
    await google.scrollIntoViewIfNeeded();
    await settleLayout(page);

    // Put the Google Maps row under the fixed button, reproducing the real
    // mobile collision rather than relying on one incidental scroll position.
    await page.evaluate(() => {
      const button = document.getElementById('backToTop').getBoundingClientRect();
      const link = document.querySelector('#contacts .social-link.google').getBoundingClientRect();
      window.scrollTo({
        top: window.scrollY + (link.top + link.height / 2 - (button.top + button.height / 2)),
        behavior: 'instant',
      });
    });
    await page.waitForTimeout(120);
    await expect(page.locator('#backToTop')).toHaveClass(/btt-obstructed/);

    const state = await page.evaluate(() => {
      const button = document.getElementById('backToTop');
      const link = document.querySelector('#contacts .social-link.google');
      const b = button.getBoundingClientRect();
      const r = link.getBoundingClientRect();
      const left = Math.max(b.left, r.left);
      const right = Math.min(b.right, r.right);
      const top = Math.max(b.top, r.top);
      const bottom = Math.min(b.bottom, r.bottom);
      const overlaps = left < right && top < bottom;
      const hit = overlaps ? document.elementFromPoint((left + right) / 2, (top + bottom) / 2) : null;
      const css = getComputedStyle(button);
      return {
        overlaps,
        gap: Math.max(r.left - b.right, b.left - r.right, r.top - b.bottom, b.top - r.bottom),
        opacity: css.opacity,
        pointerEvents: css.pointerEvents,
        hitIsButton: !!(hit && hit.closest('#backToTop')),
        hitIsGoogle: !!(hit && hit.closest('#contacts .social-link.google')),
      };
    });

    expect(state.overlaps).toBe(true);
    expect(state.gap).toBeLessThan(12);
    expect(state.opacity).toBe('0');
    expect(state.pointerEvents).toBe('none');
    expect(state.hitIsButton).toBe(false);
    expect(state.hitIsGoogle).toBe(true);

    // Leaving the contact controls restores the button; hiding is not sticky.
    await page.locator('#about').scrollIntoViewIfNeeded();
    await expect(page.locator('#backToTop')).not.toHaveClass(/btt-obstructed/);
    await expect(page.locator('#backToTop')).toHaveClass(/visible/);
  }
});
