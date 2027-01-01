/* Milovi Cake — centralized privacy-first analytics loader.
 * No third-party request is made before explicit opt-in.
 * Unknown consent defaults locally to denied and opens the decision dialog once;
 * analytics remains disabled unless the visitor explicitly opts in.
 * Desktop settings live in the footer; mobile settings live inside the app-like “Ещё” sheet.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'milovi_analytics_consent_v1';
  var GA_ID = 'G-94ZZ5B8YNY';
  var YM_ID = 106945185;
  // Transport belongs exclusively to the canonical production HTTPS origin.
  var productionOrigin = location.origin === 'https://milovicake.ru';
  var mobileMq = window.matchMedia('(max-width: 768px)');
  var state = readChoice();
  var consentAtNavigation = state === 'granted';
  var overlay = null;
  var dialog = null;
  var trigger = null;
  var statusValue = null;
  var denyButton = null;
  var allowButton = null;
  var lastFocused = null;
  var closeTimer = null;
  var loaded = false;
  var goalsBound = false;
  var shellObserver = null;

  function isMobileApp() {
    return mobileMq.matches && Boolean(document.getElementById('mcNav') || document.getElementById('mcSheet'));
  }

  function readChoice() {
    try {
      var value = localStorage.getItem(STORAGE_KEY);
      return value === 'granted' || value === 'denied' ? value : null;
    } catch (_) {
      return null;
    }
  }

  function saveChoice(value) {
    try { localStorage.setItem(STORAGE_KEY, value); } catch (_) {}
    state = value;
  }

  function hasSharedUiStyles(link) {
    if (!link || link.disabled || !link.sheet || link.sheet.disabled) return false;
    // Chromium can expose an inaccessible CSSStyleSheet even after a failed
    // request. This asset is same-origin: a usable sheet must expose rules.
    try { return link.sheet.cssRules.length > 0; } catch (_) { return false; }
  }

  function ensureUiAssets() {
    // A link element alone does not mean its stylesheet loaded successfully.
    var shared = document.querySelector('link[rel~="stylesheet"][href*="css/v20-fixes.css"]');
    if (hasSharedUiStyles(shared)) return;
    if (document.getElementById('milovi-consent-fallback')) return;
    var style = document.createElement('style');
    style.id = 'milovi-consent-fallback';
    style.textContent = '' +
      '.mc-consent-trigger{appearance:none;border:0;border-bottom:1px solid rgba(180,130,70,.35);padding:3px 0;background:transparent;color:inherit;font:400 12px/1.35 Jost,system-ui,sans-serif;cursor:pointer}' +
      '.mc-consent-overlay{--mc-consent-surface:#fffaf3;--mc-consent-surface-2:#f8efe2;--mc-consent-ink:#332218;--mc-consent-muted:#6f5c4d;--mc-consent-border:#ddcaaf;--mc-consent-edge:#a6835e;--mc-consent-accent:#86521d;position:fixed;z-index:2147483000;inset:0;display:grid;place-items:center;box-sizing:border-box;padding:max(18px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left));background:rgba(17,10,6,.48);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);opacity:0;visibility:hidden;pointer-events:none;transition:opacity .2s ease,visibility .2s ease;}' +
      'html[data-theme="dark"] .mc-consent-overlay{--mc-consent-surface:#1e1712;--mc-consent-surface-2:#2b2119;--mc-consent-ink:#f8ebd9;--mc-consent-muted:#d1bda5;--mc-consent-border:#52412f;--mc-consent-edge:#967754;--mc-consent-accent:#e5bc86;background:rgba(4,3,2,.64);}' +
      '.mc-consent-overlay[hidden]{display:none !important;}' +
      '.mc-consent-overlay.is-open{opacity:1;visibility:visible;pointer-events:auto;}' +
      '.mc-consent-dialog{position:relative;box-sizing:border-box;width:min(556px,100%);max-height:calc(100dvh - max(18px,env(safe-area-inset-top)) - max(18px,env(safe-area-inset-bottom)));overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;padding:30px 32px;border:1px solid var(--mc-consent-border);border-radius:24px;background:var(--mc-consent-surface);color:var(--mc-consent-ink);box-shadow:0 20px 72px rgba(0,0,0,.24);transform:translateY(8px);opacity:0;transition:transform .23s cubic-bezier(.22,1,.36,1),opacity .2s ease;}' +
      '.mc-consent-overlay.is-open .mc-consent-dialog{transform:none;opacity:1;}' +
      '.mc-consent-close{position:absolute;top:15px;right:max(16px,env(safe-area-inset-right));box-sizing:border-box;width:44px;height:44px;padding:0;display:grid;place-items:center;border:0;border-radius:50%;background:transparent;color:var(--mc-consent-muted);cursor:pointer;}' +
      '.mc-consent-dialog .mc-consent-close:focus-visible,.mc-consent-dialog .mc-consent-button:focus-visible,.mc-consent-dialog a:focus-visible{outline:2px solid var(--mc-consent-accent);outline-offset:2px;}' +
      '.mc-consent-dialog .mc-consent-close:focus-visible{outline-offset:-4px;}' +
      '.mc-consent-eyebrow{display:flex;align-items:center;gap:8px;margin:0 46px 8px 0;color:var(--mc-consent-accent);font:500 11px/1.3 Jost,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;}' +
      '.mc-consent-eyebrow svg{flex:none;}' +
      '.mc-consent-title{margin:0 0 12px;color:var(--mc-consent-ink);font:600 clamp(28px,4vw,35px)/1.08 "Cormorant Garamond",Georgia,serif;letter-spacing:-.015em;}' +
      '.mc-consent-text{margin:0;color:var(--mc-consent-muted);font:400 15px/1.55 Jost,system-ui,sans-serif;text-wrap:pretty;}' +
      '.mc-consent-text a{color:var(--mc-consent-accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;}' +
      '.mc-consent-status{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;margin:20px 0 0;padding:15px 0 0;border-top:1px solid var(--mc-consent-border);}' +
      '.mc-consent-status-label{color:var(--mc-consent-muted);font:400 13px/1.4 Jost,system-ui,sans-serif;}' +
      '.mc-consent-status-value{color:var(--mc-consent-ink);font:500 13px/1.4 Jost,system-ui,sans-serif;}' +
      '.mc-consent-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px;}' +
      '.mc-consent-button{min-height:48px;padding:10px 12px;border:1px solid var(--mc-consent-edge);border-radius:14px;background:linear-gradient(180deg,var(--mc-consent-surface),var(--mc-consent-surface-2));color:var(--mc-consent-ink);font:500 14px/1.25 Jost,system-ui,sans-serif;letter-spacing:.01em;cursor:pointer;transition:border-color .16s ease,color .16s ease;}' +
      '.mc-consent-button.is-selected{border-color:var(--mc-consent-accent);}' +
      '.mc-consent-button:active{background:var(--mc-consent-surface-2);}' +
      '@media (hover:hover) and (pointer:fine){.mc-consent-close:hover{background:var(--mc-consent-surface-2);color:var(--mc-consent-ink);}' +
      '.mc-consent-button:hover{border-color:var(--mc-consent-accent);color:var(--mc-consent-accent);background:var(--mc-consent-surface-2);}' +
      '}' +
      '@media (forced-colors:active){.mc-consent-dialog:is(a,button):focus-visible{outline-color:Highlight;}' +
      '}' +
      'body.mc-consent-open{overflow:hidden;}' +
      '@media(max-width:768px){.mc-consent-overlay{place-items:end center;padding:max(18px,env(safe-area-inset-top,0px)) 0 0;}' +
      '.mc-consent-overlay .mc-consent-dialog{width:100%;max-width:none;max-height:calc(100dvh - max(18px,env(safe-area-inset-top,0px)));margin:0;padding:24px max(20px,env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));border:0;border-top:1px solid var(--mc-consent-border);border-radius:24px 24px 0 0;}' +
      '.mc-consent-close{top:10px;right:max(10px,env(safe-area-inset-right));}' +
      '.mc-consent-title{font-size:clamp(27px,8vw,33px);}' +
      '.mc-consent-text{font-size:14.5px;}' +
      '.mc-consent-status{margin-top:16px;padding-top:12px;}' +
      '.mc-consent-actions{gap:10px;margin-top:14px;}' +
      '.mc-consent-button{width:100%;min-height:50px;}' +
      'body.mc-consent-open #mcNav,body.mc-consent-open .mc-nav{visibility:hidden;pointer-events:none;}' +
      '}' +
      '@media (max-width:430px){.mc-consent-actions{grid-template-columns:minmax(0,1fr);}' +
      '}' +
      '@media (prefers-reduced-motion:reduce){.mc-consent-overlay,.mc-consent-dialog,.mc-consent-button{transition:none;}' +
      '}';
    document.head.appendChild(style);
    // If the normal CSS arrives after fallback activation, let the canonical
    // stylesheet take over without leaving competing fallback declarations.
    if (shared) shared.addEventListener('load', function () {
      if (hasSharedUiStyles(shared)) style.remove();
    }, { once: true });
  }

  function loadGoogleAnalytics() {
    if (!GA_ID || document.querySelector('script[data-milovi-ga]')) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, {
      transport_type: 'beacon',
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
    var script = document.createElement('script');
    script.async = true;
    script.dataset.miloviGa = '1';
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(script);
  }

  function loadYandexMetrika() {
    if (!YM_ID || document.querySelector('script[data-milovi-ym]')) return;
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    window.ym(YM_ID, 'init', {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
      webvisor: true
    });
    var script = document.createElement('script');
    script.async = true;
    script.dataset.miloviYm = '1';
    script.src = 'https://mc.yandex.ru/metrika/tag.js';
    document.head.appendChild(script);
  }

  function loadAnalytics() {
    if (!productionOrigin || loaded || state !== 'granted') return;
    loaded = true;
    window['ga-disable-' + GA_ID] = false;
    loadGoogleAnalytics();
    loadYandexMetrika();
    startLcpTracking();
  }

  // Only consented visits to the two investigated pages are measured. A buffered
  // observer also sees LCP that happened before a first-visit consent decision;
  // no LCP observer or analytics request starts while consent is denied/unknown.
  function startLcpTracking() {
    var route = location.pathname;
    var page = route === '/' || route === '/index.html' ? 'home' :
      (route === '/bento-torty/' || route === '/bento-torty/index.html' ? 'bento' : null);
    if (!page || document.visibilityState === 'hidden' || !window.PerformanceObserver) return;

    var nav = performance.getEntriesByType('navigation')[0];
    // Prerendered loading is not comparable to a visible navigation's LCP.
    if (nav?.activationStart) return;
    // Chromium exposes previous visibility changes even when consent came later.
    var hidden = performance.getEntriesByType('visibility-state').find(function (entry) {
      return entry.name === 'hidden';
    });
    var candidate = null;
    var firstHidden = hidden?.startTime ?? Infinity;
    var observer = null;
    var finished = false;

    function capture(entries) {
      entries.forEach(function (entry) {
        if (entry.startTime >= 0 && entry.startTime < firstHidden) candidate = entry;
      });
    }

    function onInput(event) {
      if (event.isTrusted) setTimeout(finish, 0);
    }

    function finish() {
      if (finished) return;
      finished = true;
      window.removeEventListener('click', onInput, true);
      window.removeEventListener('keydown', onInput, true);
      capture(observer.takeRecords());
      observer.disconnect();
      if (!productionOrigin || state !== 'granted' || !candidate || typeof window.gtag !== 'function') return;

      var lcp = Math.round(candidate.startTime);
      var release = document.querySelector('meta[name="milovi-release-sha"]')?.content;
      if (!/^[a-f0-9]{40}$/.test(release)) release = 'unverified';
      var hero = candidate.element && candidate.element.matches(
        page === 'home' ? '.hero-img' : '.lp-visual img');
      var payload = {
        lcp_ms: lcp,
        lcp_page: page,
        lcp_element: hero ? 'hero' : 'other',
        lcp_consent: consentAtNavigation ? 'previously_granted' : 'granted_on_visit',
        lcp_release: release,
        lcp_viewport: mobileMq.matches ? 'narrow' : 'wide'
      };
      if (nav) {
        payload.lcp_ttfb_ms = Math.round(nav.responseStart);
        payload.lcp_navigation = nav.type;
      }
      // The resource URL is used only locally to find timing; never send it,
      // image text, full page URL, cart data, or any visitor identifier.
      if (candidate.url) {
        var resources = performance.getEntriesByName(candidate.url, 'resource');
        var imageEnd = resources.reduce(function (end, resource) {
          return resource.responseEnd > end && resource.responseEnd <= candidate.startTime ?
            resource.responseEnd : end;
        }, 0);
        if (imageEnd) payload.lcp_resource_end_ms = Math.round(imageEnd);
      }
      try { window.gtag('event', 'web_vital_lcp', payload); } catch (_) {}
    }

    try {
      observer = new PerformanceObserver(function (list) { capture(list.getEntries()); });
      observer.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch (_) {
      if (observer) observer.disconnect();
      return;
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'hidden') return;
      firstHidden = performance.now();
      finish();
    }, { once: true });
    window.addEventListener('pagehide', finish, { once: true });
    // Match browser LCP finalization: scripted pointer events are not real input.
    window.addEventListener('click', onInput, true);
    window.addEventListener('keydown', onInput, true);
    // Consent itself was the first interaction for a new opt-in visit.
    if (!consentAtNavigation) setTimeout(finish, 300);
  }

  function sendGoal(name, params) {
    if (!productionOrigin || state !== 'granted') return;
    var payload = params || { path: location.pathname };
    if (typeof window.ym === 'function') {
      try { window.ym(YM_ID, 'reachGoal', name, payload); } catch (_) {}
    }
    if (typeof window.gtag === 'function') {
      try { window.gtag('event', name, payload); } catch (_) {}
    }
  }

  // A contact-link click is not an order: forms validate separately and only
  // record a lead after they actually start a messaging handoff. No PII in goals.
  function recordLeadHandoff(channel, source) {
    if (!['whatsapp', 'telegram'].includes(channel) ||
        !['cart', 'contact_form', 'wedding_date'].includes(source)) return;
    sendGoal('generate_lead', {
      path: location.pathname,
      lead_channel: channel,
      lead_source: source
    });
  }

  function bindConversionGoals() {
    if (goalsBound) return;
    goalsBound = true;
    document.addEventListener('click', function (event) {
      var target = event.target;
      var link = target && target.closest ? target.closest('a') : null;
      if (!link) return;
      var href = link.getAttribute('href') || '';
      var url;
      try { url = new URL(href, location.href); } catch (_) { return; }
      // Never send href, query strings, link text, or order contents.
      // Route and channel are sufficient for measuring a contact click.
      var params = { path: location.pathname };
      if (url.protocol === 'https:' && url.hostname === 'wa.me') sendGoal('lp_wa_click', { path: params.path, lead_channel: 'whatsapp' });
      else if (url.protocol === 'https:' && url.hostname === 't.me') sendGoal('lp_tg_click', { path: params.path, lead_channel: 'telegram' });
      else if (url.protocol === 'https:' && url.hostname === 'max.ru') sendGoal('lp_max_click', { path: params.path, lead_channel: 'max' });
      else if (url.protocol === 'tel:') sendGoal('lp_phone_click', { path: params.path, lead_channel: 'phone' });
      if (link.classList.contains('lp-btn') || link.classList.contains('info-btn') || link.classList.contains('btn-primary')) {
        sendGoal('lp_cta_click', params);
      }
      if (url.origin === location.origin && url.pathname.indexOf('/gallery/') === 0) sendGoal('lp_gallery_click', params);
    }, true);
    document.addEventListener('play', function (event) {
      if (event.target && event.target.tagName === 'VIDEO') sendGoal('lp_video_play', { path: location.pathname });
    }, true);
  }

  function footerHost() {
    return document.querySelector('.site-footer .footer-bottom, footer .footer-bottom') ||
      document.querySelector('.site-footer .container, footer .container') ||
      document.querySelector('.site-footer, footer');
  }

  function syncFooterPolicyLink() {
    var mobile = isMobileApp();
    document.querySelectorAll('.site-footer .footer-bottom > a[href="/privacy/"], footer .footer-bottom > a[href="/privacy/"]').forEach(function (link) {
      link.classList.add('mc-footer-policy-link');
      if (mobile) {
        link.hidden = true;
        link.setAttribute('aria-hidden', 'true');
        link.setAttribute('tabindex', '-1');
        link.style.setProperty('display', 'none', 'important');
      } else {
        link.hidden = false;
        link.removeAttribute('aria-hidden');
        link.removeAttribute('tabindex');
        link.style.removeProperty('display');
      }
    });
  }

  function renderFooterTrigger() {
    if (isMobileApp()) {
      if (trigger && trigger.isConnected) trigger.remove();
      trigger = null;
      return null;
    }
    if (trigger && trigger.isConnected) return trigger;
    var host = footerHost();
    if (!host) return null;
    trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'mc-consent-trigger';
    trigger.textContent = 'Настройки конфиденциальности';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'mc-consent-dialog');
    trigger.addEventListener('click', function () { openDialog(false); });
    host.appendChild(trigger);
    return trigger;
  }

  function stateLabel() {
    if (state === 'granted') return 'Аналитика разрешена';
    if (state === 'denied') return 'Аналитика отключена';
    return 'Выбор ещё не сделан';
  }

  function mobileStateLabel() {
    if (state === 'granted') return 'Разрешена';
    if (state === 'denied') return 'Отключена';
    return 'Выбор не сделан';
  }

  function syncMobilePrivacyRow() {
    var sub = document.querySelector('#mcPrivacyRow .mc-row-sub');
    var next = mobileStateLabel();
    if (sub && sub.textContent !== next) sub.textContent = next;
  }

  function removeLegacyMobileShells() {
    if (!isMobileApp()) return;
    ['bottomNav', 'mrBottomNav'].forEach(function (id) {
      var old = document.getElementById(id);
      if (!old) return;
      old.hidden = true;
      old.setAttribute('aria-hidden', 'true');
      old.style.setProperty('display', 'none', 'important');
      old.style.setProperty('pointer-events', 'none', 'important');
    });
    /* [r41] Флаг скрытия бара (body.mc-nav-hidden) принадлежит корзине,
       лайтбоксу и модалке отзывов, а видимостью управляет js/nav.js.
       Здесь он снимался на КАЖДОМ скролле (функция висит на window.scroll),
       из-за чего открытая корзина теряла флаг при любом движении страницы и
       бар возвращался под ней. Задача этой функции — спрятать устаревшие
       нижние панели, баром она не занимается. */
  }

  function removeMobilePrivacyRow() {
    var section = document.querySelector('#mcSheet .mc-section--privacy');
    if (section) section.remove();
  }

  function ensureMobilePrivacyRow() {
    if (!isMobileApp()) {
      removeMobilePrivacyRow();
      return false;
    }
    var sheet = document.getElementById('mcSheet');
    if (!sheet) return false;
    var current = document.getElementById('mcPrivacyRow');
    if (current) {
      syncMobilePrivacyRow();
      return true;
    }

    var section = document.createElement('div');
    section.className = 'mc-section mc-section--privacy';
    section.innerHTML = '' +
      '<div class="mc-section-label">Настройки</div>' +
      '<button type="button" class="mc-row mc-row-privacy" id="mcPrivacyRow" aria-haspopup="dialog" aria-controls="mc-consent-dialog">' +
        '<span class="mc-row-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21.4c-.4 0-.8-.1-1.1-.3C7 19.2 4 15.7 4 11.7V5.9L12 2.6l8 3.3v5.8c0 4-3 7.5-6.9 9.4-.3.2-.7.3-1.1.3z"/><path d="m9.2 11.7 2 2 3.6-3.9"/></svg></span>' +
        '<span class="mc-row-text"><span class="mc-row-name">Конфиденциальность</span><span class="mc-row-sub">' + mobileStateLabel() + '</span></span>' +
        '<span class="mc-row-arrow" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.6 5.8 6.2 6.2-6.2 6.2"/></svg></span>' +
      '</button>';

    var safe = sheet.querySelector('.mc-sheet-safe');
    sheet.insertBefore(section, safe || null);
    section.querySelector('#mcPrivacyRow').addEventListener('click', function () {
      if (typeof window.closeMcSheet === 'function') window.closeMcSheet();
      setTimeout(function () { openDialog(false); }, 220);
    });
    return true;
  }

  function syncResponsiveControls() {
    document.documentElement.classList.toggle('mc-mobile-app', isMobileApp());
    removeLegacyMobileShells();
    syncFooterPolicyLink();
    renderFooterTrigger();
    ensureMobilePrivacyRow();
  }

  function installMobileShellBridge() {
    syncResponsiveControls();
    if (shellObserver) return;
    shellObserver = new MutationObserver(function () {
      removeLegacyMobileShells();
      syncFooterPolicyLink();
      ensureMobilePrivacyRow();
    });
    shellObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('scroll', removeLegacyMobileShells, { passive: true });
  }

  function syncDialog() {
    if (!dialog) return;
    if (statusValue) statusValue.textContent = stateLabel();
    if (denyButton) {
      var denied = state === 'denied';
      denyButton.classList.toggle('is-selected', denied);
      denyButton.setAttribute('aria-pressed', denied ? 'true' : 'false');
    }
    if (allowButton) {
      var granted = state === 'granted';
      allowButton.classList.toggle('is-selected', granted);
      allowButton.setAttribute('aria-pressed', granted ? 'true' : 'false');
    }
    syncMobilePrivacyRow();
  }

  function focusableElements() {
    if (!dialog) return [];
    return Array.prototype.slice.call(dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(function (element) {
      return element.offsetWidth > 0 || element.offsetHeight > 0;
    });
  }

  function onDialogKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== 'Tab') return;
    var focusable = focusableElements();
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function ensureDialog() {
    ensureUiAssets();
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'mc-consent-overlay';
    overlay.hidden = true;
    overlay.innerHTML = '' +
      '<section class="mc-consent-dialog" id="mc-consent-dialog" role="dialog" aria-modal="true" aria-labelledby="mc-consent-title" aria-describedby="mc-consent-description">' +
        '<button class="mc-consent-close" type="button" aria-label="Закрыть настройки конфиденциальности"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4.5 4.5l11 11m0-11l-11 11"/></svg></button>' +
        '<p class="mc-consent-eyebrow"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true" focusable="false"><rect x="4.5" y="10" width="15" height="11" rx="3"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2.25"/></svg>Конфиденциальность</p>' +
        '<h2 class="mc-consent-title" id="mc-consent-title">Настройки аналитики</h2>' +
        '<p class="mc-consent-text" id="mc-consent-description">Сайт полностью работает без аналитики. Google Analytics и Яндекс.Метрика подключаются только после разрешения и помогают понять, какие разделы удобны и как быстро загружаются страницы. Подробнее — в <a href="/privacy/">политике конфиденциальности</a>.</p>' +
        '<div class="mc-consent-status" aria-live="polite"><span class="mc-consent-status-label">Текущее состояние</span><strong class="mc-consent-status-value"></strong></div>' +
        '<div class="mc-consent-actions"><button class="mc-consent-button mc-consent-button--deny" type="button" data-choice="denied" aria-pressed="false">Без аналитики</button><button class="mc-consent-button mc-consent-button--allow" type="button" data-choice="granted" aria-pressed="false">Разрешить аналитику</button></div>' +
      '</section>';

    dialog = overlay.querySelector('.mc-consent-dialog');
    statusValue = overlay.querySelector('.mc-consent-status-value');
    denyButton = overlay.querySelector('[data-choice="denied"]');
    allowButton = overlay.querySelector('[data-choice="granted"]');
    overlay.querySelector('.mc-consent-close').addEventListener('click', closeDialog);
    overlay.addEventListener('click', function (event) { if (event.target === overlay) closeDialog(); });
    overlay.addEventListener('click', function (event) {
      var choice = event.target.closest('[data-choice]');
      if (choice) setChoice(choice.getAttribute('data-choice'));
    });
    dialog.addEventListener('keydown', onDialogKeydown);
    document.body.appendChild(overlay);
    syncDialog();
    return overlay;
  }

  var dialogFocusEpoch = 0;

  function openDialog(autoOpened) {
    if (typeof window.closeMcSheet === 'function') window.closeMcSheet();
    ensureDialog();
    renderFooterTrigger();
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    lastFocused = autoOpened ? null : document.activeElement;
    syncDialog();
    // On the first visit show a fully visible dialog before moving focus.
    // Manually reopened settings keep the existing entrance transition.
    if (autoOpened) overlay.classList.add('is-open');
    overlay.hidden = false;
    document.body.classList.add('mc-consent-open');
    var focusEpoch = ++dialogFocusEpoch;
    function stillOpening() { return focusEpoch === dialogFocusEpoch && !overlay.hidden; }
    function focusDialog() {
      if (!stillOpening() || !overlay.classList.contains('is-open') || dialog.contains(document.activeElement)) return;
      var focusTarget = overlay.querySelector('.mc-consent-close');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    }
    requestAnimationFrame(function () {
      if (!stillOpening()) return;
      overlay.classList.add('is-open');
      requestAnimationFrame(focusDialog);
      // CSS visibility transitions can outlive two frames on a busy engine.
      // Retry once after the entrance; do not steal focus or revive a closed dialog.
      setTimeout(focusDialog, 320);
    });
  }

  function closeDialog() {
    if (!overlay || overlay.hidden) return;
    dialogFocusEpoch += 1;
    overlay.classList.remove('is-open');
    document.body.classList.remove('mc-consent-open');
    closeTimer = setTimeout(function () {
      overlay.hidden = true;
      closeTimer = null;
      if (lastFocused && lastFocused.isConnected && typeof lastFocused.focus === 'function') lastFocused.focus({ preventScroll: true });
    }, 240);
  }

  function setChoice(value) {
    var previous = state;
    saveChoice(value);
    syncDialog();
    if (value === 'granted') {
      window['ga-disable-' + GA_ID] = !productionOrigin;
      loadAnalytics();
      closeDialog();
      return;
    }
    window['ga-disable-' + GA_ID] = true;
    if (loaded && previous === 'granted') {
      location.reload();
      return;
    }
    closeDialog();
  }

  function init() {
    ensureUiAssets();
    bindConversionGoals();
    installMobileShellBridge();
    ensureDialog();
    if (!state) {
      saveChoice('denied');
      openDialog(true);
    }
    window['ga-disable-' + GA_ID] = !productionOrigin || state !== 'granted';
    if (state === 'granted') loadAnalytics();
    syncDialog();
  }

  window.MiloviConsent = {
    open: function () { openDialog(false); },
    close: closeDialog,
    getChoice: function () { return state; },
    grant: function () { setChoice('granted'); },
    deny: function () { setChoice('denied'); },
    goal: sendGoal,
    leadHandoff: recordLeadHandoff
  };

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (!overlay || overlay.hidden || !overlay.classList.contains('is-open')) return;
    event.preventDefault();
    event.stopPropagation();
    closeDialog();
  }, true);
  document.addEventListener('milovi:open-consent', function () { openDialog(false); });
  if (mobileMq.addEventListener) mobileMq.addEventListener('change', syncResponsiveControls);
  else mobileMq.addListener(syncResponsiveControls);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
