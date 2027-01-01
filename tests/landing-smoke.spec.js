const { test, expect } = require('@playwright/test');
const { productionTest, productionURL } = require('./analytics-origin.fixture.cjs');

// Consent-granted visual smoke cases run on localhost. Block real provider
// hosts at the context boundary so CI cannot write synthetic GA4/Yandex data
// even if the production-origin guard regresses.
const ANALYTICS_PROVIDER_URL = /^(?:https:\/\/(?:[a-z0-9-]+\.)*(?:googletagmanager\.com|google-analytics\.com|doubleclick\.net)\/|https:\/\/mc\.yandex\.(?:ru|com)\/)/i;
test.beforeEach(async ({ page }) => {
  await page.context().route(ANALYTICS_PROVIDER_URL, route => route.abort('blockedbyclient'));
});

async function weddingWhatsAppUrl(page) {
  const link = page.locator('#wedBrief .btn-hero-wa');
  const generic = new URL(await link.getAttribute('href'));
  expect(generic.hostname).toBe('wa.me');
  expect(generic.searchParams.get('text')).toContain('Дата свадьбы: ___');
  expect(generic.searchParams.get('text')).not.toContain('Предпочтительный стиль:');
  expect(generic.searchParams.get('text')).not.toContain('Интересует дегустационный сет');
  await page.evaluate(() => {
    window.__wedPreviousOpen = window.open;
    window.__wedActualUrl = null;
    window.open = url => { window.__wedActualUrl = url; return { opener: null }; };
  });
  try {
    await link.click();
    const actual = await page.evaluate(() => window.__wedActualUrl);
    expect(actual).toBeTruthy();
    return actual;
  } finally {
    await page.evaluate(() => { window.open = window.__wedPreviousOpen; delete window.__wedPreviousOpen; });
  }
}

