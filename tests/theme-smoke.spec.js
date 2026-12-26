const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const themePages = [
  '/',
  '/gallery/',
  '/zakazat-tort-spb/',
  '/svadebnye-torty/',
  '/bento-torty/',
  '/dostavka-i-oplata/',
  '/otzyvy/',
];

const proofDir = path.join(process.cwd(), 'test-results', 'ui-audit');

function proofPath(testInfo, name) {
  fs.mkdirSync(proofDir, { recursive: true });
  return path.join(proofDir, `${testInfo.project.name}-${name}.png`);
}

async function applyTheme(page, theme, consent = 'denied') {
  await page.addInitScript(({ themeValue, consentValue }) => {
    localStorage.setItem('mc_theme', themeValue);
    document.documentElement.setAttribute('data-theme', themeValue);
    if (consentValue === null) localStorage.removeItem('milovi_analytics_consent_v1');
    else localStorage.setItem('milovi_analytics_consent_v1', consentValue);
  }, { themeValue: theme, consentValue: consent });
}

function luminance(rgb) {
  const channels = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!channels) return null;
  const values = [Number(channels[1]), Number(channels[2]), Number(channels[3])].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}

function contrastRatio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  if (a === null || b === null) return null;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

async function effectiveBg(locator) {
  return locator.evaluate((el) => {
    let node = el;
    while (node && node !== document.documentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
      node = node.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  });
}

// [r29] Нижний бар — самостоятельная «пилюля» с равным воздухом по краям.
// Числа не зашиты в тест: ожидания читаются из токенов --mc-nav-side и
// --mc-nav-gap (css/style.css), то есть тест проверяет контракт геометрии,
// а не конкретную реализацию.
async function mobileAppShellMetrics(page) {
  return page.evaluate(() => {
    const nav = document.getElementById('mcNav');
    const rect = nav.getBoundingClientRect();
    const style = getComputedStyle(nav);
    const root = getComputedStyle(document.documentElement);
    const side = parseFloat(root.getPropertyValue('--mc-nav-side')) || 12;
    const gap = parseFloat(root.getPropertyValue('--mc-nav-gap')) || 8;
    return {
      left: rect.left,
      rightGap: window.innerWidth - rect.right,
      bottomGap: window.innerHeight - rect.bottom,
      width: rect.width,
      height: rect.height,
      viewport: window.innerWidth,
      side,
      gap,
      radius: parseFloat(style.borderTopLeftRadius) || 0,
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      pointerEvents: style.pointerEvents,
    };
  });
}

/* [r39] Нижний бар появляется после начала прокрутки: на первом экране его
   нет (иначе он занимает низ ещё до каталога). Поэтому перед проверкой
   геометрии бара страницу надо прокрутить — как это делает живой пользователь. */
async function revealMobileAppBar(page) {
  if (await page.evaluate(() => window.innerWidth > 768)) return;
  await page.evaluate(() => window.scrollTo(0, Math.max(520, Math.round(window.innerHeight * 0.8))));
  await page.waitForFunction(() => !document.body.classList.contains('mc-nav-veiled'), null, { timeout: 15000 });
}

async function waitForMobileAppShell(page) {
  await revealMobileAppBar(page);
  await page.waitForFunction(() => {
    if (window.innerWidth > 768) return true;
    const nav = document.getElementById('mcNav');
    if (!nav) return false;
    const style = getComputedStyle(nav);
    const rect = nav.getBoundingClientRect();
    const root = getComputedStyle(document.documentElement);
    const side = parseFloat(root.getPropertyValue('--mc-nav-side')) || 12;
    const gap = parseFloat(root.getPropertyValue('--mc-nav-gap')) || 8;
    const rightGap = window.innerWidth - rect.right;
    const bottomGap = window.innerHeight - rect.bottom;
    return style.position === 'fixed' &&
      style.display !== 'none' &&
      style.visibility === 'visible' &&
      Math.abs(rect.left - side) <= 1 &&
      Math.abs(rightGap - side) <= 1 &&
      Math.abs(bottomGap - gap) <= 1 &&
      Math.abs(rect.width - (window.innerWidth - 2 * side)) <= 1 &&
      rect.height >= 56 &&
      parseFloat(style.borderTopLeftRadius) >= 18;
  });
}

// A system-wide dark preference is not an explicit choice of the site's theme.
// Match AGENTS.md: default light except the standalone meringue-roll page.
test.describe('first-visit default theme contract', () => {
  const routes = [
    '/', '/gallery/', '/bento-torty/', '/svadebnye-torty/',
    '/detskie-torty/', '/dostavka-i-oplata/', '/otzyvy/',
    '/o-konditere/', '/zakazat-tort-spb/', '/certificates/',
    '/call/', '/privacy/', '/prigorody/', '/prigorody/pushkin/',
    '/tort-na-den-rozhdeniya/', '/tort-s-dostavkoy/', '/404.html',
    '/meringue-roll/',
  ];
  for (const route of routes) {
    test(`${route} honors site default regardless of OS scheme`, async ({ page }) => {
      await page.addInitScript(() => localStorage.removeItem('mc_theme'));
      for (const osScheme of ['dark', 'light']) {
        await page.emulateMedia({ colorScheme: osScheme });
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        const expected = route === '/meringue-roll/' ? 'dark' : 'light';
        await expect(page.locator('html')).toHaveAttribute('data-theme', expected);
        expect(await page.evaluate(() => localStorage.getItem('mc_theme'))).toBeNull();
      }
    });
  }
});

test.describe('light/dark UI smoke', () => {
  for (const theme of ['light', 'dark']) {
    for (const route of themePages) {
      test(`${route} ${theme} theme is readable and stable`, async ({ page }) => {
        await applyTheme(page, theme);
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        if (route === '/gallery/') await page.waitForTimeout(900);

        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page.locator('body')).not.toContainText('Пн–Вс');

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(4);

        if (!['/', '/gallery/'].includes(route)) {
          const h1 = page.locator('h1').first();
          const colors = await h1.evaluate((el) => ({ color: getComputedStyle(el).color }));
          const bg = await effectiveBg(h1);
          const ratio = contrastRatio(colors.color, bg);
          if (ratio !== null) expect(ratio).toBeGreaterThan(2.6);
        }

        const brokenImages = await page.locator('img').evaluateAll((imgs) => {
          const vh = window.innerHeight;
          const isVisible = (el) => {
            for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
              const cs = getComputedStyle(node);
              if (cs.visibility === 'hidden' || cs.display === 'none') return false;
            }
            return true;
          };
          return imgs
            .filter((img) => {
              const rect = img.getBoundingClientRect();
              return img.getAttribute('src') && rect.width > 20 && rect.bottom > -50 && rect.top < vh + 250 && isVisible(img);
            })
            .filter((img) => !img.complete || img.naturalWidth < 20)
            .map((img) => img.getAttribute('src'));
        });
        expect(brokenImages).toEqual([]);
      });
    }
  }
});

