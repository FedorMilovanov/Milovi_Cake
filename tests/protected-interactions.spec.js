const { test, expect } = require('@playwright/test');

/* [r39] Нижний бар появляется после начала прокрутки: на первом экране его нет,
   поэтому перед кликом по нему страницу надо прокрутить — как живой пользователь. */
async function revealMobileAppBar(page) {
  if (await page.evaluate(() => window.innerWidth > 768)) return;
  if (!(await page.evaluate(() => document.body.classList.contains('mc-nav-veiled')))) return;
  await page.evaluate(() => window.scrollTo(0, Math.max(520, Math.round(window.innerHeight * 0.8))));
  await page.waitForFunction(() => !document.body.classList.contains('mc-nav-veiled'), null, { timeout: 15000 });
}


test.describe('protected homepage interactions', () => {
  test('catalog photo dots support Enter, Space, and bento variant replacement', async ({ page }) => {
    for (const route of ['/', '/prigorody/gatchina/']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.locator('body').dispatchEvent('click');

      const dots = page.locator('#slider-1 .slide-dots .dot');
      await expect(dots).toHaveCount(6);
      await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
      await expect(dots.nth(1)).toHaveAttribute('type', 'button');
      await expect(dots.nth(1)).toHaveAttribute('aria-label', 'Фото 2 из 6');

      await dots.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(dots.nth(1)).toHaveClass(/active/);
      await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');

      await dots.nth(2).focus();
      await page.keyboard.press('Space');
      await expect(dots.nth(2)).toHaveClass(/active/);
      await expect(dots.nth(1)).not.toHaveAttribute('aria-current');

      await page.locator('#tab-maxi-2').evaluate((el) => el.click());
      await expect(page.locator('#slider-2 .slide-dots button.dot')).toHaveCount(1);
      await page.locator('#tab-regular-2').evaluate((el) => el.click());
      const bentoDots = page.locator('#slider-2 .slide-dots button.dot');
      await expect(bentoDots).toHaveCount(3);
      await bentoDots.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(bentoDots.nth(1)).toHaveClass(/active/);
      await expect(bentoDots.nth(1)).toHaveAttribute('aria-current', 'true');
    }
  });

  test('home desktop SVG messengers: brand glyph, no round chrome, reversible hover', async ({ page }, testInfo) => {
    if ((testInfo.project.name || '').includes('mobile')) test.skip(true, 'desktop-only treatment');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const consentDeny = page.locator('.mc-consent-button--deny');
    await consentDeny.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    if (await consentDeny.isVisible()) await consentDeny.click();
    await page.evaluate(() => document.fonts.ready);
    for (const [brand, name] of [['wa','WhatsApp'],['tg','Telegram'],['max','MAX']]) {
      const btn = page.locator('.hero .btn-hero-' + brand).first();
      await expect(btn).toBeVisible();
      await expect(btn).toHaveAttribute('data-mc-motion-init','1');
      await expect(btn.locator('svg path').first()).toHaveCount(1);
      await expect(btn.locator('.hero-ring-text')).toHaveCount(1);
      await expect(btn.locator('.hero-flat-text')).toHaveCount(1);
      const atRest = await btn.evaluate(el => ({bg:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopWidth}));
      await expect.poll(() => btn.evaluate(el => Number(getComputedStyle(el).backgroundColor.split(',').at(-1).replace(')', ''))), {message: name + ' settles to transparent chrome'}).toBeLessThan(.02);
      expect(atRest.border, name + ' has no circular border').toBe('0px');
      await btn.hover();
      await expect.poll(async () => btn.locator('.hero-flat-text').evaluate(el => Number(el.getAttribute('opacity')))).toBeGreaterThan(.9);
      await page.mouse.move(20,20);
      await expect.poll(async () => btn.locator('.hero-flat-text').evaluate(el => Number(el.getAttribute('opacity')))).toBeLessThan(.09);
      const delta = await btn.getAttribute('data-mc-arc-center-delta');
      if (delta != null) expect(Math.abs(Number(delta))).toBeLessThan(.7);
    }
  });

  test('home messenger hrefs, accessible labels and brand glyphs stay intact', async ({page}) => {
    await page.goto('/', {waitUntil:'domcontentloaded'});
    const endpoints = [
      {cls:'wa', target:/^https:\/\/wa\.me\/79119038886\?/, name:/WhatsApp/i},
      // Кнопка «написать» ведёт в личный чат (t.me/+79119038886 удалён),
      // канал остаётся только в соцблоках и sameAs.
      {cls:'tg', target:/^https:\/\/t\.me\/milovi_cake$/, name:/Telegram/i},
      {cls:'max', target:'https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs', name:/MAX/i},
    ];
    for (const endpoint of endpoints) {
      const link=page.locator('.hero .btn-hero-'+endpoint.cls).first();
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href',endpoint.target);
      await expect(link).toHaveAttribute('aria-label',endpoint.name);
      await expect(link).toHaveAttribute('target','_blank');
      await expect(link).toHaveAttribute('rel',/noopener/);
      await expect(link.locator('svg path').first()).toHaveCount(1);
    }
    // This asserts configured destinations only. It does not verify MAX account ownership.
  });

  test('premium review carousel arrows, typewriter area and review modal work', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#reviews').scrollIntoViewIfNeeded();

    await expect.poll(async () => page.locator('#track .review-slide').count()).toBeGreaterThan(1);
    const activeIndex = async () => page.locator('#track .review-slide').evaluateAll((slides) => slides.findIndex((s) => s.classList.contains('active')));

    const first = await activeIndex();
    await page.locator('#btnNext').click();
    await page.waitForTimeout(750);
    const second = await activeIndex();
    expect(second).not.toBe(first);

    await page.locator('#btnPrev').click();
    await page.waitForTimeout(750);
    const third = await activeIndex();
    expect(third).toBe(first);

    await page.locator('.map-badge-yandex').click();
    const modal = page.locator('#reviewsModal');
    await expect(modal).toHaveClass(/open/);
    await expect(page.locator('#reviewsYandex')).toBeVisible();
    await page.locator('#tabGoogle').click();
    await expect(page.locator('#reviewsGoogle')).toBeVisible();
    await page.locator('.reviews-modal-close').click();
    await expect(modal).not.toHaveClass(/open/);
  });

  test('keeps homepage catalog out of the initial LCP quiet window and releases on first intent', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);

    expect(await page.locator('.catalog-nav-item').count()).toBe(0);
    expect(await page.locator('#catalogGrid .product-card').count()).toBe(0);

    await page.locator('body').dispatchEvent('click');
    await expect(page.locator('.catalog-nav-item')).toHaveCount(6);
    await expect(page.locator('#catalogGrid .product-card')).toHaveCount(6);
  });

  test('homepage component semantics match their visible controls', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const videoStrip = page.locator('#mcVideoStrip');
    await expect(videoStrip).toHaveCount(1);
    await expect(videoStrip).not.toHaveAttribute('role', 'list');

    const videoTiles = page.locator('#mcVideoTrack a.vtile');
    await expect(videoTiles).toHaveCount(32);
    await expect(page.locator('#mcVideoTrack a.vtile[role="listitem"]')).toHaveCount(0);
    expect(await videoTiles.locator('img').evaluateAll((images) => images.map((img) => img.getAttribute('alt'))))
      .toEqual(Array(32).fill(''));

    const catalogItems = page.locator('.catalog-nav-item');
    await page.locator('body').dispatchEvent('click');
    await expect(catalogItems).toHaveCount(6);
    await expect(page.locator('#catalogGrid .product-card')).toHaveCount(6);
    expect(await catalogItems.evaluateAll((items) => items.every((item) =>
      !item.hasAttribute('aria-label') && (item.textContent || '').trim().length > 0
    ))).toBe(true);

    const faqItems = page.locator('.cb-faq-item');
    const faqControls = page.locator('.cb-faq-item > .cb-faq-q');
    await expect(faqItems).toHaveCount(9);
    await expect(faqControls).toHaveCount(9);

    expect(await faqItems.evaluateAll((items) => items.every((item) =>
      !item.hasAttribute('role') &&
      !item.hasAttribute('tabindex') &&
      !item.hasAttribute('aria-label') &&
      !item.hasAttribute('aria-expanded')
    ))).toBe(true);

    const faqSemantics = await faqControls.evaluateAll((controls) => controls.map((control) => ({
      role: control.getAttribute('role'),
      tabindex: control.getAttribute('tabindex'),
      expanded: control.getAttribute('aria-expanded'),
      label: control.getAttribute('aria-label'),
      text: (control.textContent || '').replace(/\s+/g, ' ').trim(),
    })));
    for (const control of faqSemantics) {
      expect(control.role).toBe('button');
      expect(control.tabindex).toBe('0');
      expect(control.expanded).toBe('false');
      expect(control.label).toBeNull();
      expect(control.text.length).toBeGreaterThan(0);
    }

    await faqControls.nth(0).focus();
    await page.keyboard.press('Enter');
    await expect(faqItems.nth(0)).toHaveClass(/cb-open/);
    await expect(faqControls.nth(0)).toHaveAttribute('aria-expanded', 'true');

    await faqControls.nth(1).focus();
    await page.keyboard.press('Space');
    await expect(faqItems.nth(0)).not.toHaveClass(/cb-open/);
    await expect(faqControls.nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(faqItems.nth(1)).toHaveClass(/cb-open/);
    await expect(faqControls.nth(1)).toHaveAttribute('aria-expanded', 'true');
  });
});