async function contrastOnBackground(locator, backgroundSelector, overlaySelector = null) {
  return locator.evaluate((element, selectors) => {
    const channels = (color) => {
      const values = color.match(/[\d.]+/g).map(Number);
      return [values[0], values[1], values[2], values.length > 3 ? values[3] : 1];
    };
    const blend = (front, back, opacity = 1) => {
      const alpha = front[3] * opacity;
      return front.slice(0, 3).map((value, index) => value * alpha + back[index] * (1 - alpha)).concat(1);
    };
    const luminance = (color) => color.slice(0, 3).map((value) => {
      value /= 255;
      return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const background = element.closest(selectors.background);
    if (!background) throw new Error(`Missing background ancestor ${selectors.background}`);
    let back = channels(getComputedStyle(background).backgroundColor);
    if (selectors.overlay) back = blend(channels(getComputedStyle(element.closest(selectors.overlay)).backgroundColor), back);
    const style = getComputedStyle(element);
    const foreground = blend(channels(style.color), back, Number(style.opacity));
    const a = luminance(foreground);
    const b = luminance(back);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, { background: backgroundSelector, overlay: overlaySelector });
}

test('theme choice keeps browser chrome, controls and navigation synchronized', { tag: '@pages-artifact' }, async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const assertTheme = async (theme) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', theme);
    await expect(html).toHaveCSS('color-scheme', theme);
    const meta = page.locator('meta[name="theme-color"]');
    await expect(meta).toHaveCount(1);
    expect(await meta.getAttribute('media')).toBeNull();
    await expect(meta).toHaveAttribute('content', await meta.getAttribute('data-' + theme));
    for (const button of await page.locator('#themeToggleBtn, .lp-theme-toggle').all()) {
      await expect(button).toHaveAttribute('aria-label',
        theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
    }
    for (const button of await page.locator('[data-theme-set]').all()) {
      await expect(button).toHaveAttribute('aria-pressed',
        String(await button.getAttribute('data-theme-set') === theme));
    }
  };
  await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
  await assertTheme('dark');
  expect(await page.evaluate(() => localStorage.getItem('mc_theme'))).toBeNull();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await assertTheme('light');
  if (await page.locator('#themeToggleBtn').isVisible()) {
    await page.locator('#themeToggleBtn').click();
  } else {
    await page.locator('#burgerBtn').click();
    await page.locator('#mobileMenu [data-theme-set="dark"]').click();
  }
  await assertTheme('dark');
  expect(await page.evaluate(() => localStorage.getItem('mc_theme'))).toBe('dark');
  await page.goto('/prigorody/', { waitUntil: 'domcontentloaded' });
  await assertTheme('dark');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(14, 9, 5)');
  await page.locator('#themeToggleBtn').click();
  await assertTheme('light');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await assertTheme('light');
  await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
  await assertTheme('light');
  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await assertTheme('light');
  await page.locator('.lp-theme-toggle').click();
  await assertTheme('dark');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await assertTheme('dark');
});

test.describe('homepage mobile poster format selection', () => {
  test.use({serviceWorkers:'block'});
  test('homepage mobile LCP poster selects AVIF and preserves WebP and JPEG fallbacks', async ({page, request, browserName}) => {
    const viewport = page.viewportSize();
    test.skip(!viewport || viewport.width > 768, 'mobile-only hero poster contract');
    const requested = [];
    const responses = [];
    const isPoster = url => /^\/img\/hero-poster-cake\.(?:avif|webp|jpg)$/.test(new URL(url).pathname);
    page.on('request', req => {
      if (isPoster(req.url())) requested.push(new URL(req.url()).pathname);
    });
    page.on('response', res => {
      if (isPoster(res.url())) responses.push(res);
    });
    await page.goto('/', {waitUntil:'domcontentloaded'});
    const picture = page.locator('.hero-art picture');
    const sources = picture.locator('source');
    await expect(sources).toHaveCount(2);
    await expect(sources.nth(0)).toHaveAttribute('type', 'image/avif');
    await expect(sources.nth(0)).toHaveAttribute('srcset', 'img/hero-poster-cake.avif');
    await expect(sources.nth(1)).toHaveAttribute('type', 'image/webp');
    await expect(sources.nth(1)).toHaveAttribute('srcset', 'img/hero-poster-cake.webp?v=20261116r22');
    const image = picture.locator('img');
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src', 'img/hero-poster-cake.jpg?v=20261116r22');
    await expect(image).toHaveAttribute('width', '790');
    await expect(image).toHaveAttribute('height', '1087');
    await expect(image).toHaveAttribute('fetchpriority', 'high');
    await expect(image).toHaveAttribute('decoding', 'async');
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(790);
    await expect.poll(() => image.evaluate(img => img.naturalHeight)).toBe(1087);
    await page.waitForLoadState('load');
    const selected = await image.evaluate(img => new URL(img.currentSrc).pathname);
    expect(selected).toMatch(/^\/img\/hero-poster-cake\.(?:avif|webp|jpg)$/);
    if (browserName === 'chromium') expect(selected).toBe('/img/hero-poster-cake.avif');
    expect(requested).toEqual([selected]);
    expect(responses).toHaveLength(1);
    expect(responses[0].status()).toBe(200);
    const formats = [['avif','image/avif'], ['webp','image/webp'], ['jpg','image/jpeg']];
    for (const [ext, mime] of formats) {
      const response = await request.get('/img/hero-poster-cake.' + ext);
      expect(response.ok(), ext + ' asset must remain available').toBe(true);
      expect(response.headers()['content-type']).toContain(mime);
      if (ext === 'avif' && selected !== '/img/hero-poster-cake.avif') {
        // A fallback is valid only when this engine cannot decode the actual AVIF.
        const data = 'data:image/avif;base64,' + (await response.body()).toString('base64');
        const decodable = await page.evaluate(async src => {
          const probe = new Image();
          probe.src = src;
          try { await probe.decode(); return probe.naturalWidth > 0; }
          catch { return false; }
        }, data);
        expect(decodable, 'AVIF-capable engine must select the preferred source').toBe(false);
      }
    }
  });
});

const pages = [
  { path: '/zakazat-tort-spb/', h1: /Заказать торт в СПб/i },
  { path: '/tort-s-dostavkoy/', h1: /Торт с доставкой/i },
  { path: '/tort-na-den-rozhdeniya/', h1: /Торт на день рождения/i },
  { path: '/bento-torty/', h1: /Бенто-торты/i },
  { path: '/detskie-torty/', h1: /Детские торты/i },
  { path: '/svadebnye-torty/', h1: /Свадебные торты/i },
  { path: '/o-konditere/', h1: /О кондитере/i },
  { path: '/dostavka-i-oplata/', h1: /Доставка и оплата/i },
  { path: '/otzyvy/', h1: /Отзывы клиентов/i },
];

test.describe('new SEO landing pages', () => {
  for (const pageInfo of pages) {
    test(`${pageInfo.path} renders cleanly`, async ({ page }) => {
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (error) => consoleErrors.push(error.message));

      await page.goto(pageInfo.path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('h1')).toContainText(pageInfo.h1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${pageInfo.path.replace(/\//g, '\\/')}$`));
      await expect(page.locator('.landing-footer')).toBeVisible();
      await expect(page.locator('.landing-footer')).toContainText('Пн, 10:00–22:00 · Вт–Сб, 10:00–21:00');
      await expect(page.locator('body')).not.toContainText('Пн–Вс');

      // The page may contain a deliberately hidden popup-block recovery link.
      const wa = page.locator('a[href*="wa.me"]:visible').first();
      await expect(wa).toBeVisible();
      await expect(wa).toHaveAttribute('href', /wa\.me\/79119038886/);

      const jsonLdCount = await page.locator('script[type="application/ld+json"]').count();
      expect(jsonLdCount).toBeGreaterThanOrEqual(1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(4);

      const seriousConsoleErrors = consoleErrors.filter((text) =>
        !/favicon|Failed to load resource|net::ERR|mc\.yandex|googletagmanager|googleapis|gstatic/i.test(text)
      );
      expect(seriousConsoleErrors).toEqual([]);
    });
  }
});

test.describe('commercial landing videos', () => {
  const landings = [
    { path: '/zakazat-tort-spb/', videos: 1 },
    { path: '/tort-s-dostavkoy/', videos: 1 },
    { path: '/tort-na-den-rozhdeniya/', videos: 2 },
    { path: '/bento-torty/', videos: 2 },
    { path: '/detskie-torty/', videos: 2 },
  ];

  for (const landing of landings) {
    test(`${landing.path} defers video until an accessible play action`, async ({ page }) => {
      const requests = [];
      page.on('request', (req) => {
        if (req.url().includes('/img/gallery/videos/')) requests.push(new URL(req.url()).pathname);
      });
      await page.goto(landing.path, { waitUntil: 'domcontentloaded' });
      const videos = page.locator('.lp-media-showcase video');
      const buttons = page.locator('.lp-media-showcase button.lp-media-play');
      await expect(videos).toHaveCount(landing.videos);
      await expect(buttons).toHaveCount(landing.videos);
      await videos.last().scrollIntoViewIfNeeded();
      await expect(buttons.first()).toBeVisible();
      await page.waitForTimeout(350);
      expect(requests).toEqual([]);
      for (let i = 0; i < landing.videos; i += 1) {
        await expect(videos.nth(i)).toHaveAttribute('preload', 'none');
        // `loading` у <video> нестандартен и не давал эффекта: отсрочку держат
        // preload="none" + постер + кнопка play. Тест запрещает возврат атрибута.
        await expect(videos.nth(i)).not.toHaveAttribute('loading', /lazy/);
        await expect(buttons.nth(i)).toHaveAttribute('aria-label', /^Смотреть видео: /);
      }
      const button = buttons.first();
      await button.focus();
      await expect(button).toBeFocused();
      expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
      await page.keyboard.press('Enter');
      await expect.poll(() => requests.length).toBeGreaterThan(0);
      const firstVideo = videos.first();
      const source = await firstVideo.locator('source').getAttribute('src');
      expect(requests.every((path) => path === source)).toBe(true);
      await expect(firstVideo).toHaveAttribute('controls', '');
      await expect(firstVideo).toBeFocused();
      await expect(button).toBeHidden();
      if (landing.videos > 1) await expect(videos.nth(1)).not.toHaveAttribute('controls', '');
    });
  }

  test('clicking the video poster still starts playback', async ({ page }) => {
    await page.goto('/zakazat-tort-spb/', { waitUntil: 'domcontentloaded' });
    const video = page.locator('.lp-media-showcase video');
    await video.click({ position: { x: 25, y: 25 } });
    await expect(video).toHaveAttribute('controls', '');
    await expect(video).toBeFocused();
    await expect(page.locator('.lp-media-showcase button.lp-media-play')).toBeHidden();
  });

  test('without JavaScript the poster retains native media controls', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      for (const landing of landings) {
        await page.goto(landing.path, { waitUntil: 'domcontentloaded' });
        const videos = page.locator('.lp-media-showcase video');
        const buttons = page.locator('.lp-media-showcase button.lp-media-play');
        await expect(videos).toHaveCount(landing.videos);
        for (let i = 0; i < landing.videos; i += 1) {
          await expect(videos.nth(i)).toHaveAttribute('controls', '');
          await expect(buttons.nth(i)).toBeHidden();
        }
      }
    } finally {
      await context.close();
    }
  });
});

test.describe('premium media blocks', () => {
  test('gallery labels and image sitemap describe the photographed work', async ({ page, request }) => {
    await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
    await page.locator('.gx-chip[data-filter="bento"]').click();
    const portrait = page.locator('[data-id="p08"]');
    await expect(portrait).toContainText('Торт с портретом и надписью');
    if (await page.evaluate(() => matchMedia('(hover: none)').matches)) {
      // A tap can leave :hover stuck on the card under the filter; peers must remain sharp.
      await expect.poll(() => portrait.evaluate(card => getComputedStyle(card).filter)).not.toContain('blur(');
      await expect.poll(() => page.locator('[data-id="p12"]').evaluate(card => getComputedStyle(card).filter)).not.toContain('blur(');
    }
    // Desktop hover retains its original rule; the source contract checks its
    // fine-pointer media gate without racing the filter's smooth scrolling.
    await page.locator('.gx-chip[data-filter="meringue"]').click();
    await expect(page.locator('[data-id="p17"]')).toContainText('Срез меренгового рулета');
    await page.locator('.gx-chip[data-filter="pavlova"]').click();
    await expect(page.locator('[data-id="p17"]')).toHaveCount(0);

    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<image:title>Светлый свадебный торт</image:title>');
    expect(sitemap).toContain('<image:title>Золотой торт с фактурным декором</image:title>');
    expect(sitemap).not.toContain('Свадебный торт с живыми цветами, СПб');
  });

  test('wedding page has the concept collection and real portfolio media', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.wed-collection')).toBeVisible();
    await expect(page.locator('.wed-collection-card')).toHaveCount(4);
    await expect(page.locator('.wed-collection-note')).toContainText('не фотографии выполненных заказов');
    await expect(page.locator('.bridal-route')).toBeVisible();
    await expect(page.locator('.bridal-callout')).toBeVisible();
    const realMedia = page.locator('.lp-media-showcase');
    await expect(realMedia).toBeVisible();
    await expect(realMedia.locator('img, video')).toHaveCount(2);
    await expect(realMedia).toContainText('разные торты');
    await expect(realMedia.locator('img[src*="wedding-blush"], img[src*="wedding-table"]')).toHaveCount(0);
    const gallery = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)
      ['@graph'].find((item) => item['@type'] === 'ImageGallery'));
    expect(gallery.image.map((item) => new URL(item.contentUrl).pathname)).toEqual(['/img/gallery/gallery-11.webp']);
    await expect(page.locator('.wed-hero + .wed-proof')).toHaveCount(1);
    await expect(page.locator('video source[src*="video-12-wedding-heart.webm"]')).toHaveCount(1);
    await expect(realMedia.locator('source[type="video/mp4"]')).toHaveAttribute('src', '/img/gallery/videos/video-12-wedding-heart.mp4');
    await expect(realMedia.locator('video')).toHaveAttribute('poster', '/img/gallery/video-12-wedding-heart-poster.webp');
    await expect(page.locator('img[src*="gallery-11.webp"]').first()).toBeVisible();
  });


  test('wedding contacts use two intentional three-channel panels with branded labels', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    for (const place of ['hero', 'final']) {
      const group = page.locator('.wed-messenger-contact--' + place);
      await expect(group).toHaveCount(1);
      await expect(group.locator('a')).toHaveCount(3);
      const links = group.locator('a');
      await expect(links.nth(0)).toHaveAttribute('href', /^https:\/\/wa\.me\/79119038886\?text=/);
      await expect(links.nth(1)).toHaveAttribute('href', 'https://t.me/milovi_cake');
      await expect(links.nth(2)).toHaveAttribute('href', 'https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs');
      for (const [i, label] of ['Написать в WhatsApp','Написать в Telegram','Написать в MAX'].entries()) {
        await expect(links.nth(i)).toHaveAttribute('aria-label', label);
        await expect(links.nth(i)).toHaveAttribute('rel', /noopener/);
        await expect(links.nth(i).locator('.wed-contact-brand-name')).toBeVisible();
      }
      const ids = await group.locator('path[id]').evaluateAll(nodes => nodes.map(node => node.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
    await expect(page.locator('.lp-final .wed-contact-links')).toHaveCount(0);
    await expect(page.locator('#wedBrief .wed-brief-contact')).toHaveCount(1);
    const desktop = page.locator('.wed-messenger-contact--hero a').first();
    await desktop.focus();
    await expect(desktop).toBeFocused();
    expect(await desktop.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
  });

  test('wedding brand glyphs are authentic and cards use a restrained premium treatment', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    for (const area of ['hero', 'final']) {
      const group = page.locator('.wed-messenger-contact--' + area);
      await expect(group.locator('a')).toHaveCount(3);
      await expect(group.locator('svg text.hero-flat-text')).toHaveCount(3);
      await expect(group.locator('svg textPath, svg .hero-ring-text, svg circle')).toHaveCount(0);
      for (const link of await group.locator('a').all()) {
        const base = await link.evaluate(el => {
          const style=getComputedStyle(el);
          return {background:style.backgroundColor,border:parseFloat(style.borderTopWidth),
            radius:parseFloat(style.borderTopLeftRadius),w:el.getBoundingClientRect().width};
        });
        expect(base.background).not.toBe('rgba(0, 0, 0, 0)');
        expect(base.border).toBeGreaterThan(0);
        expect(base.radius).toBeGreaterThanOrEqual(12);
        expect(base.radius).toBeLessThanOrEqual(16);
        expect(base.w).toBeGreaterThanOrEqual(44);
      }
    }
    const whatsapp=page.locator('.wed-messenger-contact--hero a').first();
    await whatsapp.focus();
    await expect(whatsapp.locator('.wed-contact-brand-name')).toBeVisible();
    await expect(whatsapp).toBeFocused();
  });

  test('wedding three-channel cards use consistent and spacious geometry without duplicate CTA strips', async ({page}) => {
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
    for(const area of ['hero','final']){
      const group=page.locator('.wed-messenger-contact--'+area+' .wed-contact-links');
      await expect(group.locator('a')).toHaveCount(3);
      const rects=await group.locator('a').evaluateAll(links=>links.map(a=>{
        const r=a.getBoundingClientRect(),g=a.querySelector('svg').getBoundingClientRect();
        return {left:r.left,right:r.right,hit:Math.min(r.width,r.height),glyph:Math.max(g.width,g.height)};
      }));
      expect(rects.every(r=>r.hit>=44&&r.glyph>=38)).toBe(true);
      expect(Math.abs((rects[1].left-rects[0].right)-(rects[2].left-rects[1].right))).toBeLessThanOrEqual(2);
      expect(rects[1].left-rects[0].right).toBeGreaterThanOrEqual(5);
    }
    await expect(page.locator('.wed-messenger-contact')).toHaveCount(2);
    const mobilePage=page;
    await mobilePage.setViewportSize({width:390,height:844});
    const groups=mobilePage.locator('.wed-messenger-contact');
    await expect(groups).toHaveCount(2);
    for(const group of await groups.all()){
      const positions=await group.locator('a').evaluateAll(els=>els.map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})));
      expect(positions.every(p=>p.width>=44&&p.height>=44)).toBe(true);
    }
  });

  test('wedding messenger links fit mobile widths and reduced-motion remains static', async ({ page }) => {
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      for (const place of ['hero', 'final']) {
        const group = page.locator('.wed-messenger-contact--' + place);
        await group.scrollIntoViewIfNeeded();
        const dimensions = await group.evaluate(el => ({
          viewport: innerWidth, right: el.getBoundingClientRect().right,
          left: el.getBoundingClientRect().left,
          minSize: Math.min(...Array.from(el.querySelectorAll('a')).map(a => Math.min(a.getBoundingClientRect().width, a.getBoundingClientRect().height)))
        }));
        expect(dimensions.left).toBeGreaterThanOrEqual(-1);
        expect(dimensions.right).toBeLessThanOrEqual(width+1);
        expect(dimensions.minSize).toBeGreaterThanOrEqual(44);
      }
      // Responsive content may settle across frames after a viewport change; fail if overflow persists.
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        { timeout: 2500, intervals: [50, 100, 200] }).toBeLessThanOrEqual(1);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    const link = page.locator('.wed-messenger-contact--hero a').first();
    await link.hover();
    expect(await link.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  });

  test('wedding superhero cake is a distinct card with honest provenance and responsive assets', async ({ page, request }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const card = page.locator('#wedStyles .lp-card').nth(1);
    await expect(card).toContainText('Многоярусный торт с характером');
    await expect(card).toContainText('свадебный фон на фото — художественная визуализация');
    await expect(card.locator('img')).toHaveAttribute('src', '/img/wedding-superhero-couple.webp');
    await expect(card.locator('img')).toHaveAttribute('alt', /свадебном фоне/);
    await expect(card.locator('img')).toHaveAttribute('loading', 'lazy');
    const responsiveSources = await card.locator('source[type="image/avif"]').getAttribute('srcset');
    expect(responsiveSources).toContain('/img/wedding-superhero-couple-sm.avif 480w');
    await expect(page.locator('.wed-collection-card')).toHaveCount(4);
    await expect(page.locator('img[src*="wedding-style-golden-atelier.webp"]')).toHaveCount(1);
    for (const file of ['/img/wedding-superhero-couple-sm.avif', '/img/wedding-superhero-couple.avif', '/img/wedding-superhero-couple.webp']) {
      const response = await request.get(file);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type'].startsWith('image/')).toBe(true);
    }
    const schemaProduct = await page.evaluate(() => {
      const data = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
      const list = data['@graph'].find(item => item['@type'] === 'ItemList');
      return list.itemListElement.find(item => item.item.name === 'Многоярусный торт с характером')?.item;
    });
    expect(schemaProduct.image).toBe('https://milovicake.ru/img/wedding-superhero-couple.webp');
    expect(schemaProduct.description).toContain('художественная визуализация');
  });


  test('wedding dessert card honestly labels styled cupcakes and serves responsive assets', async ({ page, request }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const card = page.locator('#wedStyles .lp-card').nth(2);
    await expect(card).toContainText('Визуализация оформления');
    await expect(card.getByRole('link', { name: 'меренговые рулеты' })).toHaveAttribute('href', '/meringue-roll/');
    await expect(card).toContainText('Павлова');
    await expect(card).toContainText('художественный вариант свадебной подачи');
    await expect(card.locator('img')).toHaveAttribute('src', '/img/wedding-cupcakes-styled.webp');
    await expect(card.locator('img')).toHaveAttribute('alt', /Художественная свадебная визуализация/);
    const responsive = await card.locator('source[type="image/avif"]').getAttribute('srcset');
    expect(responsive).toContain('wedding-cupcakes-styled-sm.avif 480w');
    expect(responsive).toContain('wedding-cupcakes-styled.avif 720w');
    await expect(page.locator('#wedStyles img[src*="wedding-table"]')).toHaveCount(0);
    const detail = page.locator('.wed-collection-detail');
    await expect(detail.locator('img')).toHaveAttribute('src', '/img/wedding-roulade-detail.webp');
    await expect(detail.locator('.wed-collection-kicker')).toHaveText('Визуализация');
    await expect(detail.locator('img')).toHaveAttribute('alt', /Художественная визуализация/);
    await expect(detail.locator('source')).toHaveAttribute('srcset', /wedding-roulade-detail-sm\.avif 800w/);
    await expect(detail.locator('a')).toHaveAttribute('href', '#wedStyles');
    await expect(page.locator('img[src*="wedding-style-pure-ivory.webp"]')).toHaveCount(1);
    for (const file of [
      '/img/wedding-cupcakes-styled-sm.avif',
      '/img/wedding-cupcakes-styled.avif',
      '/img/wedding-cupcakes-styled.webp',
      '/img/cupcakes.webp',
      '/img/meringue_roll_6.webp',
      '/img/pavlova.webp',
      '/img/wedding-roulade-detail-sm.avif',
      '/img/wedding-roulade-detail.avif',
      '/img/wedding-roulade-detail.webp',
    ]) {
      const response = await request.get(file);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type'].startsWith('image/')).toBe(true);
    }
    const schema = await page.evaluate(() => {
      const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
      return graph.find(item => item['@type'] === 'ItemList').itemListElement.find(item => item.item.name === 'Десерты к свадьбе').item;
    });
    expect(schema.image).toBe('https://milovicake.ru/img/wedding-cupcakes-styled.webp');
    expect(schema.description).toContain('Художественная визуализация');
  });

  test('real wedding photo uses a compact mobile source and the process clip stays portrait', async ({ page }) => {
    for (const width of [320, 390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      const photo = page.locator('.wed-proof-cake-visual img');
      await photo.scrollIntoViewIfNeeded();
      await expect.poll(() => photo.evaluate((img) => img.currentSrc)).toContain('/img/gallery/gallery-11-mobile.avif');
      const repeat = page.locator('#wedStyles img').first();
      await repeat.scrollIntoViewIfNeeded();
      await expect.poll(() => repeat.evaluate(img => img.currentSrc)).toBe(await photo.evaluate(img => img.currentSrc));
      const layout = await page.evaluate(() => {
        const video = document.querySelector('.wed-proof-video-frame video');
        const rect = video.getBoundingClientRect();
        return { ratio: rect.height / rect.width, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(layout.ratio).toBeGreaterThan(1.7);
      expect(layout.overflow).toBeLessThanOrEqual(1);
    }
  });

  test('wedding direct date links keep the form label below the desktop and mobile header', async ({ page }) => {
    for (const width of [320, 390, 900, 901, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/svadebnye-torty/#wedDateForm', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
      await expect.poll(() => page.evaluate(() => {
        const label = document.querySelector('#wedDateForm label').getBoundingClientRect();
        const header = document.querySelector('.lp-header').getBoundingClientRect();
        return label.top - header.bottom;
      }), { timeout: 4000 }).toBeGreaterThanOrEqual(12);
      const result = await page.evaluate(() => ({
        date: document.querySelector('#wedDate').getBoundingClientRect().top,
        headerBottom: document.querySelector('.lp-header').getBoundingClientRect().bottom,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(result.date).toBeGreaterThan(result.headerBottom);
      expect(result.overflow).toBeLessThanOrEqual(1);
    }
  });

  test('wedding portfolio link lands below the fixed header at every layout breakpoint', async ({ page }) => {
    for (const width of [320, 390, 861, 1536]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      // The first-paint content-visibility placeholder is not the final gallery layout.
      await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
      const portfolioLink = page.locator('.wed-collection-note a');
      await portfolioLink.scrollIntoViewIfNeeded();
      await portfolioLink.click();
      await expect(page).toHaveURL(/#mediaShowcaseTitle$/);
      await page.waitForFunction(() => Math.abs(document.querySelector('#mediaShowcaseTitle').getBoundingClientRect().top - 88) < 2);
      const offset = await page.evaluate(() => ({
        heading: document.querySelector('#mediaShowcaseTitle').getBoundingClientRect().top,
        header: document.querySelector('.lp-header').getBoundingClientRect().bottom,
      }));
      expect(offset.heading).toBeGreaterThanOrEqual(offset.header + 12);
    }
  });

  test('wedding video poster matches portfolio, gallery and metadata without native playback chrome', async ({page,request}) => {
    const poster='/img/gallery/video-12-wedding-heart-poster.webp';
    const description='Кондитер оформляет белый торт свежей малиной';
    const videoRequests=[];
    page.on('request',req=>{
      if(/\/video-12-wedding-heart\.(webm|mp4)(?:\?|$)/.test(req.url()))videoRequests.push(req.url());
    });
    await page.goto('/svadebnye-torty/',{waitUntil:'domcontentloaded'});
    const schemas=await page.locator('script[type="application/ld+json"]').allTextContents();
    const reel=schemas.map(JSON.parse).flatMap(schema=>schema['@graph']||[schema])
      .find(item=>item['@type']==='VideoObject' && item.contentUrl?.includes('video-12-wedding-heart.webm'));
    expect(reel.thumbnailUrl).toBe('https://milovicake.ru'+poster);
    expect(reel.name).toContain('малиной');
    expect(reel.description).toBe(description);
    const clip=page.locator('.wed-proof-video-frame');
    const video=clip.locator('video');
    await expect(video).toHaveAttribute('poster',poster);
    await expect(video).toHaveAttribute('preload','none');
    // `loading` у <video> нестандартен; отсрочку держат preload="none" и постер.
    await expect(video).not.toHaveAttribute('loading', /lazy/);
    await expect(clip.locator('.wed-clip-controls button')).toHaveCount(2);
    expect(videoRequests).toHaveLength(0);
    await video.scrollIntoViewIfNeeded();
    await expect.poll(()=>videoRequests.length,{timeout:15000}).toBeGreaterThan(0);
    await expect.poll(()=>video.evaluate(el=>!el.paused),{timeout:15000}).toBe(true);
    await expect(video).not.toHaveAttribute('controls','');
    const response=await request.get(poster);
    expect(response.ok()).toBe(true);
    expect((await response.body()).length).toBeLessThan(22_000);
    const dims=await page.evaluate(src=>new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);
      image.onerror=reject;image.src=src;
    }),poster);
    expect(dims).toEqual([720,1282]);
    const videoFit=await video.evaluate(el=>getComputedStyle(el).objectFit);
    expect(videoFit).toBe('cover');
    const sitemap=await(await request.get('/sitemap-videos.xml')).text();
    expect(sitemap).toContain('<video:thumbnail_loc>https://milovicake.ru'+poster+'</video:thumbnail_loc>');
    expect(sitemap).toContain('<video:description>'+description+'</video:description>');
    const home=await(await request.get('/')).text();
    const embeddedVideos = home.match(/data-videos='([\s\S]*?)'/);
    expect(embeddedVideos).not.toBeNull();
    const manifestVideos = JSON.parse(embeddedVideos[1]);
    const source = manifestVideos.find(item => item.v === '/img/gallery/videos/video-12-wedding-heart.webm');
    expect(source).toBeDefined();
    expect(source.p).toBe(poster);
    expect(source.t).toBe('Торт с малиной');
    // Desktop MP4 companion is optional on the standalone wedding PR;
    // if present, validate the exact playback path and downloadable media.
    if (Object.prototype.hasOwnProperty.call(source, 'm')) {
      expect(source.m).toBe('/img/gallery/videos/video-12-wedding-heart.mp4');
      const companion = await request.head(source.m);
      expect(companion.ok()).toBe(true);
      expect(companion.headers()['content-type']).toContain('video/mp4');
    }
    await page.goto('/gallery/',{waitUntil:'domcontentloaded'});
    await page.locator('.gx-chip[data-filter="wedding"]').click();
    await expect(page.locator('[data-id="v12"] video')).toHaveAttribute('poster',poster);
    const galleryReel=await page.evaluate(async()=>{
      const {GALLERY_ITEMS}=await import('/js/gallery/data.js?v=20261026r01');
      return GALLERY_ITEMS.find(item=>item.id==='v12');
    });
    expect(galleryReel.desc).toBe(description);
  });

  test('wedding music captions load in view without fetching video eagerly', async ({ page }) => {
    const videoRequests = [];
    page.on('request', (request) => {
      if (/video-12-wedding-heart\.(webm|mp4)(\?|$)/.test(request.url())) videoRequests.push(request.url());
    });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const video = page.locator('.wed-proof-video-frame video');
    await expect(video.locator('track[kind="captions"][srclang="ru"]'))
      .toHaveAttribute('src', '/svadebnye-torty/video-12-wedding-heart.ru.vtt');
    // Lazy video tracks can remain UNLOADED on mobile until the footage enters view.
    // Confirm the video is not fetched before that point, then test the actual cue.
    expect(videoRequests).toEqual([]);
    await video.scrollIntoViewIfNeeded();
    await video.evaluate((element) => { element.textTracks[0].mode = 'hidden'; });
    await expect.poll(() => video.evaluate((element) => element.textTracks[0].cues?.length ?? 0)).toBe(1);
    const cue = await video.evaluate((element) => {
      const { startTime, endTime, text } = element.textTracks[0].cues[0];
      return { startTime, endTime, text };
    });
    expect(cue).toEqual({ startTime: 0, endTime: 10.01, text: '[Звучит музыка]' });
  });

  test('wedding clip auto-plays muted in view, loops and has only two accessible controls', async ({ page }) => {
    await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
    const frame=page.locator('.wed-proof-video-frame');
    const video=frame.locator('video');
    const panel=frame.locator('.wed-clip-controls');
    const play=panel.locator('.wed-clip-toggle');
    const sound=panel.locator('.wed-clip-sound');
    await expect(video).toHaveAttribute('preload','none');
    await expect(video).toHaveAttribute('loop','');
    await expect(video).toHaveAttribute('muted','');
    await expect(video).toHaveAttribute('playsinline','');
    await expect(video).not.toHaveAttribute('controls','');
    await expect(panel).toBeVisible({timeout:10000});
    await expect(panel.locator('button')).toHaveCount(2);
    await panel.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate(el => !el.paused && el.currentTime > .15), {timeout:15000}).toBe(true);
    expect(await video.evaluate(el=>el.muted)).toBe(true);
    await expect(play).toHaveAttribute('aria-label','Пауза');
    await expect(sound).toHaveAttribute('aria-label','Включить звук');
    await expect(panel.locator('.wed-clip-icon-play')).toHaveCSS('display','none');
    await expect(panel.locator('.wed-clip-icon-pause')).toHaveCSS('display','block');
    await expect(panel.locator('.wed-clip-icon-muted')).toHaveCSS('display','block');
    await expect(panel.locator('.wed-clip-icon-sound')).toHaveCSS('display','none');
    await expect(play).toHaveAttribute('aria-pressed','true');
    await expect(sound).toHaveAttribute('aria-pressed','false');
    await play.click();
    await expect.poll(() => video.evaluate(el => el.paused)).toBe(true);
    await expect(play).toHaveAttribute('aria-label','Воспроизвести');
    await play.click();
    await expect.poll(() => video.evaluate(el => !el.paused)).toBe(true);
    await sound.click();
    await expect.poll(() => video.evaluate(el => !el.muted)).toBe(true);
    await expect(sound).toHaveAttribute('aria-label','Выключить звук');
    await expect(panel.locator('.wed-clip-icon-muted')).toHaveCSS('display','none');
    await expect(panel.locator('.wed-clip-icon-sound')).toHaveCSS('display','block');
    await sound.click();
    await expect.poll(() => video.evaluate(el => el.muted)).toBe(true);
    await expect(video).not.toHaveAttribute('controls','');
    await sound.focus();
    await expect(sound).toBeFocused();
    const geometry=await frame.evaluate(el=>({
      videoFit:getComputedStyle(el.querySelector('video')).objectFit,
      overflow:document.documentElement.scrollWidth-innerWidth,
      minHit:Math.min(...[...el.querySelectorAll('.wed-clip-control')].map(b=>Math.min(b.getBoundingClientRect().width,b.getBoundingClientRect().height))),
    }));
    expect(geometry.videoFit).toBe('cover');
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.minHit).toBeGreaterThanOrEqual(44);
  });

  test('wedding video respects reduced motion until explicit play', async ({ page }) => {
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
    const frame=page.locator('.wed-proof-video-frame');
    await frame.scrollIntoViewIfNeeded();
    const video=frame.locator('video');
    await page.waitForTimeout(350);
    expect(await video.evaluate(el=>el.paused)).toBe(true);
    await frame.locator('.wed-clip-toggle').click();
    await expect.poll(() => video.evaluate(el=>!el.paused && el.currentTime>.1), {timeout:10000}).toBe(true);
  });

  test.describe('wedding video format fallback', () => {
    test.use({ serviceWorkers:'block' });

    test('falls back to WebM if preferred MP4 request fails, without native player chrome', async ({page}) => {
      const requests=[];
      await page.route('**/video-12-wedding-heart.mp4', route => route.abort('failed'));
      page.on('request', req => { if (/video-12-wedding-heart\.(webm|mp4)$/.test(req.url())) requests.push(new URL(req.url()).pathname); });
      await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
      const video=page.locator('.wed-proof-video-frame video');
      await expect(video.locator('source').first()).toHaveAttribute('type','video/mp4');
      await expect(video.locator('source').nth(1)).toHaveAttribute('type','video/webm');
      // This is the lazy playback contract: no asset request before the viewer reaches the section.
      expect(requests).toEqual([]);
      await video.scrollIntoViewIfNeeded();
      // Simulate a broken preferred MP4 and verify the alternative WebM is
      // genuinely decoded. Separate tests strictly cover muted autoplay
      // and Safari's MP4-first real-frame playback.
      await expect.poll(() => video.evaluate(el => el.currentSrc), {timeout:12000})
        .toContain('/video-12-wedding-heart.webm');
      await expect.poll(() => video.evaluate(el => el.readyState), {timeout:15000})
        .toBeGreaterThanOrEqual(2);
      const startTime = await video.evaluate(el => el.currentTime);
      // User gesture covers environments where autoplay is policy-blocked;
      // it does not replace the separate automatic-play contract.
      if (await video.evaluate(el => el.paused))
        await page.locator('.wed-proof-video-frame .wed-clip-toggle').click();
      await expect.poll(() => video.evaluate(el => el.currentTime), {timeout:15000})
        .toBeGreaterThan(startTime + .2);
      // Chromium may choose WebM without requesting intentionally blocked MP4.
      // Decode and playback above plus WebM network request below are the fallback contract.
      expect(requests).toContain('/img/gallery/videos/video-12-wedding-heart.webm');
      await expect(video).not.toHaveAttribute('controls','');
    });
  });

  test.describe('wedding video without JavaScript', () => {
    test.use({javaScriptEnabled:false});

    test('retains native controls as a progressive fallback', async ({page}) => {
      await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
      const video=page.locator('.wed-proof-video-frame video');
      await video.scrollIntoViewIfNeeded();
      await expect(video).toBeVisible();
      await expect(video).toHaveAttribute('controls','');
      await expect(page.locator('.wed-clip-controls')).toBeHidden();
      await expect(video.locator('source[type="video/mp4"]'))
        .toHaveAttribute('src','/img/gallery/videos/video-12-wedding-heart.mp4');
    });
  });

  test('wedding style cards load small images lazily and open a named WhatsApp brief', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const cards = page.locator('.wed-collection-card');
    for (const [index, name] of ['Pure Ivory', 'Botanical Romance', 'Modern Sculptural', 'Golden Atelier'].entries()) {
      const card = cards.nth(index);
      await expect(card.locator('h3')).toContainText(name);
      const image = card.locator('img');
      await expect(image).toHaveAttribute('loading', 'lazy');
      await expect(image).toHaveAttribute('decoding', 'async');
      const candidates = (srcset) => srcset.split(',').map((candidate) => candidate.trim().split(' ')[0]);
      const avif = candidates(await card.locator('source[type="image/avif"]').getAttribute('srcset'));
      const webp = candidates(await image.getAttribute('srcset'));
      expect(avif).toHaveLength(2);
      expect(webp).toHaveLength(2);
      expect(await image.getAttribute('sizes')).toContain('50vw');
      for (const [asset, limit] of [[avif[0], 18_000], [avif[1], 45_000], [webp[0], 22_000], [webp[1], 65_000]]) {
        const response = await request.get(asset);
        expect(response.ok()).toBe(true);
        expect((await response.body()).length).toBeLessThan(limit);
      }
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain(`wedding-style-${['pure-ivory', 'botanical-romance', 'modern-sculptural', 'golden-atelier'][index]}-sm.avif`);
      await expect(card.locator('a')).toHaveAttribute('href', '#wedBrief');
      await expect(card.locator('a')).toHaveAttribute('data-wed-style', name);
      await card.locator('a').click();
      await expect(page.locator('#wedSelectedStyle')).toContainText(name);
      const wa = new URL(await weddingWhatsAppUrl(page));
      expect(wa.searchParams.get('text')).toContain('Предпочтительный стиль: ' + name);
    }
  });

  test('wedding formats credit the real work and frame the multi-tier concept', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const cards = page.locator('#wedStyles .lp-card');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('.wed-collection-kicker')).toHaveText([
      'Реальная работа', 'По фото реального торта', 'Визуализация оформления',
    ]);
    await expect(cards.nth(1).locator('source[type="image/avif"]'))
      .toHaveAttribute('srcset', /wedding-superhero-couple-sm\.avif 480w, \/img\/wedding-superhero-couple\.avif 720w/);
    await expect(cards.nth(1).locator('img')).toHaveAttribute('loading', 'lazy');
    await cards.nth(1).locator('img').scrollIntoViewIfNeeded();
    await expect.poll(() => cards.nth(1).locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    const portrait = await cards.nth(1).locator('img').evaluate((img) => img.naturalHeight > img.naturalWidth);
    expect(portrait).toBe(true);
    for (const width of [320, 390, 560, 561, 768, 860, 900, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.evaluate(() => ({
        cake: document.querySelectorAll('#wedStyles .lp-card img')[1].getBoundingClientRect().toJSON(),
        prices: [...document.querySelectorAll('#wedStyles .lp-card strong')].map(el => el.getBoundingClientRect().top),
        formats: [...document.querySelectorAll('#wedStyles .lp-card')].map(el => el.scrollWidth - el.clientWidth),
        photos: [...document.querySelectorAll('#wedStyles .lp-card img')]
          .map((img) => img.getBoundingClientRect().height),
        labelSize: parseFloat(getComputedStyle(document.querySelector('.wed-collection-index')).fontSize),
        columns: getComputedStyle(document.querySelector('.wed-collection-grid')).gridTemplateColumns.split(' ').length,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(layout.photos.every((height) => height > 0 && height <= 480 && Math.abs(height - layout.photos[0]) < 1)).toBe(true);
      // The top decoration and the cake stand occupy almost all of the 3:4 source.
      expect(layout.cake.height / layout.cake.width, String(width)).toBeGreaterThanOrEqual(1.24);
      expect(Math.max(...layout.formats)).toBeLessThanOrEqual(1);
      if (width > 860) expect(Math.max(...layout.prices) - Math.min(...layout.prices)).toBeLessThanOrEqual(1);
      expect(layout.labelSize).toBeGreaterThanOrEqual(10);
      expect(layout.columns).toBe(width <= 375 ? 1 : width <= 860 ? 2 : 4);
      expect(layout.overflow).toBeLessThanOrEqual(1);
    }
    await cards.nth(1).hover();
    await expect(cards.nth(1)).toHaveCSS('transform', 'none');
  });

  test('wedding format schema uses the shown imagery and does not invent a custom price', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const formats = await page.evaluate(() => {
      const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
      const list = schema['@graph'].find((item) => item['@type'] === 'ItemList');
      return list.itemListElement.map(({ item }, index) => {
        const card = document.querySelectorAll('#wedStyles .lp-card')[index];
        return {
          product: item,
          image: new URL(card.querySelector('img').getAttribute('src'), 'https://milovicake.ru').href,
          credit: card.querySelector('.wed-collection-kicker').textContent.trim(),
          label: card.querySelector('strong').textContent.trim(),
        };
      });
    });
    expect(formats).toHaveLength(3);
    for (const { product, image, credit, label } of formats) {
      expect(product.image).toBe(image);
      if (credit === 'По фото реального торта') expect(product.description).toContain('художественная визуализация');
      if (credit === 'Визуализация оформления') expect(product.description).toContain('Художественная визуализация');
      // These are starting rates or require a minimum quantity, not the total
      // purchase price of a single fixed offer.
      expect(product.offers).toBeUndefined();
    }
    expect(formats[0].label).toBe('от\u00a03\u00a0000\u00a0₽/кг'); // Keep the price together with real web fonts.
    expect(formats[0].product.description).toContain('от 3 000 ₽/кг');
    expect(formats[2].label).toBe('от 350 ₽/шт.');
    expect(formats[2].product.description).toContain('Минимальный заказ: 6 капкейков одного вкуса или 2 пирожных Павлова');
    await expect(page.locator('#wedStyles .lp-card').nth(2)).toContainText('Капкейки (от 6 шт. одного вкуса)');
    await expect(page.locator('#wedStyles .lp-card').nth(2)).toContainText('пирожные «Павлова» (от 2 шт.)');
    await expect(page.locator('.wed-meta')).toContainText('От 3 000 ₽/кг');
    await expect(page.locator('.bridal-panel .lp-section-head')).toContainText('от 3 000 ₽/кг');
    for (const selector of ['.wed-meta', '.bridal-panel .lp-section-head p']) {
      expect(await page.locator(selector).textContent()).toContain('3\u00a0000\u00a0₽/кг');
    }
  });

  test('wedding FAQ markup matches every visible answer', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const questions = await page.evaluate(() => {
      const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
      const faq = schema['@graph'].find((item) => item['@type'] === 'FAQPage');
      return {
        structured: faq.mainEntity.map((item) => [item.name, item.acceptedAnswer.text]),
        visible: [...document.querySelectorAll('.lp-faq-item')]
          .map((item) => [item.querySelector('summary').textContent.trim(), item.querySelector('p').textContent.trim()]),
      };
    });
    expect(questions.visible).toHaveLength(6);
    expect(questions.visible).toEqual(questions.structured);
    expect(questions.visible.some(([question]) => /дегустационный сет/i.test(question))).toBe(true);
    const last = page.locator('.lp-faq-item').last();
    await last.locator('summary').click();
    await expect(last).toHaveAttribute('open', '');
    await expect(last.locator('p')).toBeVisible();
    await page.keyboard.press('Tab');
    await last.locator('summary').focus();
    await expect(last.locator('summary')).toHaveCSS('outline-width', '2px');
    await page.locator('#wedGuests').focus();
    await expect(page.locator('#wedGuests')).toHaveCSS('outline-width', '2px');
  });

  test('wedding tasting is informative and shares one contact funnel with the wedding brief', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const section=page.locator('#wedTasting');
    const link=section.getByRole('link',{name:/добавить дегустацию в заявку/i});
    await expect(section).toContainText(/по запросу|при обращении/i);
    await expect(section).toContainText('стоимость');
    await expect(section).toContainText('сроки');
    await expect(link).toHaveAttribute('href','#wedBrief');
    for(const theme of ['light','dark']){
      await page.locator('html').evaluate((root,value)=>root.setAttribute('data-theme',value),theme);
      for(const width of [320,360,390,414,561,600,768,900,1024,1440]){
        await page.setViewportSize({width,height:900});
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeVisible();
        const box=await link.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x+box.width).toBeLessThanOrEqual(width+1);
      }
    }
    await link.click();
    await expect(page).toHaveURL(/#wedBrief$/);
    const brief=page.locator('#wedBrief');
    await expect(brief.locator('.wed-brief-contact a')).toHaveCount(3);
    await expect(brief.locator('.wed-brief-helper')).toContainText('дегустации добавлен');
    const wa=new URL(await weddingWhatsAppUrl(page));
    expect(wa.searchParams.get('text')).toContain('Интересует дегустационный сет начинок: да.');
    for(const term of ['Дата свадьбы:','Площадка:','Гостей:','Палитра:','Референсы:']){
      expect(wa.searchParams.get('text')).toContain(term);
    }
  });

  test('wedding final invitation shows certificates, contacts and related educational project', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.lp-final h2')).toContainText('вниманием к деталям');
    await expect(page.locator('.lp-final p')).toContainText('обучении');
    const brief = await page.locator('#wedBrief .btn-hero-wa').getAttribute('href');
    const message = new URL(brief).searchParams.get('text');
    for (const prompt of ['Дата свадьбы:', 'Площадка:', 'Гостей:', 'Палитра:', 'Референсы:']) {
      expect(message).toContain(prompt);
    }
    const final = page.locator('.lp-final .lp-btn-primary');
    await expect(final).toHaveAttribute('href', '/certificates/');
    await expect(final).toContainText('Посмотреть сертификаты');
    await expect(page.locator('.lp-final .wed-contact-links')).toHaveCount(0);
    await expect(page.locator('.lp-final')).not.toContainText('Отправить бриф');
    const school = page.locator('.wed-school-project');
    const projectLink = school.locator('.wed-school-project-link');
    await expect(school).toContainText('Наш образовательный проект');
    await expect(school).toContainText('не каталог заказов');
    await expect(projectLink).toHaveAttribute('href', 'https://french.milovicake.ru/');
    await expect(projectLink).toHaveAttribute('target', '_blank');
    await expect(projectLink).toHaveAttribute('rel', /noopener/);
    for (const width of [320, 390, 561, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
      for (const button of [final, projectLink]) {
        const geometry = await button.evaluate((element) => {
          const { left, right, height } = element.getBoundingClientRect();
          return { left, right, height, overflow: element.scrollWidth - element.clientWidth,
            pageOverflow: document.documentElement.scrollWidth - innerWidth };
        });
        expect(geometry.left).toBeGreaterThanOrEqual(0);
        expect(geometry.right).toBeLessThanOrEqual(width + 1);
        expect(geometry.height).toBeGreaterThanOrEqual(44);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(geometry.pageOverflow).toBeLessThanOrEqual(1);
      }
    }
  });

  test('wedding detail keeps its image and readable call to action on narrow phones', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
    for (const width of [320, 393, 440, 500, 501, 561, 1024]) {
      await page.setViewportSize({ width, height: 860 });
      // Viewport transitions can defer the offscreen detail grid's layout.
      await page.locator('.wed-collection-detail').scrollIntoViewIfNeeded();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        { timeout: 3000, intervals: [50, 150, 300] }).toBeLessThanOrEqual(1);
      const layout = await page.locator('.wed-collection-detail').evaluate((section) => {
        const box = (selector) => {
          const { left, right, top, bottom, width } = section.querySelector(selector).getBoundingClientRect();
          return { left, right, top, bottom, width };
        };
        const link = section.querySelector('a');
        return { photo: box('picture'), copy: box('.wed-collection-detail-copy'), title: box('h3'),
          linkFont: parseFloat(getComputedStyle(link).fontSize), linkFits: link.scrollWidth <= link.clientWidth + 1,
          overflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(layout.overflow).toBeLessThanOrEqual(1);
      expect(layout.linkFits).toBe(true);
      if (width <= 500) {
        expect(layout.photo.bottom).toBeLessThanOrEqual(layout.copy.top + 1);
        expect(layout.title.width).toBeGreaterThan(190);
        expect(layout.linkFont).toBeGreaterThanOrEqual(11);
      } else {
        expect(layout.photo.right).toBeLessThanOrEqual(layout.copy.left + 1);
      }
    }
  });

  test('wedding detail serves the full-width photo sharply on high-density phones', async ({ browser }) => {
    for (const [width, dpr, margin] of [[320, 2, 40], [412, 2.625, 48]]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true,
        storageState: 'tests/analytics-denied.storage-state.json', serviceWorkers: 'block',
      });
      try {
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:4173/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
        const photo = await page.locator('.wed-collection-detail img').evaluate(async (image) => {
          image.loading = 'eager';
          await image.decode();
          return { width: image.getBoundingClientRect().width, loaded: image.naturalWidth > 0,
            url: image.currentSrc };
        });
        expect(photo.width).toBeCloseTo(width - margin, 0);
        expect(photo.loaded).toBe(true);
        expect(photo.url).toMatch(/\/img\/wedding-roulade-detail(?:-sm)?\.avif/);
      } finally {
        await context.close();
      }
    }
  });

  test('wedding header and anchors respect a simulated notched-phone safe area', async ({ page }) => {
    // Chromium's iPhone preset does not expose Safari's nonzero env() insets.
    await page.setViewportSize({ width: 393, height: 659 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await page.locator('.wed-wrap').evaluate((wrap) => {
      wrap.style.setProperty('--wed-safe-top', '59px');
      wrap.style.setProperty('--wed-safe-left', '20px');
      wrap.style.setProperty('--wed-safe-right', '20px');
    });
    await page.waitForFunction(() => Math.round(document.querySelector('.lp-header').getBoundingClientRect().height) === 131);
    const bounds = await page.evaluate(() => {
      const box = (selector) => {
        const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect();
        return { left, right, top, bottom };
      };
      return { header: box('.lp-header'), logo: box('.lp-logo'), menu: box('.wed-mobile-menu summary'),
        heading: box('#wedHeroTitle'), overflow: document.documentElement.scrollWidth - innerWidth };
    });
    expect(bounds.logo.top).toBeGreaterThanOrEqual(59);
    expect(bounds.logo.left).toBeGreaterThanOrEqual(20);
    expect(bounds.menu.top).toBeGreaterThanOrEqual(59);
    expect(bounds.menu.right).toBeLessThanOrEqual(393 - 20);
    expect(bounds.heading.top).toBeGreaterThan(bounds.header.bottom);
    expect(bounds.overflow).toBeLessThanOrEqual(1);
    await page.locator('.wed-link').click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#wedCollection').getBoundingClientRect().top - 131) < 2);
    await page.locator('.wed-collection-note a').click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#mediaShowcaseTitle').getBoundingClientRect().top - 147) < 2);
    const gap = await page.evaluate(() => document.querySelector('#mediaShowcaseTitle').getBoundingClientRect().top - document.querySelector('.lp-header').getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(12);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('.wed-wrap').evaluate((wrap) => {
      wrap.style.setProperty('--wed-safe-top', '0px');
      wrap.style.setProperty('--wed-safe-left', '59px');
      wrap.style.setProperty('--wed-safe-right', '59px');
    });
    await page.waitForFunction(() => document.querySelector('.lp-logo').getBoundingClientRect().left >= 59);
    const sides = await page.evaluate(() => ({
      logoLeft: document.querySelector('.lp-logo').getBoundingClientRect().left,
      menuRight: document.querySelector('.wed-mobile-menu summary').getBoundingClientRect().right,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    expect(sides.logoLeft).toBeGreaterThanOrEqual(59);
    expect(sides.menuRight).toBeLessThanOrEqual(844 - 59);
    expect(sides.overflow).toBeLessThanOrEqual(1);
  });

  test('wedding menu stays in the viewport at 320px when web fonts fail', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    // Шрифты самохостинговые с 2026-10-30: отказ эмулируется блокировкой
    // собственных файлов, иначе тест «без веб-шрифтов» проверял бы ничего.
    await page.route('**/fonts/*.woff2', (route) => route.abort());
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => { await document.fonts.ready; });
    const bounds = await page.evaluate(() => {
      const rect = (selector) => {
        const { left, right } = document.querySelector(selector).getBoundingClientRect();
        return { left, right };
      };
      return { logo: rect('.lp-logo'), toggle: rect('.lp-theme-toggle'), menu: rect('.wed-mobile-menu summary'),
        rightEdge: innerWidth - parseFloat(getComputedStyle(document.querySelector('.wed-header')).paddingRight) };
    });
    expect(bounds.logo.right).toBeLessThanOrEqual(bounds.toggle.left - 4);
    expect(bounds.toggle.right).toBeLessThanOrEqual(bounds.menu.left - 4);
    expect(bounds.menu.right).toBeLessThanOrEqual(bounds.rightEdge + 1);
    await page.locator('.wed-mobile-menu summary').click();
    await expect(page.locator('.wed-mobile-menu')).toHaveAttribute('open', '');
    await expect(page.locator('.wed-mobile-menu nav a').first()).toBeVisible();
  });

  test('wedding mobile menu exposes navigation and follows the theme', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('mc_theme', 'light'));
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
    const menu = page.locator('.wed-mobile-menu');
    await expect(menu.locator('summary')).toBeVisible();
    await menu.locator('summary').click();
    await expect(menu).toHaveAttribute('open', '');
    await expect(menu.locator('nav a')).toHaveCount(4);
    await expect(menu.locator('nav a').first()).toBeVisible();
    await page.locator('.lp-theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(menu.locator('nav')).toHaveCSS('background-color', 'rgb(26, 17, 8)');
    await menu.locator('summary').click();
    await expect(menu).not.toHaveAttribute('open', '');
  });

  // A fresh context per width avoids reloading a media-heavy page while its previous assets are still pending.
  for (const width of [320, 390, 501, 561, 600, 768, 900]) {
    test(`wedding scroll header stays opaque and controls retain touch areas at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      for (const theme of ['light', 'dark']) {
        const result = await page.evaluate((chosenTheme) => {
          document.documentElement.dataset.theme = chosenTheme;
          const calculator = document.querySelector('.wed-calc');
          scrollTo({ top: calculator.getBoundingClientRect().top + scrollY, behavior: 'instant' });
          const header = getComputedStyle(document.querySelector('.wed-header'));
          const height = (selector) => document.querySelector(selector).getBoundingClientRect().height;
          return {
            scrolled: scrollY > 0, background: header.backgroundColor, blur: header.backdropFilter,
            slider: height('#wedGuests'), video: height('.wed-clip-control'),
            detail: height('.wed-collection-detail a'), faq: height('.lp-faq-item summary'),
            detailFont: parseFloat(getComputedStyle(document.querySelector('.wed-collection-detail a')).fontSize),
            detailKicker: height('.wed-collection-detail .wed-collection-kicker'),
            faqDisplay: getComputedStyle(document.querySelector('.lp-faq-item summary')).display,
            toggle: height('.lp-theme-toggle'), menu: height('.wed-mobile-menu summary'),
          };
        }, theme);
        expect(result.scrolled).toBe(true);
        expect(result.background).toBe(theme === 'dark' ? 'rgb(26, 17, 8)' : 'rgb(245, 240, 232)');
        expect(result.blur).toBe('none');
        expect(result.faqDisplay).toBe('list-item');
        for (const target of ['slider', 'video', 'detail', 'faq']) expect(result[target]).toBeGreaterThanOrEqual(44);
        if (width > 500 && width <= 860) {
          expect(result.detailFont).toBeGreaterThanOrEqual(11);
          expect(result.detailKicker).toBeLessThanOrEqual(20);
        }
        if (width <= 860) {
          expect(result.toggle).toBeGreaterThanOrEqual(44);
          expect(result.menu).toBeGreaterThanOrEqual(44);
        }
      }
    });
  }

  test('wedding date counts consent-mediated handoff only when WhatsApp tab opens', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      window.weddingAnalyticsCalls = [];
      window.weddingOpenUrls = [];
      window.MiloviConsent = { leadHandoff: (...args) => window.weddingAnalyticsCalls.push(args) };
      window.open = (url) => { window.weddingOpenUrls.push(url); return null; };
    });
    await page.locator('#wedDate').evaluate((el) => el.form.requestSubmit());
    await expect.poll(() => page.evaluate(() => window.weddingOpenUrls.length)).toBe(1);
    expect(await page.evaluate(() => window.weddingAnalyticsCalls)).toEqual([]);
    const fallback = page.locator('#wedDateFallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('href', 'https://wa.me/79119038886');
    const original = await page.evaluate(() => window.weddingOpenUrls[0]);
    await expect(page.locator('#wedDateRecoveryText')).toHaveValue(new URL(original).searchParams.get('text'));
    await expect(page.locator('#wedDateHint')).toContainText('заблокировал');

    await page.evaluate(() => {
      window.open = (url) => {
        window.weddingOpenUrls.push(url);
        return { opener: window };
      };
    });
    await fallback.click();
    await expect.poll(() => page.evaluate(() => window.weddingAnalyticsCalls)).toEqual([['whatsapp', 'wedding_date']]);
    expect(await page.evaluate(() => window.weddingOpenUrls)).toEqual([original, original]);
    await expect(fallback).toBeHidden();
    await expect(page.locator('#wedDateHint')).toContainText('Откроется WhatsApp');
  });

  test('wedding date recovers from popup API exceptions and resets fallback after editing', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      window.open = () => { throw new Error('popup denied by browser'); };
    });
    await page.locator('#wedDate').evaluate((el) => el.form.requestSubmit());
    const fallback = page.locator('#wedDateFallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('href', 'https://wa.me/79119038886');
    await expect(page.locator('#wedDateRecoveryText')).toHaveValue(/дата пока не выбрана/);
    const date = await page.locator('#wedDate').getAttribute('min');
    await page.locator('#wedDate').fill(date);
    await expect(fallback).toBeHidden();
    await expect(page.locator('#wedDateHint')).toContainText('Откроется WhatsApp');
  });

    test('wedding date form still opens a prefilled WhatsApp brief after the mobile layout change', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      window.open = (url) => { window.weddingHandoff = url; return null; };
    });
    const chosen = await page.locator('#wedDate').evaluate((input) => {
      const date = new Date(`${input.min}T12:00:00`);
      date.setDate(date.getDate() + 45);
      const iso = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
      return { iso, label: date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }) };
    });
    await page.locator('#wedDate').fill(chosen.iso);
    await page.locator('.wed-date-form .wed-btn').click();
    const handoff = await page.evaluate(() => window.weddingHandoff);
    expect(handoff).toMatch(/^https:\/\/wa\.me\/79119038886\?text=/);
    const handoffText = decodeURIComponent(handoff);
    expect(handoffText).toContain(chosen.label + ' Площадка');
    expect(handoffText).not.toContain('г..');
  });

  test('wedding date opens a private WhatsApp tab even when the date is undecided', async ({ page }) => {
    await page.context().route('https://wa.me/**', (route) => route.fulfill({
      status: 200, contentType: 'text/html', body: '<!doctype html><title>WhatsApp handoff intercepted</title>',
    }));
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#wedDate')).toHaveAttribute('aria-describedby', 'wedDateHint');
    await expect(page.locator('#wedDateHint')).toContainText('если выберете');
    const popupPromise = page.context().waitForEvent('page');
    await page.locator('.wed-date-form .wed-btn').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    const handoff = new URL(popup.url());
    expect(handoff.origin).toBe('https://wa.me');
    expect(handoff.pathname).toBe('/79119038886');
    expect(handoff.searchParams.get('text')).toContain('дата пока не выбрана');
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    await popup.close();
  });

  test('wedding date rejects past dates but keeps an undated enquiry possible', async ({ page }) => {
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const input = page.locator('#wedDate');
    const dates = await input.evaluate(() => {
      const parts = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', numberingSystem: 'latn',
        year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      const today = `${date.year}-${date.month}-${date.day}`;
      const yesterday = new Date(`${today}T12:00:00`);
      yesterday.setDate(yesterday.getDate() - 1);
      return { today, past: [yesterday.getFullYear(), String(yesterday.getMonth() + 1).padStart(2, '0'), String(yesterday.getDate()).padStart(2, '0')].join('-') };
    });
    await expect(input).toHaveAttribute('min', dates.today);
    await page.evaluate(() => { window.open = (url) => { window.weddingHandoff = url; return null; }; });
    await input.fill(dates.past);
    await page.locator('.wed-date-form .wed-btn').click();
    expect(await input.evaluate((field) => field.validity.rangeUnderflow)).toBe(true);
    expect(await page.evaluate(() => window.weddingHandoff)).toBeUndefined();
    await input.fill('');
    await page.locator('.wed-date-form .wed-btn').click();
    expect(decodeURIComponent(await page.evaluate(() => window.weddingHandoff))).toContain('дата пока не выбрана');
  });

  test('wedding date cannot be sent as yesterday after Saint Petersburg midnight', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:4173', timezoneId: 'Pacific/Honolulu',
      storageState: 'tests/analytics-denied.storage-state.json', serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      await page.clock.install({ time: new Date('2026-10-17T20:59:59.000Z') });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      const date = page.locator('#wedDate');
      await expect(date).toHaveAttribute('min', '2026-10-17');
      await date.fill('2026-10-17');
      await page.evaluate(() => { window.open = (url) => { window.weddingHandoff = url; return null; }; });
      await page.clock.fastForward(2000);
      expect(await page.evaluate(() => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })))
        .toBe('2026-10-18');
      await page.locator('.wed-date-form .wed-btn').click();
      await expect(date).toHaveAttribute('min', '2026-10-18');
      expect(await date.evaluate((field) => field.validity.rangeUnderflow)).toBe(true);
      expect(await page.evaluate(() => window.weddingHandoff)).toBeUndefined();
      await date.fill('');
      await page.locator('.wed-date-form .wed-btn').click();
      expect(decodeURIComponent(await page.evaluate(() => window.weddingHandoff))).toContain('дата пока не выбрана');
    } finally {
      await context.close();
    }
  });

  test('wedding date follows Saint Petersburg time for visitors abroad', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:4173', timezoneId: 'Pacific/Honolulu',
      storageState: 'tests/analytics-denied.storage-state.json', serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      await page.clock.install({ time: new Date('2026-10-17T22:30:00.000Z') });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => new Date().toLocaleDateString('sv-SE'))).toBe('2026-10-17');
      await expect(page.locator('#wedDate')).toHaveAttribute('min', '2026-10-18');
    } finally {
      await context.close();
    }
  });

  test('wedding guest calculator updates weight, tiers and budget on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const guests = page.locator('#wedGuests');
    await guests.scrollIntoViewIfNeeded();
    await guests.focus();
    const valueStyle = await page.locator('#wedGuestsOut').evaluate((number) => {
      const value = getComputedStyle(number);
      const heading = getComputedStyle(number.parentElement);
      return { valueSize: parseFloat(value.fontSize), headingSize: parseFloat(heading.fontSize),
        valueColor: value.color, headingColor: heading.color, display: value.display };
    });
    expect(valueStyle.valueSize).toBeGreaterThanOrEqual(26);
    expect(valueStyle.valueSize).toBe(valueStyle.headingSize);
    expect(valueStyle.valueColor).toBe(valueStyle.headingColor);
    expect(valueStyle.display).toBe('inline');
    await expect(page.locator('#wedCalcPrice')).toHaveAttribute('role', 'status');
    await expect(page.locator('#wedCalcPrice')).toContainText('25 500 ₽');
    expect(await page.locator('#wedCalcPrice').textContent()).toContain('25\u00a0500\u00a0₽');
    await guests.press('Home');
    await expect(page.locator('#wedGuestsOut')).toHaveText('15');
    await expect(page.locator('#wedCalcOut')).toHaveText('≈ 2,6 кг · 1–2 яруса');
    await expect(page.locator('#wedCalcPrice')).toContainText('7 800 ₽'); // 2,6 кг × 3 000 ₽, not 2,55 кг × 3 000 ₽.
    await guests.press('ArrowRight');
    await expect(page.locator('#wedCalcOut')).toHaveText('≈ 3,4 кг · 1–2 яруса');
    await expect(page.locator('#wedCalcPrice')).toContainText('10 200 ₽');
    await guests.press('ArrowRight');
    await expect(page.locator('#wedCalcOut')).toHaveText('≈ 4,3 кг · 1–2 яруса');
    await expect(page.locator('#wedCalcPrice')).toContainText('12 900 ₽');
    await guests.press('End');
    await expect(page.locator('#wedGuestsOut')).toHaveText('150');
    await expect(page.locator('#wedCalcOut')).toHaveText('≈ 25,5 кг · 3–4 яруса');
    await expect(page.locator('#wedCalcPrice')).toContainText('76 500 ₽');
    await expect(page.locator('#wedCalcPrice')).toContainText('Декор, конструкция и доставка согласуются отдельно');
    await expect(page.locator('#wedCalcPrice')).not.toContainText('живыми цветами');
  });

  test('commercial pages include portfolio images or videos', async ({ page }) => {
    for (const pageInfo of pages.filter((p) => !['/o-konditere/', '/dostavka-i-oplata/', '/otzyvy/'].includes(p.path))) {
      await page.goto(pageInfo.path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.lp-media-showcase')).toBeVisible();
      const mediaCount = await page.locator('.lp-media-showcase img, .lp-media-showcase video').count();
      if (pageInfo.path === '/svadebnye-torty/') {
        expect(mediaCount).toBe(2); // One real cake and one separate process clip; concepts live below.
      } else {
        expect(mediaCount).toBeGreaterThanOrEqual(4);
      }

      const images = page.locator('.lp-media-showcase img, .lp-card img');
      const imageCount = await images.count();
      for (let i = 0; i < imageCount; i += 1) {
        const image = images.nth(i);
        const src = await image.getAttribute('src');
        await image.scrollIntoViewIfNeeded();
        await expect.poll(
          () => image.evaluate((img) => (img.complete ? img.naturalWidth : 0)),
          { message: `Image ${src} should load after entering the viewport`, timeout: 10000 }
        ).toBeGreaterThanOrEqual(40);
      }
    }
  });
});

test.describe('homepage structured data and links', () => {
  test('homepage has one consolidated JSON-LD graph and links to landing cluster', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const jsonLd = page.locator('head script[type="application/ld+json"]');
    await expect(jsonLd).toHaveCount(1);
    const graphTypes = await jsonLd.evaluate((node) => JSON.parse(node.textContent)['@graph'].map((item) => item['@type']));
    expect(graphTypes.flat()).toContain('LocalBusiness');
    expect(graphTypes.flat()).toContain('Bakery');
    expect(graphTypes).toContain('FAQPage');
    // The homepage has no visible step-by-step block or breadcrumb trail.
    expect(graphTypes).not.toContain('HowTo');
    expect(graphTypes).not.toContain('BreadcrumbList');

    // Кластер направлений. С r44 те же адреса появились в мобильном меню
    // (закрытая панель идёт в DOM раньше футера), поэтому проверка делится на
    // два независимых факта:
    //   1) отданная разметка главной содержит все адреса кластера;
    //   2) в видимом блоке «Разделы сайта» эти адреса действительно доступны.
    const cluster = ['/zakazat-tort-spb/', '/tort-s-dostavkoy/', '/bento-torty/', '/detskie-torty/',
      '/svadebnye-torty/', '/o-konditere/', '/dostavka-i-oplata/', '/otzyvy/'];
    const served = await (await page.request.get('/')).text();
    for (const href of cluster) {
      expect(served, `served homepage must link ${href}`).toContain(`href="${href}"`);
    }
    // Блок «Разделы сайта» в калькуляторе — отдельный вход в тот же кластер.
    expect(await page.locator('.cb-tags a').count(), 'calculator section links').toBeGreaterThanOrEqual(9);
    // Видимые копии: футер (навигационная колонка и «Наши проекты»), плюс блок
    // ссылок над футером. Именно они, а не скрытая панель меню, дают переход.
    for (const href of cluster) {
      const visibleCopy = page.locator(
        `.footer-col a[href="${href}"]:visible, .footer-projects a[href="${href}"]:visible, .cb-tags a[href="${href}"]:visible`,
      );
      await expect(visibleCopy.first(), `visible homepage link to ${href}`).toBeVisible();
    }
  });
});

test.describe('revised navigation and credentials', () => {
  test('meringue cutouts stay beside the headings and outside all order details', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.ingredient-price')).toHaveText(/2\s800\s₽\s*1\s100\sг/);
    for (const width of [320, 390, 481, 699, 700, 768, 769, 820, 1024, 1025, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const sections = await page.locator('.split-text').evaluateAll(nodes => nodes.map(node => {
        const rect = selector => node.querySelector(selector).getBoundingClientRect();
        const art = rect('picture img');
        const title = rect('h2');
        const box = node.getBoundingClientRect();
        const clipped = [...node.querySelectorAll('.ingredient, .ingredient-name, .ingredient-desc, h2')]
          .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent.trim());
        return { visible: art.width > 0 && art.height > 0,
          contained: art.right <= box.right && art.left >= box.left && art.top >= box.top,
          beside: title.right < art.left, clear: art.bottom <= rect('.sec-body').top, clipped };
      }));
      expect(sections, String(width)).toEqual(Array(2).fill({
        visible: true, contained: true, beside: true, clear: true, clipped: [],
      }));
    }
  });

  test('meringue storage terms remain readable and match the FAQ schema', async ({ page }) => {
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#loader')).toBeHidden();
    const storage = page.locator('.ingredient').filter({ has: page.locator('.ingredient-name', { hasText: 'Хранение' }) });
    await expect(storage).toHaveCount(1);
    const description = storage.locator('.ingredient-desc');
    await expect(description).toHaveText('48 ч · +2…+6 °C');
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await storage.scrollIntoViewIfNeeded();
        await expect(description).toBeVisible();
        await expect.poll(() => storage.evaluate((row) => Number(getComputedStyle(row.closest('.reveal')).opacity))).toBeGreaterThan(0.99);
        const bounds = await storage.evaluate((row) => {
          const title = row.querySelector('.ingredient-name').getBoundingClientRect();
          const detail = row.querySelector('.ingredient-desc');
          const rect = detail.getBoundingClientRect();
          return { titleRight: title.right, left: rect.left, right: rect.right,
            clientWidth: detail.clientWidth, scrollWidth: detail.scrollWidth };
        });
        expect(bounds.left, `${theme} ${width}px storage text starts outside viewport`).toBeGreaterThanOrEqual(0);
        expect(bounds.right, `${theme} ${width}px storage text ends outside viewport`).toBeLessThanOrEqual(width);
        expect(bounds.titleRight, `${theme} ${width}px storage label overlaps value`).toBeLessThanOrEqual(bounds.left + 1);
        expect(bounds.scrollWidth, `${theme} ${width}px storage text is clipped`).toBeLessThanOrEqual(bounds.clientWidth + 1);
        // Цвет меняется переходом 0.35 с: ждём итоговый, а не промежуточный.
        await expect.poll(() => contrastOnBackground(storage.locator('.ingredient-name'), '.split-text'), { message: `${theme} storage label contrast` }).toBeGreaterThanOrEqual(4.5);
        await expect.poll(() => contrastOnBackground(description, '.split-text'), { message: `${theme} storage value contrast` }).toBeGreaterThanOrEqual(4.5);
      }
    }
    const faq = page.locator('details.mr-faq-item').filter({ hasText: 'Сколько хранится меренговый рулет?' });
    await faq.locator('summary').click();
    const answer = 'Храните рулет в холодильнике при температуре +2…+6 °C не более 48 часов с момента изготовления.';
    await expect(faq.locator('p')).toHaveText(answer);
    const schemaAnswer = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
      scripts.map((script) => JSON.parse(script.textContent)).find((schema) => schema['@type'] === 'FAQPage')
        .mainEntity.find((item) => item.name === 'Сколько хранится меренговый рулет?').acceptedAnswer.text);
    expect(schemaAnswer).toBe(answer);
  });

  test('all meringue FAQ answers open completely and have readable contrast', async ({ page }) => {
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#loader')).toBeHidden();
    const items = page.locator('details.mr-faq-item');
    await expect(items).toHaveCount(5);
    for (let index = 0; index < 5; index += 1) {
      const item = items.nth(index);
      const summary = item.locator('summary');
      const wrapper = item.locator('.mr-faq-answer');
      const answer = wrapper.locator('p');
      await summary.click();
      await expect(item).toHaveAttribute('open', '');
      await expect(wrapper).toHaveCSS('opacity', '1');
      await expect(answer).toBeVisible();
      await expect.poll(() => wrapper.evaluate((box) => {
        const child = box.querySelector('p').getBoundingClientRect();
        const parent = box.getBoundingClientRect();
        return parent.bottom >= child.bottom - 1;
      }), { message: `FAQ answer ${index + 1} is clipped` }).toBe(true);
      for (const theme of ['dark', 'light']) {
        await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
        expect(await contrastOnBackground(summary, '.mr-faq', '.mr-faq-item'), `${theme} FAQ question contrast`).toBeGreaterThanOrEqual(4.5);
        expect(await contrastOnBackground(answer, '.mr-faq', '.mr-faq-item'), `${theme} FAQ answer contrast`).toBeGreaterThanOrEqual(4.5);
      }
      await summary.click();
      await expect(item).not.toHaveAttribute('open', '');
    }
  });

  test('all suburb FAQ answers open completely and have readable contrast', async ({ page }) => {
    await page.goto('/prigorody/', { waitUntil: 'domcontentloaded' });
    const items = page.locator('details.hub-faq-item');
    await expect(items).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      const item = items.nth(index);
      const summary = item.locator('summary');
      const wrapper = item.locator('.hub-faq-answer');
      const answer = wrapper.locator('p');
      await summary.click();
      await expect(item).toHaveAttribute('open', '');
      await expect(wrapper).toHaveCSS('opacity', '1');
      await expect(answer).toBeVisible();
      await expect.poll(() => wrapper.evaluate((box) => {
        const child = box.querySelector('p').getBoundingClientRect();
        const parent = box.getBoundingClientRect();
        return parent.bottom >= child.bottom - 1;
      }), { message: `Suburb FAQ answer ${index + 1} is clipped` }).toBe(true);
      for (const theme of ['dark', 'light']) {
        await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
        expect(await contrastOnBackground(summary, '.hub-faq-item'), `${theme} suburb question contrast`).toBeGreaterThanOrEqual(4.5);
        expect(await contrastOnBackground(answer, '.hub-faq-item'), `${theme} suburb answer contrast`).toBeGreaterThanOrEqual(4.5);
      }
      await summary.click();
      await expect(item).not.toHaveAttribute('open', '');
    }
  });

  test('meringue storage and FAQ on both pages work without JavaScript', async ({ browser, baseURL }, testInfo) => {
    const width = testInfo.project.name.includes('mobile') ? 320 : 1440;
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#loader')).toBeHidden();
      const storage = page.locator('.ingredient').filter({ hasText: 'Хранение' });
      await storage.scrollIntoViewIfNeeded();
      await expect(storage.locator('.ingredient-desc')).toBeVisible();
      await expect(storage.locator('.ingredient-desc')).toHaveText('48 ч · +2…+6 °C');
      const faq = page.locator('details.mr-faq-item').filter({ hasText: 'Сколько хранится меренговый рулет?' });
      await faq.locator('summary').click();
      await expect(faq.locator('p')).toBeVisible();
      await expect(faq.locator('p')).toContainText('не более 48 часов с момента изготовления');
      await page.goto('/prigorody/', { waitUntil: 'domcontentloaded' });
      const suburbFaq = page.locator('details.hub-faq-item').first();
      await suburbFaq.locator('summary').click();
      await expect(suburbFaq.locator('p')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('homepage section links are readable, unique and lead to real sections', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const sectionLinks = page.locator('.cb-tags a');
    await expect(sectionLinks).toHaveCount(10);
    const destinations = await sectionLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(new Set(destinations).size).toBe(destinations.length);
    expect(destinations).toEqual([
      '/zakazat-tort-spb/', '/bento-torty/', '/svadebnye-torty/', '/detskie-torty/',
      '/tort-na-den-rozhdeniya/', '/korporativnye-torty/', '/meringue-roll/',
      '/tort-s-dostavkoy/', '/gallery/', '/prigorody/',
    ]);
    await expect(page.locator('.cb-tags-label')).toHaveText('Разделы сайта');
    await expect(sectionLinks.first()).toBeVisible();
    const corporateLink = sectionLinks.filter({ hasText: 'Корпоративные торты' });
    await expect(corporateLink).toBeVisible();
    await expect(corporateLink).toHaveAttribute('href', '/korporativnye-torty/');
    await corporateLink.click();
    await expect(page).toHaveURL(/\/korporativnye-torty\/$/);
  });

  test('confectioner portrait reserves its real aspect ratio', async ({ page }) => {
    await page.goto('/o-konditere/', { waitUntil: 'domcontentloaded' });
    const portrait = page.locator('.info-visual img');
    await expect(portrait).toHaveAttribute('width', '600');
    await expect(portrait).toHaveAttribute('height', '900');
    await expect(portrait).toHaveJSProperty('naturalWidth', 600);
    await expect(portrait).toHaveJSProperty('naturalHeight', 900);
  });

  test('training certificates remain visible and open in their lightbox', async ({ page, browser }, testInfo) => {
    await page.goto('/certificates/', { waitUntil: 'domcontentloaded' });
    const cards = page.locator('.cert-card');
    await expect(cards).toHaveCount(5);
    const firstImage = cards.first().locator('img');
    await expect(firstImage).toHaveAttribute('width', '1536');
    await expect(firstImage).toHaveAttribute('height', '1024');
    await expect(firstImage).toHaveJSProperty('naturalWidth', 1536);
    await cards.first().click();
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    await expect(page.locator('#lbCaption')).toContainText('Торт на миллион');
    await expect(page.locator('#lbImg')).toHaveAttribute('src', /cert_tort_million\.webp$/);
    const close = page.locator('#lbOverlay').getByRole('button', { name: 'Закрыть' });
    await expect(close).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await close.click();
    await expect(page.locator('#lbOverlay')).not.toHaveClass(/active/);
    const opener = cards.first().locator('.cert-card__open');
    await expect(opener).toBeFocused();
    await opener.press('Enter');
    await expect(page.locator('#lbOverlay')).toHaveClass(/active/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#lbOverlay')).not.toHaveClass(/active/);
    await expect(opener).toBeFocused();

    const context = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: page.viewportSize(),
      javaScriptEnabled: false,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    });
    try {
      const fallback = await context.newPage();
      await fallback.goto('/certificates/', { waitUntil: 'domcontentloaded' });
      const staticCards = fallback.locator('.cert-card');
      await expect(staticCards).toHaveCount(5);
      for (const card of await staticCards.all()) {
        await expect(card).toHaveCSS('opacity', '1');
        const image = card.locator('img');
        const link = card.getByRole('link');
        await expect(link).toHaveAttribute('href', await image.getAttribute('src'));
      }
      await staticCards.first().getByRole('link').click();
      await expect(fallback).toHaveURL(/cert_tort_million\.webp$/);
    } finally { await context.close(); }
  });
});

test.describe('SEO infrastructure', () => {
  test('sitemap contains public landing pages and excludes /call/', async ({ page, request }) => {
    const response = await request.get('/sitemap.xml');
    expect(response.ok()).toBeTruthy();
    const xml = await response.text();
    for (const href of [
      '/zakazat-tort-spb/',
      '/tort-s-dostavkoy/',
      '/tort-na-den-rozhdeniya/',
      '/bento-torty/',
      '/detskie-torty/',
      '/svadebnye-torty/',
      '/o-konditere/',
      '/dostavka-i-oplata/',
      '/otzyvy/',
    ]) {
      expect(xml).toContain(`https://milovicake.ru${href}`);
    }
    expect(xml).not.toContain('https://milovicake.ru/call/');
    const entries = await page.evaluate((body) => {
      const doc = new DOMParser().parseFromString(body, 'application/xml');
      if (doc.querySelector('parsererror')) throw new Error('Invalid sitemap XML');
      return [...doc.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'url')]
        .map((entry) => ({
          loc: entry.getElementsByTagNameNS('*', 'loc')[0]?.textContent,
          lastmod: entry.getElementsByTagNameNS('*', 'lastmod')[0]?.textContent,
        }));
    }, xml);
    expect(entries.length).toBeGreaterThanOrEqual(pages.length);
    // Sitemap lastmod is a calendar date generated in the site's Moscow timezone.
    // Comparing its UTC-midnight instant to Date.now() falsely rejects today's
    // site date during the final three UTC hours of the previous day.
    const siteDateParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const siteToday = `${siteDateParts.find((part) => part.type === 'year').value}-${siteDateParts.find((part) => part.type === 'month').value}-${siteDateParts.find((part) => part.type === 'day').value}`;
    for (const { loc, lastmod } of entries) {
      expect(lastmod, `${loc} must have a lastmod`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const timestamp = Date.parse(`${lastmod}T00:00:00Z`);
      expect(Number.isNaN(timestamp), `${loc} has an invalid date`).toBe(false);
      expect(new Date(timestamp).toISOString().slice(0, 10), `${loc} has a non-calendar date`).toBe(lastmod);
      // Validated YYYY-MM-DD strings sort in calendar order.
      expect(lastmod <= siteToday, `${loc} has a future site-calendar date`).toBe(true);
    }
  });

  test('robots allows crawlers to see /call/ noindex without putting it in the sitemap', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).not.toMatch(/^Disallow:\s*\/call\//m);
    const call = await (await request.get('/call/')).text();
    expect(call).toMatch(/<meta name="robots" content="noindex, nofollow"/);
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).not.toContain('https://milovicake.ru/call/');
  });

  test('homepage business hours split Monday from Tuesday-Saturday in visible text and schema', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText('Пн, 10:00–22:00 · Вт–Сб, 10:00–21:00');
    await expect(page.locator('body')).not.toContainText('Пн–Вс');
    const graph = await page.locator('head script[type="application/ld+json"]').evaluate((node) => JSON.parse(node.textContent)['@graph']);
    const business = graph.find((item) => Array.isArray(item['@type']) && item['@type'].includes('LocalBusiness'));
    expect(business.openingHoursSpecification).toEqual([
      expect.objectContaining({ dayOfWeek: ['Monday'], opens: '10:00', closes: '22:00' }),
      expect.objectContaining({ dayOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '10:00', closes: '21:00' }),
    ]);
    expect(business.contactPoint.hoursAvailable).toHaveLength(2);
    expect(JSON.stringify(business)).not.toContain('Sunday');
  });
});