test.describe('privacy stylesheet failure', () => {
  // This scenario must start without the shared suite's pre-seeded denied choice.
  test.use({ serviceWorkers: 'block', storageState: { cookies: [], origins: [] } });

  for (const theme of ['light', 'dark']) {
    test('privacy keeps a usable reduced-motion dialog when shared UI CSS fails (' + theme + ')', async ({ page, browser }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (page.viewportSize().width > 768) await page.setViewportSize({ width: 700, height: 900 });
      await applyTheme(page, theme, null);
      const verifyDialog = async (targetPage, fallback) => {
        const overlay = targetPage.locator('.mc-consent-overlay');
        const modal = targetPage.getByRole('dialog', { name: 'Настройки аналитики' });
        await expect(targetPage.locator('#milovi-consent-fallback')).toHaveCount(fallback ? 1 : 0);
        await expect(overlay).toHaveClass(/is-open/);
        await expect(overlay).toHaveCSS('position', 'fixed');
        const reducedMotion = await targetPage.evaluate(() => {
          const durations = (value) => value.split(',').map(part => {
            const item = part.trim();
            const amount = Number.parseFloat(item);
            return item.endsWith('ms') ? amount / 1000 : amount;
          });
          return Array.from(document.querySelectorAll('.mc-consent-overlay, .mc-consent-dialog')).map(el => {
            const style = getComputedStyle(el);
            return { property: style.transitionProperty, durations: durations(style.transitionDuration) };
          });
        });
        expect(reducedMotion).toHaveLength(2);
        for (const motion of reducedMotion) {
          expect(motion.property).toBe('none');
          // Firefox may serialize transition:none as 10 microseconds.
          // That is effectively zero; keep the assertion semantic and cross-engine.
          expect(motion.durations.every(duration => duration <= 0.0001)).toBe(true);
        }
        await expect(modal).toBeVisible();
        const bounds = await modal.boundingBox();
        const viewport = targetPage.viewportSize();
        expect(bounds.x).toBeGreaterThanOrEqual(-1);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
        // Both gradient endpoints must pass. These opaque gold stops increase
        // monotonically in all channels, so the lighter stop is worst-case.
        const palette = await modal.evaluate((el) => {
          const s = getComputedStyle(el);
          const allow = getComputedStyle(el.querySelector('.mc-consent-button--allow'));
          const link = getComputedStyle(el.querySelector('.mc-consent-text a'));
          const rgb = (hex) => 'rgb(' + hex.trim().slice(1).match(/../g).map(x => parseInt(x, 16)).join(', ') + ')';
          return {
            foreground: allow.color,
            stops: allow.backgroundImage.match(/rgba?\([^)]*\)/g) || [],
            link: link.color,
            surfaces: ['--mc-consent-surface', '--mc-consent-surface-2'].map(key => rgb(s.getPropertyValue(key))),
          };
        });
        expect(palette.stops).toHaveLength(2);
        for (const stop of palette.stops) expect(contrastRatio(palette.foreground, stop)).toBeGreaterThanOrEqual(4.5);
        for (const surface of palette.surfaces) expect(contrastRatio(palette.link, surface)).toBeGreaterThanOrEqual(4.5);
        await expect(modal.getByRole('button', { name: 'Без аналитики' })).toHaveCSS('min-height', '50px');
        await modal.getByRole('button', { name: 'Без аналитики' }).click();
        await expect(overlay).toBeHidden();
        await expect(targetPage.locator('body')).not.toHaveClass(/mc-consent-open/);
        expect(await targetPage.evaluate(() => localStorage.getItem('milovi_analytics_consent_v1'))).toBe('denied');
        await expect(targetPage.locator('script[data-milovi-ga], script[data-milovi-ym]')).toHaveCount(0);
      };

      // This describe uses an explicitly empty storageState, so the baseline
      // navigation is a genuine first visit rather than the suite-wide denied state.
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await verifyDialog(page, false);

      // Each scenario gets a fresh browser context so a successful stylesheet
      // response from the baseline visit cannot satisfy a later failure case
      // from Firefox/WebKit's memory cache. The homepage loads shared UI CSS,
      // while /privacy/ intentionally has no v20-fixes.css link at all.
      const fallbackScenarios = [
        { routePath: '/', sharedStylesheet: 'network-failure' },
        { routePath: '/privacy/', sharedStylesheet: 'absent' },
      ];
      for (const scenario of fallbackScenarios) {
        const context = await browser.newContext({
          viewport: page.viewportSize(),
          reducedMotion: 'reduce',
          serviceWorkers: 'block',
        });
        try {
          const fallbackPage = await context.newPage();
          await applyTheme(fallbackPage, theme, null);
          let blocked = 0;
          let sharedRequests = 0;
          fallbackPage.on('request', request => {
            if (new URL(request.url()).pathname === '/css/v20-fixes.css') sharedRequests++;
          });
          if (scenario.sharedStylesheet === 'network-failure') {
            // Register the abort before navigation: this proves a real failed
            // request rather than relying on an already cached stylesheet.
            await fallbackPage.route('**/css/v20-fixes.css?*', route => {
              blocked++;
              return route.abort();
            });
          }
          await fallbackPage.goto(new URL(scenario.routePath, page.url()).href, { waitUntil: 'domcontentloaded' });
          if (scenario.sharedStylesheet === 'network-failure') {
            expect(sharedRequests).toBeGreaterThan(0);
            expect(blocked).toBeGreaterThan(0);
          } else {
            // /privacy/ relies on style.css and the consent loader's inline
            // fallback; it must not pretend that a nonexistent request failed.
            expect(sharedRequests).toBe(0);
            expect(blocked).toBe(0);
            await expect(fallbackPage.locator('link[rel~="stylesheet"][href*="css/v20-fixes.css"]')).toHaveCount(0);
          }
          await verifyDialog(fallbackPage, true);
        } finally {
          await context.close();
        }
      }
    });
  }
});