test.describe('premium baseline consolidation contracts', () => {
  test('privacy prompts once on first visit, fails closed, and remains user-configurable', { tag: '@pages-artifact' }, async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.removeItem('milovi_analytics_consent_v1'));
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect.poll(async () => page.evaluate(() => window.MiloviConsent && window.MiloviConsent.getChoice())).toBe('denied');
    const overlay = page.locator('.mc-consent-overlay');
    await expect(overlay).toHaveClass(/is-open/);
    await expect(page.locator('#mc-consent-dialog')).toBeVisible();
    expect(await page.locator('script[data-milovi-ga]').count()).toBe(0);

    await page.keyboard.press('Escape');
    await expect(overlay).not.toHaveClass(/is-open/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.mc-consent-overlay')).not.toHaveClass(/is-open/);
  });

  test('review modal keeps Google entries without unverified dates', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const events = [];
      window.__reviewDiagnostic = events;
      const record = (phase, event) => {
        const target = event.target instanceof Element ? event.target : null;
        events.push({ phase, type: event.type, target: target?.tagName, id: target?.id,
          classes: target ? [...target.classList].slice(0, 3) : [], badge: target?.closest('.map-badge')?.className,
          trusted: event.isTrusted, modal: document.getElementById('reviewsModal')?.className,
          lock: document.body?.dataset.lockCount });
      };
      for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, (event) => record('capture', event), true);
      document.addEventListener('click', (event) => record('bubble', event));
      document.addEventListener('DOMContentLoaded', () => {
        const modal = document.getElementById('reviewsModal');
        if (modal) new MutationObserver(() => events.push({ type: 'modal-class', value: modal.className })).observe(modal, { attributes: true, attributeFilter: ['class'] });
      });
    });
    for (const route of ['/', '/prigorody/pushkin/']) {
      for (const badge of ['google', 'yandex']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        // A natural press can span several frames while the section enters view.
        await page.locator(`.map-badge-${badge}`).click({ delay: 150 });
        try {
          await expect(page.locator('#reviewsModal')).toHaveClass(/open/);
        } catch (error) {
          const state = await page.evaluate((name) => {
            const button = document.querySelector(`.map-badge-${name}`);
            const rect = button?.getBoundingClientRect();
            const hit = rect && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
            return { ready: document.readyState, lock: document.body.dataset.lockCount, bodyPosition: document.body.style.position,
              modal: document.getElementById('reviewsModal')?.className, buttonRect: rect?.toJSON(),
              hit: hit ? `${hit.tagName}#${hit.id}.${[...hit.classList].join('.')}` : null, events: window.__reviewDiagnostic.slice(-20) };
          }, badge).catch((diagnosticError) => ({ diagnosticError: diagnosticError.message }));
          throw new Error(`${error.message}\nReview diagnostics: ${JSON.stringify({ route, badge, ...state, errors })}`, { cause: error });
        }
        await expect(page.locator(`#reviews${badge === 'google' ? 'Google' : 'Yandex'}`)).toBeVisible();
        await expect(page.locator('#reviewsGoogle .modal-review')).toHaveCount(4);
        await expect(page.locator('#reviewsGoogle .modal-review-date, #reviewsGoogle time')).toHaveCount(0);
        await page.locator('#tabYandex').click();
        await expect(page.locator('#reviewsYandex .modal-review-date')).toHaveCount(4);
        await page.locator('.reviews-modal-close').click();
        await expect(page.locator('#reviewsModal')).not.toHaveClass(/open/);
      }
    }
  });

  test('review lists have named keyboard scroll regions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/prigorody/pushkin/', { waitUntil: 'domcontentloaded' });
    await page.locator('.map-badge-google').click({ delay: 150 });
    await expect(page.locator('#reviewsModal')).toHaveClass(/open/);

    for (const [name, label] of [['Google', 'Отзывы на Google Картах'], ['Yandex', 'Отзывы на Яндекс Картах']]) {
      if (name === 'Yandex') await page.locator('#tabYandex').click();
      const list = page.locator(`#reviews${name}`);
      // Нативный <section aria-label> сам отдаёт роль region, поэтому проверяем
      // вычисленную роль, а не избыточный атрибут role.
      await expect(list).toHaveRole('region');
      await expect(list).toHaveAttribute('aria-label', label);
      await expect(list).toHaveAttribute('tabindex', '0');
      let reached = false;
      for (let step = 0; step < 150; step++) {
        await page.keyboard.press('Tab');
        if (await list.evaluate((element) => element === document.activeElement)) { reached = true; break; }
      }
      expect(reached, `${name} list is reached using Tab`).toBe(true);
      const dimensions = await list.evaluate((element) => ({ height: element.clientHeight, content: element.scrollHeight }));
      expect(dimensions.content, `${name} list must actually overflow in this viewport`).toBeGreaterThan(dimensions.height);
      await page.keyboard.press('PageDown');
      await expect.poll(() => list.evaluate((element) => element.scrollTop), { message: `${name} list scrolls with Page Down` }).toBeGreaterThan(0);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#reviewsModal')).not.toHaveClass(/open/);
  });

  test('review and calculator controls keep explicit accessible names', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#tabYandex')).toHaveAttribute('aria-label', 'Отзывы на Яндекс Картах');
    await expect(page.locator('#tabGoogle')).toHaveAttribute('aria-label', 'Отзывы на Google Картах');
    await expect(page.locator('#calcWeight')).toHaveAttribute('aria-label', 'Вес торта в килограммах');
  });

  test('back-to-top keeps script-owned smooth scrolling and footer collision state', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const backToTop = page.locator('#backToTop, .back-to-top').first();
    await expect(backToTop).toHaveCount(1);
    await expect(backToTop).not.toHaveAttribute('onclick', /.+/);

    await page.locator('.site-footer').scrollIntoViewIfNeeded();
    await expect.poll(async () => backToTop.evaluate((el) => el.classList.contains('footer-clearance'))).toBeTruthy();

    // [r30] «Наверх» — матово-бронзовый квадрат, а прогресс — один замкнутый
    // контур по его периметру. Двух <circle> и золотого круга больше нет.
    await expect(backToTop.locator('.btt-ring circle')).toHaveCount(0);
    const fillPath = backToTop.locator('.btt-ring path.btt-ring-fill');
    await expect(fillPath).toHaveCount(1);
    await expect(fillPath).toHaveAttribute('pathLength', '100');
    /* [r31] Контракт — «старт в верхней центр-точке», а не конкретный отступ.
       Раньше здесь был пином `M23 1`: контур шёл в 1 px от края, и замер
       (PIL по кропам DPR 2/3) показал, что слева и снизу золота 0 px —
       обводка срезалась кромкой viewBox. Геометрия исправлена на симметричный
       отступ 2.5 (видимая полоса 1.5–3.0 CSS с обеих сторон), поэтому
       проверяем смысл: x старта = 23, а отступ остаётся в разумном коридоре. */
    const ringD = await fillPath.getAttribute('d');
    const ringStart = /^M([\d.]+) ([\d.]+)/.exec(ringD || '');
    expect(ringStart, 'ring path must start with an absolute M point').not.toBeNull();
    expect(Number(ringStart[1]), 'ring path starts at the top-centre point').toBe(23);
    expect(Number(ringStart[2]), 'ring contour is not clipped by the viewBox edge').toBeGreaterThanOrEqual(1);
    expect(Number(ringStart[2]), 'ring contour stays close to the tile edge').toBeLessThanOrEqual(3);
    expect(ringD).toMatch(/Z$/, 'ring contour is a closed loop');
    const shape = await backToTop.evaluate((el) => {
      const style = getComputedStyle(el);
      return { radius: style.borderRadius, background: style.backgroundColor, width: Math.round(el.getBoundingClientRect().width), border: style.borderTopWidth };
    });
    expect(shape).toEqual({ radius: '13px', background: 'rgb(59, 40, 29)', width: 46, border: '0px' });
  });

  test('mobile app bar and sheet preserve closed/open visibility contract', { tag: '@pages-artifact' }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const nav = page.locator('#mcNav');
    const sheet = page.locator('#mcSheet');
    const more = page.locator('#mcMoreBtn');
    /* [r39] На первом экране бар скрыт — это часть контракта, а не регрессия. */
    await expect(page.locator('body')).toHaveClass(/mc-nav-veiled/);
    expect(await nav.evaluate((el) => el.getBoundingClientRect().top >= window.innerHeight - 1)).toBe(true);
    await revealMobileAppBar(page);
    await expect(nav).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/mc-nav-veiled/);
    await expect(sheet).toHaveCount(1);

    const closed = await sheet.evaluate((el) => {
      const css = getComputedStyle(el);
      return { visibility: css.visibility, opacity: css.opacity, pointerEvents: css.pointerEvents };
    });
    expect(closed.visibility).toBe('hidden');
    expect(Number(closed.opacity)).toBe(0);
    expect(closed.pointerEvents).toBe('none');

    await more.click();
    await expect(sheet).toHaveClass(/mc-open/);
    await expect(sheet).toHaveCSS('visibility', 'visible');
    await expect(sheet).toHaveCSS('pointer-events', 'auto');
    await expect.poll(async () => sheet.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);

    await page.keyboard.press('Escape');
    await expect(sheet).not.toHaveClass(/mc-open/);
    await expect(sheet).toHaveAttribute('aria-hidden', 'true');
    await expect(more).toHaveAttribute('aria-expanded', 'false');

    // Keyboard activation must restore the real invoker, not document.body.
    await more.focus();
    await more.press('Enter');
    await expect(sheet).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#mcSheetClose')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).not.toHaveClass(/mc-open/);
    await expect(sheet).toHaveAttribute('aria-hidden', 'true');
    await expect(more).toBeFocused();

    // Competing menu must close through the sheet owner, not mutate its DOM.
    await more.click();
    await expect(sheet).toHaveClass(/mc-open/);
    await page.evaluate(() => window.openMobileMenu());
    await expect(sheet).not.toHaveClass(/mc-open/);
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => window.closeMobileMenu());
    await more.click();
    await expect(sheet).toHaveClass(/mc-open/);
    await expect(more).toHaveAttribute('aria-expanded', 'true');

    // A receiving dialog owns focus after handoff.
    await page.evaluate(() => window.openCart());
    await expect(sheet).not.toHaveClass(/mc-open/);
    await expect(page.locator('#cartDrawer .cart-close')).toBeFocused();
    await page.evaluate(() => window.closeCart());
    await expect(page.locator('#cartDrawer')).not.toHaveClass(/open/);
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(0);
    // Synthetic persisted pageshow exercises the lifecycle handler, not native BFCache.
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    await page.evaluate(() => window.openLightbox(document.querySelector('img[src]').getAttribute('src')));
    await expect(page.locator('#lightbox')).toHaveClass(/open/);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(1);
    await expect(page.locator('#lightbox')).toHaveClass(/open/);
    await page.evaluate(() => window.closeLightbox());
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    // The chat/review lightbox is a distinct owner of the same scroll lock.
    await page.evaluate(() => window.openChatLightbox(0));
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    await expect.poll(() => page.locator('#lbX').evaluate(el => el.style.pointerEvents)).not.toBe('none');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(1);
    await page.locator('#lbX').evaluate(el => el.click());
    await expect(page.locator('#lbOverlay')).not.toHaveClass(/active/);
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);



  });
});