function contrastRatio(foreground, background) {
  const linearize = (value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([r, g, b]) => (0.2126 * linearize(r)) + (0.7152 * linearize(g)) + (0.0722 * linearize(b));
  const l1 = luminance(foreground);
  const l2 = luminance(background);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function assertContrast(page, selector, minimum = 4.5) {
  const samples = await page.locator(selector).evaluateAll((nodes) => {
    const parse = (value) => {
      const match = String(value).match(/rgba?\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
      if (!match) return null;
      return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
    };
    const composite = (front, back) => {
      const alpha = front[3] + back[3] * (1 - front[3]);
      if (alpha === 0) return [0, 0, 0, 0];
      return [
        (front[0] * front[3] + back[0] * back[3] * (1 - front[3])) / alpha,
        (front[1] * front[3] + back[1] * back[3] * (1 - front[3])) / alpha,
        (front[2] * front[3] + back[2] * back[3] * (1 - front[3])) / alpha,
        alpha,
      ];
    };
    const backgroundFor = (node) => {
      let current = node;
      let background = [255, 255, 255, 1];
      const layers = [];
      while (current) {
        const style = getComputedStyle(current);
        let color = parse(style.backgroundColor);
        // Градиент рисует собственную поверхность: у «золотой»/тёмной кнопки
        // background-color прозрачный, а фон задан background-image. Берём первый
        // цветовой стоп, иначе проба сравнивала текст с фоном страницы.
        if ((!color || color[3] === 0) && /gradient\(/i.test(style.backgroundImage)) {
          color = parse(style.backgroundImage);
        }
        if (color && color[3] > 0) layers.push(color);
        current = current.parentElement;
      }
      for (let i = layers.length - 1; i >= 0; i -= 1) background = composite(layers[i], background);
      return background;
    };
    return nodes
      .filter((node) => {
        const style = getComputedStyle(node);
        return style.display !== 'none' && style.visibility !== 'hidden';
      })
      .map((node) => ({
        text: (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100),
        color: parse(getComputedStyle(node).color),
        background: backgroundFor(node),
        opacity: Number(getComputedStyle(node).opacity || '1'),
      }));
  });

  expect(samples.length, `${selector} should resolve to at least one visible node`).toBeGreaterThan(0);
  for (const sample of samples) {
    expect(sample.color, `${selector} should expose an RGB text color`).not.toBeNull();
    expect(sample.opacity, `${selector} should not lower text opacity (${sample.text})`).toBe(1);
    const ratio = contrastRatio(sample.color, sample.background);
    expect(ratio, `${selector} contrast ${ratio.toFixed(2)}:1 for “${sample.text}”`).toBeGreaterThanOrEqual(minimum);
  }
}

async function useLightTheme(page) {
  await page.addInitScript(() => localStorage.setItem('mc_theme', 'light'));
}

test.describe('production-measured contrast regressions', () => {
  test('homepage measured text pairs remain WCAG AA', async ({ page }) => {
    await useLightTheme(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    for (const selector of [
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
      '.site-footer .footer-col--brand p',
      '.site-footer .footer-col h4',
      '.site-footer .footer-address',
      '#calcFill .calc-opt:not(.selected) .opt-label',
    ]) {
      await assertContrast(page, selector);
    }
  });

  test('About-page primary CTA remains WCAG AA', async ({ page }) => {
    await useLightTheme(page);
    await page.goto('/o-konditere/', { waitUntil: 'domcontentloaded' });
    await assertContrast(page, '.info-btn-primary');
  });

  test('Gatchina measured contrast and suburb stories remain WCAG AA in both themes', async ({ page }, testInfo) => {
    test.setTimeout(180000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      if (!localStorage.getItem('mc_theme')) localStorage.setItem('mc_theme', 'light');
    });
    await page.goto('/prigorody/gatchina/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await assertContrast(page, '.hero .btn-primary.btn-primary--hero');
    await assertContrast(page, '.prigorody-page .calc-options:not(#calcDecor) .calc-opt.selected .opt-label');
    const cities = testInfo.project.name === 'chromium-desktop'
      ? ['gatchina', 'kolpino', 'krasnoe-selo', 'kronshtadt', 'kudrovo', 'lomonosov',
        'murino', 'pavlovsk', 'peterhof', 'pushkin', 'sestroretsk', 'shushary', 'tosno', 'vsevolozhsk']
      : ['gatchina', 'pushkin'];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => localStorage.setItem('mc_theme', value), theme);
      for (const city of cities) {
        await page.goto('/prigorody/' + city + '/', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.locator('.city-story').scrollIntoViewIfNeeded();
        await expect(page.locator('.city-story__text')).toHaveCSS('opacity', '1');
        await expect(page.locator('.city-story__text p')).toHaveCount(3);
        await assertContrast(page, '.city-story__text p');
      }
    }
  });
});

test.describe('suburb links and page-specific resilience', () => {
  test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

  test('catalog product names remain intact in image and carousel attributes', async ({ page, browserName }, testInfo) => {
    // All 15 catalog routes in Chromium desktop; representative home and
    // generated suburb on narrow screens and the other browser engines.
    const allCities = ['gatchina', 'kolpino', 'krasnoe-selo', 'kronshtadt', 'kudrovo',
      'lomonosov', 'murino', 'pavlovsk', 'peterhof', 'pushkin', 'sestroretsk',
      'shushary', 'tosno', 'vsevolozhsk'];
    const cities = browserName === 'chromium' && testInfo.project.name === 'chromium-desktop'
      ? allCities : ['pushkin'];
    test.setTimeout(180000);
    const name = 'Пирожное "Павлова"';
    for (const route of ['/', ...cities.map(city => '/prigorody/' + city + '/')]) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#loader')).toBeHidden();
      await page.locator('#catalogGrid').scrollIntoViewIfNeeded();
      const card = page.locator('#card-5');
      await expect(card).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('h3')).toHaveText(name);
      const imgs = card.locator('.slide-img img');
      await expect(imgs).toHaveCount(3);
      for (const img of await imgs.all()) await expect(img).toHaveAttribute('alt', name);
      await expect(card.locator('.slide-prev')).toHaveAccessibleName('Предыдущее фото — ' + name);
      await expect(card.locator('.slide-next')).toHaveAccessibleName('Следующее фото — ' + name);
      const malformed = await card.locator('.slide-img img, .slide-btn').evaluateAll(nodes =>
        nodes.flatMap(node => node.getAttributeNames().filter(attr => /павлова|["']/.test(attr))));
      expect(malformed, route).toEqual([]);
      if (route === '/') {
        await page.locator('#tab-maxi-2').click();
        await expect(page.locator('#slider-2 .slide-img img')).toHaveAttribute('alt', 'Макси Бенто');
        await page.locator('#tab-regular-2').click();
        await expect(page.locator('#slider-2 .slide-img img').first()).toHaveAttribute('alt',
          await page.locator('#name-2').innerText());
      }
    }
  });

  test('a suburb Pavlova link hydrates the catalog; the roll link opens the roll', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/prigorody/pushkin/', { waitUntil: 'domcontentloaded' });
    const promo = page.locator('.meringue-promo');
    const pavlova = promo.getByRole('link', { name: 'пирожное Павлова' });
    const roll = promo.getByRole('link', { name: 'меренговый рулет' });
    await expect(pavlova).toHaveAttribute('href', '#catalog');
    await expect(roll).toHaveAttribute('href', '/meringue-roll/?city=pushkin');
    await pavlova.click();
    await expect(page).toHaveURL(/\/prigorody\/pushkin\/#catalog$/);
    const card = page.locator('#card-5');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText('Павлова');
    await expect(card).toBeVisible();
    await expect.poll(() => card.locator('img').first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await roll.click();
    await expect(page).toHaveURL(/\/meringue-roll\/\?city=pushkin$/);
    await expect(page.locator('h1')).toContainText('Меренговый');
    expect(errors).toEqual([]);
  });

  for (const failure of ['session-read', 'session-quota', 'both-storages']) {
    test(`meringue page and FAQ work when ${failure} fails`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript((mode) => {
        if (mode === 'session-read' || mode === 'both-storages') {
          Object.defineProperty(window, 'sessionStorage', { configurable: true, get() {
            throw new DOMException('Storage blocked', 'SecurityError');
          }});
        } else {
          const setItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (this === window.sessionStorage) throw new DOMException('Quota exceeded', 'QuotaExceededError');
            return setItem.call(this, key, value);
          };
        }
        if (mode === 'both-storages') Object.defineProperty(window, 'localStorage', { configurable: true, get() {
          throw new DOMException('Storage blocked', 'SecurityError');
        }});
      }, failure);
      await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
      if (failure === 'both-storages') {
        await page.getByRole('button', { name: 'Без аналитики' }).click();
        await expect(page.locator('.mc-consent-overlay')).toBeHidden();
      }
      await expect(page.locator('#loader')).toBeHidden();
      const faq = page.locator('details.mr-faq-item').first();
      await faq.locator('summary').click();
      await expect(faq).toHaveAttribute('open', '');
      await expect(faq.locator('p')).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('suburb header and text remain readable while actually switching themes', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mc_theme', 'light'));
    await page.goto('/prigorody/', { waitUntil: 'domcontentloaded' });
    for (const theme of ['light', 'dark']) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const header = page.locator('#siteHeader');
      expect(await header.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(41, 27, 18)');
      expect(await contrastOnBackground(page.locator('#themeToggleBtn'), '#siteHeader')).toBeGreaterThanOrEqual(3);
      expect(await contrastOnBackground(page.locator('#siteHeader .header-logo'), '#siteHeader')).toBeGreaterThanOrEqual(4.5);
      await page.locator('#hubSeoTitle').evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const headerBox = await header.boundingBox();
      const headingBox = await page.locator('#hubSeoTitle').boundingBox();
      expect(headingBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
      expect(await contrastOnBackground(page.locator('.hub-seo > p'), 'body')).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOnBackground(page.locator('.hub-back a'), 'body')).toBeGreaterThanOrEqual(4.5);
      await page.locator('#themeToggleBtn').click();
    }
  });

  test('wedding guests follow the calculator only after opt-in and stay out of public links', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { window.open = () => null; });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const slider = page.locator('#wedGuests');
    const include = page.locator('#wedIncludeGuests');
    const draft = page.locator('#wedBriefExportText');
    const count = page.locator('#wedGuestsOut');
    const links = page.locator('#wedBrief .wed-contact-links a');
    const readLinks = () => links.evaluateAll(items => items.map(a => a.href));
    const original = await readLinks();

    await page.locator('.wed-estimate').click();
    await expect(include).not.toBeChecked();
    await page.locator('#wedMore').click();
    await expect(count).toHaveText('55');
    await expect(slider).toHaveAttribute('aria-valuetext', '55 гостей');
    await expect(page.locator('#wedCalcPrice')).toContainText('28 200 ₽');
    await expect(draft).toHaveValue(/Гостей: ___/);
    await include.check();
    await page.locator('#wedCalcActions a').click();
    await expect(page).toHaveURL(/#wedBrief$/);
    await page.locator('#wedBrief .btn-hero-tg').click();
    await expect(draft).toBeVisible();
    await expect(draft).toHaveValue(/Гостей: 55/);
    const telegramText = await draft.inputValue();
    await page.locator('#wedBrief .btn-hero-max').click();
    await expect(draft).toHaveValue(telegramText);
    expect(new URL(await weddingWhatsAppUrl(page)).searchParams.get('text')).toBe(telegramText);
    await page.locator('#wedDate').evaluate(input => input.form.requestSubmit());
    await expect(page.locator('#wedDateRecoveryText')).toHaveValue(/гостей: 55/);

    await page.locator('#wedFewer').click();
    await expect(page.locator('#wedDateRecovery')).toBeHidden();
    await expect(draft).toHaveValue(/Гостей: 50/);
    await expect(page.locator('#wedBriefCopyStatus')).toContainText('Заявка изменена');
    await slider.press('ArrowRight');
    await expect(draft).toHaveValue(/Гостей: 55/);
    await include.uncheck();
    await expect(draft).toHaveValue(/Гостей: ___/);
    expect(await readLinks()).toEqual(original);
    await slider.press('End');
    await expect(page.locator('#wedMore')).toBeDisabled();
    await page.locator('#wedMore').evaluate(button => button.click());
    await expect(count).toHaveText('150');
    await slider.press('Home');
    await expect(page.locator('#wedFewer')).toBeDisabled();
    await page.locator('#wedFewer').evaluate(button => button.click());
    await expect(count).toHaveText('15');
    await expect(draft).toHaveValue(/Гостей: ___/);
  });

  test('wedding guest controls fit narrow screens in both themes', async ({ page }) => {
    await page.goto('/svadebnye-torty/');
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 360, 390, 600, 901, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const theme of ['light', 'dark']) {
        const view = await page.evaluate(choice => {
          document.documentElement.dataset.theme = choice;
          const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
          return {
            panel: rect('.wed-calc'), range: rect('#wedGuests'), prev: rect('#wedFewer'), next: rect('#wedMore'),
            opt: rect('#wedCalcActions label'), link: rect('#wedCalcActions a'),
            overflow: document.documentElement.scrollWidth - innerWidth,
          };
        }, theme);
        expect(view.overflow).toBeLessThanOrEqual(1);
        expect(view.prev.right).toBeLessThanOrEqual(view.range.left);
        expect(view.next.left).toBeGreaterThanOrEqual(view.range.right);
        expect(view.range.width).toBeGreaterThanOrEqual(64);
        for (const box of [view.prev, view.next, view.opt, view.link]) {
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.left).toBeGreaterThanOrEqual(view.panel.left - 1);
          expect(box.right).toBeLessThanOrEqual(view.panel.right + 1);
        }
      }
    }
  });

  test('roll gallery shows only the selected photo and restores focus on backdrop click', async ({ page }) => {
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    const tiles = page.locator('.gallery-item[data-src]');
    const dialog = page.locator('#lbOverlay');
    const photo = dialog.locator('#lbImg');
    const counter = dialog.locator('#lbArrCounter');
    await tiles.first().click();
    for (const index of [0, 1, 2, 3, 4, 0]) {
      const tile = tiles.nth(index);
      await expect(counter).toHaveText((index + 1) + ' / 5');
      await expect(dialog.locator('#lbCaption')).toHaveText(await tile.getAttribute('data-caption'));
      await expect(photo).toHaveAttribute('alt', await tile.locator('img').getAttribute('alt'));
      await expect(photo).toBeVisible();
      await expect.poll(() => photo.evaluate(img => img.naturalWidth)).toBeGreaterThan(600);
      const bounds = await photo.boundingBox();
      const controls = await dialog.locator('#lbArrows').boundingBox();
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(controls.y);
      for (const id of ['lbX', 'lbPrev', 'lbNext']) {
        const button = await dialog.locator('#' + id).boundingBox();
        expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      }
      await dialog.locator('#lbNext').click();
    }
    await dialog.locator('#lbBg').click({ position: { x: 4, y: 120 } });
    await expect(dialog).toBeHidden();
    await expect(tiles.first()).toBeFocused();
    await expect(photo).toHaveCount(0);
  });

  test('roll gallery recovers a failed format, offers retry and ignores stale loads', async ({ page }) => {
    let failBoth = true;
    const requested = [];
    await page.route(/\/img\/meringue_roll_[23]\.(webp|avif)$/, route => {
      const name = new URL(route.request().url()).pathname.split('/').pop();
      requested.push(name);
      return name === 'meringue_roll_3.avif' || (failBoth && name.startsWith('meringue_roll_2.'))
        ? route.abort('failed') : route.continue();
    });
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    const tiles = page.locator('.gallery-item[data-src]');
    const photo = page.locator('#lbImg');
    const retry = page.locator('#lbRetry');
    await tiles.first().click();
    await expect(photo).toHaveAttribute('src', /meringue_roll_3\.webp$/);
    await expect(photo).toBeVisible();
    expect(requested).toEqual(['meringue_roll_3.avif', 'meringue_roll_3.webp']);
    await page.keyboard.press('ArrowRight');
    await expect(retry).toBeVisible();
    await expect(page.locator('#lbStatus')).toContainText('Не удалось');
    await expect(photo).toHaveCount(0);
    failBoth = false;
    await retry.click();
    await expect(photo).toBeVisible();
    await expect(page.locator('#lbX')).toBeFocused();
    await expect(page.locator('#lbStatus')).toBeEmpty();

    // Rapid input can leave a network response arriving after another selection.
    await page.evaluate(() => {
      const next = document.getElementById('lbNext');
      next.click();
      const old = document.getElementById('lbImg');
      next.click();
      old.dispatchEvent(new Event('error'));
      old.dispatchEvent(new Event('load'));
    });
    await expect(page.locator('#lbArrCounter')).toHaveText('4 / 5');
    await expect(photo).toHaveAttribute('alt', await tiles.nth(3).locator('img').getAttribute('alt'));
    await expect(photo).toBeVisible();
    await expect(retry).toBeHidden();
  });

  test('roll gallery keeps landscape controls clear and ignores cancelled or vertical swipes', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 320 });
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await page.locator('.gallery-item[data-src]').first().click();
    const photo = page.locator('#lbImg');
    const counter = page.locator('#lbArrCounter');
    await expect(photo).toBeVisible();
    const box = await photo.boundingBox();
    const controls = await page.locator('#lbArrows').boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(controls.x);
    expect(controls.y + controls.height).toBeLessThanOrEqual(320);
    const swipe = (x, y, cancel) => photo.evaluate((img, { x, y, cancel }) => {
      function touch(type, clientX, clientY) {
        const event = new Event(type, { bubbles: true });
        const point = { identifier: 5, clientX, clientY };
        Object.assign(event, { touches: type === 'touchstart' ? [point] : [], changedTouches: [point] });
        img.dispatchEvent(event);
      }
      touch('touchstart', 160, 120);
      if (cancel) touch('touchcancel', 160, 120);
      touch('touchend', x, y);
    }, { x, y, cancel });
    await swipe(80, 260, false);
    await expect(counter).toHaveText('1 / 5');
    await swipe(20, 120, true);
    await expect(counter).toHaveText('1 / 5');
    await swipe(40, 124, false);
    await expect(counter).toHaveText('2 / 5');
  });

  test('roll gallery thumbnails work as keyboard buttons and contain focus in the lightbox', async ({ page }) => {
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    const tiles = page.locator('.gallery-item[data-src]');
    const dialog = page.locator('#lbOverlay');
    const close = page.locator('#lbX');
    const image = page.locator('#lbImg');
    await expect(tiles).toHaveCount(5);
    for (const tile of await tiles.all()) {
      await expect(tile).toHaveAttribute('type', 'button');
      await expect(tile).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(tile).toHaveAttribute('aria-label', /Открыть фото:/);
    }

    const secondTile = tiles.nth(1);
    await secondTile.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(close).toBeFocused();
    await expect(page.locator('#lbArrCounter')).toHaveText('2 / 5');
    await expect(image).toHaveAttribute('alt', await secondTile.locator('img').getAttribute('alt'));

    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#lbNext')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#lbArrCounter')).toHaveText('3 / 5');
    await expect(image).toHaveAttribute('alt', await tiles.nth(2).locator('img').getAttribute('alt'));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(secondTile).toBeFocused();

    const thirdTile = tiles.nth(2);
    await thirdTile.focus();
    await page.keyboard.press('Space');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#lbArrCounter')).toHaveText('3 / 5');
    await page.keyboard.press('Escape');
    await expect(thirdTile).toBeFocused();
  });

  test('telephone SVG icons render without parsing errors across landing, call and suburb pages', async ({ page }) => {
    const svgErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /<svg> attribute|<path> attribute/.test(message.text())) {
        svgErrors.push(message.text());
      }
    });
    const paths = ['/', '/call/', '/meringue-roll/',
      ...['gatchina', 'kolpino', 'krasnoe-selo', 'kronshtadt', 'kudrovo', 'lomonosov', 'murino',
        'pavlovsk', 'peterhof', 'pushkin', 'sestroretsk', 'shushary', 'tosno', 'vsevolozhsk']
        .map((city) => `/prigorody/${city}/`)];
    for (const path of paths) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('body')).toBeVisible();
    }
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.order-btns a[href="tel:+79119038886"] svg')).toHaveAttribute('viewBox', '0 0 24 24');
    expect(svgErrors).toEqual([]);
  });

  test('roll header stays legible and uncrowded at 320–1440px', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mc_theme', 'dark'));
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#loader')).toBeHidden();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const theme of ['dark', 'light']) {
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const header = page.locator('.site-hdr');
        expect(await header.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(19, 12, 7)');
        const logo = page.locator('.hdr-logo');
        const order = page.locator('.hdr-order');
        const toggle = page.locator('.lp-theme-toggle');
        // Include the button's own surface, including its real hover transition.
        await expect.poll(() => contrastOnBackground(order, '.site-hdr', '.hdr-order')).toBeGreaterThanOrEqual(4.5);
        await expect.poll(() => contrastOnBackground(toggle, '.site-hdr', '.lp-theme-toggle')).toBeGreaterThanOrEqual(3);
        const [headBox, logoBox, orderBox, toggleBox] = await Promise.all(
          [header, logo, order, toggle].map((item) => item.boundingBox())
        );
        expect(logoBox.x + logoBox.width + 4).toBeLessThanOrEqual(orderBox.x);
        expect(orderBox.x + orderBox.width).toBeLessThanOrEqual(toggleBox.x);
        expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(width);
        expect(logoBox.y + logoBox.height).toBeLessThanOrEqual(headBox.y + headBox.height);
        await toggle.click();
      }
    }
  });

  test('roll copy and navigation retain contrast in both selected themes', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mc_theme', 'dark'));
    await page.goto('/meringue-roll/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#loader')).toBeHidden();
    for (const theme of ['dark', 'light']) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [selector, background, minimum] of [
        ['.hero-desc', 'body', 4.5],
        ['.hero-price-num', 'body', 4.5],
        ['.hero-price-portions', 'body', 4.5],
        ['.hero-price-weight', 'body', 4.5],
        ['.hero-cta-group .btn-ghost', 'body', 4.5],
        ['.breadcrumb-current', 'body', 4.5],
        ['.sec-body', '.split-text', 4.5],
        ['.ingredient-num', '.split-text', 3],
        ['.footer-col--nav a', '.site-footer', 4.5],
        ['.footer-col a[href^="tel:"]', '.site-footer', 4.5],
        ['.footer-col p', '.site-footer', 4.5],
      ]) {
        const item = page.locator(selector).first();
        await item.scrollIntoViewIfNeeded();
        // Wait for the site's own reveal/hover transitions rather than forcing their state.
        await expect.poll(() => item.evaluate((node) => Number(getComputedStyle(node).opacity))).toBe(1);
        await expect.poll(() => contrastOnBackground(item, background), { message: `${theme} ${selector}` }).toBeGreaterThanOrEqual(minimum);
      }
      const backTop = page.locator('#backTop');
      await backTop.scrollIntoViewIfNeeded();
      await expect(backTop).toBeVisible();
      await expect.poll(() => contrastOnBackground(backTop, '.site-footer', '.back-top'),
        { message: `${theme} return link` }).toBeGreaterThanOrEqual(4.5);
      for (const group of ['.hero-cta-group', '.order-btns']) {
        const button = page.locator(group + ' .btn-wa-green');
        await expect.poll(() => contrastOnBackground(button, 'body', '.btn-wa-green')).toBeGreaterThanOrEqual(4.5);
      }
      await page.locator('.lp-theme-toggle').click();
    }
  });
});

