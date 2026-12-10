const { test, expect } = require('@playwright/test');

function contrastRatio(fg, bg) {
  const luminance = ([r, g, b]) => {
    const linear = [r, g, b].map((value) => {
      const channel = value / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function assertContrast(page, selector, minimum = 4.5) {
  const samples = await page.locator(selector).evaluateAll((elements) => {
    const parse = (value) => {
      const match = value.match(/rgba?\(([^)]+)\)/i);
      if (!match) return [0, 0, 0, 0];
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    };

    const composite = (front, back) => {
      const alpha = front[3] + back[3] * (1 - front[3]);
      if (alpha === 0) return [255, 255, 255, 0];
      return [
        (front[0] * front[3] + back[0] * back[3] * (1 - front[3])) / alpha,
        (front[1] * front[3] + back[1] * back[3] * (1 - front[3])) / alpha,
        (front[2] * front[3] + back[2] * back[3] * (1 - front[3])) / alpha,
        alpha,
      ];
    };

    const backgroundFor = (element) => {
      const layers = [];
      let node = element;
      while (node) {
        const style = getComputedStyle(node);
        let color = parse(style.backgroundColor);
        // Фон может быть нарисован градиентом (background-image) при прозрачном
        // background-color — тогда берём первый цветовой стоп.
        if (color[3] === 0 && /gradient\(/i.test(style.backgroundImage)) {
          color = parse(style.backgroundImage);
        }
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 0.999) break;
        node = node.parentElement;
      }
      let result = [255, 255, 255, 1];
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        result = composite(layers[index], result);
      }
      return result;
    };

    return elements.map((element) => {
      const style = getComputedStyle(element);
      const foreground = parse(style.color);
      const background = backgroundFor(element);
      return {
        text: (element.textContent || '').trim().slice(0, 80),
        foreground: foreground.slice(0, 3),
        background: background.slice(0, 3),
        opacity: Number.parseFloat(style.opacity || '1'),
      };
    });
  });

  expect(samples.length, `Expected ${selector} to resolve at least one element`).toBeGreaterThan(0);
  for (const sample of samples) {
    expect(sample.opacity, `${selector} (${sample.text}) must not dilute contrast with opacity`).toBe(1);
    const ratio = contrastRatio(sample.foreground, sample.background);
    expect(
      ratio,
      `${selector} (${sample.text}) contrast ${ratio.toFixed(2)}:1, foreground ${sample.foreground.join(',')}, background ${sample.background.join(',')}`,
    ).toBeGreaterThanOrEqual(minimum);
  }
}

async function useLightTheme(page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('mc_theme', 'light'); } catch (_) {}
  });
}

test.describe('production-measured contrast regressions', () => {
  test.beforeEach(async ({ page }) => {
    await useLightTheme(page);
  });

  test('homepage measured contrast debt stays WCAG AA', async ({ page }) => {
    await page.goto('/');
    const selectors = [
      '.hero .btn-primary.btn-primary--hero',
      '.about-compact-block p',
      '.vstrip-label span',
      '.calc-opt.selected .opt-label',
      '#calcWeightVal',
      '#fillDescText',
      '.geo-section > .container > p',
      '.cb-section-label span',
      '.cb-ftab:not(.cb-on)',
      '.cb-fl-name',
      '.cb-gluten-badge',
      '.cb-occ-name',
      '.site-footer .footer-col--brand p.wave-text .w',
      '.site-footer .footer-col h4',
      '.site-footer .footer-address',
      '#calcFill .calc-opt:not(.selected) .opt-label',
    ];
    for (const selector of selectors) await assertContrast(page, selector);
  });

  test.describe('dark hero trust caption contrast', () => {
    for (const width of [769, 900, 1024, 1150, 1440, 1920]) {
      test(`${width}px: dark hero trust caption stays WCAG AA without layout overflow`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(() => { localStorage.setItem('mc_theme', 'dark'); });
        await page.goto('/');
        const caption = page.locator('.hero-trust-count');
        await expect(caption).toBeVisible();
        await assertContrast(page, '.hero-trust-count');
        const bounds = await caption.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const parent = element.parentElement.getBoundingClientRect();
          return { right: rect.right, parentRight: parent.right };
        });
        expect(bounds.right).toBeLessThanOrEqual(bounds.parentRight + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      });
    }
  });

  test('about-page primary CTAs stay WCAG AA', async ({ page }) => {
    await page.goto('/o-konditere/');
    await assertContrast(page, '.info-btn-primary');
  });

  // Те же кнопки стоят ещё на двух страницах, и цвет им задавал не
  // style.css, а локальное правило одной страницы. На /otzyvy/ его не было:
  // белый на золотом давал 2.70:1. Проверяем все три.
  test('gold primary CTAs stay readable on every page that uses them', async ({ page }) => {
    for (const route of ['/otzyvy/', '/dostavka-i-oplata/']) {
      await page.goto(route);
      await assertContrast(page, '.info-btn-primary');
    }
  });

  // Проверка предупреждающих CTA Гатчины (.btn-primary.btn-warn) здесь
  // намеренно отсутствует: этот блок и его класс были удалены из шаблона
  // пригородов в сентябре 2026, целей для проверки больше нет. Если такой
  // блок вернётся — вернуть и проверку, иначе страж будет падать на пустом
  // селекторе и мешать, как это было при восстановлении теста.
});