/* [r40] Бар обязан уезжать под любым оверлеем, который просит его скрыть
   (корзина, лайтбокс отзывов, модалка отзывов), и возвращаться после закрытия.
   До r40 просьба игнорировалась: в css/v20-fixes.css стояло
   `.mc-nav.mc-nav--hidden{transform:translateY(0)!important}`. */
test.describe('mobile app bar hides under overlays', () => {
  const barState = (page) => page.locator('#mcNav').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return {
      offscreen: rect.top >= window.innerHeight - 1,
      opacity: Number(css.opacity),
      inert: el.hasAttribute('inert'),
      ariaHidden: el.getAttribute('aria-hidden'),
    };
  });

  const OVERLAYS = {
    cart: {
      root: '#cartDrawer',
      // Как живой пользователь: открытие кнопкой бара запоминает её как
      // триггер, и после закрытия фокус обязан вернуться именно на неё.
      click: '#mcNav .mc-btn--order',
      close: 'window.closeCart()',
      visible: '#cartDrawer:not([aria-hidden="true"])',
      trapped: true,
    },
    'review lightbox': {
      root: '#lbOverlay',
      open: 'window.openChatLightbox(0)',
      close: "document.getElementById('lbX').click()",
      visible: '#lbOverlay.active',
      trapped: true,
    },
    'reviews modal': {
      root: '#reviewsModal',
      open: "window.openReviewsModal('yandex')",
      close: 'window.closeReviewsModal()',
      visible: '#reviewsModal.open',
      trapped: true,
    },
  };

  for (const theme of ['light', 'dark']) {
    for (const width of [320, 390, 768]) {
      test(`${width}px ${theme}: cart, lightbox and reviews hide the bar and give it back`, async ({ page }, testInfo) => {
        test.skip(!testInfo.project.name.includes('mobile'), 'mobile-only contract');
        await page.setViewportSize({ width, height: 760 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript((mode) => { localStorage.setItem('mc_theme', mode); }, theme);
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        await revealMobileAppBar(page);
        await page.evaluate(() => addToCart(2));

        const nav = page.locator('#mcNav');
        expect(await barState(page), 'bar is on screen before any overlay').toMatchObject({ offscreen: false, opacity: 1, inert: false, ariaHidden: null });

        for (const [name, overlay] of Object.entries(OVERLAYS)) {
          if (overlay.click) await page.locator(overlay.click).click();
          else await page.evaluate(overlay.open);
          await expect(page.locator(overlay.visible), `${name} opens`).toHaveCount(1);
          await expect(page.locator('body')).toHaveClass(/mc-nav-hidden/);

          /* [r41] Регрессия: consent-analytics снимал флаг бара на КАЖДОМ
             скролле (функция висела на window.scroll), поэтому открытая
             корзина теряла mc-nav-hidden от любого движения страницы. */
          await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
          await expect(page.locator('body'), `${name}: scroll does not steal the overlay flag`).toHaveClass(/mc-nav-hidden/);

          await expect.poll(() => barState(page), { message: `${name}: bar leaves the screen` })
            .toEqual({ offscreen: true, opacity: 0, inert: true, ariaHidden: 'true' });

          // Tab не должен попадать в невидимый бар (он inert) — и там, где у
          // оверлея есть свой trap, фокус вообще не выходит за его пределы.
          for (let i = 0; i < 6; i += 1) {
            await page.keyboard.press('Tab');
            const focus = await page.evaluate((sel) => {
              const root = document.querySelector(sel);
              return {
                inBar: !!document.querySelector('#mcNav')?.contains(document.activeElement),
                inRoot: !!root && root.contains(document.activeElement),
                id: document.activeElement?.id || document.activeElement?.tagName,
              };
            }, overlay.root);
            expect(focus.inBar, `${name}: Tab #${i + 1} never lands in the hidden bar`).toBe(false);
            if (overlay.trapped) {
              expect(focus.inRoot, `${name}: Tab #${i + 1} stays inside the overlay (focused ${focus.id})`).toBe(true);
            }
          }

          await page.evaluate(overlay.close);
          await expect(page.locator('body')).not.toHaveClass(/mc-nav-hidden/);
          await expect.poll(() => barState(page), { message: `${name}: bar comes back` })
            .toEqual({ offscreen: false, opacity: 1, inert: false, ariaHidden: null });

          if (name === 'cart') {
            await expect(page.locator('#mcNav .mc-btn--order'), 'focus returns to the cart button').toBeFocused();
          }
        }
      });
    }
  }
});