test.describe('cart and consent visual acceptance matrix', () => {
  test.use({ serviceWorkers: 'block', storageState: { cookies: [], origins: [] } });

  const widths = [360, 390, 414, 561, 600, 768, 900, 1024];
  for (const width of widths) {
    for (const theme of ['light', 'dark']) {
      test(`@layout-matrix consent fallback ${width}px ${theme}: dialog stays inside viewport`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await applyTheme(page, theme, null);
        await page.route('**/css/v20-fixes.css?*', route => route.abort());
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const overlay = page.locator('.mc-consent-overlay');
        const dialog = page.getByRole('dialog', { name: 'Настройки аналитики' });
        await expect(page.locator('#milovi-consent-fallback')).toHaveCount(1);
        await expect(overlay).toHaveClass(/is-open/);
        await expect(dialog).toBeVisible();

        const bounds = await dialog.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds.x).toBeGreaterThanOrEqual(-1);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
        expect(bounds.y).toBeGreaterThanOrEqual(-1);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(901);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

        await page.screenshot({
          path: proofPath(testInfo, `consent-fallback-${width}-${theme}`),
          fullPage: false,
        });
      });

      test(`@layout-matrix bulk cart ${width}px ${theme}: 150 cupcakes and 40 Pavlovas remain readable`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await applyTheme(page, theme, 'denied');
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        // A fresh context can still present the first-visit decision dialog.
        // Explicitly exercise the visitor's denial choice before testing the cart,
        // so the consent overlay cannot hide the cart screenshot or its geometry.
        const consentOverlay = page.locator('.mc-consent-overlay');
        if (await consentOverlay.isVisible()) {
          await consentOverlay.getByRole('button', { name: 'Без аналитики' }).click();
        }
        await expect.poll(() => page.evaluate(() => window.MiloviConsent?.getChoice())).toBe('denied');
        await expect(consentOverlay).toBeHidden();

        await page.evaluate(() => { addToCart(6); addToCart(5); openCart(); });

        const drawer = page.locator('#cartDrawer');
        const items = drawer.locator('.cart-item');
        const cupcakes = items.filter({ hasText: 'Капкейки' });
        const pavlova = items.filter({ hasText: 'Павлова' });
        const cupcakeQty = cupcakes.getByRole('spinbutton', { name: 'Количество, шт.' });
        const pavlovaQty = pavlova.getByRole('spinbutton', { name: 'Количество, шт.' });

        await expect(drawer).toBeVisible();
        await expect(drawer).toHaveClass(/open/);
        await expect(page.locator('#cartOverlay')).toHaveClass(/open/);
        // Measure the settled panel, not its 350–360 ms opening transform.
        await drawer.evaluate(async el => {
          await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})));
        });
        await expect(drawer).toHaveAttribute('aria-hidden', 'false');
        await cupcakeQty.fill('150');
        await pavlovaQty.fill('40');
        await expect(cupcakes.locator('.cart-line-total')).toContainText(/52\s?500\s*₽/);
        await expect(pavlova.locator('.cart-line-total')).toContainText(/14\s?000\s*₽/);
        await expect(drawer.locator('.cart-inline-total')).toContainText(/66\s?500\s*₽/);

        const geometry = await drawer.evaluate(el => {
          const rect = el.getBoundingClientRect();
          const body = document.body.getBoundingClientRect();
          const root = document.documentElement.getBoundingClientRect();
          const drawerStyle = getComputedStyle(el);
          const bodyStyle = getComputedStyle(document.body);
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            viewport: { innerWidth, clientWidth: document.documentElement.clientWidth },
            body: { left: body.left, right: body.right, width: body.width, position: bodyStyle.position, leftStyle: bodyStyle.left, rightStyle: bodyStyle.right, widthStyle: bodyStyle.width, paddingRight: bodyStyle.paddingRight },
            root: { left: root.left, right: root.right, width: root.width, overflowX: getComputedStyle(document.documentElement).overflowX },
            drawerStyle: { position: drawerStyle.position, left: drawerStyle.left, right: drawerStyle.right, width: drawerStyle.width, maxWidth: drawerStyle.maxWidth, boxSizing: drawerStyle.boxSizing, transform: drawerStyle.transform },
            consentOverlayVisible: !!document.querySelector('.mc-consent-overlay:not([hidden])'),
          };
        });
        console.log('CART_GEOMETRY', JSON.stringify({ width, theme, geometry }));
        expect(geometry.left).toBeGreaterThanOrEqual(-1);
        expect(geometry.right).toBeLessThanOrEqual(width + 1);
        expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

        await page.screenshot({
          path: proofPath(testInfo, `bulk-cart-${width}-${theme}`),
          fullPage: false,
        });
      });
    }
  }
});