test('wedding messenger cards have accessible keyboard focus with no redundant rings', async ({ page }) => {
  await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
  const icons=page.locator('.wed-wrap .wed-contact-links a.btn-hero-messenger');
  await expect(icons).toHaveCount(6);
  for(let i=0;i<6;i++){
    const icon=icons.nth(i);
    const normal=await icon.evaluate(el=>{
      const s=getComputedStyle(el),r=el.getBoundingClientRect();
      return {background:s.backgroundColor,border:parseFloat(s.borderTopWidth),
        radius:parseFloat(s.borderTopLeftRadius),width:r.width,height:r.height};
    });
    expect(normal.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(normal.border).toBeGreaterThan(0);
    expect(normal.radius).toBeGreaterThanOrEqual(12);
    expect(normal.width).toBeGreaterThanOrEqual(44);
    expect(normal.height).toBeGreaterThanOrEqual(44);
    await icon.focus();
    await expect.poll(()=>icon.evaluate(el=>el.matches(':focus-visible'))).toBe(true);
    expect(await icon.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none');
    await icon.evaluate(el=>el.blur());
  }
});

test('wedding navigation has a subtle gold hover line and accessible keyboard state', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });

  const nav = page.locator('.wed-wrap .lp-nav a').first();
  await expect(nav).toBeVisible();
  const underlineOpacity = () => nav.evaluate((node) => Number(getComputedStyle(node, '::after').opacity));
  const fineHover = await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches);
  if (fineHover) {
    await nav.hover();
    await expect.poll(underlineOpacity).toBeGreaterThan(0.9);
    await page.mouse.move(0, 0);
    await expect.poll(underlineOpacity).toBeLessThan(0.1);
  }

  await page.keyboard.press('Tab');
  await nav.focus();
  await expect.poll(underlineOpacity).toBeGreaterThan(0.9);
  expect(await nav.evaluate((node) => node.matches(':focus-visible'))).toBe(true);

  const question = page.locator('.wed-wrap .lp-faq-item summary').first();
  const details = page.locator('.wed-wrap details.lp-faq-item').first();
  await question.scrollIntoViewIfNeeded();
  await question.click();
  await expect(details).toHaveAttribute('open', '');
  expect(await question.evaluate((node) => getComputedStyle(node, '::after').content)).toBe('"+"');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const duration = await nav.evaluate((node) => getComputedStyle(node, '::after').transitionDuration);
  expect(duration.split(',').every((value) => parseFloat(value) === 0)).toBe(true);
});