/* Полноэкранные окна: фокус обязан попасть внутрь сразу, не выходить на
   страницу позади и вернуться туда, откуда окно открыли. Раньше фокус ставил
   таймер на 100–120 мс, и ранний Tab уходил под затемнение. */
test.describe('overlay focus contract', () => {
  const activeIn = (page, selector) => page.evaluate(
    (sel) => Boolean(document.querySelector(sel)?.contains(document.activeElement)), selector);

  async function expectTrapped(page, root, label) {
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab');
      expect(await activeIn(page, root), `${label}: Tab #${i + 1} stays inside`).toBe(true);
    }
  }

  test('catalog photo zoom works from the keyboard and returns focus', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#catalog').scrollIntoViewIfNeeded();
    const zoom = page.locator('#card-1 .slide-zoom');
    await zoom.waitFor({ state: 'attached' });
    // Обработчик фото подключается в requestIdleCallback после отрисовки каталога.
    await expect.poll(() => page.evaluate(() => Boolean(document.getElementById('slider-1')?._lbBound))).toBe(true);
    await zoom.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#lightbox')).toHaveClass(/open/);
    await expectTrapped(page, '#lightbox', 'catalog lightbox');
    await page.keyboard.press('Escape');
    await expect(page.locator('#lightbox')).not.toHaveClass(/open/);
    await expect(zoom).toBeFocused();
    // Окно ещё гаснет, но Tab уже принадлежит странице.
    await page.keyboard.press('Tab');
    expect(await activeIn(page, '#lightbox'), 'the closing lightbox takes no focus').toBe(false);
  });

  test('zoom button is named after the selected bento size', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#catalog').scrollIntoViewIfNeeded();
    const maxi = page.locator('[id^="tab-maxi-"]').first();
    await maxi.waitFor({ state: 'attached' });
    const card = page.locator('.product-card', { has: maxi });
    const before = await card.locator('.slide-zoom').getAttribute('aria-label');
    await maxi.click();
    await expect(maxi).toHaveAttribute('aria-pressed', 'true');
    await expect(card.locator('.slide-zoom')).not.toHaveAttribute('aria-label', before);
    await expect(card.locator('.slide-zoom')).toHaveAttribute('aria-label', /^Увеличить фото — .*макси/i);
  });

  test('desktop review screenshot opens from the keyboard, traps and restores focus', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes('mobile'), 'floating thumbnails are desktop-only');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#reviews').scrollIntoViewIfNeeded();
    const thumb = page.locator('.sc-thumb').first();
    await thumb.waitFor({ state: 'attached' });
    await thumb.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    await expectTrapped(page, '#lbOverlay', 'review lightbox');
    await page.keyboard.press('Escape');
    await expect(page.locator('#lbOverlay')).not.toHaveClass(/active/);
    await expect(thumb).toBeFocused();
    await expect.poll(() => page.evaluate(() => Number(document.body.dataset.lockCount || 0))).toBe(0);
  });

  test('review screenshot reopened at once keeps its picture', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      window.openChatLightbox(0);
      document.getElementById('lbX').click();
      window.openChatLightbox(1);
    });
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    // Отложенная очистка прошлого закрытия — 600 мс; даём ей шанс сработать.
    await page.waitForTimeout(800);
    await expect(page.locator('#lbImg')).toHaveAttribute('src', /review_2\.webp/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#lbOverlay')).not.toHaveClass(/active/);
  });

  test('reviews list traps focus and returns it to the opener', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const opener = page.locator('[onclick*="openReviewsModal"]').first();
    await opener.scrollIntoViewIfNeeded();
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#reviewsModal')).toHaveClass(/open/);
    await expect(page.locator('#reviewsModal .reviews-modal-close')).toBeFocused();
    await expectTrapped(page, '#reviewsModal', 'reviews list');
    await page.keyboard.press('Escape');
    await expect(page.locator('#reviewsModal')).not.toHaveClass(/open/);
    await expect(opener).toBeFocused();
  });
});