test.describe('catalog secondary-copy contrast across themes and widths', () => {
  for (const route of ['/', '/prigorody/gatchina/']) {
    for (const width of [390, 600, 900]) {
      for (const theme of ['light', 'dark']) {
        test(route + ' ' + width + 'px ' + theme + ': captions and order conditions meet WCAG AA', async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.addInitScript((preferredTheme) => {
            localStorage.setItem('mc_theme', preferredTheme);
          }, theme);
          await page.goto(route);
          await page.locator('#catalog').scrollIntoViewIfNeeded();
          await expect(page.locator('#catalogGrid .product-card')).toHaveCount(6);
          await assertContrast(page, '#catalogGrid .product-card .product-info .desc');
          await assertContrast(page, '#catalogGrid .product-card .product-info .min-order');
        });
      }
    }
  }
});

/* r35: в тёмной теме завершённый шаг корзины получал светлый фон и белый текст —
   цифра исчезала (1.0:1). Плюс активный шаг был белым на золоте (2.6:1).
   Держим оба состояния читаемыми в обеих темах. */
test.describe('cart step indicator contrast', () => {
  for (const theme of ['light', 'dark']) {
    test(theme + ': completed and active cart steps stay readable', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.addInitScript((preferredTheme) => {
        localStorage.setItem('mc_theme', preferredTheme);
        localStorage.setItem('milovicake_cart', JSON.stringify({
          '1:regular:Микс ягод:Базовый декор': { qty: 2, mode: 'regular', fill: 'Микс ягод', decor: 'Базовый декор', decorAdd: 0 },
        }));
      }, theme);
      await page.goto('/');
      await page.evaluate(() => { if (typeof openCart === 'function') openCart(); });
      await expect(page.locator('#cartDrawer .cart-item').first()).toBeVisible();
      await page.evaluate(() => window.navigateToStep(2));
      await expect(page.locator('.cart-step.active .cart-step-dot')).toHaveText('2');
      // У кружка есть transition на цвет: сразу после смены шага computed color
      // ещё интерполируется, и замер ловит середину перехода.
      await expect.poll(async () => page.evaluate(() => {
        const el = document.querySelector('.cart-step.active .cart-step-dot');
        const cs = getComputedStyle(el);
        return cs.color + '|' + cs.backgroundColor;
      })).toMatch(/\)\|rgb/);
      await page.waitForTimeout(450);
      await assertContrast(page, '.cart-step.done .cart-step-dot', 4.5);
      await assertContrast(page, '.cart-step.active .cart-step-dot', 4.5);
    });
  }
});

/* r35: в тёмной теме каждый шаг корзины получал карточку (--card-bg + рамка),
   которых нет в светлой, и под точками появлялись три посторонних блока.
   Шаги должны быть одной и той же «плоской» конструкцией в обеих темах. */
test.describe('cart steps stay flat in both themes', () => {
  for (const theme of ['light', 'dark']) {
    test(theme + ': cart steps have no card background', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.addInitScript((preferredTheme) => {
        localStorage.setItem('mc_theme', preferredTheme);
        localStorage.setItem('milovicake_cart', JSON.stringify({
          '1:regular:Микс ягод:Базовый декор': { qty: 2, mode: 'regular', fill: 'Микс ягод', decor: 'Базовый декор', decorAdd: 0 },
        }));
      }, theme);
      await page.goto('/');
      await page.evaluate(() => { if (typeof openCart === 'function') openCart(); });
      await expect(page.locator('#cartDrawer .cart-item').first()).toBeVisible();
      const backgrounds = await page.locator('.cart-step').evaluateAll((elements) => elements.map((el) => getComputedStyle(el).backgroundColor));
      expect(backgrounds.length).toBe(3);
      for (const bg of backgrounds) expect(bg).toBe('rgba(0, 0, 0, 0)');
    });
  }
});