test.describe('contact, privacy and mobile application contracts', () => {
  test('minimal phone icon and social divider survive light → dark → light', async ({ page }, testInfo) => {
    await applyTheme(page, 'light');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#contacts').scrollIntoViewIfNeeded();

    const readMetrics = () => page.evaluate(() => {
      const icon = document.querySelector('#contacts .card.card--dark .contact-primary-icon');
      const pathNode = icon && icon.querySelector('svg path');
      const divider = document.querySelector('#contacts .card.card--dark .social-divider');
      if (!icon || !pathNode || !divider) return null;
      const iconStyle = getComputedStyle(icon);
      const pathStyle = getComputedStyle(pathNode);
      const before = getComputedStyle(divider, '::before');
      const after = getComputedStyle(divider, '::after');
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        iconBackground: iconStyle.backgroundImage,
        iconBorderStyle: iconStyle.borderStyle,
        iconBorderWidth: parseFloat(iconStyle.borderTopWidth),
        iconBorderColor: iconStyle.borderTopColor,
        pathStroke: pathStyle.stroke,
        pathFill: pathStyle.fill,
        dividerBefore: before.backgroundImage,
        dividerAfter: after.backgroundImage,
        dividerBeforeOpacity: Number(before.opacity),
        dividerAfterOpacity: Number(after.opacity),
      };
    });

    const assertStable = (metrics) => {
      expect(metrics).not.toBeNull();
      expect(metrics.iconBackground).toBe('none');
      expect(metrics.iconBorderStyle).toBe('solid');
      expect(metrics.iconBorderWidth).toBeGreaterThanOrEqual(1);
      expect(['transparent', 'rgba(0, 0, 0, 0)']).not.toContain(metrics.iconBorderColor);
      expect(metrics.pathFill).toBe('none');
      expect(['none', 'transparent', 'rgba(0, 0, 0, 0)']).not.toContain(metrics.pathStroke);
      expect(metrics.dividerBefore).toContain('gradient');
      expect(metrics.dividerAfter).toContain('gradient');
      expect(metrics.dividerBeforeOpacity).toBeGreaterThan(0.9);
      expect(metrics.dividerAfterOpacity).toBeGreaterThan(0.9);
    };

    // Sample the rendered card itself so gradients, pseudo-element overlays,
    // translucent link fills and browser compositing are all included. The
    // sample points stay in the link's padding, away from glyphs and icons.
    const readContactLinkGeometry = link => link.evaluate(a => {
      const card = a.closest('.card--dark');
      const cardRect = card.getBoundingClientRect();
      const rect = a.getBoundingClientRect();
      const svg = a.querySelector('svg');
      if (!svg) throw Error(a.textContent.trim() + ' has no social icon');
      return {
        name: a.textContent.trim(),
        primary: a.classList.contains('messenger-bar-btn'),
        foreground: getComputedStyle(a).color,
        iconForeground: getComputedStyle(svg).color,
        cardSize: { width: cardRect.width, height: cardRect.height },
        rect: { x: rect.left - cardRect.left, y: rect.top - cardRect.top, width: rect.width, height: rect.height },
      };
    });
    const captureContactCard = () => page.locator('#contacts .card--dark').screenshot({ animations: 'disabled' });
    const assertContactLinkContrast = async (geometries, screenshot) => {
      const backgrounds = await page.evaluate(async ({ imageData, geometries }) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + imageData;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        return geometries.map(({ cardSize, rect, primary }) => {
          const scaleX = image.naturalWidth / cardSize.width;
          const scaleY = image.naturalHeight / cardSize.height;
          const points = primary ? [
            [rect.x + 14, rect.y + rect.height / 2],
            [rect.x + rect.width - 14, rect.y + rect.height / 2],
            [rect.x + rect.width / 2, rect.y + 8],
            [rect.x + rect.width / 2, rect.y + rect.height - 8],
          ] : [
            [rect.x + rect.width - 8, rect.y + rect.height / 2],
            [rect.x + rect.width / 2, rect.y + 4],
            [rect.x + rect.width / 2, rect.y + rect.height - 4],
            [rect.x + rect.width - 8, rect.y + 4],
            [rect.x + rect.width - 8, rect.y + rect.height - 4],
          ];
          return points.map(([x, y]) => {
            const px = Math.max(0, Math.min(image.naturalWidth - 1, Math.round(x * scaleX)));
            const py = Math.max(0, Math.min(image.naturalHeight - 1, Math.round(y * scaleY)));
            return [...context.getImageData(px, py, 1, 1).data].slice(0, 3);
          });
        });
      }, {
        imageData: screenshot.toString('base64'),
        geometries,
      });
      const ratios = await page.evaluate(({ geometries, backgrounds }) => {
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const rgba = color => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data];
        };
        const luminance = rgb => rgb.slice(0, 3).reduce((sum, v, i) => {
          const c = v / 255;
          return sum + [0.2126, 0.7152, 0.0722][i] *
            (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        }, 0);
        const ratio = (color, background) => {
          const fg = rgba(color);
          const effective = fg.slice(0, 3).map((v, i) =>
            v * fg[3] / 255 + background[i] * (1 - fg[3] / 255));
          const x = luminance(effective), y = luminance(background);
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        return geometries.map(({ foreground, iconForeground }, i) => {
          const minimum = color => Math.min(...backgrounds[i].map(background => ratio(color, background)));
          return { label: minimum(foreground), icon: minimum(iconForeground) };
        });
      }, { geometries, backgrounds });
      expect(ratios).toHaveLength(geometries.length);
      for (let i = 0; i < geometries.length; i++) {
        expect(ratios[i].label, geometries[i].name + ' text').toBeGreaterThanOrEqual(4.5);
        expect(ratios[i].icon, geometries[i].name + ' icon').toBeGreaterThanOrEqual(3);
      }
    };
    const contactLinks = page.locator('#contacts .card--dark :is(.social-link, .messenger-bar-btn)');
    const assertSingleContactContrast = async link => {
      const geometry = await readContactLinkGeometry(link);
      await assertContactLinkContrast([geometry], await captureContactCard());
    };
    const assertSocialContrast = async ({ settled = false } = {}) => {
      const links = contactLinks;
      const count = await links.count();
      expect(count).toBe(9);
      if (!settled) {
        // Retain separate per-link samples during the two theme transitions.
        for (let i = 0; i < count; i++) await assertSingleContactContrast(links.nth(i));
        return;
      }
      const readAll = () => Promise.all(Array.from({ length: count }, (_, i) => readContactLinkGeometry(links.nth(i))));
      // A settled card has a single composited background. Use one real image
      // for all nine links; do not reuse it if capture changed their geometry/colors.
      let geometries, screenshot, after;
      await expect.poll(async () => {
        geometries = await readAll();
        screenshot = await captureContactCard();
        after = await readAll();
        return JSON.stringify(after) === JSON.stringify(geometries);
      }, { timeout: 3000, message: 'settled contact card must remain stable during capture' }).toBe(true);
      await assertContactLinkContrast(geometries, screenshot);
    };
    const assertSocialHoverContrast = async () => {
      const links = contactLinks;
      for (let i = 0; i < await links.count(); i++) {
        await links.nth(i).hover();
        await page.waitForTimeout(250);
        await assertSingleContactContrast(links.nth(i));
      }
      await page.mouse.move(0, 0);
    };
    const nextFrame = () => page.evaluate(() => new Promise(requestAnimationFrame));

    assertStable(await readMetrics());
    await assertSocialContrast({ settled: true });
    await assertSocialHoverContrast();
    await page.evaluate(() => window.toggleTheme());
    await nextFrame();
    await assertSocialContrast();
    await page.waitForTimeout(360);
    const dark = await readMetrics();
    expect(dark.theme).toBe('dark');
    assertStable(dark);
    await assertSocialContrast({ settled: true });
    await assertSocialHoverContrast();
    await page.locator('#contacts').screenshot({ path: proofPath(testInfo, 'contacts-dark') });

    await page.evaluate(() => window.toggleTheme());
    await nextFrame();
    await assertSocialContrast();
    await page.waitForTimeout(360);
    const lightAgain = await readMetrics();
    expect(lightAgain.theme).toBe('light');
    assertStable(lightAgain);
    await assertSocialContrast({ settled: true });
  });

  test('privacy stays quiet by default and opens from footer on desktop or Ещё on mobile', async ({ page }, testInfo) => {
    const mobile = testInfo.project.name.includes('mobile');
    await applyTheme(page, 'light', null);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const overlay = page.locator('.mc-consent-overlay');
    await expect.poll(async () => page.evaluate(() => window.MiloviConsent && window.MiloviConsent.getChoice())).toBe('denied');
    await expect(overlay).toBeHidden();
    await expect(overlay).not.toHaveClass(/is-open/);
    expect(await page.evaluate(() => localStorage.getItem('milovi_analytics_consent_v1'))).toBe('denied');
    if (mobile) await waitForMobileAppShell(page);

    if (mobile) {
      await expect(page.locator('.site-footer .mc-consent-trigger')).toHaveCount(0);
      const staticPolicy = page.locator('.site-footer .footer-bottom > a[href="/privacy/"]');
      await expect(staticPolicy).toHaveCount(1);
      await expect(staticPolicy).toBeHidden();
      await page.locator('#mcMoreBtn').click();
      const privacyRow = page.locator('#mcPrivacyRow');
      await expect(privacyRow).toBeVisible();
      await expect(privacyRow.locator('.mc-row-sub')).toHaveText('Отключена');
      await page.locator('#mcSheet').screenshot({ path: proofPath(testInfo, 'mobile-more-privacy') });
      await privacyRow.click();
    } else {
      const trigger = page.locator('.site-footer .mc-consent-trigger');
      await trigger.scrollIntoViewIfNeeded();
      await expect(trigger).toBeVisible();
      const contract = await trigger.evaluate((element) => ({
        position: getComputedStyle(element).position,
        inFooter: Boolean(element.closest('.footer-bottom')),
      }));
      expect(contract.inFooter).toBe(true);
      expect(['fixed', 'sticky']).not.toContain(contract.position);
      await trigger.click();
    }

    await expect(overlay).toHaveClass(/is-open/);
    await expect(page.locator('.mc-consent-dialog')).toBeVisible();
    await expect(page.locator('.mc-consent-settings')).toHaveCount(0);
    await page.locator('.mc-consent-dialog').screenshot({ path: proofPath(testInfo, 'privacy-dialog') });
    await page.locator('[data-choice="denied"]').click();
    await expect(overlay).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('milovi_analytics_consent_v1'))).toBe('denied');
  });

  test('mobile exposes one persistent five-action app navigation', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.includes('mobile'), 'mobile-only contract');
    await applyTheme(page, 'dark');
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    /* [r39] Контракт первого экрана: бара нет — он вне вьюпорта и не ловит Tab. */
    const nav = page.locator('#mcNav');
    await expect(page.locator('body')).toHaveClass(/mc-nav-veiled/);
    const veiled = await nav.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        offscreen: rect.top >= window.innerHeight - 1,
        inert: el.hasAttribute('inert'),
        ariaHidden: el.getAttribute('aria-hidden'),
      };
    });
    expect(veiled).toEqual({ offscreen: true, inert: true, ariaHidden: 'true' });

    /* Прокрутка — и бар встаёт на место с полной интерактивностью. */
    await waitForMobileAppShell(page);
    await expect(page.locator('body')).not.toHaveClass(/mc-nav-veiled/);
    expect(await nav.evaluate((el) => el.hasAttribute('inert') || el.hasAttribute('aria-hidden'))).toBe(false);
    await expect(nav.locator('.mc-btn-label')).toHaveText(['Каталог', 'Начинки', 'Корзина', 'Отзывы', 'Ещё']);

    const visibleNavs = await page.evaluate(() => ['mcNav', 'bottomNav', 'mrBottomNav']
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      })
      .map((element) => element.id));
    expect(visibleNavs).toEqual(['mcNav']);

    const initial = await mobileAppShellMetrics(page);
    expect(initial.position).toBe('fixed');
    // [r29] Пилюля: одинаковый воздух слева и справа (--mc-nav-side), подъём
    // над краем экрана (--mc-nav-gap), ширина = вьюпорт минус два отступа и
    // скругление корпуса — геометрия сверяется с токенами, а не с магией.
    expect(Math.abs(initial.left - initial.side)).toBeLessThanOrEqual(1);
    expect(Math.abs(initial.rightGap - initial.side)).toBeLessThanOrEqual(1);
    expect(Math.abs(initial.bottomGap - initial.gap)).toBeLessThanOrEqual(1);
    expect(Math.abs(initial.width - (initial.viewport - 2 * initial.side))).toBeLessThanOrEqual(1);
    expect(initial.height).toBeGreaterThanOrEqual(56);
    expect(initial.radius).toBeGreaterThanOrEqual(18);

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight * 0.65, behavior: 'instant' }));
    await page.waitForTimeout(250);
    await expect(nav).toBeVisible();
    const afterScroll = await mobileAppShellMetrics(page);
    expect(Math.abs(afterScroll.bottomGap - afterScroll.gap)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterScroll.left - afterScroll.side)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterScroll.rightGap - afterScroll.side)).toBeLessThanOrEqual(1);
    expect(afterScroll.display).not.toBe('none');
    expect(afterScroll.visibility).toBe('visible');
    expect(afterScroll.pointerEvents).not.toBe('none');

    const footerBottom = page.locator('.site-footer .footer-bottom');
    await footerBottom.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const overlap = await page.evaluate(() => {
      const footer = document.querySelector('.site-footer .footer-bottom').getBoundingClientRect();
      const appNav = document.getElementById('mcNav').getBoundingClientRect();
      return footer.bottom > appNav.top + 1;
    });
    expect(overlap).toBe(false);
    await page.screenshot({ path: proofPath(testInfo, 'mobile-app-footer'), fullPage: false });

    await page.locator('#mcMoreBtn').click();
    await expect(page.locator('#mcPrivacyRow')).toBeVisible();
    await expect(page.locator('.site-footer .mc-consent-trigger')).toHaveCount(0);
  });

  // [r29] Док «примерная стоимость» — не отдельная карточка над баром, а та же
  // поверхность, из-под которой он вытекает: одна полоса по ширине, один тон
  // на стыке и выбранный пункт без плиток/капсул/рамок.
  test('mobile price dock grows out of the app bar as one surface', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.includes('mobile'), 'mobile-only contract');
    await applyTheme(page, 'dark');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForMobileAppShell(page);

    const nav = page.locator('#mcNav');
    await expect(nav.locator('.mc-btn')).toHaveCount(5);

    // До первого выбора док полностью спрятан под баром.
    await page.locator('#fillings').scrollIntoViewIfNeeded();
    await expect(page.locator('body')).toHaveClass(/mc-dock-idle/);
    const hidden = await page.evaluate(() => {
      const dock = document.getElementById('calcRightCol').getBoundingClientRect();
      const bar = document.getElementById('mcNav').getBoundingClientRect();
      return { dockTop: dock.top, navTop: bar.top };
    });
    expect(hidden.dockTop).toBeGreaterThanOrEqual(hidden.navTop - 1);

    await page.locator('#calcType .calc-type-card.selected').click();
    await expect(page.locator('body')).toHaveClass(/mc-dock-shown/);
    // Ждём завершения перехода (--mc-dock-dur = 460 мс) — без «сонных» пауз.
    await expect.poll(() => page.locator('#calcRightCol').evaluate((el) => {
      const matrix = getComputedStyle(el).transform.match(/matrix\(([^)]+)\)/);
      return matrix ? Math.abs(Number(matrix[1].split(',')[5])) : 0;
    }), { timeout: 3000 }).toBeLessThanOrEqual(0.5);

    const metrics = await page.evaluate(() => {
      const dock = document.getElementById('calcRightCol');
      const bar = document.getElementById('mcNav');
      const dockRect = dock.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      const dockStyle = getComputedStyle(dock);
      const dockBox = getComputedStyle(document.getElementById('calcResultBox'));
      const barStyle = getComputedStyle(bar);
      const root = getComputedStyle(document.documentElement);
      const matrix = dockStyle.transform.match(/matrix\(([^)]+)\)/);
      return {
        side: parseFloat(root.getPropertyValue('--mc-nav-side')) || 12,
        overlap: parseFloat(root.getPropertyValue('--mc-dock-overlap')) || 22,
        dock: { left: dockRect.left, right: dockRect.right, bottom: dockRect.bottom, top: dockRect.top },
        bar: { left: barRect.left, right: barRect.right, top: barRect.top, bottom: barRect.bottom },
        dockRadius: parseFloat(dockBox.borderTopLeftRadius) || 0,
        dockBorderBottom: dockBox.borderBottomWidth,
        dockTransition: {
          property: dockStyle.transitionProperty,
          duration: dockStyle.transitionDuration,
          timing: dockStyle.transitionTimingFunction,
        },
        scale: matrix ? [Number(matrix[1].split(',')[0]), Number(matrix[1].split(',')[3])] : null,
        barRadius: parseFloat(barStyle.borderTopLeftRadius) || 0,
        barZ: Number(barStyle.zIndex) || 0,
        dockZ: Number(dockStyle.zIndex) || 0,
      };
    });

    // Одна полоса: док стоит ровно по краям бара (те же --mc-nav-side).
    expect(Math.abs(metrics.dock.left - metrics.bar.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.dock.right - metrics.bar.right)).toBeLessThanOrEqual(1);
    // Низ дока заходит под бар на --mc-dock-overlap: стык перекрыт баром.
    expect(Math.abs((metrics.bar.top - metrics.dock.bottom) + metrics.overlap)).toBeLessThanOrEqual(1.5);
    // Док всегда под баром — иначе кайма/тень дали бы «вторую полосу».
    expect(metrics.dockZ).toBeLessThan(metrics.barZ);
    expect(metrics.dockBorderBottom).toBe('0px');
    // Стык скруглений: радиус дока = радиусу бара, поверхность продолжается.
    expect(Math.abs(metrics.dockRadius - metrics.barRadius)).toBeLessThanOrEqual(1);
    // Анимация — только transform, 460 мс, без пружины и без scale.
    expect(metrics.dockTransition.property).toBe('transform');
    expect(metrics.dockTransition.duration).toBe('0.46s');
    expect(metrics.dockTransition.timing).toBe('cubic-bezier(0.22, 0.61, 0.36, 1)');
    expect(metrics.scale).toEqual([1, 1]);

    // Выбранный пункт: только золото на SVG и подписи, без фона, рамок и каймы.
    const active = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('#mcNav .mc-btn'));
      const current = buttons.find((button) => button.classList.contains('mc-active'));
      if (!current) return null;
      const other = buttons.find((button) => !button.classList.contains('mc-active'));
      const style = getComputedStyle(current);
      const before = getComputedStyle(current, '::before');
      const svg = getComputedStyle(current.querySelector('svg'));
      return {
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        boxShadow: style.boxShadow,
        decorWidth: parseFloat(before.width) || 0,
        svgFill: svg.fill,
        labelColor: getComputedStyle(current.querySelector('.mc-btn-label')).color,
        svgColor: svg.color,
        otherLabelColor: other ? getComputedStyle(other.querySelector('.mc-btn-label')).color : null,
        otherSvgColor: other ? getComputedStyle(other.querySelector('svg')).color : null,
      };
    });
    expect(active, 'one app bar item is marked as current').not.toBeNull();
    expect(active.background).toBe('rgba(0, 0, 0, 0)');
    expect(active.backgroundImage).toBe('none');
    expect(active.boxShadow).toBe('none');
    // На ::before живёт только волосяной сепаратор (1 px), никаких капсул/плиток.
    expect(active.decorWidth).toBeLessThanOrEqual(2);
    expect(active.svgFill).toBe('none');
    expect(active.labelColor).not.toBe(active.otherLabelColor);
    expect(active.svgColor).not.toBe(active.otherSvgColor);

    // Раскрытая смета растёт из-под бара, а сам бар остаётся на месте.
    const barTopBefore = await nav.evaluate((el) => el.getBoundingClientRect().top);
    await page.locator('#calcCollapsedBar').click();
    await expect(page.locator('#calcCollapsedBar')).toHaveAttribute('aria-expanded', 'true');
    // Смета раскрывается 460 мс; ждём контракт, а не «сон»: кнопка заказа
    // обязана оказаться над баром (иначе её не нажать).
    await expect.poll(() => page.evaluate(() => {
      const bar = document.getElementById('mcNav').getBoundingClientRect();
      const add = document.querySelector('.calc-add-btn')?.getBoundingClientRect();
      return add ? Math.round(bar.top - add.bottom) : -9999;
    }), { timeout: 5000 }).toBeGreaterThanOrEqual(0);
    const opened = await page.evaluate(() => {
      const bar = document.getElementById('mcNav').getBoundingClientRect();
      const dock = document.getElementById('calcRightCol').getBoundingClientRect();
      const add = document.querySelector('.calc-add-btn')?.getBoundingClientRect();
      return {
        barTop: bar.top,
        dockLeft: dock.left,
        dockRight: dock.right,
        addBottom: add ? add.bottom : null,
        viewport: window.innerHeight,
      };
    });
    expect(Math.abs(opened.barTop - barTopBefore)).toBeLessThanOrEqual(1);
    expect(Math.abs(opened.dockLeft - metrics.bar.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(opened.dockRight - metrics.bar.right)).toBeLessThanOrEqual(1);
    expect(opened.addBottom).not.toBeNull();
    // Кнопка «Добавить в корзину» полностью над баром — её нельзя спрятать под ним.
    expect(opened.addBottom).toBeLessThanOrEqual(opened.barTop - 0.5);
    await page.screenshot({ path: proofPath(testInfo, 'mobile-price-dock'), fullPage: false });
  });
});