test.describe('hero motion performance contract', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('keeps homepage main continuously paintable through DOMContentLoaded', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  const main = page.locator('main#main-content');
  await expect(main).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/\bpage-loaded\b/);
  await expect.poll(
    () => main.evaluate((element) => getComputedStyle(element).animationName),
  ).toBe('none');
});

  test('keeps gyroscope parallax sensor-driven and bounded after motion settles', async ({ page }, testInfo) => {
    if (!(testInfo.project.name || '').includes('mobile')) test.skip(true, 'gyroscope parallax is touch-only');

    await page.addInitScript(() => {
      const nativeRaf = window.requestAnimationFrame.bind(window);
      const nativeAddEventListener = window.addEventListener.bind(window);
      const nativeRemoveEventListener = window.removeEventListener.bind(window);
      window.__mcGyroRafScheduled = 0;
      window.__mcGyroListeners = 0;
      window.addEventListener = function wrappedAddEventListener(type, listener, options) {
        if (type === 'deviceorientation') window.__mcGyroListeners += 1;
        return nativeAddEventListener(type, listener, options);
      };
      window.removeEventListener = function wrappedRemoveEventListener(type, listener, options) {
        if (type === 'deviceorientation') window.__mcGyroListeners = Math.max(0, window.__mcGyroListeners - 1);
        return nativeRemoveEventListener(type, listener, options);
      };
      window.requestAnimationFrame = function wrappedRequestAnimationFrame(callback) {
        if (callback && callback.name === 'animateParallax') window.__mcGyroRafScheduled += 1;
        return nativeRaf(callback);
      };
      Object.defineProperty(window, 'DeviceOrientationEvent', {
        configurable: true,
        value: function DeviceOrientationEventStub() {},
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const heroBg = page.locator('#heroPhotoBg');
    // В мобильной редакционной раскладке фоновое фото героя скрыто по дизайну —
    // параллакс проверяем только там, где слой реально на экране.
    if (!(await heroBg.isVisible())) test.skip(true, 'mobile hero photo is hidden by design');
    await expect(heroBg).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__mcGyroListeners)).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__mcGyroRafScheduled)).toBe(0);
    expect(await heroBg.evaluate((element) => element.style.transform)).toBe('');

    await page.evaluate(() => {
      function emitOrientation(gamma, beta) {
        const event = new Event('deviceorientation');
        Object.defineProperties(event, {
          gamma: { value: gamma },
          beta: { value: beta },
        });
        window.dispatchEvent(event);
      }
      emitOrientation(0, 0);
      emitOrientation(12, 8);
    });

    await expect.poll(() => page.evaluate(() => window.__mcGyroRafScheduled)).toBeGreaterThan(0);
    await expect.poll(() => heroBg.evaluate((element) => element.style.transform)).toContain('translate(');
    await page.waitForTimeout(2500);
    const settledCount = await page.evaluate(() => window.__mcGyroRafScheduled);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__mcGyroRafScheduled)).toBe(settledCount);
  });

  test('keeps decorative hero motion out of initial homepage render until real intent', async ({ page }) => {
    await page.goto('/');

    const hero = page.locator('section.hero#home');
    const heroImage = page.locator('.hero-photo-bg img.hero-img');
    await expect(hero).toBeVisible();

    const initiallyReady = await hero.evaluate((element) => element.classList.contains('hero--motion-ready'));
    expect(initiallyReady).toBe(false);

    const initialAnimation = await heroImage.evaluate((element) => getComputedStyle(element).animationName);
    expect(initialAnimation).toBe('none');

    await page.locator('body').dispatchEvent('pointerdown', { pointerType: 'mouse', button: 0, isPrimary: true });
    await expect(hero).toHaveClass(/\bhero--motion-ready\b/);
    await expect.poll(
      () => heroImage.evaluate((element) => getComputedStyle(element).animationName),
    ).toBe('heroKenBurns');
  });

  test('preserves immediate decorative hero motion on non-home shared-runtime pages', async ({ page }) => {
    await page.goto('/prigorody/gatchina/');

    const hero = page.locator('section.hero#home');
    const heroImage = page.locator('.hero-photo-bg img').first();
    await expect(hero).toBeVisible();
    await expect(hero).toHaveClass(/\bhero--motion-ready\b/);
    await expect.poll(
      () => heroImage.evaluate((element) => getComputedStyle(element).animationName),
    ).toBe('heroKenBurns');
  });
});

test.describe('landing page interactive basics', () => {
  test('FAQ details and media controls are interactive on wedding page', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });

    const firstFaq = page.locator('.lp-faq-item').first();
    await expect(firstFaq).not.toHaveAttribute('open', '');
    await firstFaq.locator('summary').click();
    await expect(firstFaq).toHaveAttribute('open', '');

    const video = page.locator('.lp-media-showcase video').first();
    await expect(video).toBeVisible();
    await video.evaluate((el) => el.play().catch(() => {}));
    await expect.poll(async () => video.evaluate((el) => el.paused)).toBeFalsy();
    await video.evaluate((el) => el.pause());
  });
});