test('wedding mobile dock never obscures content and remains reachable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });

  const firstAction = page.locator('.wed-mobile-first-action');
  const sticky = page.locator('.wed-mobile-sticky');
  const form = page.locator('#wedDateForm');
  await expect(firstAction).toBeVisible();
  expect((await firstAction.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect((await page.locator('.wed-header .lp-logo').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(sticky).toBeHidden();
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });

  // The optional dock shows only in genuinely free areas of a long editorial page.
  async function findSafeDock() {
    // Editorial section heights change with viewport, fonts and responsive images.
    // Discover a safe position rather than encoding one historic scroll coordinate.
    const foundAt = await page.evaluate(async () => {
      const dock = document.querySelector('.wed-mobile-sticky');
      const limit = document.documentElement.scrollHeight - innerHeight;
      for (let top = 1000; top < limit; top += 100) {
        scrollTo(0, top);
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!dock.hidden) return top;
      }
      return null;
    });
    if (foundAt === null) {
      throw new Error('Wedding enquiry dock has no unobstructed position on the mobile page');
    }
    await expect(sticky).toBeVisible();
  }

  await findSafeDock();
  const dock = await sticky.boundingBox();
  expect(dock.x).toBeGreaterThanOrEqual(0);
  expect(dock.x + dock.width).toBeLessThanOrEqual(390);
  expect(dock.y + dock.height).toBeLessThanOrEqual(844);
  expect(dock.height).toBeGreaterThanOrEqual(44);

  async function placeContentUnderDock(selector) {
    await page.evaluate((sel) => {
      const element = document.querySelector(sel);
      const rect = element.getBoundingClientRect();
      window.scrollBy(0, rect.top - (innerHeight - 58));
    }, selector);
    await expect(sticky).toBeHidden();
  }
  for (const selector of [
    '.wed-clip-toggle', '.wed-collection-card a', '.lp-faq-item summary',
    '.wed-collection-head h2', '.wed-collection-head > p',
    '.wed-proof-cake-visual', '.wed-collection-detail picture',
    '#wedStyles .lp-card picture'
  ]) {
    await placeContentUnderDock(selector);
  }

  await findSafeDock();
  await sticky.click();
  await expect(form).toBeInViewport();
  await expect(sticky).toBeHidden();

  await findSafeDock();
  const menu = page.locator('.wed-mobile-menu summary');
  await menu.click();
  await expect(sticky).toBeHidden();
  await menu.click();

  await page.locator('.landing-footer').scrollIntoViewIfNeeded();
  await expect(sticky).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('wedding mobile photo and video align, branded contacts remain touch accessible', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  for (const width of [320, 390, 560, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const geometry = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const image = rect('.wed-proof-cake-visual');
      const video = rect('.wed-proof-video-frame');
      const caption = rect('.wed-proof-cake .wed-proof-caption');
      const frame = rect('.wed-proof-process');
      const groups = [...document.querySelectorAll('.wed-messenger-contact')];
      return {
        photoWidth: image.width, videoWidth: video.width, xGap: Math.abs(image.left - video.left),
        verticalGap: frame.top - caption.bottom, scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        groups: groups.map((group) => ({
          direction: getComputedStyle(group).flexDirection,
          columns: getComputedStyle(group.querySelector('.wed-contact-links')).gridTemplateColumns.split(' ').length,
          names: [...group.querySelectorAll('.wed-contact-brand-name')].map((name) => ({
            label: name.textContent.trim(),
            visible: getComputedStyle(name).display !== 'none',
          })),
          sizes: [...group.querySelectorAll('a.btn-hero-messenger')].map((el) => el.getBoundingClientRect().height),
        })),
      };
    });
    expect(Math.abs(geometry.photoWidth - geometry.videoWidth)).toBeLessThanOrEqual(1);
    expect(geometry.xGap).toBeLessThanOrEqual(1);
    expect(geometry.verticalGap).toBeGreaterThanOrEqual(25);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1);
    expect(geometry.groups).toHaveLength(2);
    for (const group of geometry.groups) {
      expect(group.direction).toBe('column');
      expect(group.columns).toBe(3);
      expect(group.names).toEqual([
        { label: 'WhatsApp', visible: true },
        { label: 'Telegram', visible: true },
        { label: 'MAX', visible: true },
      ]);
      expect(group.sizes.every((height) => height >= 44)).toBe(true);
    }
  }
});