test.describe('forensic visual regressions', () => {
  test('mobile menu messenger labels keep compact typography and fit their cards', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.includes('mobile'), 'mobile-only regression');
    await applyTheme(page, 'light');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#burgerBtn').click();
    await expect(page.locator('#mobileMenu')).toHaveClass(/open/);
    const metrics = await page.locator('.mm-msg').evaluateAll((items) => items.map((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      return { fontSize: parseFloat(style.fontSize), width: box.width, textLeft: text.left, textRight: text.right, left: box.left, right: box.right };
    }));
    expect(metrics).toHaveLength(3);
    for (const item of metrics) {
      expect(item.fontSize).toBeLessThanOrEqual(16);
      expect(item.width).toBeGreaterThan(0);
      expect(item.textLeft).toBeGreaterThanOrEqual(item.left - 1);
      expect(item.textRight).toBeLessThanOrEqual(item.right + 1);
    }
  });

  test('homepage dark bento and About heading remain readable', async ({ page }) => {
    await applyTheme(page, 'dark');
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const segment = page.locator('.bento-seg').first();
    const inactive = page.locator('.bento-seg-opt:not(.active)').first();
    await expect(segment).toBeVisible();
    await expect(inactive).toBeVisible();

    const bento = await page.evaluate(() => {
      const seg = document.querySelector('.bento-seg');
      const opt = document.querySelector('.bento-seg-opt:not(.active)');
      return {
        foreground: getComputedStyle(opt).color,
        background: getComputedStyle(seg).backgroundColor,
      };
    });
    expect(contrastRatio(bento.foreground, bento.background)).toBeGreaterThanOrEqual(4.5);

    const heading = page.locator('.about-compact-block h3').first();
    await expect(heading).toBeVisible();
    const headingStyle = await heading.evaluate((el) => ({
      color: getComputedStyle(el).color,
      fill: getComputedStyle(el).webkitTextFillColor,
    }));
    expect(headingStyle.fill).not.toBe('rgba(0, 0, 0, 0)');
    const background = await effectiveBg(heading);
    expect(contrastRatio(headingStyle.color, background)).toBeGreaterThanOrEqual(4.5);
  });

  test('wedding editorial uses genuinely dark surfaces in dark theme', async ({ page }) => {
    await applyTheme(page, 'dark');
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const surfaces = await page.evaluate(() => {
      const read = (selector) => {
        const style = getComputedStyle(document.querySelector(selector));
        return { backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage };
      };
      return { panel: read('.bridal-panel'), mini: read('.bridal-mini'), step: read('.bridal-step') };
    });
    const darkEnough = (rgb) => {
      const values = (rgb.match(/\d+/g) || []).slice(0, 3).map(Number);
      return values.length === 3 && Math.max(...values) < 80;
    };
    expect(darkEnough(surfaces.panel.backgroundColor)).toBe(true);
    expect(surfaces.panel.backgroundImage).not.toContain('255, 255, 255');
    expect(darkEnough(surfaces.mini.backgroundColor)).toBe(true);
    expect(darkEnough(surfaces.step.backgroundColor)).toBe(true);
  });

  test('suburb hub defaults to light and exposes a persistent theme toggle', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => localStorage.removeItem('mc_theme'));
    await page.goto('/prigorody/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const toggle = page.locator('#themeToggleBtn');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('mc_theme'))).toBe('dark');
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('mc_theme'))).toBe('light');
  });

  test('suburb cart close is icon-only and meets the 44px target', async ({ page }) => {
    await page.goto('/prigorody/pushkin/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cart-close span')).toHaveCount(0);
    await page.evaluate(() => window.openCart());
    await expect(page.locator('.cart-drawer')).toHaveClass(/open/);
    const close = page.locator('.cart-close');
    await expect.poll(async () => close.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
    await expect.poll(async () => close.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  });

  test('meringue map-review labels are not visually clipped', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.includes('mobile'), 'mobile clipping regression');
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    const links = page.locator('a.btn-ghost').filter({ hasText: /Яндекс Карты|Google Maps/ });
    await expect(links).toHaveCount(2);
    const fits = await links.evaluateAll((items) => items.map((el) => {
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const content = range.getBoundingClientRect();
      return content.left >= box.left - 1 && content.right <= box.right + 1;
    }));
    expect(fits).toEqual([true, true]);
  });

  test('privacy analytics CTA fits and opens its dialog', async ({ page }) => {
    await page.goto('/privacy/', { waitUntil: 'domcontentloaded' });
    const button = page.getByRole('button', { name: 'Открыть настройки аналитики' });
    await expect(button).toBeVisible();
    const fits = await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const content = range.getBoundingClientRect();
      return content.left >= box.left - 1 && content.right <= box.right + 1;
    });
    expect(fits).toBe(true);
    await button.click();
    await expect(page.locator('.mc-consent-dialog')).toBeVisible();
  });
});

