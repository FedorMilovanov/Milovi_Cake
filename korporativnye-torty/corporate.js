/* ==========================================================================
   MILOVI CAKE — CORPORATE · «МАСШТАБ»
   Route-scoped controller for /korporativnye-torty/ only. No dependencies,
   no network calls, no storage beyond the shared mc_theme key.
   ========================================================================== */
(function () {
  'use strict';

  var RUB = '<span class="rub" aria-hidden="true"><svg viewBox="0 0 7 11" fill="none" stroke="currentColor" stroke-width="0.9"><path d="M1.9 10.25V1.05h2.4a1.62 1.62 0 0 1 0 3.24H1.9"/><path d="M.6 6.15h5.15"/></svg></span><span class="sr-only">\u20bd</span>';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var statusTimers = {};

  function setStatus(el, message, timeout) {
    if (!el) return;
    el.textContent = message;
    var key = el.id || 'x';
    clearTimeout(statusTimers[key]);
    if (timeout) statusTimers[key] = setTimeout(function () { el.textContent = ''; }, timeout);
  }

  function fmt(n) {
    return Math.round(n).toLocaleString('ru-RU').replace(/\u00A0/g, '\u2009');
  }

  function num(n, digits) {
    return n.toFixed(digits || 0).replace('.', ',');
  }

  /* ── Theme ─────────────────────────────────────────────────────────── */
  var root = document.documentElement;
  var themeBtn = $('#themeToggle');
  var themeMeta = $('meta[name="theme-color"]');

  function syncTheme() {
    var dark = root.getAttribute('data-theme') === 'dark';
    if (themeBtn) {
      themeBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      themeBtn.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
    }
    if (themeMeta) {
      themeMeta.setAttribute('content', dark ? themeMeta.dataset.dark : themeMeta.dataset.light);
    }
  }

  if (themeBtn) {
    syncTheme();
    themeBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('mc_theme', next); } catch (e) {}
      syncTheme();
    });
  }

  /* ── Masthead ──────────────────────────────────────────────────────── */
  var masthead = $('#masthead');
  var lastY = window.scrollY;
  function onScroll() {
    var y = window.scrollY;
    if (masthead) masthead.classList.toggle('is-scrolled', y > 24);
    lastY = y;
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ── Mobile menu ───────────────────────────────────────────────────── */
  var menuBtn = $('#menuBtn');
  var mobileMenu = $('#mobileMenu');
  function closeMenu(returnFocus) {
    if (!mobileMenu || !menuBtn) return;
    mobileMenu.classList.remove('is-open');
    mobileMenu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.setAttribute('aria-label', 'Открыть меню');
    root.classList.remove('menu-open');
    setBackdropInert(false);
    if (returnFocus) menuBtn.focus();
  }
  /* всё, что под оверлеем, не должно ловить фокус, пока меню открыто */
  var menuBackdrop = ['main', 'footer', '.mobile-cta', '.print-brief']
    .map(function (sel) { return $(sel); })
    .filter(Boolean);
  function setBackdropInert(on) {
    menuBackdrop.forEach(function (el) {
      if (on) { el.setAttribute('inert', ''); return; }
      /* у мобильной CTA свой владелец видимости: скрытую не размораживаем */
      if (el.id === 'mobileCta' && el.getAttribute('aria-hidden') === 'true') return;
      el.removeAttribute('inert');
    });
  }

  function focusSection(id) {
    var target = document.getElementById(id);
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.addEventListener('blur', function () { target.removeAttribute('tabindex'); }, { once: true });
  }

  if (menuBtn && mobileMenu) {
    menuBtn.addEventListener('click', function () {
      var open = menuBtn.getAttribute('aria-expanded') === 'true';
      if (open) { closeMenu(true); return; }
      mobileMenu.hidden = false;
      mobileMenu.classList.add('is-open');
      menuBtn.setAttribute('aria-expanded', 'true');
      menuBtn.setAttribute('aria-label', 'Закрыть меню');
      root.classList.add('menu-open');
      setBackdropInert(true);
      var first = mobileMenu.querySelector('a');
      if (first) first.focus({ preventScroll: true });
    });
    $$('a', mobileMenu).forEach(function (a) {
      a.addEventListener('click', function () {
        var href = a.getAttribute('href') || '';
        closeMenu(false);
        if (href.charAt(0) === '#') {
          setTimeout(function () { focusSection(href.slice(1)); }, 70);
        } else {
          menuBtn.focus();
        }
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') {
        closeMenu(true);
      }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 960) closeMenu();
    });
  }

  /* ── Section tracking: rail + nav ──────────────────────────────────── */
  var tracked = ['manifesto', 'formats', 'scale', 'logo', 'works', 'process', 'legal', 'brief']
    .map(function (id) { return document.getElementById(id); })
    .filter(Boolean);

  var railLinks = $$('.rail a');
  var navLinks = $$('.nav a');

  function setCurrent(id) {
    /* тёмная секция «Юрлицам»: индекс на ней перекрашивается, иначе 10 px текст едва виден */
    document.documentElement.classList.toggle('rail-on-dark', id === 'legal');
    railLinks.forEach(function (a) {
      if (a.dataset.rail === id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
    navLinks.forEach(function (a) {
      var target = a.getAttribute('href').slice(1);
      if (target === id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }

  if ('IntersectionObserver' in window && tracked.length) {
    var current = null;
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          if (current !== entry.target.id) {
            current = entry.target.id;
            setCurrent(current);
          }
        }
      });
    }, { rootMargin: '-42% 0px -52% 0px', threshold: 0 });
    tracked.forEach(function (s) { spy.observe(s); });
  }

  /* ── Formats accordion ────────────────────────────────────────────── */
  var formatArticles = $$('.format');
  formatArticles.forEach(function (article, index) {
    var head = $('.format__head', article);
    var panel = $('.format__panel', article);
    if (!head || !panel) return;
    /* progressive enhancement: panels ship open, JS collapses all but the first */
    var startOpen = index === 0;
    article.classList.toggle('is-open', startOpen);
    head.setAttribute('aria-expanded', startOpen ? 'true' : 'false');
    panel.hidden = !startOpen;
    head.addEventListener('click', function () {
      var isOpen = head.getAttribute('aria-expanded') === 'true';
      formatArticles.forEach(function (other) {
        var oh = $('.format__head', other);
        var op = $('.format__panel', other);
        oh.setAttribute('aria-expanded', 'false');
        op.hidden = true;
        other.classList.remove('is-open');
      });
      if (!isOpen) {
        head.setAttribute('aria-expanded', 'true');
        panel.hidden = false;
        article.classList.add('is-open');
      }
    });
  });

  /* ── Scale instrument ─────────────────────────────────────────────── */
  var state = { guests: 100, weightMin: 15, weightMax: 18, shape: 'sheet' };

  var range = $('#guestsRange');
  var guestsOut = $('#guestsOut');
  var presets = $$('[data-guests]');
  var resWeight = $('#resWeight');
  var resPortions = $('#resPortions');
  var resPrice = $('#resPrice');
  var resTiers = $('#resTiers');
  var drawingSvg = $('#scaleDrawing');
  var drawingLabel = $('#drawingLabel');
  var drawingTotal = $('#drawingTotal');

  /* ── Единый прайс: только подтверждённые позиции каталога ──────────────
     Многоярусные корпоративные и 3D-конструкции сверх каталога — индивидуальный
     расчёт, свадебный тариф 3 000 ₽/кг здесь не применяется.
     Источник: каталог milovicake.ru (бисквит 2 800/кг от 2 кг, 3D 5 000/кг от 3 кг,
     капкейки 350 ₽/шт от 6 шт одного вкуса, «Павлова» 350 ₽/шт от 2 шт). */
  var PRICE = {
    biscuit: { perKg: 2800, minKg: 2 },
    cake3d: { perKg: 5000, minKg: 3 },
    cupcakes: { perUnit: 350, minQty: 6 },
    pavlova: { perUnit: 350, minQty: 2 }
  };
  var GUESTS_MIN = 20;
  var GUESTS_MAX = 250;
  /* домен онлайн-заявки: шире слайдера, потому что крупные заказы принимаем
     с индивидуальным согласованием, но не бесконечно */
  var GUESTS_DOMAIN = 20000;
  var QTY_DOMAIN = 100000;
  var WEIGHT_DOMAIN = 1000;
  // Outside the interactive calculator domain, construction and price require agreement.
  var GUESTS_INDIVIDUAL = GUESTS_MAX;
  /* верхняя граница порции: выше — уже не «на гостя», а избыток */
  var PORTION_MAX_HARD = 0.35;
  var PORTION_MIN = 0.15;
  var PORTION_MAX = 0.18;

  function ceilTo(v, step) { return Math.ceil(v / step - 1e-9) * step; }

  /* вес считаем вверх до 0,1 кг, чтобы нижняя граница не занижала заказ */
  function weightRange(guests, minKg) {
    var floorKg = minKg || PRICE.biscuit.minKg;
    var min = ceilTo(Math.max(floorKg, guests * PORTION_MIN), 0.1);
    var max = Math.max(min, ceilTo(guests * PORTION_MAX, 0.1));
    return { min: min, max: max };
  }

  function tierWord(n) {
    if (n === 1) return '1 ярус';
    if (n <= 4) return n + ' яруса';
    return '4 яруса или несколько тортов';
  }

  /* русские склонения: 1 плита, 2 плиты, 5 плит, 21 плита */
  function plural(n, one, few, many) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  function tierCount(weight) {
    if (weight <= 3) return 1;
    if (weight <= 6) return 2;
    if (weight <= 10) return 3;
    return 4;
  }

  function computeGuests(g) {
    var w = weightRange(g, PRICE.biscuit.minKg);
    /* ярусность считаем по среднему весу: на границе 9–10,8 кг
       «4 яруса» выглядели бы неправдой */
    var tiers = tierCount((w.min + w.max) / 2);
    return {
      g: g,
      weightMin: w.min,
      weightMax: w.max,
      /* нижняя граница цены округляется только вверх */
      price: Math.ceil((w.min * PRICE.biscuit.perKg) / 100) * 100,
      tiers: tiers,
      tiersLabel: w.max > 15 ? '4 яруса или 2 торта' : tierWord(tiers)
    };
  }

  /* ── Схема: два формата — ярусами и прямоугольной плитой ─────────────── */
  var CELL_CM = 5;        // сторона порционного квадрата, см
  var SHEET_H = 8;        // высота плиты, см
  var SHEET_AREA = 2400;  // площадь одной плиты 60 × 40 см, см²
  /* Размеры в сантиметрах остаются внутренней геометрией расчёта и не выводятся
     на страницу: предельные формы и габариты производства согласуются
     индивидуально, а не публикуются как обещание. */
  var SHOW_DIMENSIONS = false;

  function round5(v) { return Math.max(5, Math.round(v / 5) * 5); }

  /* плита: целые квадраты 5 × 5 см на порцию, лист 60 × 40 см — предел одной плиты.
     Стороны кратны 5 см, вместимость целых порций всегда не меньше числа гостей. */
  var SHEET_MAX_L = 60;
  var SHEET_MAX_W = 40;

  function sheetSpec(g) {
    var cells = Math.max(1, Math.ceil(g));
    var n = 1;
    while (n <= 40) {
      var need = Math.ceil(cells / n) * CELL_CM * CELL_CM;
      var best = null;
      var fallback = null;
      for (var l = 20; l <= SHEET_MAX_L; l += 5) {
        var w = Math.ceil(need / l / 5) * 5;
        if (w < 15) w = 15;
        if (w > SHEET_MAX_W) continue;
        var area = l * w;
        if (area < need || area > SHEET_AREA) continue;
        var ratio = l / w;
        var cand = { l: l, w: w, area: area, ratio: ratio };
        if (ratio >= 1.2 && ratio <= 1.8) {
          if (!best || area < best.area || (area === best.area && Math.abs(ratio - 1.45) < Math.abs(best.ratio - 1.45))) best = cand;
        } else if (!fallback || area < fallback.area) {
          fallback = cand;
        }
      }
      if (!best) best = fallback;
      if (best && Math.floor(best.area / (CELL_CM * CELL_CM)) * n >= cells) {
        return {
          n: n,
          l: best.l,
          w: best.w,
          h: SHEET_H,
          area: best.area,                       /* площадь одной плиты, см² */
          totalArea: best.area * n,              /* площадь всех плит */
          cells: Math.floor(best.area / (CELL_CM * CELL_CM)) * n
        };
      }
      n++;
    }
    return { n: 1, l: SHEET_MAX_L, w: SHEET_MAX_W, h: SHEET_H, area: SHEET_AREA, totalArea: SHEET_AREA, cells: Math.floor(SHEET_AREA / 25) };
  }

  function sheetLabel(g) {
    var s = sheetSpec(g);
    var word = s.n === 1 ? 'Плита' : s.n + '\u00a0' + plural(s.n, 'плита', 'плиты', 'плит');
    if (!SHOW_DIMENSIONS) return word;
    return word + ' ' + s.l + '\u00a0×\u00a0' + s.w + '\u00a0см';
  }

  function drawTiered(data) {
    var textPad = window.innerWidth <= 560 ? 36 : 0;
    var tiers = Math.min(data.tiers, 4);
    var avg = (data.weightMin + data.weightMax) / 2;
    var tierH = 8.5;                       // cm
    var ratios = [1, 0.78, 0.6, 0.46];
    var sumSq = 0;
    for (var i = 0; i < tiers; i++) sumSq += ratios[i] * ratios[i];
    var volume = (avg * 1000) / 0.8;       // cm³, schematic density
    var baseD = Math.sqrt((4 * volume) / (Math.PI * tierH * sumSq));
    baseD = Math.max(16, Math.min(baseD, 78));

    var cakeH = tiers * tierH;
    var maxWidthPx = 400;
    var maxHeightPx = 252;
    var scale = Math.min(16, maxWidthPx / baseD, maxHeightPx / (cakeH + 3));

    var svgW = 560;
    var tableY = 344;
    var cx = 288;
    var w0 = baseD * scale;
    var h = tierH * scale;
    var plateH = Math.max(4, 1.4 * scale);
    var plateW = w0 + Math.max(14, 2.4 * scale);

    var parts = [];
    var lineX1 = 34;
    var lineX2 = svgW - 20;
    parts.push('<line class="dw-line-soft" x1="' + lineX1 + '" y1="' + tableY + '" x2="' + lineX2 + '" y2="' + tableY + '"/>');

    // plate
    parts.push('<rect class="dw-line-soft" x="' + (cx - plateW / 2) + '" y="' + (tableY - plateH) + '" width="' + plateW + '" height="' + plateH + '" rx="1.5"/>');

    // tiers bottom-up
    for (var t = 0; t < tiers; t++) {
      var w = w0 * ratios[t];
      var y = tableY - plateH - h * (t + 1);
      parts.push('<rect class="dw-cake" x="' + (cx - w / 2) + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="1.5"/>');
      parts.push('<ellipse class="dw-cake-top" cx="' + cx + '" cy="' + y + '" rx="' + (w / 2) + '" ry="' + Math.min(6, w * 0.055) + '"/>');
      parts.push('<line class="dw-gold" opacity="0.5" x1="' + (cx - w / 2 + 6) + '" y1="' + (y + h - 5) + '" x2="' + (cx + w / 2 - 6) + '" y2="' + (y + h - 5) + '"/>');
    }

    var topY = tableY - plateH - h * tiers;
    var totalH = cakeH + 1.4;
    var baseDcm = Math.round(baseD);

    // dimension: height (left)
    var dimX = Math.max(36, cx - plateW / 2 - 26);
    if (SHOW_DIMENSIONS) {
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + topY + '" x2="' + dimX + '" y2="' + tableY + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + topY + '" x2="' + (dimX - 5) + '" y2="' + (topY + 6) + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + topY + '" x2="' + (dimX + 5) + '" y2="' + (topY + 6) + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + tableY + '" x2="' + (dimX - 5) + '" y2="' + (tableY - 6) + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + tableY + '" x2="' + (dimX + 5) + '" y2="' + (tableY - 6) + '"/>');
    }
    if (SHOW_DIMENSIONS) {
      parts.push('<text class="dw-text-strong" x="' + (dimX - 9) + '" y="' + ((topY + tableY) / 2) + '" text-anchor="end">H ≈ ' + Math.round(totalH) + ' см</text>');
    }

    // dimension: diameter (bottom)
    var dimY = tableY + 22;
    if (SHOW_DIMENSIONS) {
      parts.push('<line class="dw-line" x1="' + (cx - w0 / 2) + '" y1="' + dimY + '" x2="' + (cx + w0 / 2) + '" y2="' + dimY + '"/>');
      parts.push('<line class="dw-line" x1="' + (cx - w0 / 2) + '" y1="' + dimY + '" x2="' + (cx - w0 / 2 + 6) + '" y2="' + (dimY - 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + (cx - w0 / 2) + '" y1="' + dimY + '" x2="' + (cx - w0 / 2 + 6) + '" y2="' + (dimY + 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + (cx + w0 / 2) + '" y1="' + dimY + '" x2="' + (cx + w0 / 2 - 6) + '" y2="' + (dimY - 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + (cx + w0 / 2) + '" y1="' + dimY + '" x2="' + (cx + w0 / 2 - 6) + '" y2="' + (dimY + 5) + '"/>');
    }
    if (SHOW_DIMENSIONS) {
      parts.push('<text class="dw-text-strong" x="' + cx + '" y="' + (dimY + 18) + '" text-anchor="middle">Ø ≈ ' + baseDcm + ' см</text>');
    }

    return {
      parts: parts,
      bounds: { l: (SHOW_DIMENSIONS ? Math.min(dimX - 84, cx - w0 / 2 - 18) : cx - w0 / 2 - 18) - textPad, r: cx + w0 / 2 + 22, t: Math.max(4, topY - 28), b: dimY + 32 },
      title: 'Схема ярусного торта для ' + data.g + ' гостей',
      desc: 'Условная схема многоярусного торта: ' + tierWord(tiers).toLowerCase() +
        (SHOW_DIMENSIONS ? ', диаметр около ' + baseDcm + ' см, высота около ' + Math.round(totalH) + ' см' : '') +
        '. Схема, не фотография.',
      label: 'Схема <b>ярусности</b>'
    };
  }

  function drawSheet(data, narrow) {
    /* на телефонах подписи внутри схемы крупнее (CSS) — нужен запас слева под «H ≈ …» */
    var textPad = window.innerWidth <= 560 ? 36 : 0;
    var spec = sheetSpec(data.g);
    var n = spec.n, L = spec.l, W = spec.w;
    var x0 = 56;

    /* схема показывает одну плиту: количество плит подписано под размером */
    var slabW = narrow ? 240 : 300;
    var scale = slabW / L;
    var bh = Math.max(22, spec.h * scale);
    var dx = Math.min(slabW * 0.5, W * scale * 0.62);
    var dy = dx * 0.55;
    var capH = 10;

    var contentH = dy + capH + bh + 52;
    var frontTop = (300 - contentH) / 2 + dy + capH;

    var parts = [];
    var cols = Math.round(L / CELL_CM);
    var rows = Math.round(W / CELL_CM);
    var sx = x0, topY = frontTop;

    // верхняя грань
    parts.push('<path class="dw-cake-top" d="M' + sx + ' ' + topY + ' L' + (sx + slabW) + ' ' + topY +
      ' L' + (sx + slabW + dx) + ' ' + (topY - dy) + ' L' + (sx + dx) + ' ' + (topY - dy) + ' Z"/>');

    // сетка нарезки 5 × 5 см
    for (var c = 1; c < cols; c++) {
      var tx = sx + slabW * (c / cols);
      parts.push('<line class="dw-line-soft" opacity="0.6" x1="' + tx + '" y1="' + topY + '" x2="' + (tx + dx) + '" y2="' + (topY - dy) + '"/>');
    }
    for (var r = 1; r < rows; r++) {
      var ty = topY - dy * (r / rows);
      parts.push('<line class="dw-line-soft" opacity="0.6" x1="' + (sx + dx * (r / rows)) + '" y1="' + ty + '" x2="' + (sx + slabW + dx * (r / rows)) + '" y2="' + ty + '"/>');
    }

    // боковая грань
    parts.push('<path class="dw-cake-side" d="M' + (sx + slabW) + ' ' + topY + ' L' + (sx + slabW + dx) + ' ' + (topY - dy) +
      ' L' + (sx + slabW + dx) + ' ' + (topY - dy + bh) + ' L' + (sx + slabW) + ' ' + (topY + bh) + ' Z"/>');

    // лицевая грань
    parts.push('<rect class="dw-cake" x="' + sx + '" y="' + topY + '" width="' + slabW + '" height="' + bh + '" rx="1.5"/>');

    // подложка
    parts.push('<rect class="dw-line-soft" x="' + (sx - 4) + '" y="' + (topY + bh) + '" width="' + (slabW + 8) + '" height="2.6" rx="1.3"/>');

    // размер: высота
    var dimX = x0 - 30;
    if (SHOW_DIMENSIONS) {
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + frontTop + '" x2="' + dimX + '" y2="' + (frontTop + bh) + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + frontTop + '" x2="' + (dimX + 5) + '" y2="' + (frontTop + 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + dimX + '" y1="' + (frontTop + bh) + '" x2="' + (dimX + 5) + '" y2="' + (frontTop + bh - 5) + '"/>');
    }
    if (SHOW_DIMENSIONS) {
      parts.push('<text class="dw-text-strong" x="' + (dimX - 9) + '" y="' + (frontTop + bh / 2 + 4) + '" text-anchor="end">H ≈ ' + spec.h + ' см</text>');
    }

    // размер: длина
    var dimY = frontTop + bh + 28;
    if (SHOW_DIMENSIONS) {
      parts.push('<line class="dw-line" x1="' + x0 + '" y1="' + dimY + '" x2="' + (x0 + slabW) + '" y2="' + dimY + '"/>');
      parts.push('<line class="dw-line" x1="' + x0 + '" y1="' + dimY + '" x2="' + (x0 + 5) + '" y2="' + (dimY - 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + x0 + '" y1="' + dimY + '" x2="' + (x0 + 5) + '" y2="' + (dimY + 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + (x0 + slabW) + '" y1="' + dimY + '" x2="' + (x0 + slabW - 5) + '" y2="' + (dimY - 5) + '"/>');
      parts.push('<line class="dw-line" x1="' + (x0 + slabW) + '" y1="' + dimY + '" x2="' + (x0 + slabW - 5) + '" y2="' + (dimY + 5) + '"/>');
    }
    if (SHOW_DIMENSIONS) {
      parts.push('<text class="dw-text-strong" x="' + (x0 + slabW / 2) + '" y="' + (dimY + 18) + '" text-anchor="middle">L ≈ ' + L + ' см</text>');
    }

    // глубина: выноска от дальнего угла — линия не пересекает торт (на узких экранах не дублируем)
    var fx = x0 + slabW + dx, fy = frontTop - dy;
    if (!narrow && SHOW_DIMENSIONS) {
      parts.push('<line class="dw-line" x1="' + fx + '" y1="' + fy + '" x2="' + (fx + 26) + '" y2="' + (fy - 14) + '"/>');
      parts.push('<text class="dw-text" x="' + (fx + 31) + '" y="' + (fy - 15) + '">W ≈ ' + W + ' см</text>');
    }

    // количество плит и шаг нарезки
    parts.push('<text class="dw-text" x="' + x0 + '" y="' + (dimY + 44) + '">' +
      (n > 1 ? n + ' ' + plural(n, 'плита', 'плиты', 'плит') + ' · нарезка на порции' : 'одна плита · нарезка на порции') + '</text>');

    return {
      parts: parts,
      bounds: { l: (SHOW_DIMENSIONS ? x0 - 78 : x0 - 16) - textPad, r: narrow ? (fx + 16) : (fx + 96), t: frontTop - dy - 24, b: dimY + 58 },
      title: 'Схема прямоугольного торта для ' + data.g + ' гостей',
      desc: 'Условная схема прямоугольного торта: ' + sheetLabel(data.g).toLowerCase() +
        (SHOW_DIMENSIONS ? ', высота около ' + spec.h + ' см' : '') + ', нарезка на порции. Схема, не фотография.',
      label: 'Схема <b>нарезки</b>'
    };
  }

  function renderDrawing(data) {
    if (!drawingSvg) return;
    /* на узких экранах не тратим место на пустые поля viewBox */
    var narrow = drawingSvg.clientWidth > 0 && drawingSvg.clientWidth < 430;
    var res = state.shape === 'sheet' ? drawSheet(data, narrow) : drawTiered(data);
    var b = res.bounds;

    if (narrow || state.shape === 'sheet') {
      var vLeft = Math.max(-30, b.l);
      var vRight = b.r;
      var vTop = b.t;
      var vBottom = b.b;
      if (vRight - vLeft < 300) { var mid = (vRight + vLeft) / 2; vLeft = mid - 150; vRight = mid + 150; }
      drawingSvg.setAttribute('viewBox', vLeft + ' ' + vTop + ' ' + (vRight - vLeft) + ' ' + (vBottom - vTop));
    } else {
      drawingSvg.setAttribute('viewBox', '0 0 560 400');
    }

    drawingSvg.innerHTML = '<title id="drawingTitle">' + res.title + '</title><desc id="drawingDesc">' + res.desc + '</desc>' + res.parts.join('');
    if (drawingLabel) drawingLabel.innerHTML = res.label;
    if (drawingTotal) drawingTotal.textContent = num(data.weightMin, 1).replace(',0', '') + '–' + num(data.weightMax, 1).replace(',0', '') + ' кг';
  }

  function updateScale(g, source) {
    g = Math.max(20, Math.min(250, Math.round(g / 5) * 5));
    state.guests = g;
    var data = computeGuests(g);

    if (guestsOut) guestsOut.innerHTML = g + ' <small>чел.</small>';
    if (range) range.setAttribute('aria-valuetext', g + ' гостей');
    if (resWeight) resWeight.textContent = num(data.weightMin, 1).replace(',0', '') + '–' + num(data.weightMax, 1).replace(',0', '') + ' кг';
    if (resPortions) resPortions.innerHTML = g + ' <small>по 150–180 г</small>';
    if (resPrice) resPrice.innerHTML = 'от ' + fmt(data.price) + RUB;

    if (range && source !== 'range') range.value = String(g);
    presets.forEach(function (b) {
      b.setAttribute('aria-pressed', Number(b.dataset.guests) === g ? 'true' : 'false');
    });

    renderDrawing(data);
    state.weightMin = data.weightMin;
    state.weightMax = data.weightMax;
    state.tiers = data.tiers;
    if (resTiers) resTiers.textContent = state.shape === 'sheet' ? sheetLabel(g) : data.tiersLabel;
  }

  $$('[data-shape]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (state.shape === btn.dataset.shape) return;
      state.shape = btn.dataset.shape;
      $$('[data-shape]').forEach(function (b) {
        b.setAttribute('aria-pressed', b.dataset.shape === state.shape ? 'true' : 'false');
      });
      updateScale(state.guests);
    });
  });

  if (range) {
    range.addEventListener('input', function () { updateScale(Number(range.value), 'range'); });
  }
  presets.forEach(function (b) {
    b.addEventListener('click', function () { updateScale(Number(b.dataset.guests)); });
  });
  updateScale(100);

  /* ── Logo tabs ────────────────────────────────────────────────────── */
  var tabs = $$('.logo-tabs [role="tab"]');
  var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
  var schemes = [$('#schemePrint'), $('#schemePaint'), $('#schemeVolume')];
  var schemeCaption = $('#schemeCaption');
  var captionText = ['Печать на пищевой бумаге', 'Роспись по крему', 'Объёмный элемент'];

  function selectTab(index) {
    tabs.forEach(function (t, i) {
      var selected = i === index;
      t.setAttribute('aria-selected', selected ? 'true' : 'false');
      t.tabIndex = selected ? 0 : -1;
      if (panels[i]) panels[i].hidden = !selected;
      if (schemes[i]) {
        if (selected) schemes[i].removeAttribute('hidden');
        else schemes[i].setAttribute('hidden', '');
      }
    });
    if (schemeCaption) schemeCaption.textContent = captionText[index];
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () { selectTab(i); });
    tab.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = tabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        selectTab(next);
        tabs[next].focus();
      }
    });
  });
  selectTab(0);

  /* ── Brief builder ────────────────────────────────────────────────── */
  var brief = {
    event: '',
    date: '',
    guests: 100,
    format: 'Пока не определились',
    logo: 'нужен',
    company: '',
    contact: '',
    comment: '',
    qty: '',
    weight: '',
    shape: ''            // снимок формы на момент переноса из калькулятора
  };

  var preview = $('#briefPreview');
  var briefTotal = $('#briefTotal');
  var briefInline = $('#briefInline');
  var briefStatus = $('#briefStatus');
  var printBlock = $('#printBriefText');
  var waLink = $('#waLink');
  var tgLink = $('#tgLink');
  var maxLink = $('#maxLink');

  var dateInput = $('#briefDate');
  var dateError = $('#dateError');
  /* 0 — всё в порядке, 1 — такой даты нет, 2 — дата уже прошла */
  var dateProblem = function (value) {
    var m = String(value || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return 1;
    var d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    var probe = new Date(y, mo - 1, d);
    if (!(probe.getFullYear() === y && probe.getMonth() === mo - 1 && probe.getDate() === d)) return 1;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    if (probe.getTime() < today.getTime()) return 2;
    return 0;
  };

  var isValidDate = function (value) { return dateProblem(value) === 0; };

  function ruDate(value) {
    if (!value) return '';
    if (value.indexOf('.') > -1) return value;
    var parts = value.split('-');
    if (parts.length !== 3) return value;
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  function kgText(v) { return num(v, 1).replace(',0', ''); }

  function parseNum(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(',', '.').replace(/\s/g, ''));
    return isFinite(n) ? n : NaN;
  }

  var UNIT_FORMATS = { 'Капкейки': 1, 'Десерты и наборы': 1 };
  function isUnitFormat(f) { return !!UNIT_FORMATS[f]; }

  /* ввод, из которого нельзя считать: дробные гости, дробные штуки */
  function guestsBad() {
    if (brief.guests === '' || brief.guests == null) return false;
    var g = parseNum(brief.guests);
    return !Number.isSafeInteger(g) || g < 1 || g > GUESTS_DOMAIN;
  }

  function qtyBad() {
    if (brief.qty === '' || brief.qty == null) return false;
    var q = parseNum(brief.qty);
    return !Number.isSafeInteger(q) || q < 1 || q > QTY_DOMAIN;
  }

  function weightBad() {
    if (brief.weight === '' || brief.weight == null) return false;
    var w = parseNum(brief.weight);
    return !isFinite(w) || w <= 0 || w > WEIGHT_DOMAIN;
  }

  /* исходный текст пользователя — без молчаливого округления */
  function rawText(value) {
    var s = String(value == null ? '' : value).trim();
    return s.replace('.', ',');
  }

  function guestsValue() {
    var n = parseNum(brief.guests);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function weightValue() {
    var n = parseNum(brief.weight);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function qtyNumber() {
    var n = parseNum(brief.qty);
    return isFinite(n) && n > 0 ? n : 0;
  }

  /* вес и число гостей не сходятся: 8 г или 400 г на гостя — это не 150–180 г */
  function guestWeightConflict(kgOverride) {
    var g = guestsValue();
    var kg = kgOverride != null ? kgOverride : weightValue();
    if (!g || !kg || !isFinite(kg) || !isFinite(g) || isUnitFormat(brief.format)) return null;
    var per = kg / g;
    if (per < 0.09 || per > 0.35) return { per: per, grams: Math.round(per * 1000) };
    return null;
  }

  function setNote(el, text) {
    if (!el) return;
    if (text) { el.textContent = text; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }

  /* один источник правды для выбора формата: чипы, карточки форматов, перенос */
  function setFormat(value) {
    brief.format = value;
    $$('[data-group="format"]').forEach(function (c) {
      c.setAttribute('aria-pressed', String(c.dataset.value === value));
    });
    syncFormatFields();
    validateBriefFields();
    updateBrief();
  }


  function qtyValue() {
    var v = Math.round(qtyNumber());
    return v > 0 ? v : 0;
  }

  function individual(total, note, weight) {
    return { total: total, html: total, weight: weight || '', note: note, individual: true };
  }

  /* Смета брифа: считается по формату и подтверждённому прайсу каталога.
     Многоярусные и 3D-конструкции сверх каталога, большие объёмы, десертные
     наборы и противоречивые вводы — индивидуальный расчёт, без выдуманных цифр. */
  function briefEstimate() {
    var fmtName = brief.format;
    var guests = guestsValue();
    var knownKg = weightValue();
    var unit = isUnitFormat(fmtName);

    if (fmtName === 'Капкейки') {
      var minQ = PRICE.cupcakes.minQty;
      var q = qtyNumber();
      if (!q || qtyBad()) {
        return individual('уточним по количеству', 'Капкейки — ' + fmt(PRICE.cupcakes.perUnit) + ' ₽/шт, минимум ' + minQ + ' шт одного вкуса. Укажите количество целым числом', '');
      }
      var qty = Math.round(q);
      var sumMin = minQ * PRICE.cupcakes.perUnit;
      if (qty < minQ) {
        return {
          total: 'минимум ' + minQ + ' шт — от ' + fmt(sumMin) + ' ₽',
          html: 'минимум ' + minQ + ' шт — от ' + fmt(sumMin) + RUB,
          weight: qty + '\u00a0' + plural(qty, 'штука', 'штуки', 'штук'),
          note: 'Минимальный заказ капкейков — ' + minQ + ' шт одного вкуса'
        };
      }
      var sum = qty * PRICE.cupcakes.perUnit;
      if (qty > 500) {
        return {
          total: 'математический ориентир: ' + fmt(sum) + ' ₽',
          html: 'математический ориентир: ' + fmt(sum) + RUB,
          weight: qty + '\u00a0' + plural(qty, 'штука', 'штуки', 'штук'),
          note: 'Арифметика по каталогу: ' + fmt(PRICE.cupcakes.perUnit) + ' ₽/шт',
          caution: 'крупный тираж — производство и сроки подтверждаем отдельно, это не подтверждённая мощность'
        };
      }
      return {
        total: 'от ' + fmt(sum) + ' ₽',
        html: 'от ' + fmt(sum) + RUB,
        weight: qty + '\u00a0' + plural(qty, 'штука', 'штуки', 'штук'),
        note: fmt(PRICE.cupcakes.perUnit) + ' ₽/шт, минимум ' + minQ + ' шт одного вкуса'
      };
    }

    if (fmtName === 'Десерты и наборы') {
      return individual('по составу',
        '«Павлова» 350 ₽/шт (от 2 шт), меренговый рулет 2 500 ₽ за 1 100 г, бенто от 1 600 ₽ — состав и сумму соберём в переписке', '');
    }

    var cfg = fmtName === '3D-торт' ? PRICE.cake3d : PRICE.biscuit;
    /* многоярусной считается и форма «Ярусами», перенесённая из калькулятора */
    var tiered = fmtName === 'Многоярусный торт' || (fmtName === 'Торт' && brief.shape === 'tiered');

    if (guestsBad()) {
      return individual('уточним по числу гостей',
        'Число гостей нужно поправить: принимаем целое число от 1 до ' + fmt(GUESTS_DOMAIN), '');
    }
    if (weightBad()) {
      return individual('уточним по весу',
        'Вес нужно поправить: указываем число больше нуля — или уберите его, и посчитаем по гостям', '');
    }
    if (!guests && !knownKg) {
      return individual('уточним по числу гостей', 'Число гостей и вес не указаны — назовём вес и стоимость после уточнения', '');
    }

    /* известный вес */
    if (knownKg) {
      var kgW = Math.max(cfg.minKg, ceilTo(knownKg, 0.1));
      var weightKnown = (knownKg < cfg.minKg ? kgText(kgW) + ' кг (минимум)' : kgText(kgW) + ' кг');
      if (tiered || knownKg > 45 || guests > GUESTS_INDIVIDUAL) {
        var why = tiered ? 'Многоярусная конструкция'
          : (knownKg > 45 ? 'Вес требует индивидуального согласования' : 'Объём вне диапазона калькулятора');
        return individual('индивидуальный расчёт',
          why + ' — считаем по конструкции, декору и производству; вес — ориентир', weightKnown);
      }
      /* конфликт считаем по фактическому весу, но не ниже минимума заказа:
         один и тот же торт на 100 гостей не становится «нормой» из-за minKg.
         Если минимальный заказ сам по себе даёт больше 350 г на гостя
         (камерный заказ на 1–2 человека), это не ошибка — не предупреждаем. */
      var conflictKg = Math.max(knownKg, cfg.minKg);
      var minDominates = guests > 0 && knownKg <= cfg.minKg && cfg.minKg / guests >= PORTION_MAX_HARD;
      var conflict = minDominates ? null : guestWeightConflict(conflictKg);
      if (conflict) {
        conflict.kg = conflictKg;
        var conflictNote = 'Вес ' + kgText(conflictKg) + ' кг' + (knownKg < cfg.minKg ? ' (минимум заказа)' : '') +
          ' на ' + Math.round(guests) + ' ' + plural(guests, 'гостя', 'гостей', 'гостей') + ' — это ' + conflict.grams +
          ' г на гостя. Обычно 150–180 г: проверьте вес или число гостей. Меньше нормы тоже можно — согласуем индивидуально';
        var conflictEst = individual('индивидуальное согласование', conflictNote, kgText(conflictKg) + ' кг');
        conflictEst.conflict = conflict;
        return conflictEst;
      }
      var priceKnown = Math.ceil((kgW * cfg.perKg) / 100) * 100;
      var undecided = fmtName === 'Пока не определились';
      return {
        total: 'от ' + fmt(priceKnown) + ' ₽',
        html: 'от ' + fmt(priceKnown) + RUB,
        weight: weightKnown,
        hypothetical: undecided,
        note: (undecided ? 'Формат ещё не выбран — считаем по бисквитному торту. ' : '') +
          'Вес из заявки, ' + fmt(cfg.perKg) + ' ₽/кг'
      };
    }

    var w = weightRange(guests, cfg.minKg);
    var belowMin = guests * PORTION_MIN < cfg.minKg;
    var weightText = (w.max - w.min < 0.05 ? kgText(w.min) : kgText(w.min) + '–' + kgText(w.max)) + ' кг' +
      (belowMin ? ' (минимум)' : '');

    if (tiered) {
      return individual('индивидуальный расчёт',
        'Многоярусная конструкция — считаем по составу и декору; вес — ориентир', weightText);
    }
    if (guests > GUESTS_INDIVIDUAL) {
      return individual('индивидуальный расчёт',
        'Объём вне диапазона калькулятора — считаем индивидуально; вес — ориентир', weightText);
    }

    var price = Math.ceil((w.min * cfg.perKg) / 100) * 100;
    var minNote = w.min <= cfg.minKg ? 'Минимальный заказ — ' + cfg.minKg + ' кг; ' : '';
    var hypothetical = fmtName === 'Пока не определились';
    return {
      total: 'от ' + fmt(price) + ' ₽',
      html: 'от ' + fmt(price) + RUB,
      weight: weightText,
      hypothetical: hypothetical,
      note: (hypothetical ? 'Формат ещё не выбран — считаем по бисквитному торту. ' : '') +
        minNote + '150–180 г на гостя, ' + fmt(cfg.perKg) + ' ₽/кг'
    };
  }

  function buildBriefText() {
    var lines = ['Заявка на корпоративный заказ Milovi Cake'];
    lines.push('Повод: ' + (brief.event || 'уточним при обсуждении'));
    lines.push('Дата: ' + (isValidDate(brief.date) ? ruDate(brief.date) : 'уточняется'));
    var guests = guestsValue();
    var unit = isUnitFormat(brief.format);
    var knownKg = unit ? 0 : weightValue();
    lines.push('Гостей: ' + (guestsBad() ? rawText(brief.guests) + ' (уточним — нужно целое число гостей)'
      : (guests > 0 ? rawText(brief.guests) : 'уточним')));
    var constructionOk = brief.format === 'Торт' && brief.shape && !knownKg && !weightBad() && !guestsBad() &&
      guests >= GUESTS_MIN && guests <= GUESTS_INDIVIDUAL && !guestWeightConflict();

    if (constructionOk) {
      lines.push('Форма торта: ' + (brief.shape === 'sheet' ? 'прямоугольная, ' + sheetLabel(guests).toLowerCase() : 'ярусами'));
    }
    lines.push('Формат: ' + brief.format);
    if (!unit && brief.weight) {
      lines.push('Вес: ' + rawText(brief.weight) + ' кг' +
        (weightBad() ? ' (уточним — вес должен быть больше нуля)' : ''));
    }
    if (brief.format === 'Капкейки' || brief.format === 'Десерты и наборы') {
      var qty = qtyValue();
      if (qtyBad()) lines.push('Количество: ' + rawText(brief.qty) + ' шт (уточним — нужно целое число)');
      else if (qty) lines.push('Количество: ' + qty + ' шт');
    }
    lines.push('Логотип: ' + brief.logo);
    if (brief.company) lines.push('Компания: ' + brief.company);
    if (brief.contact) lines.push('Контакт: ' + brief.contact);
    if (brief.comment) lines.push('Комментарий: ' + brief.comment);
    var est = briefEstimate();
    lines.push('Ориентир: ' + (est.weight ? est.weight + ' · ' : '') + est.total +
      (est.hypothetical ? ' (если бисквит)' : ''));
    if (est.caution) lines.push('Условия: ' + est.caution);
    lines.push('');
    lines.push('Отправлено со страницы «Корпоративным клиентам» — milovicake.ru');
    return lines.join('\n');
  }

  function updateBrief() {
    var text = buildBriefText();
    var est = briefEstimate();
    if (preview) preview.textContent = text;
    if (briefTotal) {
      /* длинные формулировки («уточним по весу или числу гостей») не должны
         ломаться крупным кеглем вдобавок к пояснению: хвост-пояснение дублирует
         саму фразу и на телефоне вылезал за карточку */
      var longTotal = String(est.total).length > 16;
      /* в хвосте — только короткая единица (вес, штуки); длинные пояснения
         живут в подписи под итогом и в подсказках у полей */
      var suffix = est.weight ? ' <small>· ' + est.weight + '</small>' : '';
      briefTotal.innerHTML = est.html + suffix;
      briefTotal.classList.toggle('is-long', longTotal);
      var totalNotes = [];
      // The weight/guest conflict is already explained immediately below the fields.
      // All other estimate explanations belong in wrapping text, never in the price.
      if (est.note && !est.conflict) totalNotes.push(est.note);
      if (est.caution) totalNotes.push(est.caution.charAt(0).toUpperCase() + est.caution.slice(1));
      setNote($('#briefTotalNote'), totalNotes.join('. '));
    }
    if (briefInline) {
      briefInline.textContent = 'Ориентир: ' + (est.weight ? est.weight + ' · ' : '') + est.total +
        (est.hypothetical ? ' (если бисквит)' : '') +
        (est.caution ? ' · ' + est.caution : '');
    }
    /* расхождение веса и гостей объясняем прямо под полями */
    setNote($('#briefConflict'), est.conflict ? est.note : '');
    if (printBlock) printBlock.textContent = text;
    /* Ссылка на WhatsApp собирается только в момент нажатия: до явной передачи
       адрес не содержит текста заявки (иначе контакт/компания попадают в href,
       а оттуда — в outbound-клики и вебвизор). */
    return text;
  }

  function setChipGroup(group, value) {
    $$('[data-group="' + group + '"]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.value === value ? 'true' : 'false');
    });
  }

  $$('[data-group]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var group = chip.dataset.group;
      var value = chip.dataset.value;
      if (group === 'format') { setFormat(value); return; }
      if (group === 'event') brief.event = value;
      if (group === 'logo') brief.logo = value;
      setChipGroup(group, value);
      updateBrief();
    });
  });

  if (dateInput) {
    var maskDate = function (raw) {
      var digits = raw.replace(/\D/g, '').slice(0, 8);
      var out = digits.slice(0, 2);
      if (digits.length > 2) out += '.' + digits.slice(2, 4);
      if (digits.length > 4) out += '.' + digits.slice(4, 8);
      return out;
    };
    var validateDate = function (value) {
      if (!value) return;
      var problem = dateProblem(value);
      var ok = problem === 0;
      dateInput.setAttribute('aria-invalid', ok ? 'false' : 'true');
      if (dateError) {
        dateError.textContent = problem === 2 ? 'Эта дата уже прошла — укажите будущую.' : 'Такой даты нет — проверьте день и месяц.';
        dateError.hidden = ok;
      }
    };
    dateInput.addEventListener('input', function () {
      dateInput.value = maskDate(dateInput.value);
      brief.date = dateInput.value;
      if (dateInput.value.length === 10) validateDate(dateInput.value);
      else { dateInput.removeAttribute('aria-invalid'); if (dateError) dateError.hidden = true; }
      updateBrief();
    });
    dateInput.addEventListener('blur', function () { validateDate(dateInput.value); });
  }

  var guestsWarn = $('#guestsWarn');
  var weightWarn = $('#weightWarn');
  var qtyWarn = $('#qtyWarn');
  var weightGroup = $('#briefWeightGroup');

  /* значения сохраняем как ввёл пользователь: ничего не обрезаем молча,
     а показываем, что именно не так */
  /* ошибка блокирует расчёт и подсвечивает поле, уведомление — только поясняет:
     крупные значения и пороги производства допустимы, это не «неверный ввод» */
  function noteField(el, text, isError) {
    setNote(el, text);
    if (!el) return;
    el.classList.toggle('is-note', !!text && !isError);
    /* уведомление не должно перебивать чтение, как это делает alert */
    el.setAttribute('role', text && !isError ? 'status' : 'alert');
  }

  function validateBriefFields() {
    var g = parseNum(brief.guests);
    var gw = '', gErr = false;
    if (brief.guests !== '' && brief.guests != null) {
      if (!Number.isSafeInteger(g) || g < 1) {
        gw = 'Гостей нужно указать целым числом — не меньше 1.'; gErr = true;
      } else if (g > GUESTS_DOMAIN) {
        gw = 'Онлайн-заявка принимает до ' + fmt(GUESTS_DOMAIN) + ' гостей — напишите или позвоните, обсудим отдельно.';
        gErr = true;
      } else if (g > GUESTS_INDIVIDUAL) {
        gw = 'Объём вне диапазона калькулятора — согласуем индивидуально, значение оставили как есть.';
      }
    }
    noteField(guestsWarn, gw, gErr);
    if (guestsInput) guestsInput.setAttribute('aria-invalid', gErr ? 'true' : 'false');

    var kg = parseNum(brief.weight);
    var ww = '', wErr = false;
    if (brief.weight !== '' && brief.weight != null) {
      if (!isFinite(kg) || kg <= 0) {
        ww = 'Вес нужно указать числом больше нуля — или уберите значение.'; wErr = true;
      } else if (kg > WEIGHT_DOMAIN) {
        ww = 'Онлайн-заявка принимает вес до ' + fmt(WEIGHT_DOMAIN) + ' кг — обсудим по телефону.'; wErr = true;
      } else if (kg > 45) {
        ww = 'Вес требует индивидуального согласования производства и сроков.';
      }
    }
    noteField(weightWarn, ww, wErr);
    if (weightInput) weightInput.setAttribute('aria-invalid', wErr ? 'true' : 'false');

    var q = parseNum(brief.qty);
    var qw = '', qErr = false;
    if (brief.qty !== '' && brief.qty != null) {
      if (!Number.isSafeInteger(q) || q < 1) {
        qw = 'Количество штук — целое число, не меньше 1.'; qErr = true;
      } else if (q > QTY_DOMAIN) {
        qw = 'Онлайн-заявка принимает до ' + fmt(QTY_DOMAIN) + ' штук — обсудим по телефону.'; qErr = true;
      } else if (q > 500) {
        qw = 'Крупный тираж — производство и сроки подтверждаем отдельно.';
      }
    }
    noteField(qtyWarn, qw, qErr);
    if (qtyInput) qtyInput.setAttribute('aria-invalid', qErr ? 'true' : 'false');
  }

  var guestsInput = $('#briefGuests');
  if (guestsInput) {
    guestsInput.addEventListener('input', function () {
      brief.guests = guestsInput.value.trim();
      validateBriefFields();
      updateBrief();
    });
  }

  var weightInput = $('#briefWeight');
  if (weightInput) {
    weightInput.addEventListener('input', function () {
      brief.weight = weightInput.value.trim();
      validateBriefFields();
      updateBrief();
    });
  }

  var qtyGroup = $('#briefQtyGroup');
  var qtyInput = $('#briefQty');
  if (qtyInput) {
    qtyInput.addEventListener('input', function () {
      brief.qty = qtyInput.value.trim();
      validateBriefFields();
      updateBrief();
    });
  }

  /* поштучным форматам вес не нужен, весовым — количество */
  function syncFormatFields() {
    var unit = isUnitFormat(brief.format);
    if (qtyGroup) qtyGroup.hidden = !unit;
    if (weightGroup) weightGroup.hidden = unit;
  }
  syncFormatFields();

  [['#briefCompany', 'company'], ['#briefContact', 'contact'], ['#briefComment', 'comment']].forEach(function (pair) {
    var el = $(pair[0]);
    if (!el) return;
    el.addEventListener('input', function () {
      brief[pair[1]] = el.value.trim();
      updateBrief();
    });
  });

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'ym-hide-content ym-disable-keys';
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text, doneMessage) {
    function fallback() { return legacyCopy(text); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        setStatus(briefStatus, doneMessage, 6000);
      }).catch(function () {
        setStatus(briefStatus, fallback() ? doneMessage : 'Не удалось скопировать автоматически — выделите текст заявки вручную.', 8000);
      });
    } else {
      setStatus(briefStatus, fallback() ? doneMessage : 'Не удалось скопировать автоматически — выделите текст заявки вручную.', 8000);
    }
  }

  /* Локальный конструктор, а не HTML-форма: при отказе JS браузеру
     нечего отправлять. Enter в однострочном поле сохраняет привычное действие. */
  var briefForm = $('#briefForm');
  var copyBtn = $('#copyBrief');
  function copyBrief() {
    copyText(updateBrief(), 'Текст заявки скопирован — вставьте его в сообщение.');
  }
  if (copyBtn) copyBtn.addEventListener('click', copyBrief);
  if (briefForm) {
    briefForm.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.repeat || !e.target.matches('input')) return;
      e.preventDefault();
      copyBrief();
    });
  }

  // Copy during the click gesture before the browser opens the clean chat URL.
  // If clipboard access is unavailable, the visible preview remains selectable.
  [[tgLink, 'Telegram'], [maxLink, 'MAX']].forEach(function (pair) {
    if (!pair[0]) return;
    pair[0].addEventListener('click', function () {
      var text = updateBrief();
      var message = 'Текст скопирован. Вставьте его в чат ' + pair[1] + ' — там останется только отправить.';
      if (legacyCopy(text)) setStatus(briefStatus, message, 6000);
      else copyText(text, message);
    });
  });

  if (waLink) {
    waLink.addEventListener('click', function (e) {
      var text = updateBrief();
      var url = 'https://wa.me/79119038886?text=' + encodeURIComponent(text);
      var clean = 'https://wa.me/79119038886';
      e.preventDefault();

      /* текст всегда сначала в буфер: так он не потеряется, если чат откроется пустым */
      var copied = legacyCopy(text);
      var long = url.length > 2600;

      /* окно открываем временной ссылкой: href в DOM остаётся чистым,
         без контакта и компании в адресе */
      var a = document.createElement('a');
      a.href = long ? clean : url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'ym-disable-tracklink';
      a.click();

      if (long) {
        setStatus(briefStatus, copied
          ? 'Заявка длинная: открыли чат без текста, он уже в буфере — вставьте его сообщением.'
          : 'Заявка длинная: текст в блоке «Текст заявки», скопируйте его в открытый чат.', 12000);
        return;
      }
      setStatus(briefStatus, copied
        ? 'Открыли WhatsApp с текстом заявки. Если чат пустой — вставьте текст из буфера.'
        : 'Открыли WhatsApp с текстом заявки — отправьте его, когда будете готовы.', 9000);
    });
  }

  function printBrief() {
    updateBrief();
    var block = $('#printBriefBlock');
    var prevHidden = block ? block.getAttribute('aria-hidden') : null;
    document.body.classList.add('is-printing-brief');
    if (block) block.removeAttribute('aria-hidden');
    var done = function () {
      document.body.classList.remove('is-printing-brief');
      if (block && prevHidden !== null) block.setAttribute('aria-hidden', prevHidden);
      else if (block) block.setAttribute('aria-hidden', 'true');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  }
  ['#printBrief', '#printBriefTop'].forEach(function (sel) {
    var el = $(sel);
    if (el) el.addEventListener('click', printBrief);
  });

  var copyLinkBtn = $('#copyLink');
  if (copyLinkBtn) {
    copyLinkBtn.addEventListener('click', function () {
      /* ссылка имеет смысл только на опубликованной странице; на file://,
         localhost и в превью честно предлагаем текст заявки */
      /* «публичная» — только будущая боевая страница, а не превью и не localhost */
      var CANON_HOST = 'milovicake.ru';
      var CANON_PATH = '/korporativnye-torty/';
      /* www.milovicake.ru — тот же сайт: Pages отдаёт его без редиректа, а ссылка
         остаётся канонической (apex). Иначе посетитель с www вместо ссылки
         получал «публичной страницы пока нет». */
      var host = location.hostname.replace(/^www\./, '');
      var publicPage = location.protocol === 'https:' && host === CANON_HOST &&
        /^\/korporativnye-torty\/?$/.test(location.pathname);
      if (!publicPage) {
        var copied = legacyCopy(buildBriefText());
        setStatus($('#linkStatus'), copied
          ? 'Публичной страницы пока нет — скопировали текст заявки: его можно переслать или распечатать.'
          : 'Публичной страницы пока нет. Текст заявки — в блоке «Текст заявки», его можно распечатать.', 9000);
        return;
      }
      /* без query: в адресе не должно быть ничего, кроме маршрута и якоря */
      var link = 'https://' + CANON_HOST + CANON_PATH + '#brief';
      function done() {
        setStatus($('#linkStatus'), 'Ссылка на страницу скопирована. Она открывает пустой бриф — заполненные данные по ссылке не передаются.', 8000);
      }
      function fail() {
        setStatus($('#linkStatus'), legacyCopy(link)
          ? 'Ссылка на страницу скопирована (заполненный бриф по ней не передаётся).'
          : 'Не удалось скопировать автоматически — адрес: ' + link, 9000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done).catch(fail);
      } else {
        fail();
      }
    });
  }

  /* "Взять в заявку" from formats */
  $$('[data-pick]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      setFormat(btn.dataset.pick);
      var briefSection = document.getElementById('brief');
      if (briefSection) {
        briefSection.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
      setStatus(briefStatus, 'Формат «' + btn.dataset.pick + '» добавлен в заявку.', 5000);
    });
  });

  /* "Перенести в заявку" from the scale instrument */
  var scaleToBrief = $('#scaleToBrief');
  if (scaleToBrief) {
    scaleToBrief.addEventListener('click', function () {
      if (guestsInput) guestsInput.value = String(state.guests);
      brief.guests = String(state.guests);
      brief.shape = state.shape;
      /* перенос — это расчёт торта: если в заявке был поштучный формат, честно переключаем */
      var switched = isUnitFormat(brief.format);
      setFormat('Торт');
      validateBriefFields();
      updateBrief();
      var briefSection = document.getElementById('brief');
      if (briefSection) briefSection.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      var msg = 'Перенесли гостей (' + state.guests + ') и форму. Формат — «Торт».';
      if (switched) msg += ' Прежний формат заменён, потому что переносим расчёт торта.';
      if (weightValue()) msg += ' Вес в заявке остался прежним — сверьте его с числом гостей.';
      setStatus(briefStatus, msg, 9000);
      setTimeout(function () { if (guestsInput) guestsInput.focus({ preventScroll: true }); }, reduced ? 0 : 500);
    });
  }

  updateBrief();

  /* ── Mobile sticky CTA ────────────────────────────────────────────── */
  var rail = $('.rail');
  var footer = $('.footer');
  if (rail && footer && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var off = entries[0].isIntersecting;
      rail.classList.toggle('rail--off', off);
      rail.setAttribute('aria-hidden', off ? 'true' : 'false');
      if (off) rail.setAttribute('inert', '');
      else rail.removeAttribute('inert');
    }, { threshold: 0.02 }).observe(footer);
  }

  var mobileCta = $('#mobileCta');
  var hero = $('.hero');
  var briefSection = $('#brief');
  var scaleSection = $('#scale');
  if (mobileCta && hero && 'IntersectionObserver' in window) {
    var ctaVisible = false;
    var heroSeen = false;
    var busySections = {};
    var syncCta = function () {
      var blocked = busySections.brief || busySections.scale;
      var show = heroSeen && !blocked;
      if (show !== ctaVisible) {
        ctaVisible = show;
        mobileCta.classList.toggle('is-visible', show);
        mobileCta.setAttribute('aria-hidden', show ? 'false' : 'true');
        /* пока открыто меню, CTA остаётся в замороженном фоне: иначе фокус
           уходит на кнопку за оверлеем */
        if (show && !root.classList.contains('menu-open')) mobileCta.removeAttribute('inert');
        else mobileCta.setAttribute('inert', '');
      }
    };
    new IntersectionObserver(function (entries) {
      heroSeen = !entries[0].isIntersecting;
      syncCta();
    }, { threshold: 0.12 }).observe(hero);
    [['brief', briefSection], ['scale', scaleSection]].forEach(function (pair) {
      if (!pair[1]) return;
      new IntersectionObserver(function (entries) {
        busySections[pair[0]] = entries[0].isIntersecting;
        syncCta();
      }, { rootMargin: '0px 0px -12% 0px', threshold: 0.04 }).observe(pair[1]);
    });
    mobileCta.setAttribute('inert', '');
  }

  if (briefForm) briefForm.disabled = false;
  if (copyBtn) copyBtn.disabled = false;
  if ($('#printBrief')) $('#printBrief').disabled = false;
  [briefInline, preview, $('.brief-total'), $('#briefTotalHint')].forEach(function (el) {
    if (el) el.hidden = false;
  });
  if ($('#briefUnavailable')) $('#briefUnavailable').hidden = true;
})();