test('wedding compact phones keep gallery, calculator and enquiry usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  for (const width of [320, 360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });

    const layout = await page.evaluate(() => {
      const card = document.querySelector('.wed-collection-card').getBoundingClientRect();
      const calc = document.querySelector('.wed-calc').getBoundingClientRect();
      const grid = document.querySelector('.wed-collection-grid');
      const dock = document.querySelector('.wed-mobile-sticky');
      const kicker = document.querySelector('.wed-proof-head .wed-collection-kicker');
      const kickerStyle = getComputedStyle(kicker);
      const gridColumns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      // Measure the dock's true width without changing its normal visibility lifecycle.
      const wasHidden = dock.hidden;
      dock.hidden = false;
      const dockRect = dock.getBoundingClientRect();
      dock.hidden = wasHidden;
      return {
        cardWidth: card.width, calcWidth: calc.width, gridColumns,
        dockWidth: dockRect.width, dockLeft: dockRect.left, dockRight: dockRect.right,
        dockHeight: dockRect.height, scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        kickerHeight: kicker.getBoundingClientRect().height,
        kickerLineHeight: parseFloat(kickerStyle.lineHeight),
        kickerOverflow: kicker.scrollWidth - kicker.clientWidth,
      };
    });

    const compact = width <= 375;
    expect(layout.gridColumns).toBe(compact ? 1 : 2);
    if (compact) {
      expect(layout.cardWidth).toBeGreaterThanOrEqual(width - 48);
      expect(layout.calcWidth).toBeGreaterThanOrEqual(width - 85);
    }
    if (width <= 370) {
      expect(layout.kickerHeight).toBeLessThanOrEqual(layout.kickerLineHeight + 2);
      expect(layout.kickerOverflow).toBeLessThanOrEqual(1);
    }
    expect(layout.dockWidth).toBeLessThanOrEqual(240);
    expect(layout.dockHeight).toBeGreaterThanOrEqual(44);
    expect(layout.dockLeft).toBeGreaterThanOrEqual(0);
    expect(layout.dockRight).toBeLessThanOrEqual(width + 1);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  }
});

test('wedding touch layout keeps navigation and gallery return action accessible through tablet breakpoints', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  for (const width of [320, 390, 700, 768, 860]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });

    expect(await page.locator('.wed-proof-note a').count()).toBe(0);
    const backLink = page.locator('.wed-collection-backlink');
    await expect(backLink).toHaveAttribute('href', '#mediaShowcaseTitle');
    await expect(backLink).toContainText('Смотреть реальные работы');
    const geometry = await page.evaluate(() => {
      const selectors = [
        '.wed-wrap .landing-footer nav a',
        '.wed-wrap .landing-footer address a',
        '.wed-wrap .lp-related a',
        '.wed-wrap .mc-consent-trigger',
        '.wed-wrap .wed-collection-backlink',
      ];
      return {
        links: selectors.flatMap((selector) =>
          [...document.querySelectorAll(selector)].map((el) => ({
            selector, height: el.getBoundingClientRect().height,
            right: el.getBoundingClientRect().right,
          }))),
        returnDisplay: getComputedStyle(document.querySelector('.wed-collection-backlink')).display,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(geometry.links.length).toBeGreaterThanOrEqual(15);
    for (const link of geometry.links) {
      expect(link.height, `${width}px ${link.selector}`).toBeGreaterThanOrEqual(44);
      expect(link.right, `${width}px ${link.selector}`).toBeLessThanOrEqual(width + 1);
    }
    expect(geometry.returnDisplay).toBe('flex');
    expect(geometry.overflow).toBeLessThanOrEqual(1);
  }
});

test('wedding collection image sizes match compact one-column and regular two-column widths', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'granted'));
  for (const width of [320, 360, 370, 371, 375, 376, 390, 560, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).not.toHaveClass(/mc-fast-init/, { timeout: 3500 });
    const widths = await page.locator('.wed-collection-grid picture').evaluateAll((pictures) =>
      pictures.map((picture) => {
        const image = picture.querySelector('img');
        const avif = picture.querySelector('source[type="image/avif"]');
        const cssWidth = image.getBoundingClientRect().width;
        const expected = innerWidth <= 370 ? innerWidth - 40 : innerWidth <= 375 ? innerWidth - 48 : innerWidth / 2 - 30;
        return {
          cssWidth, expected,
          imageSizes: image.getAttribute('sizes'),
          avifSizes: avif.getAttribute('sizes'),
        };
      })
    );
    expect(widths).toHaveLength(4);
    for (const image of widths) {
      expect(Math.abs(image.cssWidth - image.expected), `CSS width at ${width}px`).toBeLessThanOrEqual(1);
      expect(image.imageSizes).toContain('(max-width: 370px) calc(100vw - 40px)');
      expect(image.imageSizes).toContain('(max-width: 375px) calc(100vw - 48px)');
      expect(image.avifSizes).toBe(image.imageSizes);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('wedding video mutes when it leaves view and never resumes sound automatically', async ({ page }) => {
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  const frame = page.locator('.wed-proof-video-frame');
  const video = frame.locator('video');
  const sound = frame.locator('.wed-clip-sound');
  await frame.scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate((element) => !element.paused), { timeout: 15000 }).toBe(true);
  await sound.click();
  await expect.poll(() => video.evaluate((element) => !element.muted)).toBe(true);
  await page.locator('.lp-final').scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate((element) => element.paused && element.muted)).toBe(true);
  await frame.scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate((element) => !element.paused && element.muted),
    { timeout: 15000 }).toBe(true);
  await expect(sound).toHaveAttribute('aria-label', 'Включить звук');
});

test.describe('wedding contact without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('replaces the inert date submit with a direct WhatsApp contact', async ({ page }) => {
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
      const form = page.locator('#wedDateForm');
      await expect(form.locator('.wed-date-row')).toBeHidden();
      await expect(page.locator('#wedDateHint')).toBeHidden();
      const fallback = form.locator('.wed-date-nojs-link');
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveAttribute('target', '_blank');
      await expect(fallback).toHaveAttribute('rel', /noopener/);
      const address = new URL(await fallback.getAttribute('href'));
      expect(address.origin).toBe('https://wa.me');
      expect(address.pathname).toBe('/79119038886');
      expect(address.searchParams.get('text')).toContain('Дата свадьбы: ___');
      const bounds = await fallback.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
    }
  });
});

test('wedding first-visit privacy modal receives focus and traps keyboard within its buttons', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('milovi_analytics_consent_v1'));
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  const modal = page.getByRole('dialog', { name: 'Настройки аналитики' });
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute('aria-modal', 'true');
  const close = modal.getByRole('button', { name: 'Закрыть настройки конфиденциальности' });
  await expect.poll(() => page.evaluate(() =>
    document.activeElement?.classList.contains('mc-consent-close') || false
  ), { timeout: 5000 }).toBe(true);
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.mc-consent-dialog'))).toBe(true);
  }
  await close.click();
  await expect(modal).toBeHidden({ timeout: 3000 });
});

test('wedding contacts have valid named groups and blocked popup is announced', async ({ page }) => {
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('group', { name: 'Связаться с Milovi Cake' })).toHaveCount(2);
  await expect(page.getByRole('navigation', { name: 'Связанные разделы' })).toHaveCount(1);
  await expect(page.locator('#wedDateHint')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#wedDateHint')).toContainText('Если WhatsApp недоступен, выберите Telegram или MAX ниже.');
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('#wedDate').evaluate((input) => input.form.requestSubmit());
  await expect(page.locator('#wedDateHint')).toContainText('заблокировал');
  await expect(page.locator('#wedDateFallback')).toBeVisible();
});