/* Цвета наведения раньше задавались светлым золотом и слоновой костью без оглядки
   на тему: на кремовом фоне слово под курсором исчезало (до 1.0:1). */
// Подложка с учётом полупрозрачных слоёв: effectiveBg принимает rgba(…, .04) за сплошной цвет.
const paintedBg = (locator) => locator.evaluate((el) => {
  const layers = [];
  for (let node = el; node; node = node.parentElement) {
    const [r, g, b, a = 1] = getComputedStyle(node).backgroundColor.match(/[\d.]+/g).map(Number);
    layers.push([r, g, b, a]);
    if (a === 1) break;
  }
  const mixed = layers.reverse().reduce((under, [r, g, b, a]) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)), [255, 255, 255]);
  return `rgb(${mixed.map(Math.round).join(', ')})`;
});

test.describe('text stays readable under the pointer', () => {
  const targets = [
    ['/', '#card-1', '#card-1 h3'],
    ['/bento-torty/', '.lp-related a', '.lp-related a'],
    ['/meringue-roll/', '#composition .ingredient', '#composition .ingredient-name'],
    ['/meringue-roll/', '#composition .ingredient', '#composition .ingredient-desc'],
    ['/meringue-roll/', '.feature-title', '.feature-title'],
    ['/meringue-roll/', '.footer-col-title', '.footer-col-title'],
    ['/certificates/', '.trust-cta', '.trust-cta'],
    ['/404.html', '.btn-home', '.btn-home'],
    ['/call/', '.back a', '.back a'],
  ];
  for (const theme of ['light', 'dark']) {
    test(`${theme}: hovered text keeps 4.5:1`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.includes('mobile'), 'hover needs a pointer');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await applyTheme(page, theme);
      let current = '';
      for (const [route, hovered, text] of targets) {
        if (route !== current) await page.goto(route, { waitUntil: 'domcontentloaded' });
        current = route;
        if (route === '/') await page.locator('#catalog').scrollIntoViewIfNeeded();
        const label = page.locator(text).first();
        await label.scrollIntoViewIfNeeded();
        await label.hover();
        await expect(page.locator(`${hovered}:hover`).first(), `${route} ${hovered} is hovered`).toBeAttached();
        await expect.poll(async () => contrastRatio(
          await label.evaluate((el) => getComputedStyle(el).color), await paintedBg(label),
        ), { message: `${route} ${text}` }).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

test('dark slider dots do not paint their 24px tap area', async ({ page }) => {
  await applyTheme(page, 'dark');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#catalog').scrollIntoViewIfNeeded();
  const dots = page.locator('#card-1 .slide-dots .dot');
  await dots.first().waitFor({ state: 'attached' });
  const painted = await dots.evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).backgroundColor));
  expect(new Set(painted)).toEqual(new Set(['rgba(0, 0, 0, 0)']));
});

test('legal line in the roll footer is readable by day on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await applyTheme(page, 'light');
  await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
  const legal = page.locator('.footer-bottom > span').last();
  await expect(legal).toContainText('ИНН');
  const surface = await page.locator('.site-footer').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(contrastRatio(await legal.evaluate((el) => getComputedStyle(el).color), surface)).toBeGreaterThanOrEqual(4.5);
});