// Previously the carousel arrows had no positioning or hit-target styling;
// images intercepted clicks at all mobile and desktop widths.
for (const route of ['/', '/prigorody/gatchina/']) {
  test(`product carousel arrows are visible and clickable on ${route}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    const deny = page.locator('.mc-consent-overlay.is-open .mc-consent-button--deny');
    if (await deny.isVisible()) await deny.click();
    if (route === '/') await page.locator('body').dispatchEvent('click');

    const next = page.locator('#slider-1 .slide-next');
    await expect(next).toBeVisible();
    await next.scrollIntoViewIfNeeded();

    const hitTarget = await next.evaluate(button => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { width: box.width, height: box.height, clickable: hit === button || button.contains(hit) };
    });
    expect(hitTarget.width).toBeGreaterThanOrEqual(44);
    expect(hitTarget.height).toBeGreaterThanOrEqual(44);
    expect(hitTarget.clickable).toBe(true);

    const before = await page.locator('#slider-1').evaluate(slider =>
      [...slider.querySelectorAll('.slide-img')].findIndex(el => el.classList.contains('active')));
    await next.click();
    await expect.poll(() => page.locator('#slider-1').evaluate(slider =>
      [...slider.querySelectorAll('.slide-img')].findIndex(el => el.classList.contains('active')))
    ).toBe((before + 1) % 6);
    expect(errors).toEqual([]);
  });
}


// Regression: never expose an undecoded product photo on a slow or failing connection.
async function readyCatalogForSlowPhoto(page, route) {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  });
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  const deny = page.locator('.mc-consent-overlay.is-open .mc-consent-button--deny');
  if (await deny.isVisible()) await deny.click();
  if (route === '/') await page.locator('body').dispatchEvent('click');
  const slider = page.locator('#slider-1');
  await slider.scrollIntoViewIfNeeded();
  await expect.poll(() => slider.locator('.slide-img.active img').evaluate(
    img => img.complete && img.naturalWidth > 0
  )).toBe(true);
  return slider;
}

async function catalogSlideState(slider) {
  return slider.evaluate(el => {
    const slides = [...el.querySelectorAll('.slide-img')];
    const index = slides.findIndex(x => x.classList.contains('active'));
    const img = slides[index]?.querySelector('img');
    return {
      index,
      pending: el._slidePending ?? null,
      busy: el.getAttribute('aria-busy'),
      ready: !!img && img.complete && img.naturalWidth > 0,
    };
  });
}

test.describe('controlled slow product photos', () => {
  test.use({ serviceWorkers: 'block' });

  for (const route of ['/', '/prigorody/gatchina/']) {
  test('slow product image retains visible photo on ' + route, async ({ page }) => {
    test.setTimeout(45000);
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/cake_biscuit_1\.webp$/, async request => {
      await hold;
      await request.continue().catch(() => {});
    });
    try {
      const slider = await readyCatalogForSlowPhoto(page, route);
      await slider.locator('.slide-next').click();
      await expect.poll(() => catalogSlideState(slider)).toMatchObject({
        index: 0, pending: 1, busy: 'true', ready: true,
      });
      release();
      await expect.poll(() => catalogSlideState(slider)).toMatchObject({
        index: 1, pending: null, busy: null, ready: true,
      });
      expect(errors).toEqual([]);
    } finally { release(); }
  });

  test('rapid product arrows ignore obsolete downloads on ' + route, async ({ page }) => {
    test.setTimeout(45000);
    const gates = {};
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const n of [1, 2]) {
      const hold = new Promise(resolve => { gates[n] = resolve; });
      await page.route(new RegExp('cake_biscuit_' + n + '\\.webp$'), async request => {
        await hold;
        await request.continue().catch(() => {});
      });
    }
    try {
      const slider = await readyCatalogForSlowPhoto(page, route);
      const next = slider.locator('.slide-next');
      await next.click();
      await next.click();
      await expect.poll(() => catalogSlideState(slider)).toMatchObject({
        index: 0, pending: 2, busy: 'true', ready: true,
      });
      gates[1]();
      await expect.poll(() => slider.locator('.slide-img').nth(1).locator('img')
        .evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
      expect((await catalogSlideState(slider)).index).toBe(0);
      gates[2]();
      await expect.poll(() => catalogSlideState(slider)).toMatchObject({
        index: 2, pending: null, busy: null, ready: true,
      });
      expect(errors).toEqual([]);
    } finally { Object.values(gates).forEach(release => release()); }
  });

  test('missing product photo displays fallback without busy lock on ' + route, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/cake_biscuit_1\.webp$/, request => request.fulfill({
      status: 404, contentType: 'text/plain', body: 'not found',
    }));
    const slider = await readyCatalogForSlowPhoto(page, route);
    await slider.locator('.slide-next').click();
    await expect(slider.locator('.slide-img.active .slide-img-fallback')).toBeVisible();
    expect((await catalogSlideState(slider)).pending).toBeNull();
    await expect(slider).not.toHaveAttribute('aria-busy');
    expect(errors).toEqual([]);
  });
}

test('switching Bento mode cancels a pending old-photo transition', async ({ page }) => {
  test.setTimeout(45000);
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/bento_2\.webp$/, async request => {
    await hold;
    await request.continue().catch(() => {});
  });
  try {
    await readyCatalogForSlowPhoto(page, '/prigorody/gatchina/');
    const slider = page.locator('#slider-2');
    await slider.scrollIntoViewIfNeeded();
    await expect.poll(() => slider.locator('.slide-img.active img').evaluate(
      img => img.complete && img.naturalWidth > 0
    )).toBe(true);
    await slider.locator('.slide-next').click();
    await expect.poll(() => slider.evaluate(el => el._slidePending)).toBe(1);
    await page.locator('#tab-maxi-2').click();
    release();
    await expect(slider.locator('.slide-img')).toHaveCount(1);
    await expect(slider.locator('.slide-img.active')).toHaveCount(1);
    await expect(slider).not.toHaveAttribute('aria-busy');
    expect(await slider.evaluate(el => el._slidePending ?? null)).toBeNull();
    expect(errors).toEqual([]);
  } finally { release(); }
});
});

// [desktop r37] User-approved video/dialog and mobile nonregression coverage.
test('desktop premium video dialog plays audibly, navigates and restores marquee', async ({page}, info) => {
  if (info.project.name.includes('mobile')) test.skip();
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if (await deny.isVisible()) await deny.click();
  const tile=page.locator('#mcVideoTrack .vtile').nth(13);
  await tile.scrollIntoViewIfNeeded();
  await tile.evaluate(el=>el.click());
  const dialog=page.locator('dialog.vview');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.vview-switch')).toHaveCount(2);
  await expect.poll(()=>dialog.locator('video').evaluate(v=>v.muted)).toBe(false);
  await expect.poll(()=>page.locator('#mcVideoTrack').evaluate(e=>getComputedStyle(e).animationPlayState)).toBe('paused');
  const before=await dialog.locator('.vview-count').textContent();
  await dialog.locator('.vview-switch--next').click();
  await expect.poll(()=>dialog.locator('.vview-count').textContent()).not.toBe(before);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(()=>page.locator('#mcVideoTrack').evaluate(e=>getComputedStyle(e).animationPlayState)).not.toBe('paused');
});
test('desktop video dialog closes on breakpoint crossing and releases video source', async ({page}, info) => {
  if (info.project.name.includes('mobile')) test.skip();
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if(await deny.isVisible()) await deny.click();
  const tile=page.locator('#mcVideoTrack .vtile').nth(13);
  await tile.evaluate(el=>el.click());
  const modal=page.locator('dialog.vview');
  await expect(modal).toBeVisible();
  const source=await modal.locator('video').evaluate(v=>v.src);
  expect(source).toMatch(/\.mp4/);
  await page.setViewportSize({width:390,height:844});
  await expect(modal).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/vview-open/);
  await expect(tile).toBeFocused();
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  await expect(page.locator('div.vview')).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('.vview')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/vview-open/);
});

test('desktop viewer autoplay refusal exposes audible retry control', async ({page}, info) => {
  if (info.project.name.includes('mobile')) test.skip();
  await page.addInitScript(() => {
    const original=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(this.matches('dialog.vview video') && !window.__mcDeniedFirstPlay) {
        window.__mcDeniedFirstPlay=true;
        return Promise.reject(new DOMException('Gesture required','NotAllowedError'));
      }
      return original.call(this);
    };
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if(await deny.isVisible()) await deny.click();
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  const modal=page.locator('dialog.vview');
  const retry=modal.locator('.vview-play-fallback');
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toBeHidden();
  await expect.poll(()=>modal.locator('video').evaluate(v=>v.paused)).toBe(false);
  await expect.poll(()=>modal.locator('video').evaluate(v=>v.currentTime)).toBeGreaterThan(.1);
});

test('mobile gallery remains legacy fullscreen and hero excludes injected desktop SVG labels', async ({page}, info) => {
  if (!info.project.name.includes('mobile')) test.skip();
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if (await deny.isVisible()) await deny.click();
  await expect(page.locator('.hero .btn-hero-messenger[data-mc-motion-init]')).toHaveCount(0);
  await page.locator('#mcVideoTrack .vtile').nth(13).scrollIntoViewIfNeeded();
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  const modal=page.locator('.vview');
  await expect(modal).toBeVisible();
  expect(await modal.evaluate(e=>e.tagName)).toBe('DIV');
  await expect(modal.locator('.vview-switch')).toHaveCount(0);
});
test('desktop hero treatment cleans up on resize to mobile breakpoint', async ({page}, info) => {
  if (info.project.name.includes('mobile')) test.skip();
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if (await deny.isVisible()) await deny.click();
  await expect(page.locator('.hero .btn-hero-messenger[data-mc-motion-init]')).toHaveCount(3);
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.hero .btn-hero-messenger[data-mc-motion-init]')).toHaveCount(0);
});

test('desktop poster decode stall releases navigation and keeps video playable', async ({page}, info) => {
  if (info.project.name.includes('mobile')) test.skip();
  await page.addInitScript(() => {
    const decode = Image.prototype.decode;
    Image.prototype.decode = function() {
      if (this.src.includes('/img/gallery/video-')) {
        window.__heldPosterDecode = (window.__heldPosterDecode || 0) + 1;
        return new Promise(() => {});
      }
      return decode.call(this);
    };
  });
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const deny=page.locator('.mc-consent-button--deny');
  if (await deny.isVisible()) await deny.click();
  // This test isolates the decode watchdog; trusted pointer activation is
  // covered by the separate viewer interaction checks.
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  const dialog=page.locator('dialog.vview');
  await expect(dialog).toBeVisible();
  const before=await dialog.locator('.vview-count').innerText();
  await dialog.locator('.vview-switch--next').click();
  await expect.poll(()=>dialog.locator('.vview-count').innerText(),
    {timeout:6500}).not.toBe(before);
  expect(await page.evaluate(()=>window.__heldPosterDecode||0)).toBeGreaterThanOrEqual(1);
  await expect.poll(()=>dialog.locator('video').evaluate(v=>v.currentTime),
    {timeout:10000}).toBeGreaterThan(0.1);
  await expect(dialog).not.toHaveClass(/is-switching/,{timeout:7000});
  await dialog.locator('.vview-switch--prev').click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/vview-open/);
});

test('mobile viewer traps focus and cancels stale swipe after reopen', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/', {waitUntil:'domcontentloaded'});
  const tiles=page.locator('#mcVideoTrack .vtile');
  const baselineInert=await page.evaluate(()=>[...document.body.children].filter(e=>e.inert)
    .map(e=>({tag:e.tagName,id:e.id,cls:String(e.className).slice(0,80)})));
  await tiles.nth(13).evaluate(el=>el.click());
  const viewer=page.locator('div.vview[aria-modal="true"]:not([inert])');
  await expect(viewer).toBeVisible();
  const close=viewer.locator('.vview-close'), sound=viewer.locator('.vview-sound');
  await expect(close).toBeFocused();
  const backgroundInert=await page.evaluate(()=>
    [...document.body.children].filter(e=>e.className!=='vview'&&e.tagName!=='SCRIPT')
      .some(e=>e.inert));
  expect(backgroundInert).toBe(true);
  await page.keyboard.press('Tab');
  await expect(sound).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(viewer.locator('a.vview-gallery')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sound).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  // A pending swipe callback must be invalidated when the original viewer closes.
  await viewer.evaluate(ov=>{
    // Firefox desktop has no TouchEvent and WebKit can refuse a Touch
    // constructor outside a trusted touch stream. Dispatch a compatible
    // touch-shaped Event to exercise the same gesture transition handler.
    const fire=(name,x,y,isEnd=false)=>{
      const event=new Event(name,{bubbles:true,cancelable:true});
      const current={clientX:x,clientY:y};
      Object.defineProperty(event,'touches',{value:isEnd?[]:[current]});
      Object.defineProperty(event,'targetTouches',{value:isEnd?[]:[current]});
      Object.defineProperty(event,'changedTouches',{value:[current]});
      ov.dispatchEvent(event);
    };
    fire('touchstart',300,250);
    fire('touchmove',90,251);
    fire('touchend',90,251,true);
  });
  await close.click();
  await tiles.nth(11).evaluate(el=>el.click());
  const newest=await viewer.getAttribute('aria-label');
  await page.waitForTimeout(550); // beyond both stale 200ms swipe and 380ms close callbacks
  await expect(viewer).toBeVisible();
  await expect(viewer).toHaveAttribute('aria-label',newest);
  await expect(viewer.locator('.vview-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0,{timeout:3500});
  const inertAfter=await page.evaluate(()=>[...document.body.children].filter(e=>e.inert)
    .map(e=>({tag:e.tagName,id:e.id,cls:String(e.className).slice(0,80)})));
  expect(inertAfter).toEqual(baselineInert);
});

test('desktop late MP4 releases poster cover and resumes video', async ({page}) => {
  test.skip(page.viewportSize().width <= 768, 'Desktop-only native dialog; mobile viewer has its own transition regression.');
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.route('**/video-15-basketball.mp4', async route => {
    await new Promise(resolve=>setTimeout(resolve,8000));
    try { await route.continue(); } catch (e) {} // dialog may close while delayed
  });
  await page.goto('/', {waitUntil:'domcontentloaded'});
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  const dialog=page.locator('dialog.vview');
  await expect(dialog).toBeVisible();
  await dialog.locator('.vview-switch--next').click();
  await expect.poll(()=>dialog.locator('.vview-count').innerText(),{timeout:6000}).toContain('15 / 16');
  // The old watchdog aborted callbacks, left the cover opaque and never hid it.
  await expect(dialog).not.toHaveClass(/is-switching/,{timeout:9500});
  await expect(dialog.locator('.vview-switch-cover')).toBeHidden();
  const video=dialog.locator('video');
  await expect.poll(()=>video.evaluate(v=>v.readyState),{timeout:15000}).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>video.evaluate(v=>v.currentTime),{timeout:13000}).toBeGreaterThan(.12);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('desktop MP4 media failure is not an autoplay denial and can retry WebM', async ({page,browserName}, info) => {
  test.skip(info.project.name.includes('mobile') || browserName==='webkit',
    'MP4 route-abort interception is verified in Chromium/Firefox; WebKit uses native MP4');
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.route('**/video-14-blue-balloons.mp4',r=>r.abort('failed'));
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#mcVideoTrack .vtile').nth(13).evaluate(el=>el.click());
  const dialog=page.locator('dialog.vview');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.vview-media-error')).toBeVisible({timeout:9000});
  await expect(dialog.locator('.vview-play-fallback')).toBeHidden();
  await expect(dialog.locator('.vview-original-webm'))
    .toHaveAttribute('href','/img/gallery/videos/video-14-blue-balloons.webm');
  await dialog.locator('.vview-try-webm').click();
  await expect.poll(()=>dialog.locator('video').evaluate(v=>v.currentSrc),{timeout:8000})
    .toContain('video-14-blue-balloons.webm');
  await expect.poll(()=>dialog.locator('video').evaluate(v=>v.currentTime),{timeout:11000})
    .toBeGreaterThan(.2);
  await expect(dialog.locator('.vview-media-error')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('hero keyboard focus ring survives hover, theme and high contrast', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const hero=page.locator('.hero .btn-primary.btn-primary--hero').first();
  for(const width of [320,390,768,769,1440]){
    await page.setViewportSize({width,height:900});
    for(const theme of ['light','dark']){
      await page.locator('html').evaluate((el,t)=>el.setAttribute('data-theme',t),theme);
      await page.keyboard.press('Tab');
      await hero.focus();
      await hero.hover();
      const focus=await hero.evaluate(el=>{
        const cs=getComputedStyle(el);
        return {visible:el.matches(':focus-visible'),style:cs.outlineStyle,width:parseFloat(cs.outlineWidth)};
      });
      expect(focus.visible,'keyboard pseudo-state at '+width+' '+theme).toBe(true);
      expect(focus.style).toBe('solid');
      expect(focus.width).toBeGreaterThanOrEqual(2);
      await page.emulateMedia({contrast:'more'});
      const contrast=await hero.evaluate(el=>getComputedStyle(el).outlineWidth);
      expect(parseFloat(contrast)).toBeGreaterThanOrEqual(3);
      await page.emulateMedia({contrast:'no-preference'});
    }
  }
});

test('catalog slider dots retain 24px hit boxes and activate their chosen slide', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const card=page.locator('#catalogGrid .product-card').first();
  const dots=card.locator('.slide-dots .dot');
  for(const width of [320,390,768,769,1440]){
    await page.setViewportSize({width,height:900});
    await expect(dots.nth(1)).toBeVisible();
    const rect=await dots.nth(1).boundingBox();
    // Firefox отдаёт дробную геометрию: точка ровно 24×24 px приходит как
    // 23.99999237060547 из-за округления до device-пикселей. Допуск 0.01 px
    // отсекает этот артефакт замера, но не пропускает 23 px и меньше.
    const minHit = 24 - 0.01;
    expect(rect.width).toBeGreaterThanOrEqual(minHit);
    expect(rect.height).toBeGreaterThanOrEqual(minHit);
    const paint=await dots.nth(1).evaluate(e=>getComputedStyle(e,'::before').height);
    expect(parseFloat(paint)).toBe(6);
    await dots.nth(1).click();
    await expect(dots.nth(1)).toHaveAttribute('aria-current','true',{timeout:7000});
    await dots.nth(0).click();
    await expect(dots.nth(0)).toHaveAttribute('aria-current','true',{timeout:7000});
  }
});



for(const failure of ['NotAllowedError','NotSupportedError']) {
  test('mobile viewer shows truthful playback retry on '+failure, async ({page}) => {
    await page.addInitScript(errorType=>{
      localStorage.setItem('milovi_analytics_consent_v1','denied');
      const actual=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this.classList.contains('vview-video'))
          return Promise.reject(new DOMException('Media denied',errorType));
        return actual.call(this);
      };
    },failure);
    await page.setViewportSize({width:390,height:844});
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.locator('#mcVideoTrack .vtile').nth(0).evaluate(e=>e.click());
    const viewer=page.locator('div.vview[role="dialog"]');
    await expect(viewer).toBeVisible();
    const sound=viewer.locator('.vview-sound');
    const retry=viewer.locator('.vview-retry');
    await expect(retry).toBeVisible();
    await expect(viewer.locator('.vview-poster')).toBeVisible();
    await expect(viewer.locator('.vview-play-status')).toContainText('Видео не запустилось');
    await expect(sound).toHaveAttribute('aria-pressed','false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed','false');
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(retry).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });
}
test('mobile viewer keyboard gallery link opens actual gallery', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#mcVideoTrack .vtile').first().evaluate(e=>e.click());
  const viewer=page.locator('div.vview[role="dialog"]');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.vview-close')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(viewer.locator('.vview-sound')).toBeFocused();
  await page.keyboard.press('Tab');
  const link=viewer.locator('a.vview-gallery');
  await expect(link).toBeFocused();
  await expect(link).toHaveAttribute('href','/gallery/');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/gallery\/$/);
});
test('mobile viewer pending play has accessible recovery instead of claiming sound', async ({page}) => {
  await page.addInitScript(()=>{
    localStorage.setItem('milovi_analytics_consent_v1','denied');
    const real=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(this.classList.contains('vview-video')) return new Promise(()=>{});
      return real.call(this);
    };
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#mcVideoTrack .vtile').first().evaluate(e=>e.click());
  const viewer=page.locator('div.vview[role="dialog"]');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.vview-sound')).toHaveAttribute('aria-pressed','false');
  await expect(viewer.locator('.vview-play-status')).toContainText('загружается слишком долго',{timeout:9000});
  await expect(viewer.locator('.vview-retry')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});