test('wedding mobile phone handoff is named and leaves both messenger panels intact', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'denied'));
  for (const width of [320, 390, 700, 701, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
    const phone = page.locator('.wed-phone-direct');
    await expect(page.locator('.wed-messenger-contact--hero .wed-contact-links a')).toHaveCount(3);
    await expect(page.locator('.wed-messenger-contact--final .wed-contact-links a')).toHaveCount(3);
    if (width <= 700) {
      await expect(phone).toBeVisible();
      await expect(phone).toHaveAttribute('href', 'tel:+79119038886');
      await expect(page.getByRole('link', { name: 'Позвонить в Milovi Cake: +7 911 903 88 86', exact: true })).toHaveCount(1);
      const bounds = await phone.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(48);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
      await phone.focus();
      await expect(phone).toBeFocused();
    } else {
      await expect(phone).toBeHidden();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('wedding document exposes main and footer as separate accessible landmarks', async ({ page }) => {
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  const footer = page.locator('footer.landing-footer');
  await expect(footer).toBeVisible();
  expect(await footer.evaluate((el) => el.closest('main'))).toBeNull();
  await expect(footer.locator('.wed-school-project-link'))
    .toHaveAttribute('href', 'https://french.milovicake.ru/');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(1);
  }
});

const localFontPages = ['/o-konditere/', '/bento-torty/', '/svadebnye-torty/',
  '/zakazat-tort-spb/', '/dostavka-i-oplata/', '/otzyvy/'];

test('local landing fonts render without third-party font requests', async ({ page }) => {
  const externalFonts = [];
  const errors = [];
  page.on('request', (request) => {
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(request.url())) externalFonts.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  for (const path of localFontPages) {
    await page.goto(path, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(() => [...document.fonts]
      .filter((face) => face.status === 'loaded').map((face) => face.family));
    expect(loaded, `${path}: loaded font families`).toContain('Cormorant Garamond');
    expect(loaded, `${path}: loaded font families`).toContain('Jost');
    await expect(page.locator('h1')).toBeVisible();
  }
  expect(externalFonts).toEqual([]);
  expect(errors).toEqual([]);
});

test('landing content remains usable when local fonts fail', async ({ page }) => {
  await page.route('**/fonts/*.woff2', (route) => route.abort());
  await page.goto('/o-konditere/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('h1')).toBeVisible();
  const themeButton = page.locator('.lp-theme-toggle');
  await expect(themeButton).toBeVisible();
  const before = await page.locator('html').getAttribute('data-theme');
  await themeButton.click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', before || '');
});

test('wedding editorial header and direct-contact panel keep one balanced visual hierarchy', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('milovi_analytics_consent_v1','denied'));
  for(const width of [320,360,390,430,600,768]){
    await page.setViewportSize({width,height:850});
    await page.goto('/svadebnye-torty/',{waitUntil:'domcontentloaded'});
    const g=await page.evaluate(()=>{
      const r=s=>document.querySelector(s).getBoundingClientRect();
      const border=s=>parseFloat(getComputedStyle(document.querySelector(s)).borderTopWidth);
      const logo=r('.wed-header .lp-logo'),theme=r('.wed-header .lp-theme-toggle'),menu=r('.wed-mobile-menu summary');
      return {
        view:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
        logoRight:logo.right,themeLeft:theme.left,themeRight:theme.right,
        menuLeft:menu.left,menuRight:menu.right,
        heroLinkUnderline:parseFloat(getComputedStyle(document.querySelector('.wed-hero-details > .wed-link')).borderBottomWidth),
        metaRule:border('.wed-meta'),
        contactGroup:document.querySelectorAll('.wed-messenger-contact').length,
        footerContact:document.querySelectorAll('.lp-final .wed-contact-links').length,
      };
    });
    expect(g.overflow).toBeLessThanOrEqual(1);
    expect(g.logoRight).toBeLessThanOrEqual(g.themeLeft-5);
    expect(g.menuLeft-g.themeRight).toBeGreaterThanOrEqual(4);
    expect(g.menuLeft-g.themeRight).toBeLessThanOrEqual(16);
    expect(g.menuRight).toBeLessThanOrEqual(g.view+1);
    expect(g.heroLinkUnderline).toBe(0);
    expect(g.metaRule).toBe(0);
    expect(g.contactGroup).toBe(2);
    expect(g.footerContact).toBe(0);
  }
});

test('wedding consultation preserves selection and offers equal messenger choice without repeated buttons', async ({page}) => {
  await page.goto('/svadebnye-torty/',{waitUntil:'domcontentloaded'});
  const cards=page.locator('.wed-collection-card a');
  await expect(cards).toHaveCount(4);
  await cards.nth(2).click();
  await expect(page).toHaveURL(/#wedBrief$/);
  await expect(page.locator('#wedSelectedStyle')).toContainText('Modern Sculptural');
  const wa=new URL(await weddingWhatsAppUrl(page));
  expect(wa.searchParams.get('text')).toContain('Предпочтительный стиль: Modern Sculptural.');
  await cards.nth(0).click();
  const updated=new URL(await weddingWhatsAppUrl(page));
  expect(updated.searchParams.get('text')).toContain('Предпочтительный стиль: Pure Ivory.');
  expect(updated.searchParams.get('text')).not.toContain('Modern Sculptural');
  await page.locator('.wed-tasting-link').click();
  const withTasting=new URL(await weddingWhatsAppUrl(page));
  expect(withTasting.searchParams.get('text')).toContain('Предпочтительный стиль: Pure Ivory.');
  expect(withTasting.searchParams.get('text')).toContain('Интересует дегустационный сет начинок: да.');
  await cards.nth(1).click();
  const changedStyle=new URL(await weddingWhatsAppUrl(page));
  expect(changedStyle.searchParams.get('text')).toContain('Предпочтительный стиль: Botanical Romance.');
  expect(changedStyle.searchParams.get('text')).not.toContain('Pure Ivory');
  expect(changedStyle.searchParams.get('text').match(/Интересует дегустационный сет начинок: да\./g)).toHaveLength(1);
  await expect(page.locator('#wedBrief .wed-contact-links a')).toHaveCount(3);
  await expect(page.locator('#wedTasting .lp-btn-primary')).toHaveCount(0);
  await expect(page.locator('.lp-final .wed-contact-links')).toHaveCount(0);
});


for (const availability of ['available', 'denied']) {
  test('wedding cross-channel draft preserves style, tasting and honest copy status (' + availability + ')', async ({page}) => {
    await page.addInitScript(mode => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => {
          window.__weddingClipboardWrites = (window.__weddingClipboardWrites || []).concat([text]);
          if (mode === 'denied') throw new Error('NotAllowedError');
        } }
      });
    }, availability);
    await page.setViewportSize({width:320,height:850});
    await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
    await page.locator('.wed-collection-card a[data-wed-style]').nth(1).click();
    await page.locator('.wed-tasting-link').click();
    await page.locator('#wedBrief .btn-hero-tg').click();
    const panel=page.locator('#wedBriefExport');
    const field=page.locator('#wedBriefExportText');
    await expect(panel).toBeVisible();
    await expect(page.locator('#wedBriefCopy')).toBeFocused();
    await expect(page.locator('#wedBriefOpen')).toHaveAttribute('href','https://t.me/milovi_cake');
    await expect(page.locator('#wedBriefOpen')).toHaveAttribute('rel',/noopener/);
    await expect(field).toHaveValue(/Botanical Romance/);
    await expect(field).toHaveValue(/дегустационный сет/);
    const message=await field.inputValue();
    const wa=new URL(await weddingWhatsAppUrl(page));
    expect(wa.searchParams.get('text')).toBe(message);
    await page.locator('#wedBriefCopy').click();
    if (availability === 'available') {
      await expect(page.locator('#wedBriefCopyStatus')).toContainText('Текст скопирован');
      expect(await page.evaluate(() => window.__weddingClipboardWrites)).toEqual([message]);
    } else {
      await expect(page.locator('#wedBriefCopyStatus')).toContainText('недоступно');
      expect(await field.evaluate(el => document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length)).toBe(true);
    }
    await page.locator('#wedBrief .btn-hero-max').click();
    await expect(page.locator('#wedBriefExportTitle')).toContainText('MAX');
    await expect(page.locator('#wedBriefOpen')).toHaveAttribute('href','https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs');
    await expect(field).toHaveValue(message);
    await page.locator('.wed-collection-card a[data-wed-style]').nth(0).click();
    const updated=await field.inputValue();
    expect(updated).toContain('Pure Ivory');
    expect(updated).not.toContain('Botanical Romance');
    expect((updated.match(/Интересует дегустационный сет начинок: да\./g)||[])).toHaveLength(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
}

test('wedding WebKit decodes real moving frames from MP4-first sources', async ({page,browserName}) => {
  test.skip(browserName !== 'webkit', 'Safari-specific real-decoding contract');
  // The autoplay contract is covered independently. For real decoding,
  // use a deterministic manual gesture: autoplay can start while Playwright
  // is resolving the toggle, turning an intended play click into pause.
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/svadebnye-torty/', {waitUntil:'domcontentloaded'});
  const video=page.locator('.wed-proof-video-frame video');
  const sources=video.locator('source');
  await expect(sources).toHaveCount(2);
  await expect(sources.nth(0)).toHaveAttribute('type','video/mp4');
  await expect(sources.nth(0)).toHaveAttribute('src','/img/gallery/videos/video-12-wedding-heart.mp4');
  await expect(sources.nth(1)).toHaveAttribute('type','video/webm');
  await expect(video).toHaveAttribute('preload','none');
  await expect(video).toHaveAttribute('poster','/img/gallery/video-12-wedding-heart-poster.webp');
  await video.scrollIntoViewIfNeeded();
  const frame=page.locator('.wed-proof-video-frame');
  await expect(frame.locator('.wed-clip-controls')).toBeVisible();

  // Контракт «WebKit реально декодирует кадры» имеет смысл только там, где у
  // WebKit есть H.264-декодер. Образ CI (mcr.microsoft.com/playwright:v1.64.1-noble)
  // собирается без него: метаданные MP4 читаются (readyState доходит до 2), но
  // currentTime замирает на 0.005 с, и тест падал на любом PR, хотя разметка и
  // порядок источников безупречны. Спрашиваем движок о codec-поддержке до плеера:
  // «probably» — это настоящий Safari, там стенд обязан пройти до конца.
  const capability=await video.evaluate(v=>({
    h264:v.canPlayType('video/mp4; codecs="avc1.42E01E"'),
    webm:v.canPlayType('video/webm; codecs="vp9"'),
  }));
  test.skip(capability.h264==='', `этот WebKit собран без H.264-декодера (canPlayType="", webm="${capability.webm}"): проверена только разметка MP4-first`);

  // Reduced motion prevents autoplay before the explicit user gesture.
  await expect(video).toHaveJSProperty('paused',true);
  const play=frame.getByRole('button',{name:'Воспроизвести',exact:true});
  await expect(play).toHaveAttribute('aria-pressed','false');
  await play.click();
  await expect.poll(()=>video.evaluate(v=>v.readyState),{timeout:16000,intervals:[250,500,1000]}).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>video.evaluate(v=>v.currentSrc),{timeout:10000}).toContain('video-12-wedding-heart.mp4');
  const advanced=await expect.poll(()=>video.evaluate(v=>v.currentTime),{timeout:12000})
    .toBeGreaterThan(0.25).then(()=>true).catch(()=>false);
  // «maybe» — движок не обещал декодер: молчаливая остановка на такой сборке
  // не дефект страницы. «probably» — обещал; остановка тогда настоящая ошибка.
  test.skip(!advanced && capability.h264!=='probably',
    `WebKit заявил canPlayType="${capability.h264}" и не сдвинул currentTime: сборка без рабочего H.264-декодера`);
  expect(advanced, `currentTime не пошёл вперёд при canPlayType="${capability.h264}"`).toBe(true);
  const capture=()=>video.evaluate(v=>{
    if(v.readyState < 2) return null;
    const canvas=document.createElement('canvas');
    canvas.width=40;canvas.height=72;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx) throw new Error('Canvas 2D unavailable for decoding check');
    ctx.drawImage(v,0,0,40,72);
    const pixels=ctx.getImageData(0,0,40,72).data;
    let checksum=2166136261;
    for(let i=0;i<pixels.length;i+=5)checksum=Math.imul(checksum ^ pixels[i],16777619);
    return checksum>>>0;
  });
  const first=await capture();
  expect(first).not.toBeNull();
  await expect.poll(capture,{timeout:12000,intervals:[500,750,1000]}).not.toBe(first);
});

for (const order of ['date-first', 'style-first']) {
  test('wedding unified enquiry preserves date style and tasting (' + order + ')', async ({page}) => {
    await page.addInitScript(() => {
      localStorage.setItem('milovi_analytics_consent_v1','denied');
      window.open = url => {window.__datePopup = url; return {opener:null};};
    });
    await page.setViewportSize({width:390,height:850});
    await page.goto('/svadebnye-torty/',{waitUntil:'domcontentloaded'});
    const input=page.locator('#wedDate');
    const minimum=await input.getAttribute('min');
    const chosen=await page.evaluate(min=>{
      const date=new Date(min+'T12:00:00');
      date.setDate(date.getDate()+7);
      return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
    },minimum);
    const chooseStyle=async()=>{
      await page.locator('.wed-collection-card a[data-wed-style]').nth(1).click();
      await page.locator('.wed-tasting-link').click();
    };
    if (order==='date-first') {await input.fill(chosen);await chooseStyle();}
    else {await chooseStyle();await input.fill(chosen);}
    await page.locator('#wedBrief .btn-hero-tg').click();
    const draft=page.locator('#wedBriefExportText');
    await expect(draft).toBeVisible();
    const text=await draft.inputValue();
    expect(text).toContain(chosen.slice(0,4));
    expect(text).toContain('Botanical Romance');
    expect(text).toContain('дегустационный сет');
    expect(text).not.toContain('Дата свадьбы: ___');
    const wa=new URL(await weddingWhatsAppUrl(page));
    expect(wa.searchParams.get('text')).toBe(text);
    await page.locator('#wedBrief .btn-hero-max').click();
    await expect(draft).toHaveValue(text);
    await expect(page.locator('#wedBriefOpen')).toHaveAttribute('href','https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs');
    await input.evaluate(el=>el.form.requestSubmit());
    const popup=await page.evaluate(()=>window.__datePopup);
    expect(popup).toBeTruthy();
    const submitted=new URL(popup).searchParams.get('text');
    expect(submitted).toContain(chosen.slice(0,4));
    expect(submitted).toContain('Botanical Romance');
    expect(submitted).toContain('дегустационный сет');
    await input.fill('');
    const cleared=await draft.inputValue();
    expect(cleared).toContain('Дата свадьбы: ___');
    expect(cleared).not.toBe(text);
    expect((cleared.match(/Предпочтительный стиль: /g)||[])).toHaveLength(1);
    await expect(page.locator('#wedBriefCopyStatus')).toContainText('Заявка изменена');
    await page.locator('#wedBrief .btn-hero-tg').click();
    await expect(draft).toHaveValue(cleared);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
}

test('wedding clipboard success invalidates after change and in-flight copy cannot lie', async ({page}) => {
  await page.addInitScript(()=>{
    localStorage.setItem('milovi_analytics_consent_v1','denied');
    window.__copyWrites=[];
    window.__copyPending=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:(text)=>new Promise(resolve=>{
        window.__copyWrites.push(text);
        window.__copyPending.push(resolve);
      })
    }});
  });
  await page.goto('/svadebnye-torty/',{waitUntil:'domcontentloaded'});
  await page.locator('.wed-collection-card a[data-wed-style]').nth(1).click();
  await page.locator('#wedBrief .btn-hero-tg').click();
  const field=page.locator('#wedBriefExportText'), copy=page.locator('#wedBriefCopy');
  const original=await field.inputValue();
  await copy.click();
  await copy.click(); // a second gesture must not issue a competing write
  expect(await page.evaluate(()=>window.__copyPending.length)).toBe(1);
  await expect(page.locator('#wedBriefCopyStatus')).toContainText('Копирование ещё выполняется');
  await page.locator('#wedBrief .btn-hero-max').click();
  await page.evaluate(()=>window.__copyPending.shift()());
  await expect(page.locator('#wedBriefOpen')).toHaveText('Открыть MAX');
  await expect(page.locator('#wedBriefCopyStatus')).toHaveText('Текст скопирован. Теперь откройте MAX.');
  await page.locator('.wed-collection-card a[data-wed-style]').nth(0).click();
  const updated=await field.inputValue();
  expect(updated).not.toBe(original);
  await expect(page.locator('#wedBriefCopyStatus')).toContainText('Заявка изменена');
  expect(await page.evaluate(()=>window.__copyWrites.at(-1))).toBe(original);

  await copy.click();
  await page.locator('.wed-collection-card a[data-wed-style]').nth(1).click();
  await page.evaluate(()=>window.__copyPending.shift()());
  await expect(page.locator('#wedBriefCopyStatus')).toContainText('Заявка изменилась');
  await expect(page.locator('#wedBriefCopyStatus')).not.toContainText('Текст скопирован');

  const latest=await field.inputValue();
  await copy.click();
  await page.evaluate(()=>window.__copyPending.shift()());
  await expect(page.locator('#wedBriefCopyStatus')).toContainText('Текст скопирован');
  expect(await page.evaluate(()=>window.__copyWrites.at(-1))).toBe(latest);
  expect((await page.evaluate(()=>window.__copyWrites)).length).toBe(3);
});

test('wedding date retry cannot reopen a blocked draft with yesterday’s date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-08-28T20:59:59Z'));
  await page.goto('/svadebnye-torty/');
  await page.evaluate(() => {
    window.weddingOpens = [];
    window.open = url => { window.weddingOpens.push(url); return null; };
  });
  const date = page.locator('#wedDate');
  await date.fill('2027-08-28');
  await date.evaluate(input => input.form.requestSubmit());
  await expect(page.locator('#wedDateRecoveryText')).toHaveValue(/28 августа/);
  await page.clock.setFixedTime(new Date('2027-08-28T21:00:01Z'));
  await page.locator('#wedDateFallback').click();
  await expect(page.locator('#wedDateRecovery')).toBeHidden();
  await expect(page.locator('#wedDateRecoveryText')).toHaveValue('');
  await expect(date).toHaveAttribute('min', '2027-08-29');
  expect(await page.evaluate(() => window.weddingOpens)).toHaveLength(1);
});

test('wedding brief drops an expired date on the next handoff after midnight', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-08-28T20:59:59Z'));
  await page.goto('/svadebnye-torty/');
  await page.locator('#wedDate').fill('2027-08-28');
  await page.locator('[data-wed-style]').first().click();
  await page.locator('#wedBrief .btn-hero-tg').click();
  const draft = page.locator('#wedBriefExportText');
  await expect(draft).toHaveValue(/28 августа/);
  await page.clock.setFixedTime(new Date('2027-08-28T21:00:01Z'));
  await page.locator('#wedBrief .btn-hero-max').click();
  await expect(page.locator('#wedSelectedDate')).toBeHidden();
  await expect(draft).toHaveValue(/Дата свадьбы: ___/);
  await expect(draft).toHaveValue(/Pure Ivory/);
  expect(new URL(await weddingWhatsAppUrl(page)).searchParams.get('text')).toBe(await draft.inputValue());
});

test('wedding brief lets guests review and remove only the details they chose', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto('/svadebnye-torty/');
  const choices = page.locator('#wedBrief .wed-choices');
  const draft = page.locator('#wedBriefExportText');
  const date = page.locator('#wedDate');
  const channels = page.locator('#wedBrief .wed-contact-links a');
  const links = () => channels.evaluateAll(items => items.map(link => link.href));
  const original = await links();
  await expect(choices).toBeHidden();
  await page.locator('#wedMore').click();
  await expect(choices).toBeHidden();
  await page.locator('#wedIncludeGuests').check();
  await date.fill('2099-08-28');
  await page.locator('[data-wed-style]').nth(2).click();
  await page.locator('.wed-tasting-link').click();
  await expect(choices).toHaveClass(/ym-hide-content/);
  await expect(choices.locator('li:visible')).toHaveCount(4);
  await expect(choices).toContainText('28 августа 2099');
  await expect(choices).toContainText('55');
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[320, 740], [1440, 900], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.locator('.wed-tasting-link').click();
    await expect.poll(() => choices.evaluate(list => {
      const header = document.querySelector('.wed-header').getBoundingClientRect();
      return [...list.querySelectorAll('button'), ...document.querySelectorAll('#wedBrief .wed-contact-links a')].every(el => {
        const rect = el.getBoundingClientRect();
        return rect.top >= header.bottom - 1 && rect.bottom <= innerHeight && rect.width >= 44 &&
          rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth && el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1;
      });
    }), { message: 'wedding choices and contacts at ' + width }).toBe(true);
  }
  await page.locator('#wedBrief .btn-hero-tg').click();
  await expect(page.locator('#wedBriefCopy')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#wedBriefOpen')).toBeInViewport({ ratio: 1 });
  await expect(draft).toHaveValue(/Modern Sculptural/);
  await date.evaluate(input => input.form.requestSubmit());
  await expect(page.locator('#wedDateRecoveryText')).toHaveValue(/2099/);
  await choices.getByRole('button', { name: 'Убрать стиль из заявки' }).press('Enter');
  const tasting = choices.getByRole('button', { name: 'Убрать дегустацию из заявки' });
  await expect(tasting).toBeFocused();
  await expect(page.locator('#wedDateRecoveryText')).toHaveValue('');
  await expect(draft).not.toHaveValue(/Modern Sculptural/);
  await expect(draft).toHaveValue(/дегустационный сет/);
  await choices.getByRole('button', { name: 'Убрать дату из заявки' }).click();
  await expect(date).toHaveValue('');
  await expect(draft).toHaveValue(/Дата свадьбы: ___/);
  await expect(draft).toHaveValue(/Гостей: 55/);
  await page.locator('#wedBrief .btn-hero-max').click();
  expect(new URL(await weddingWhatsAppUrl(page)).searchParams.get('text')).toBe(await draft.inputValue());
  await tasting.click();
  await expect(draft).not.toHaveValue(/дегустац/);
  await expect(page.locator('.wed-brief-helper')).toContainText('Нужна дегустация');
  await choices.getByRole('button', { name: 'Убрать число гостей из заявки' }).click();
  await expect(page.locator('#wedGuests')).toHaveValue('55');
  await expect(page.locator('#wedIncludeGuests')).not.toBeChecked();
  await expect(draft).toHaveValue(/Гостей: ___/);
  await expect(choices).toBeHidden();
  await expect(page.locator('#wedBriefExport')).toBeHidden();
  await expect(page.locator('#wedBrief .btn-hero-wa')).toBeFocused();
  expect(await links()).toEqual(original);
});

test('wedding private draft stays out of links and blocked WhatsApp offers full recovery', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('milovi_analytics_consent_v1', 'denied');
    window.__privateWeddingAttempts = [];
    window.open = url => { window.__privateWeddingAttempts.push(url); return null; };
  });
  await page.goto('/svadebnye-torty/', { waitUntil: 'domcontentloaded' });
  const date = page.locator('#wedDate');
  await date.fill(await date.getAttribute('min'));
  await page.locator('.wed-collection-card a[data-wed-style]').nth(1).click();
  await page.locator('.wed-tasting-link').click();
  await page.locator('#wedBrief .btn-hero-wa').click();
  const actual = await page.evaluate(() => window.__privateWeddingAttempts[0]);
  const full = new URL(actual).searchParams.get('text');
  expect(full).toContain('Botanical Romance');
  expect(full).not.toContain('Дата свадьбы: ___');
  await expect(page.locator('#wedBriefExport')).toBeVisible();
  await expect(page.locator('#wedBriefExportText')).toHaveValue(full);
  await expect(page.locator('#wedBriefExportText')).toHaveClass(/ym-disable-keys/);
  await expect(page.locator('#wedBriefOpen')).toHaveAttribute('href', 'https://wa.me/79119038886');
  const hrefs = await page.locator('a[href]').evaluateAll(links => links.map(link => link.href));
  expect(hrefs).not.toContain(actual);
});