test('narrow phones show service pages in full, with one main landmark', async ({ page }) => {
  await applyTheme(page, 'light');
  for (const route of ['/call/', '/privacy/', '/prigorody/', '/404.html', '/certificates/', '/meringue-roll/']) {
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(route, { waitUntil: 'load' });
      await expect(page.locator('main')).toHaveCount(1);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('main a, main button, main h1, main p')]
        .filter((el) => { const box = el.getBoundingClientRect(); return box.width > 0 && (box.right > innerWidth + 1 || box.left < -1); })
        .map((el) => `${el.tagName}.${el.className}`));
      expect(clipped, `${route} at ${width}px`).toEqual([]);
      if (['/call/', '/privacy/', '/prigorody/', '/404.html'].includes(route)) {
        // body — потому что overflow:hidden у html прячет переполнение от его scrollWidth.
        expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)), `${route} at ${width}px`).toBeLessThanOrEqual(width);
      }
    }
  }
});

test('information pages use brand links and one FAQ marker instead of browser defaults', async ({ page }) => {
  await applyTheme(page, 'light');
  for (const route of ['/otzyvy/', '/o-konditere/', '/dostavka-i-oplata/', '/zakazat-tort-spb/', '/bento-torty/']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    const defaults = await page.evaluate(() => ({
      blue: [...document.querySelectorAll('main p a, main li a')]
        .filter((a) => getComputedStyle(a).color === 'rgb(0, 0, 238)').map((a) => a.textContent.trim()),
      markers: [...document.querySelectorAll('.lp-faq-item summary')]
        .filter((s) => getComputedStyle(s).listStyleType !== 'none').length,
      small: [...document.querySelectorAll('.lp-faq-item summary')]
        .filter((s) => s.getBoundingClientRect().height < 44).length,
    }));
    expect(defaults, route).toEqual({ blue: [], markers: 0, small: 0 });
  }
});