for (const route of ['/', '/meringue-roll/']) {
  test('first-visit privacy focus is inside the visible dialog on ' + route, async ({page}) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('qa-first-privacy-visit')) {
        localStorage.removeItem('milovi_analytics_consent_v1');
        sessionStorage.setItem('qa-first-privacy-visit','1');
      }
    });
    await page.goto(route, {waitUntil:'domcontentloaded'});
    const modal = page.getByRole('dialog', {name:'Настройки аналитики'});
    const close = modal.getByRole('button', {name:'Закрыть настройки конфиденциальности'});
    await expect(modal).toBeVisible();
    await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(modal.locator('[data-choice="granted"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await modal.locator('[data-choice="denied"]').click();
    await expect(modal).toBeHidden();
    await page.evaluate(() => window.MiloviConsent.open());
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(modal).toBeHidden();
    expect(await page.evaluate(() => window.MiloviConsent.getChoice())).toBe('denied');
  });
}


test('meringue first paint is not gated by deferred navigation or a loading screen', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'denied'));
  let releaseNav;
  const gate = new Promise(resolve => { releaseNav = resolve; });
  let intercepted = false;
  await page.route('**/js/nav.js*', async route => {
    intercepted = true;
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/meringue-roll/', {waitUntil:'commit'});
    await expect.poll(() => intercepted).toBe(true);
    await expect(page.locator('.hero-photo img')).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('opacity', '1');
    await expect(page.locator('#loader')).toHaveCount(0);
    if (await page.evaluate(() => matchMedia('(max-width: 1024px)').matches)) {
      for (const selector of ['.hero-title', '.hero-desc', '.hero-price-block', '.hero-cta-group']) {
        await expect(page.locator(selector)).toHaveCSS('animation-name','none');
        await expect(page.locator(selector)).toHaveCSS('opacity','1');
      }
    }
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  } finally { releaseNav(); }
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('#faq')).toBeAttached();
});

test('meringue scroll progress skips document height at zero and tracks actual scroll', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(() => {
    localStorage.setItem('milovi_analytics_consent_v1', 'denied');
    window.__mrProgressReads = [];
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
    Object.defineProperty(Element.prototype, 'scrollHeight', {
      ...descriptor,
      get() {
        if (this === document.body && (new Error().stack || '').includes('syncProgress')) {
          window.__mrProgressReads.push(window.scrollY);
        }
        return descriptor.get.call(this);
      }
    });
  });
  await page.goto('/meringue-roll/', {waitUntil:'load'});
  const progress = page.locator('#mrScrollProgress');
  await expect.poll(() => progress.evaluate(el => parseFloat(el.style.width))).toBe(0);
  expect(await page.evaluate(() => window.__mrProgressReads.filter(y => y === 0))).toEqual([]);
  const assertProgress = async (stage) => {
    await expect.poll(() => progress.evaluate(el => {
      const total = document.body.scrollHeight - window.innerHeight;
      const expected = total > 0 ? window.scrollY / total * 100 : 0;
      return Math.abs(parseFloat(el.style.width) - expected);
    }), {message: `progress after ${stage}`}).toBeLessThan(0.2);
  };
  await page.evaluate(() => window.scrollTo({top:500,behavior:'instant'}));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await assertProgress('manual scroll');
  expect(await page.evaluate(() => window.__mrProgressReads.some(y => y > 0))).toBe(true);
  // Reload restoration belongs to the browser: headless WebKit may restore
  // zero. The indicator must match the actual position, whichever it is.
  await page.reload({waitUntil:'load'});
  await assertProgress('native reload position');
  expect(await page.evaluate(() => window.__mrProgressReads.filter(y => y === 0))).toEqual([]);
  await page.goto('/meringue-roll/#faq', {waitUntil:'load'});
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await assertProgress('same-document FAQ fragment');
  // Exercise a fresh document at a nonzero fragment as well as a same-page
  // hash change; do not rely on the engine's optional reload restoration.
  await page.goto('/privacy/', {waitUntil:'load'});
  await page.goto('/meringue-roll/#faq', {waitUntil:'load'});
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await assertProgress('fresh-document FAQ fragment');
  // Document geometry can change after scroll restoration without scroll/resize.
  const before = await page.evaluate(() => ({y:window.scrollY, height:document.body.scrollHeight}));
  await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.id = 'mrProgressTestSpacer';
    spacer.style.cssText = 'height:1200px;display:block;overflow-anchor:none';
    document.body.appendChild(spacer);
  });
  await expect.poll(() => page.evaluate(() => document.body.scrollHeight)).toBeGreaterThan(before.height + 1000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before.y);
  await assertProgress('document height increases without scrolling');
  await page.evaluate(() => document.getElementById('mrProgressTestSpacer').remove());
  await expect.poll(() => page.evaluate(() => document.body.scrollHeight)).toBeLessThan(before.height + 1000);
  await assertProgress('document height returns');
  await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await assertProgress('return to top');
  expect(await page.evaluate(() => window.__mrProgressReads.filter(y => y === 0))).toEqual([]);
});


test.describe('meringue responsive hero formats', () => {
  test.use({ serviceWorkers: 'block' });
  test('meringue hero selects one cropped image with or without AVIF support', async ({browser}, testInfo) => {
    const baseURL = testInfo.project.use.baseURL;
    // The desktop and mobile projects each own one representative viewport.
    // Do not resize a mobile emulation to desktop mid-test: Chromium may issue
    // both responsive preload candidates while recalculating the viewport.
    const viewport = testInfo.project.use.isMobile
      ? {width:390,height:844}
      : {width:1440,height:900};
    const heroPath = /\/img\/meringue_roll(?:-hero-[md](?:2x)?)?\.(?:avif|webp)$/;
    for (const noAvif of [false, true]) {
      const context = await browser.newContext({
        baseURL, viewport, serviceWorkers:'block',
        deviceScaleFactor:testInfo.project.use.deviceScaleFactor,
        isMobile:testInfo.project.use.isMobile,
        hasTouch:testInfo.project.use.hasTouch,
      });
      try {
        const page = await context.newPage();
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'denied'));
        const requests = [];
        page.on('request', request => {
          const path = new URL(request.url()).pathname;
          if (heroPath.test(path)) requests.push(path);
        });
        if (noAvif) {
          await page.route('**/meringue-roll/', async route => {
            const response = await route.fetch();
            const body = (await response.text()).replaceAll('type="image/avif"', 'type="image/x-unsupported"');
            await route.fulfill({response, body});
          });
        }
        await page.goto('/meringue-roll/', {waitUntil:'load'});
        const image = page.locator('.hero-photo picture img');
        await image.evaluate(img => img.decode());
        await page.waitForLoadState('networkidle');
        const path = await image.evaluate(img => new URL(img.currentSrc).pathname);
        const crop = viewport.width <= 1024 ? 'm' : 'd';
        expect(path).toMatch(new RegExp('/img/meringue_roll-hero-' + crop + '(?:2x)?\\.' + (noAvif ? 'webp' : 'avif') + '$'));
        expect(requests, 'exactly one hero asset, no portrait original or duplicate fallback').toEqual([path]);
      } finally {
        await context.close();
      }
    }
  });
});

test('meringue decorative backgrounds remain lazy and fill their sections', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('milovi_analytics_consent_v1', 'denied'));
  await page.goto('/meringue-roll/', {waitUntil:'domcontentloaded'});
  // These three headings always sit on dark photos, even in the light theme.
  const accents = page.locator('.style-band-quote em, .delivery-section h2 em');
  await expect(accents).toHaveCount(3);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await expect.poll(() => accents.evaluateAll(nodes => nodes.map(node => {
      const css = getComputedStyle(node);
      return [css.color, css.backgroundImage];
    }))).toEqual(Array(3).fill(['rgb(232, 184, 122)', 'none']));
  }
  const images=page.locator('img.style-band-photo,img.delivery-bg');
  await expect(images).toHaveCount(3);
  const sources=['../img/meringue_roll_bg.webp','../img/meringue_roll_bg.webp','../img/meringue_roll_4.webp'];
  for(let i=0;i<3;i++){
    const image=images.nth(i);
    await expect(image).toHaveAttribute('src',sources[i]);
    await expect(image).toHaveAttribute('loading','lazy');
    await expect(image).toHaveAttribute('alt','');
    // Empty alt exposes a presentational image without redundant aria-hidden.
    await expect(image.and(page.getByRole('img'))).toHaveCount(0);
    await image.scrollIntoViewIfNeeded();
    await expect.poll(()=>image.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);
    const geometry=await image.evaluate(e=>{
      const section=e.matches('.delivery-bg')?e.closest('.delivery-section'):e.parentElement;
      const r=e.getBoundingClientRect(),p=section.getBoundingClientRect(),s=getComputedStyle(e);
      return {delta:Math.max(Math.abs(r.width-p.width),Math.abs(r.height-p.height),Math.abs(r.left-p.left),Math.abs(r.top-p.top)),fit:s.objectFit,opacity:s.opacity,filter:s.filter};
    });
    expect(geometry.delta).toBeLessThanOrEqual(1);
    expect(geometry.fit).toBe('cover');
    if(i<2)expect(geometry.opacity).toBe('0.08');
    else expect(geometry.filter).toBe('brightness(0.12) saturate(0.5)');
  }
});

for (const route of ['/prigorody/', '/certificates/', '/call/']) {
  for (const theme of ['light', 'dark']) {
    test('document paints before deferred consent loader on ' + route + ' (' + theme + ')', async ({page}) => {
      await page.addInitScript(theme => {
        localStorage.setItem('mc_theme', theme);
        localStorage.setItem('milovi_analytics_consent_v1', 'denied');
        // Isolate the DOMContentLoaded dependency from the obsolete 1.2s fallback:
        // the old implementation must fail even on a slow runner.
        const nativeTimeout = window.setTimeout;
        window.setTimeout = function(callback, delay, ...args) {
          if (delay === 1200 && typeof callback === 'function' && callback.name === 'reveal') {
            return nativeTimeout.call(window, callback, 60000, ...args);
          }
          return nativeTimeout.call(window, callback, delay, ...args);
        };
      }, theme);
      let releaseConsent;
      const gate = new Promise(resolve => { releaseConsent = resolve; });
      let intercepted = false;
      await page.route('**/js/consent-analytics.js*', async route => {
        intercepted = true;
        await gate;
        await route.continue();
      });
      try {
        await page.goto(route, {waitUntil:'commit'});
        await expect.poll(() => intercepted).toBe(true);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('body')).toHaveCSS('opacity', '1');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
      } finally { releaseConsent(); }
      await page.waitForLoadState('domcontentloaded');
    });
  }
}

for (const route of ['/', '/prigorody/gatchina/']) {
  productionTest('contact form recovers blocked and oversized WhatsApp drafts privately on ' + route, async ({page}, testInfo) => {
    const mobile = testInfo.project.name.includes('mobile');
    const theme = mobile ? 'dark' : 'light';
    await page.setViewportSize({width:mobile ? 320 : 1440,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(theme => {
      localStorage.setItem('mc_theme',theme);
      localStorage.setItem('milovi_analytics_consent_v1','granted');
      window.__contactQA = {events:[],popups:[],handles:[],blocked:true};
      window.gtag = (...args) => window.__contactQA.events.push(['ga',...args]);
      window.ym = (...args) => window.__contactQA.events.push(['ym',...args]);
      window.open = url => {
        window.__contactQA.popups.push(String(url));
        if (window.__contactQA.blocked) return null;
        const handle = {opener:'original'};
        window.__contactQA.handles.push(handle);
        return handle;
      };
    },theme);
    await page.route(/(?:googletagmanager\.com|google-analytics\.com|mc\.yandex\.ru|wa\.me|whatsapp\.com)/,route=>route.abort());
    await page.goto(productionURL(route),{waitUntil:'domcontentloaded'});
    const form=page.locator('#fphone').locator('xpath=ancestor::form'),send=form.locator('button[type=submit]');
    const marker='SYNTHETIC_CONTACT_TEST';
    await page.locator('#fname').fill(marker);
    await page.locator('#fphone').fill('+7 000 000 00 00');
    await page.locator('#fcomment').fill(marker);
    await send.click();
    const panel=page.locator('#contactHandoffRecovery'), field=panel.locator('textarea'), link=panel.locator('a');
    await expect(panel).toBeVisible();
    await expect(field).toBeFocused();
    const original=await page.evaluate(()=>window.__contactQA.popups[0]);
    const full=new URL(original).searchParams.get('text');
    await expect(field).toHaveValue(full);
    await expect(field).toHaveClass(/ym-disable-keys/);
    await expect(panel).toHaveClass(/ym-hide-content/);
    await expect(link).toHaveAttribute('href','https://wa.me/79119038886');
    await expect(link).toHaveClass(/ym-disable-tracklink/);
    const leads=()=>page.evaluate(()=>window.__contactQA.events.filter(e=>e[0]==='ga'&&e[1]==='event'&&e[2]==='generate_lead').map(e=>e[3]));
    expect(await leads()).toEqual([]);
    const contrast=await panel.evaluate(e=>{
      const lum=s=>s.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{
        v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
      }).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
      const st=getComputedStyle,bg=st(e).backgroundColor,t=e.querySelector('textarea'),a=e.querySelector('a');
      return Math.min(ratio(st(e.querySelector('[role=status]')).color,bg),ratio(st(e.querySelector('label')).color,bg),
        ratio(st(t).color,st(t).backgroundColor),ratio(st(a).color,st(a).backgroundColor));
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    // overflow-x:hidden can conceal an entire overflowing grid track; test
    // actual viewport coordinates and readable text, not document scrollWidth.
    const layout = await panel.evaluate(e => {
      const r=e.getBoundingClientRect();
      const cards=[...document.querySelectorAll('#contacts .contacts-grid > .card')];
      const within=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1;
      const controls=cards.every(card=>{
        const bounds=card.getBoundingClientRect();
        return within(bounds,{left:0,right:innerWidth})&&
          [...card.querySelectorAll('a,button,input,textarea')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().width>0)
          .every(n=>within(n.getBoundingClientRect(),bounds)&&(!n.clientWidth||n.scrollWidth<=n.clientWidth+1));
      });
      const values=[...document.querySelectorAll('#contacts .contact-primary-item .contact-primary-value')];
      const textFits=values.every(n=>{const range=document.createRange();range.selectNodeContents(n);return within(range.getBoundingClientRect(),n.closest('a').getBoundingClientRect());});
      const phone=document.querySelector('#contacts .contact-primary-item[href^="tel:"]');
      const noIndentationText=[...phone.childNodes].filter(n=>n.nodeType===3).every(n=>!n.textContent.includes(String.fromCharCode(160)));
      return {width:r.width,inside:within(r,{left:0,right:innerWidth}),controls,textFits,noIndentationText};
    });
    expect(layout).toMatchObject({inside:true,controls:true,textFits:true,noIndentationText:true});
    if (mobile) expect(layout.width).toBeGreaterThanOrEqual(220);
    await page.evaluate(()=>window.__contactQA.blocked=false);
    await link.click();
    expect(await page.evaluate(()=>window.__contactQA.popups)).toEqual([original,original]);
    expect(await page.evaluate(()=>window.__contactQA.handles[0].opener)).toBeNull();
    expect(await leads()).toEqual([{path:route,lead_channel:'whatsapp',lead_source:'contact_form'}]);
    await page.locator('#fcomment').fill('т'.repeat(1500)+marker);
    await expect(panel).toHaveCount(0);
    await send.click();
    await expect(field).toHaveValue(new RegExp(marker));
    expect((await field.inputValue()).includes('т'.repeat(1500)+marker)).toBe(true);
    expect(await page.evaluate(()=>window.__contactQA.popups.length)).toBe(2);
    expect(await leads()).toHaveLength(1);
    expect(JSON.stringify(await page.evaluate(()=>window.__contactQA.events))).not.toContain(marker);
    expect(await page.locator('a[href]').evaluateAll((a,marker)=>a.some(x=>x.href.includes(marker)),marker)).toBe(false);
    await page.locator('#fcomment').fill(marker+' edited');
    await expect(panel).toHaveCount(0);
  });
}

// Consent fine print crosses both a deliberately dark homepage card and
// theme-following suburb cards. Test actual text/link against both ends of
// the card gradient, rather than assuming the global page theme is its color.
for (const route of ['/', '/prigorody/gatchina/', '/svadebnye-torty/']) {
  for (const theme of ['light', 'dark']) {
    test('contact and wedding fine print stays readable on ' + route + ' (' + theme + ')', async ({page}, testInfo) => {
      const mobile = testInfo.project.name.includes('mobile');
      await page.setViewportSize({width:mobile ? 320 : 1440,height:844});
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.addInitScript(theme => {
        localStorage.setItem('mc_theme',theme);
        localStorage.setItem('milovi_analytics_consent_v1','denied');
      },theme);
      await page.goto(route,{waitUntil:'domcontentloaded'});
      const wedding=route.includes('svadebnye-torty');
      const target=page.locator(wedding?'.wed-meta':'#contacts .consent-note').first();
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeVisible();
      const contrast=()=>target.evaluate((e,wedding)=>{
        const channels=s=>s.match(/[\d.]+/g).map(Number);
        const lum=v=>v.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
          .reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
        const st=getComputedStyle;
        const bg=st(e.closest(wedding?'.wed-hero':'.card'));
        const stops=[...bg.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(m=>channels(m[0]));
        if(!stops.length)stops.push(channels(bg.backgroundColor));
        const score=(n,b)=>{
          const s=st(n),fg=channels(s.color);
          const alpha=(fg[3]??1)*Number(s.opacity)*(n===e?1:Number(st(e).opacity));
          const blend=fg.slice(0,3).map((v,i)=>v*alpha+b[i]*(1-alpha));
          const a=lum(blend),z=lum(b);
          return (Math.max(a,z)+.05)/(Math.min(a,z)+.05);
        };
        return Math.min(...[e,...e.querySelectorAll('a')].flatMap(n=>stops.map(b=>score(n,b))));
      },wedding);
      await expect.poll(contrast).toBeGreaterThanOrEqual(4.5);
      if(!wedding&&!mobile) {
        await target.locator('a').first().hover();
        await expect.poll(contrast).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
}

test('wedding estimate link leads to the usable guest calculator', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/svadebnye-torty/');
  await page.locator('.wed-estimate').click();
  await expect(page).toHaveURL(/#wedCalcTitle$/);
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('#wedCalcTitle').getBoundingClientRect().top -
    document.querySelector('.wed-header').getBoundingClientRect().bottom
  )).toBeGreaterThanOrEqual(12);
  await expect(page.locator('#wedGuests')).toBeInViewport();
  await page.locator('#wedGuests').press('ArrowRight');
  await expect(page.locator('#wedGuestsOut')).toHaveText('55');
});

test('meringue quick links reach the photos, ingredients and delivery below the header', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const id of ['gallery', 'composition', 'delivery']) {
    await page.goto('/meringue-roll/');
    await page.locator(`.hero-links a[href="#${id}"]`).click();
    await expect(page).toHaveURL(new RegExp('#' + id + '$'));
    await expect.poll(() => page.evaluate(id => {
      const top = document.getElementById(id).getBoundingClientRect().top;
      return top >= document.querySelector('.site-hdr').getBoundingClientRect().bottom - 1 && top < innerHeight / 2;
    }, id)).toBe(true);
  }
});

test('roll order from the price section keeps price, messengers and phone in view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/meringue-roll/');
  await page.evaluate(() => document.fonts.ready);
  const shortcut = page.locator('.split-order');
  await expect(shortcut).toHaveAttribute('href', '#order');
  await expect(page.locator('#order .price-card-num')).toHaveText('2 800 ₽');
  await expect(page.locator('#order a')).toHaveCount(4);
  for (const [width, height] of [[390, 844], [844, 390], [667, 375], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await shortcut.click();
    await expect(page).toHaveURL(/#order$/);
    await expect.poll(() => page.evaluate(() => {
      const header = document.querySelector('.site-hdr').getBoundingClientRect().bottom;
      return [...document.querySelectorAll('#order a, #order .price-card-num')].every(el => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return rect.top >= header - 1 && rect.bottom <= innerHeight && el.contains(hit) && el.scrollWidth <= el.clientWidth + 1;
      });
    }), { message: 'order controls at ' + width }).toBe(true);
  }
});

test('roll safe area keeps review and order links clear, with return link out of mobile copy', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/meringue-roll/');
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--mr-safe-top', '44px');
    return document.fonts.ready;
  });
  const header = page.locator('.site-hdr');
  const top = page.locator('#backTop');
  const rect = locator => locator.evaluate(el => el.getBoundingClientRect().toJSON());
  const bottom = (await rect(header)).bottom;
  expect(bottom).toBe(104);
  expect((await rect(page.locator('.hdr-order'))).top).toBeGreaterThanOrEqual(44);
  expect((await rect(page.locator('.hero-photo'))).top).toBeGreaterThanOrEqual(bottom);
  for (const id of ['gallery', 'composition', 'reviews', 'order', 'delivery']) {
    const section = page.locator('#' + id);
    await section.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    expect(Math.abs((await rect(section)).top - bottom)).toBeLessThanOrEqual(1);
    await expect(top).not.toBeInViewport();
  }
  await top.scrollIntoViewIfNeeded();
  await expect(top).toBeInViewport();
  await expect(top).toHaveCSS('position', 'static');
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#reviews').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await expect(top).toHaveCSS('position', 'fixed');
  await expect(top).toBeVisible();
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
