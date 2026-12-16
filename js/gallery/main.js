import { GALLERY_ITEMS } from './data.js?v=20261120r03';

var _gLockY = 0; /* r31: gallery scroll lock state */
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
const SIZE_MAP = { tall: '1x2', wide: '2x1', big: '2x2', m: '1x1' };
function galleryHashId() {
  try { return decodeURIComponent(location.hash.replace(/^#/, '')); }
  catch (error) { return ''; } // Invalid shared fragments must not abort boot.
}
const PHONE_CARD_MEDIA = '(max-width: 430px) and (max-resolution: 1.75dppx)';
const PHONE_CARD_IDS = new Set(['p05', 'p06', 'p09', 'p12', 'p18']);
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const GRID_RENDER_BATCH_SIZE = 24;
const filterButtons = [
  { id: 'all', label: 'Все' }, { id: 'photo', label: 'Фото' }, { id: 'video', label: 'Видео' },
  { id: 'wedding', label: 'Свадебные' }, { id: 'bento', label: 'Бенто' }, { id: '3d', label: '3D' },
  { id: 'meringue', label: 'Рулеты' }, { id: 'pavlova', label: 'Павлова' },
  { id: 'bday', label: 'День рождения' },
];
const CONTACT_PHONE = '79119038886';
const TELEGRAM_USERNAME = 'milovi_cake';
const state = { filter:'all', items:[], visible:[], swiper:null, lbIndex:0, observer:null, bgTimer:null, mediaWarmupTimer: null, gridRenderToken: 0, posterObserver: null };


function esc(s=''){ return String(s).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }

function phoneCardAvifFor(item) {
  if (!item || !PHONE_CARD_IDS.has(item.id) || !/\.webp(\?|$)/i.test(item.src || '')) return '';
  return item.src.replace(/\.webp(\?|$)/i, '-card.avif$1');
}

function enablePhotoFallback(img) {
  const picture = img.parentElement;
  const fallback = () => picture.querySelectorAll('source').forEach(source => source.remove());
  img.addEventListener('error', fallback, { once: true });
  if (img.complete && !img.naturalWidth) fallback();
}

/* Wrap WebP cards and lightbox photos in an AVIF-aware picture. */
function wrapInPictureWithAvif(img) {
  const src = img.getAttribute('src') || '';
  // только для webp; если уже не webp — отдаём <img> как есть
  if (!/\.webp(\?|$)/i.test(src)) return img;
  const avifSrc = src.replace(/\.webp(\?|$)/i, '.avif$1');
  const picture = document.createElement('picture');
  const phoneAvifSrc = img.dataset.phoneAvifSrc || '';
  if (phoneAvifSrc) {
    const phoneSource = document.createElement('source');
    phoneSource.type = 'image/avif';
    phoneSource.media = PHONE_CARD_MEDIA;
    phoneSource.srcset = phoneAvifSrc;
    picture.appendChild(phoneSource);
  }
  const source = document.createElement('source');
  source.type = 'image/avif';
  source.srcset = avifSrc;
  picture.appendChild(source);
  picture.appendChild(img);
  enablePhotoFallback(img);
  return picture;
}

/* r60: Synchronously update the AVIF <source> sibling of an <img> after
   the JS swaps img.src to a different webp (lightbox preview→HD swap).
   Without this, the <picture> would still hand the browser the OLD
   AVIF source (preview) even though the <img> fallback now points at
   the HD webp — AVIF-capable browsers would render preview-quality.
   No-op when img is not inside <picture> or new src isn't webp. */
function swapAvifSourceFor(img, newWebpSrc) {
  if (!img || !newWebpSrc || !/\.webp(\?|$)/i.test(newWebpSrc)) return;
  const picture = img.parentElement;
  if (!picture || picture.tagName !== 'PICTURE') return;
  const source = picture.querySelector('source[type="image/avif"]');
  if (!source) return;
  source.srcset = newWebpSrc.replace(/\.webp(\?|$)/i, '.avif$1');
}
function normalizeItem(item) {
  const isVideo = item.type === 'video';
  const poster = isVideo ? (item.poster || item.full || item.src) : item.src;
  return { id:item.id, type:item.type, size:SIZE_MAP[item.size] || item.size || '1x1', tags:item.tags || [], title:item.title || 'Работа Milovi Cake', desc:item.desc || '', src:poster, fullSrc:item.full || poster, videoSrc:isVideo ? (item.playback || item.src) : null };
}
function buildInterleavedItems() {
  const all = GALLERY_ITEMS.map(normalizeItem);
  const photos = all.filter(i => i.type === 'photo');
  const videos = all.filter(i => i.type === 'video');
  const out = []; let pi = 0, vi = 0;
  while (pi < photos.length || vi < videos.length) {
    if (pi < photos.length) out.push(photos[pi++]);
    if (vi < videos.length) out.push(videos[vi++]);
    if (pi < photos.length) out.push(photos[pi++]);
  }
  return out;
}
function filteredItems() {
  if (state.filter === 'all') return state.items;
  return state.items.filter(item => state.filter === 'photo' ? item.type === 'photo' : state.filter === 'video' ? item.type === 'video' : item.tags.includes(state.filter));
}
function categoryGlyph(id) {
  const a = 'viewBox="0 0 24 24" class="gx-chip-glyph" aria-hidden="true"';
  if (id === 'photo') return `<svg ${a}><rect x="4" y="7" width="16" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="12.5" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8.5 7l1-1.8h5l1 1.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  if (id === 'video') return `<svg ${a}><rect x="4" y="7" width="12" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M16.5 10.2L20 8.5v7.5l-3.5-1.7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10" cy="12.5" r="0.8" fill="currentColor"/></svg>`;
  if (id === 'wedding') return `<svg ${a}><path d="M12 4c2-2.5 5.8-1.5 6.2 2 .3 2.5-1.8 4.5-6.2 8.5-4.4-4-6.5-6-6.2-8.5C6.2 2.5 10 1.5 12 4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 18.5h12M8 16h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  if (id === 'bento') return `<svg ${a}><rect x="5" y="7.5" width="14" height="9.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8.5 7.5V6a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 6v1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M9.5 11.5c1-.8 2-1 3-1s2 .2 3 1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  if (id === '3d') return `<svg ${a}><path d="M12 3.5L19 7v10l-7 3.5L5 17V7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 3.5v17M5 7l7 3.5L19 7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  if (id === 'meringue') return `<svg ${a}><path d="M6.5 14c1.8-4 4.5-6.2 8-6.2 2.4 0 4.2.9 5 2.5.9 1.8.5 3.8-1 5.5-1.6 1.8-3.8 2.7-6.3 2.7-2.6 0-4.7-.8-5.7-2.3-.6-.8-.6-1.6 0-2.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 16c1.2.6 2.5.9 3.8.8 2.3 0 4.2-.6 5.6-2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  if (id === 'pavlova') return `<svg ${a}><path d="M7 14c0-3.5 2.2-6 5-6s5 2.5 5 6c0 2-1.8 3.5-5 3.5S7 16 7 14z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.5 7.5c.4-1.4 1-2 1.8-2s1.4.6 1.8 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="12" cy="11.5" r="1" fill="currentColor"/></svg>`;
  if (id === 'bday') return `<svg ${a}><path d="M5 11h14v10H5zM12 11V7M9 7a1.5 1.5 0 1 1 3 0M12 7a1.5 1.5 0 1 1 3 0" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;
  return `<svg ${a}><path d="M12 3.5 14.8 9.2 20.5 12l-5.7 2.8L12 20.5l-2.8-5.7L3.5 12l5.7-2.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}
function luxeSeal(){ 
  const idSuffix = Math.random().toString(36).substr(2, 5);
  return `<svg viewBox="0 0 100 100" aria-hidden="true" class="gx-seal-svg"><defs><linearGradient id="sealGold_${idSuffix}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f5e6c0"/><stop offset="50%" stop-color="#d4a85c"/><stop offset="100%" stop-color="#8e5e20"/></linearGradient><radialGradient id="sealGlow_${idSuffix}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgba(212,168,92,0.45)"/><stop offset="100%" stop-color="rgba(212,168,92,0)"/></radialGradient></defs><circle cx="50" cy="50" r="46" fill="url(#sealGlow_${idSuffix})"/><path d="M50 14 L56 38 L80 44 L60 50 L66 74 L50 60 L34 74 L40 50 L20 44 L44 38 Z" fill="url(#sealGold_${idSuffix})" fill-opacity="0.92"/><circle cx="50" cy="48" r="4" fill="url(#sealGold_${idSuffix})"/></svg>`; 
}
function renderFilters(){ 
  const wrap=$('#gxFilters'); 
  const activeId = state.filter;
  wrap.innerHTML=filterButtons.map(b=>`<button type="button" class="gx-chip${b.id===activeId?' gx-chip-active':''}" data-filter="${b.id}" aria-pressed="${b.id===activeId}"><span class="gx-chip-icon">${categoryGlyph(b.id)}</span>${esc(b.label)}</button>`).join(''); 
  $$('.gx-chip',wrap).forEach(btn=>btn.addEventListener('click',()=>{
    state.filter=btn.dataset.filter; 
    renderFilters(); 
    renderGrid(); 
    // Keep the selected filter focused without starting a competing scroll.
    $(`.gx-chip[data-filter="${state.filter}"]`, wrap)?.focus({preventScroll:true});
  })); 
}
function sizeClasses(size){ if(size==='2x2') return 'col-span-2 row-span-2'; if(size==='2x1') return 'col-span-2'; if(size==='1x2') return 'row-span-2'; return ''; }
function playIcon(){ return '<svg class="play-badge" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'; }
function scheduleGridBatch(callback) {
  requestAnimationFrame(() => setTimeout(callback, 0));
}
function finishGridRender(grid, renderToken) {
  if (renderToken !== state.gridRenderToken) return;
  grid.removeAttribute('data-hydrating');
  const basic = $('#gxBasicGallery');
  if (basic) basic.hidden = true;
  if(document.readyState==='complete') setupVideoObserver();
  else if(!state.videoObserverPending){
    state.videoObserverPending=true;
    window.addEventListener('load',()=>{state.videoObserverPending=false;setupVideoObserver();},{once:true});
  }
}
function renderGrid(){
  state.visible=filteredItems();
  const visibleItems=state.visible;
  $('#photoCount').textContent=`${visibleItems.filter(i=>i.type==='photo').length} фото`;
  $('#videoCount').textContent=`${visibleItems.filter(i=>i.type==='video').length} видео`;
  const totalSpan = $('#gxTotalCount');
  if(totalSpan) totalSpan.textContent=String(visibleItems.length);
  const grid=$('#galleryGrid'), empty=$('#gxEmpty');
  const renderToken=++state.gridRenderToken;
  state.posterObserver?.disconnect();
  state.posterObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
    if (renderToken !== state.gridRenderToken) return;
    for (const entry of entries) if (entry.isIntersecting) {
      const video = entry.target;
      if (video.dataset.pendingPoster) { video.poster = video.dataset.pendingPoster; delete video.dataset.pendingPoster; }
      state.posterObserver.unobserve(video);
    }
  }, {rootMargin:"600px 0px"}) : null;
  grid.setAttribute('data-hydrating','true');
  const staticCard = grid.querySelector('[data-static-lcp="p01"]');
  const reuseStaticLcp = state.filter === 'all' && staticCard && visibleItems[0]?.id === staticCard.dataset.id;
  if (reuseStaticLcp) {
    Array.from(grid.children).forEach(child => { if (child !== staticCard) child.remove(); });
  } else {
    grid.innerHTML='';
  }
  if (empty) {
    empty.hidden = visibleItems.length > 0;
    // Clear the inline display:none so the hidden attribute controls visibility.
    empty.style.removeProperty('display');
  }
  if(!visibleItems.length) {
    grid.removeAttribute('data-hydrating');
    return;
  }

  let cursor=0;
  const appendNextBatch=()=>{
    if(renderToken !== state.gridRenderToken) return;
    const frag=document.createDocumentFragment();
    let built=0;
    while(cursor < visibleItems.length && built < GRID_RENDER_BATCH_SIZE){
      const index=cursor++;
      const item=visibleItems[index];
      if (reuseStaticLcp && index === 0) {
        if (staticCard.dataset.hydrated !== 'true') {
          enablePhotoFallback($('img', staticCard));
          staticCard.addEventListener('click',()=>openLightbox(0));
          attachCardTilt(staticCard);
          staticCard.dataset.hydrated = 'true';
          staticCard.disabled = false;
        }
        continue;
      }
      const card=document.createElement('button');
      card.type='button';
      card.className=`card ${sizeClasses(item.size)}`.trim();
      // Animation is handled by CSS now (added to fixes), but we keep delay for stagger
      if(index<4) card.style.animation='none';
      else card.style.animationDelay=`${Math.min(index*0.04, 1.2)}s`;
      card.dataset.id=item.id;
      card.setAttribute('aria-label',`${item.title}. Открыть в 3D-галерее`);
      if(item.type==='video') {
        const v=document.createElement('video');
        v.className='card-media';
        if (index < 4 || !state.posterObserver) v.poster=item.src;
        else { v.dataset.pendingPoster=item.src; state.posterObserver.observe(v); }
        v.muted=true;
        v.loop=true;
        v.playsInline=true;
        v.preload='none';
        v.dataset.src=item.videoSrc;
        card.appendChild(v);
        card.insertAdjacentHTML('beforeend', playIcon());
      }
      else {
        const img=document.createElement('img');
        img.className='card-media';
        img.alt='';
        img.loading=index<4?'eager':'lazy';
        img.decoding='async';
        if(index===0) img.fetchPriority='high';
        /* r18: premium skeleton — soft golden shimmer until the image loads, then fade in */
        card.classList.add('is-loading');
        var _reveal=function(){ card.classList.remove('is-loading'); card.classList.add('is-loaded'); };
        img.addEventListener('load',_reveal,{once:true});
        img.addEventListener('error',_reveal,{once:true});
        const phoneAvifSrc = phoneCardAvifFor(item);
        if(phoneAvifSrc) img.dataset.phoneAvifSrc=phoneAvifSrc;
        img.src=item.src;
        if(img.complete && img.naturalWidth>0) _reveal();
        card.insertAdjacentHTML('beforeend','<span class="card-skeleton" aria-hidden="true"></span>');
        card.appendChild(wrapInPictureWithAvif(img));
      }
      card.insertAdjacentHTML('beforeend', `<span class="card-overlay"><span class="card-title">${esc(item.title)}</span></span>`);
      card.addEventListener('click',()=>openLightbox(index));
      attachCardTilt(card);
      frag.appendChild(card);
      built++;
    }
    grid.appendChild(frag);
    if(cursor < visibleItems.length) {
      scheduleGridBatch(appendNextBatch);
      return;
    }
    finishGridRender(grid, renderToken);
  };

  appendNextBatch();
}
function attachCardTilt(card){
  if(matchMedia('(hover: none), (pointer: coarse)').matches) return;
  let raf=0;
  card.addEventListener('mouseenter', () => {
    card.style.zIndex = '100';
    card.style.willChange = 'transform';
  });
  card.addEventListener('mousemove',e=>{ 
    if(raf) return; 
    raf=requestAnimationFrame(()=>{ 
      raf=0; 
      const rect=card.getBoundingClientRect(); 
      const x=e.clientX-rect.left; 
      const y=e.clientY-rect.top; 
      const centerX=rect.width/2; 
      const centerY=rect.height/2; 
      const rotateX=((y-centerY)/centerY)*-10; 
      const rotateY=((x-centerX)/centerX)*10; 
      card.style.transform=`perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(1.05)`; 
      card.style.setProperty('--mouse-x',`${x}px`); 
      card.style.setProperty('--mouse-y',`${y}px`); 
      card.classList.add('is-active'); 
    }); 
  });
  card.addEventListener('mouseleave',()=>{ 
    cancelAnimationFrame(raf);
    raf = 0;
    card.style.transform='perspective(1000px) rotateX(0deg) rotateY(0deg) scale(1)'; 
    card.classList.remove('is-active'); 
    setTimeout(() => {
      if(!card.classList.contains('is-active')) {
        card.style.zIndex = '';
        card.style.willChange = '';
      }
    }, 600);
  });
}
function setupVideoObserver(){ 
  // Keep hidden previews idle while the consent dialog covers the gallery.
  if(document.body.classList.contains('mc-consent-open')) { state.observer?.disconnect(); return; }
  if(state.observer) state.observer.disconnect(); 
  if(!('IntersectionObserver' in window) || $('#lbRoot') || motionPreference.matches) return;
  /* r16 perf: on Save-Data or slow (2g) connections, keep posters only and skip
     auto-downloading grid videos (each is ~1–2.5 MB). Saves mobile data. */
  var conn = navigator.connection || navigator.webkitConnection || navigator.mozConnection;
  var saveData = !!(conn && (conn.saveData || /^(slow-)?2g$/.test(conn.effectiveType || '')));
  /* r17 robustness: cap concurrently PLAYING videos to avoid decoder/memory
     pressure (WebKit/Safari can crash with many simultaneous autoplays). */
  var MAX_PLAYING = 3;
  var eligible = new Set();
  var playing = new Set();
  function rank(v) {
    var r = v.getBoundingClientRect();
    var visible = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) *
      Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    return { video: v, visible: visible, distance: Math.abs((r.top+r.bottom)/2-innerHeight/2) };
  }
  state.observer=new IntersectionObserver(entries=>{
    if ($('#lbRoot') || motionPreference.matches || document.body.classList.contains('mc-consent-open')) return;
    entries.forEach(entry=>{
      if (entry.isIntersecting) eligible.add(entry.target);
      else eligible.delete(entry.target);
    });
    if (saveData) return;
    var selected = new Set(Array.from(eligible).filter(v=>v.isConnected).map(rank)
      .sort((a,b)=>b.visible-a.visible || a.distance-b.distance).slice(0,MAX_PLAYING).map(x=>x.video));
    playing.forEach(v=>{ if (!selected.has(v)) { try { v.pause(); } catch(e){} } });
    selected.forEach(v=>{
      if(!v.src && v.dataset.src) v.src=v.dataset.src;
      if(!playing.has(v) || v.paused) v.play().catch(function(){});
    });
    playing=selected;
  },{threshold:.3,rootMargin:'200px 0px'});
  $$('#galleryGrid video').forEach(v=>state.observer.observe(v)); 
}
function lightboxTemplate(){ 
  return `<div class="lb-root" id="lbRoot" role="dialog" aria-modal="true" aria-labelledby="lbTitle">
    <div class="lb-backdrop"><div class="lb-backdrop-bg" id="lbBackdropBg"></div><div class="lb-backdrop-overlay"></div></div>
    <div class="lb-header">
      <div class="lb-brand"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z"/><path d="M9 22V12h6v10"/></svg>Milovi Cake</div>
      <div class="lb-counter" id="lbCounter"></div>
      <button class="lb-close" id="lbClose" type="button" aria-label="Закрыть"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <button class="lb-nav lb-nav-prev" id="lbPrev" type="button" aria-label="Предыдущая"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
    <button class="lb-nav lb-nav-next" id="lbNext" type="button" aria-label="Следующая"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
    <div class="lb-swiper-wrap"><div class="swiper lb-swiper" id="lbSwiper"><div class="swiper-wrapper" id="lbWrapper"></div></div></div>
    <div class="lb-info" role="region" aria-label="Описание работы и действия" tabindex="0">
      <div class="lb-info-inner">
        <h2 class="lb-title" id="lbTitle"></h2>
        <p class="lb-desc" id="lbDesc"></p>
        <div class="lb-actions">
          <button type="button" class="lb-action" id="lbShare">Поделиться</button>
          <div class="lb-order-choice" role="group" aria-label="Написать пожелания по этой работе">
            <span class="lb-order-label">Хочу такой</span>
            <a class="lb-order-icon lb-order-wa" id="lbWantWa" target="_blank" rel="noopener noreferrer" aria-label="Написать в WhatsApp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z"/><path d="M12.05 2.01A9.88 9.88 0 0 0 2.16 11.9c0 1.75.46 3.45 1.34 4.95L2.06 22l5.28-1.38a9.88 9.88 0 0 0 4.71 1.2h.01a9.89 9.89 0 0 0-.01-19.81zm0 18.14h-.01a8.2 8.2 0 0 1-4.18-1.14l-.3-.18-3.13.82.84-3.05-.2-.31a8.18 8.18 0 1 1 6.98 3.86z"/></svg></a>
            <a class="lb-order-icon lb-order-tg" id="lbWantTg" target="_blank" rel="noopener noreferrer" data-copy-msg="1" aria-label="Написать в Telegram"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.7 4.3 2.7 11.7c-1.1.44-1.08 1.05-.2 1.32l4.88 1.52 1.87 5.86c.24.66.12.92.82.92.54 0 .78-.25 1.08-.54l2.6-2.53 5.4 3.99c.99.55 1.7.27 1.95-.92l3.53-16.62c.36-1.45-.55-2.1-1.99-1.5zm-3.26 3.82-8.58 7.75-.34 3.6-1.53-5.1 10.45-6.25z"/></svg></a>
            <a class="lb-order-icon lb-order-max" id="lbWantMax" target="_blank" rel="noopener noreferrer" data-copy-msg="1" aria-label="Написать в MAX"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 8C27 8 10 25 10 47c0 9 3 17 8 24l-3 15 15-4c6 3 13 5 21 5 23 0 40-17 40-39C91 25 73 8 50 8zm14 56c-9 8-22 9-32 3-2-1-4-1-6 1l-2 1 1-4c1-2 0-4-1-6-3-5-5-10-5-16 0-16 13-27 31-27 17 0 30 11 30 27 0 8-3 15-10 21z"/><path d="M38 34h8l6 12 6-12h8v32h-8V48l-5 10h-3l-5-10v18h-8V34z"/></svg></a>
          </div>
          <button type="button" class="lb-action" id="lbCopy">Копировать ссылку</button>
        </div>
        <div class="lb-draft-panel" id="lbDraftPanel" hidden aria-labelledby="lbDraftTitle">
          <h3 id="lbDraftTitle">Заявка для мессенджера</h3>
          <p>Скопируйте выбранный торт и ссылку, затем откройте нужный чат.</p>
          <label for="lbDraftMessage">Текст заявки</label>
          <textarea id="lbDraftMessage" rows="4" readonly></textarea>
          <div class="lb-draft-actions">
            <button type="button" id="lbDraftCopy">Скопировать текст</button>
            <a id="lbDraftOpen" href="https://t.me/milovi_cake" target="_blank" rel="noopener noreferrer">Открыть Telegram</a>
          </div>
          <p id="lbDraftStatus" role="status" aria-live="polite"></p>
        </div>
        <p class="lb-disclaimer">Это референс, детали обсуждаются индивидуально</p>
      </div>
    </div>
    <div class="lb-thumbs" id="lbThumbs"></div>
  </div>`; 
}
function openLightbox(index){
  if ($('#lbRoot')) {
    closeLightbox._skipObserverRestore = true; // don't rebuild observer, we'll disconnect it immediately
    closeLightbox();
  }
  state.lbReturnFocus = document.activeElement;
  // Pause grid videos
  if(state.observer) state.observer.disconnect();
  $$('#galleryGrid video').forEach(v => v.pause());

  index = Math.max(0, Math.min(Number(index) || 0, state.visible.length - 1));
  state.lbIndex=index; 
  document.body.insertAdjacentHTML('beforeend',lightboxTemplate()); 
  /* r31: bug #40 — iOS-safe scroll lock */ _gLockY=window.scrollY||0; document.body.style.position='fixed'; document.body.style.top=(-_gLockY)+'px'; document.body.style.left='0'; document.body.style.right='0'; document.body.style.overflow='hidden'; 
  const wrapper=$('#lbWrapper'), thumbs=$('#lbThumbs');
  
  state.visible.forEach((item,i)=>{ 
    const slide=document.createElement('div'); 
    slide.className='swiper-slide'; 
    const wrap=document.createElement('div'); 
    wrap.className='lb-media-wrap'; 
    if(item.type==='video'){ 
      const v=document.createElement('video'); 
      v.className='lb-media'; 
      if(i === index) v.src=item.videoSrc;
      else v.dataset.pendingSrc = item.videoSrc;
      v.poster=item.src; 
      v.muted=true; 
      v.loop=true; 
      v.playsInline=true; 
      v.preload=i === index ? 'auto' : 'metadata'; 
      v.setAttribute('playsinline', '');
      wrap.appendChild(v); 
      const hint=document.createElement('div'); 
      hint.className='lb-video-hint'; 
      hint.textContent='Видео'; 
      wrap.appendChild(hint);
    } else { 
      const img=document.createElement('img'); 
      img.className='lb-media lb-media-photo'; 
      img.loading=Math.abs(i-index)<=1?'eager':'lazy';
      img.src=item.src; 
      img.alt=item.title; 
      img.decoding='async';
      img.fetchPriority = i === index ? 'high' : 'auto';
      img.dataset.fullSrc = item.fullSrc || item.src;
      img.dataset.resolved = (item.fullSrc && item.fullSrc !== item.src) ? 'preview' : 'full';
      if (img.dataset.resolved === 'preview') img.classList.add('is-preview');
      img.onerror = () => {
        if (!img.parentElement?.querySelector('source') && img.getAttribute('src') !== item.src) img.src = item.src;
        wrap.classList.remove('is-loading');
      };
      wrap.appendChild(wrapInPictureWithAvif(img)); 
    } 
    slide.appendChild(wrap); 
    wrapper.appendChild(slide); 
    const th=document.createElement('button'); 
    th.className='lb-thumb'; 
    th.type='button'; 
    th.setAttribute('aria-label',item.title); 
    th.innerHTML=`<img src="${item.src}" alt="" loading="lazy" decoding="async">${item.type==='video'?'<span class="thumb-play"><svg viewBox="0 0 12 12"><path d="M3.5 2v8l6.5-4z"/></svg></span>':''}`; 
    th.addEventListener('click',e=>{e.stopPropagation(); showLightboxSlide(i);});
    thumbs.appendChild(th); 
  });
  
  $('#lbRoot').addEventListener('click',e=>{ if(e.target.id==='lbRoot') closeLightbox(); }); 
  $('.lb-backdrop')?.addEventListener('click',e=>{e.stopPropagation(); closeLightbox();}); 
  $('#lbClose').addEventListener('click',e=>{e.stopPropagation(); closeLightbox();}); 
  $('#lbPrev').addEventListener('click',e=>{e.stopPropagation(); showLightboxSlide(state.lbIndex-1);});
  $('#lbNext').addEventListener('click',e=>{e.stopPropagation(); showLightboxSlide(state.lbIndex+1);});
  $('#lbShare')?.addEventListener('click', e=>{ e.stopPropagation(); shareCurrentWork(); }); 
  $('#lbCopy')?.addEventListener('click', e=>{ e.stopPropagation(); copyCurrentLink(); }); 
  // FIX r25/r26: copy wish text without delaying popup navigation; delayed window.open on mobile
  // can be treated as a popup and blocked. Telegram opens the personal @milovi_cake chat, never the old channel preview.
  $$('#lbRoot [data-copy-msg]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    showWishHandoff(a);
  }));
  $('#lbDraftCopy')?.addEventListener('click', () => {
    copyWishText($('#lbDraftMessage')?.value || '', $('#lbDraftCopy'));
  });
  
  // Keep the lightbox usable when either Swiper asset is unavailable.
  let touchStart;
  $('#lbSwiper').addEventListener('touchstart', e=>{
    if (!state.swiper && e.touches.length === 1) touchStart = [e.touches[0].clientX, e.touches[0].clientY];
  }, {passive:true});
  $('#lbSwiper').addEventListener('touchend', e=>{
    if (!state.swiper && touchStart && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX-touchStart[0];
      const dy = e.changedTouches[0].clientY-touchStart[1];
      if (Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)) showLightboxSlide(state.lbIndex+(dx<0?1:-1));
    }
    touchStart = null;
  }, {passive:true});
  showLightboxSlide(index,true);
  initSwiperWhenReady();
  window.addEventListener('keydown',onLightboxKey);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('resize', onLightboxResize, { passive: true });
  
  // Focus trap
  $('#lbClose').focus();
}

function syncGalleryFragment() {
  const hash=galleryHashId();
  const index=state.visible.findIndex(item=>item.id===hash);
  const modal=$('#lbRoot');
  if(index>=0) {
    if(!modal) openLightbox(index);
    else if(state.lbIndex!==index) showLightboxSlide(index);
  } else if(modal) {
    closeLightbox(false);
  }
}
function onPopState() { syncGalleryFragment(); }

function showLightboxSlide(index, immediate=false){
  index=Math.max(0,Math.min(index,state.visible.length-1));
  if(state.swiper){ state.swiper.slideTo(index); return; }
  $$('#lbWrapper .swiper-slide').forEach((slide,i)=>slide.classList.toggle('swiper-slide-active',i===index));
  updateLightbox(index,immediate);
}

function initSwiperWhenReady(){
  const controller = new AbortController();
  state._swiperAbort = controller;
  const css = document.querySelector('link[href*="swiper-bundle.min.css"]');
  const script = document.querySelector('script[data-gallery-swiper]');
  const init=()=>{
    if(controller.signal.aborted || state.swiper || !window.Swiper || !css?.sheet || css.media === 'print') return;
    const index=state.lbIndex;
    const mobile=window.innerWidth<768; 
    const tablet=window.innerWidth<1024;
    state.swiper=new Swiper('#lbSwiper',{
      effect:'coverflow',
      grabCursor:true,
      centeredSlides:true,
      slidesPerView:'auto',
      slideToClickedSlide:true,
      initialSlide:index,
      speed:560,
      spaceBetween: mobile ? -34 : (tablet ? -76 : -132),
      keyboard:false,
      watchSlidesProgress:true,
      updateOnWindowResize:true,
      resistanceRatio:.78,
      threshold:4,
      longSwipesRatio:.18,
      roundLengths:true,
      coverflowEffect:{
        rotate: mobile ? 16 : 26,
        stretch: mobile ? -10 : -36,
        depth: mobile ? 135 : 240,
        modifier: mobile ? 1.05 : 1.12,
        scale: mobile ? .86 : .82,
        slideShadows:false
      },
      on:{
        slideChange(){updateLightbox(this.activeIndex);},
        afterInit(){
          centerThumb(index, 'auto');
          requestAnimationFrame(() => this.update());
        },
        resize(){
          centerThumb(this.activeIndex, 'auto');
        }
      }
    });
  };
  const options = {once:true, signal:controller.signal};
  script?.addEventListener('load',init,options);
  css?.addEventListener('load',init,options);
  requestAnimationFrame(init);
}
function updateLightbox(index, immediate=false){ 
  state.lbIndex=index; 
  const item=state.visible[index]; 
  if(!item)return; 
  $('#lbTitle').textContent=item.title; 
  $('#lbDesc').textContent=item.desc; 
  $('#lbCounter').textContent=`${String(index+1).padStart(2,'0')} / ${String(state.visible.length).padStart(2,'0')}`; 
  $('#lbPrev').style.display=index>0?'flex':'none'; 
  $('#lbNext').style.display=index<state.visible.length-1?'flex':'none'; 
  $$('#lbThumbs .lb-thumb').forEach((t,i)=>t.classList.toggle('active',i===index)); 
  centerThumb(index, immediate ? 'auto' : 'smooth');

  const bg=$('#lbBackdropBg'); 
  const setBg=()=>{
    if(!bg) return;
    bg.style.backgroundImage=`url("${item.src}")`; 
    bg.classList.remove('is-switching');
  }; 
  if(immediate)setBg(); 
  else{
    bg.classList.add('is-switching'); 
    clearTimeout(state.bgTimer); 
    state.bgTimer=setTimeout(setBg,90);
  } 

  warmupLightboxMedia(index);

  const url = `${location.origin}${location.pathname}#${encodeURIComponent(item.id)}`; 
  const wishText = buildWishText(item, url);
  $('#lbWantWa')?.setAttribute('href', buildContactUrl('wa', item, url)); 
  $('#lbWantTg')?.setAttribute('href', buildContactUrl('tg', item, url)); 
  $('#lbWantMax')?.setAttribute('href', buildContactUrl('max', item, url)); 
  $$('#lbRoot [data-copy-msg]').forEach(a=>{ a.dataset.msg = wishText; });
  const oldDraft=$('#lbDraftPanel');
  if (oldDraft) oldDraft.hidden=true; // never export a previous slide's work
  
  if (galleryHashId() !== item.id) {
    history.replaceState(null,'',`#${item.id}`); 
  }
}

function currentWork() { return state.visible[state.lbIndex]; }
function currentWorkUrl(item = currentWork()) { return item ? `${location.origin}${location.pathname}#${encodeURIComponent(item.id)}` : location.href; }
function buildWishText(item, url = currentWorkUrl(item)) {
  return `Здравствуйте! Хочу торт по примеру: ${item?.title || 'работа из галереи'} (${url}). Мои пожелания: `;
}
function buildContactUrl(channel, item, url = currentWorkUrl(item)) {
  const text = buildWishText(item, url);
  if (channel === 'wa') return `https://wa.me/${CONTACT_PHONE}?text=${encodeURIComponent(text)}`;
  // FIX r27: @milovi_cake is the personal Telegram username for orders.
  // We still copy the wish text to clipboard because Telegram does not reliably
  // prefill message text for ordinary user chats opened via t.me/username.
  if (channel === 'tg') return `https://t.me/${TELEGRAM_USERNAME}`;
  // MAX still relies on clipboard copy because not all clients support prefilled text.
  if (channel === 'max') return `https://max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs`;
  return url;
}
// FIX r24: Accept btn param — the element clicked — to animate the correct button.
// Previously always animated #lbWantTg even when MAX was clicked.
function showWishHandoff(link) {
  const panel=$('#lbDraftPanel'), field=$('#lbDraftMessage');
  const copy=$('#lbDraftCopy'), open=$('#lbDraftOpen');
  if (!panel || !field || !copy || !open) return;
  const channel=link.id === 'lbWantMax' ? 'MAX' : 'Telegram';
  field.value=link.dataset.msg || '';
  $('#lbDraftTitle').textContent='Заявка для ' + channel;
  open.href=link.href;
  open.textContent='Открыть ' + channel;
  $('#lbDraftStatus').textContent='';
  panel.hidden=false;
  panel.scrollIntoView({block:'nearest'});
  copy.focus({preventScroll:true});
}
// Never report clipboard success unless the browser actually completed writing.
// A denied/absent API retains a visible selectable draft instead of losing a wish.
async function copyWishText(text, btn) {
  const target=btn || $('#lbWantTg');
  const status=$('#lbDraftStatus'), field=$('#lbDraftMessage');
  if (!text) return false;
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      throw new Error('clipboard unavailable');
    }
    await navigator.clipboard.writeText(text);
    if (!target || !target.isConnected) return false;
    target.classList.add('copy-success');
    setTimeout(() => {if (target.isConnected) target.classList.remove('copy-success');},1500);
    if (status) status.textContent='Текст скопирован. Теперь можно открыть чат.';
    return true;
  } catch(e) {
    if (status) status.textContent='Копирование недоступно. Выделите текст и скопируйте вручную перед переходом.';
    if (field && field.isConnected) {field.focus();field.select();}
    return false;
  }
}
async function shareCurrentWork() {
  const item = currentWork(); if (!item) return;
  const url = currentWorkUrl(item);
  const text = `${item.title} — ${item.desc}. Milovi Cake, торты на заказ в Санкт-Петербурге.`;
  
  if (navigator.share) {
    try { await navigator.share({ title: item.title, text, url }); } catch (e) {}
  } else {
    // Show a simple custom share menu or just copy
    copyCurrentLink();
  }
}
async function copyCurrentLink() {
  const item = currentWork(); const url = currentWorkUrl(item);
  try { 
    await navigator.clipboard.writeText(url); 
    const b=$('#lbCopy'); 
    if(b){ 
      const t=b.textContent; 
      b.textContent='Ссылка скопирована'; 
      setTimeout(()=>b.textContent=t,1400); 
    } 
  }
  catch(e) { prompt('Скопируйте ссылку на работу:', url); }
}

function centerThumb(index, behavior = 'smooth') {
  const strip = $('#lbThumbs');
  const thumb = strip?.children?.[index];
  if (!strip || !thumb) return;
  const left = Math.max(0, thumb.offsetLeft - ((strip.clientWidth - thumb.offsetWidth) / 2));
  if (typeof strip.scrollTo === 'function') strip.scrollTo({ left, behavior });
  else strip.scrollLeft = left;
}
function ensurePhotoUpgrade(photo, priority = 'auto') {
  if (!photo || photo.dataset.resolved === 'full') return;
  const fullSrc = photo.dataset.fullSrc;
  if (!fullSrc || photo.dataset.loadingFull === fullSrc) return;
  const wrap = photo.closest('.lb-media-wrap');
  wrap?.classList.add('is-loading');
  photo.dataset.loadingFull = fullSrc;
  const loader = new Image();
  loader.decoding = 'async';
  loader.fetchPriority = priority;
  loader.onload = () => {
    if (!document.body.contains(photo)) return;
    /* r60: keep AVIF <source> in sync with the new fullSrc, otherwise
       AVIF-capable browsers would keep rendering the preview-quality
       picture even after <img> was upgraded to the HD webp. */
    swapAvifSourceFor(photo, fullSrc);
    photo.src = fullSrc;
    photo.dataset.resolved = 'full';
    photo.classList.remove('is-preview');
    delete photo.dataset.loadingFull;
    wrap?.classList.remove('is-loading');
    requestAnimationFrame(() => state.swiper?.update());
  };
  loader.onerror = () => {
    delete photo.dataset.loadingFull;
    wrap?.classList.remove('is-loading');
  };
  loader.src = fullSrc;
}
function ensureVideoReady(video, shouldPlay = false) {
  if (!video) return;
  if (!video.src && video.dataset.pendingSrc) {
    video.src = video.dataset.pendingSrc;
    delete video.dataset.pendingSrc;
    video.load();
  }
  video.preload = shouldPlay ? 'auto' : 'metadata';
  video.controls = shouldPlay;
  if (shouldPlay) video.play().catch(()=>{});
  else video.pause();
}
function ensureSlideMedia(index, priority = 'auto') {
  const slide = $$('#lbWrapper .swiper-slide')[index];
  if (!slide) return;
  const photo = $('.lb-media-photo', slide);
  if (photo) {
    // A slide created offscreen may remain lazy in WebKit after navigation.
    // Promote only the active image; distant slides retain lazy loading.
    if (index === state.lbIndex) {
      photo.loading = 'eager';
      photo.fetchPriority = 'high';
    }
    ensurePhotoUpgrade(photo, priority);
  }
  const video = $('video.lb-media', slide);
  if (video) ensureVideoReady(video, index === state.lbIndex);
}
function warmupLightboxMedia(index) {
  clearTimeout(state.mediaWarmupTimer);
  ensureSlideMedia(index, 'high');
  ensureSlideMedia(index - 1, 'auto');
  ensureSlideMedia(index + 1, 'auto');
  // Warm up the next ring in idle time to keep swipe smooth without flooding the network.
  state.mediaWarmupTimer = setTimeout(() => {
    ensureSlideMedia(index - 2, 'low');
    ensureSlideMedia(index + 2, 'low');
  }, 180);
  $$('#lbWrapper .swiper-slide').forEach((slide, i) => {
    const v = $('video.lb-media', slide);
    if (v && i !== index) {
      v.controls = false;
      v.pause();
    }
  });
}
function onLightboxResize() {
  state.swiper?.update();
  centerThumb(state.lbIndex, 'auto');
}

function onLightboxKey(e){ 
  if(e.key==='Escape') { e.preventDefault(); closeLightbox(); return; }
  // Native video controls and editable fields own arrow keys for seeking,
  // caret movement and text selection. Do not navigate the gallery instead.
  if (e.target && (e.target.isContentEditable ||
    /^(VIDEO|INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
  if(e.key==='ArrowLeft') { e.preventDefault(); showLightboxSlide(state.lbIndex-1); }
  if(e.key==='ArrowRight') { e.preventDefault(); showLightboxSlide(state.lbIndex+1); }
  if(e.key==='Tab') {
    const focusables = $$('button, a', $('#lbRoot'));
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
}
function closeLightbox(updateState = true){ 
  state._swiperAbort?.abort();
  state._swiperAbort = null;
  window.removeEventListener('keydown',onLightboxKey); 
  window.removeEventListener('popstate', onPopState);
  window.removeEventListener('resize', onLightboxResize);
  clearTimeout(state.bgTimer);
  clearTimeout(state.mediaWarmupTimer);
  /* r34: #26 — pause+clear without .load() to avoid Safari error events */
  $$('#lbWrapper video').forEach(v=>{v.pause(); v.removeAttribute('src'); v.textContent=''; }); 
  if(state.swiper){state.swiper.destroy(true,true); state.swiper=null;} 
  $('#lbRoot')?.remove(); 
  /* r31: bug #40 — iOS-safe scroll unlock */ document.body.style.position=''; document.body.style.top=''; document.body.style.left=''; document.body.style.right=''; document.body.style.overflow=''; window.scrollTo(0,_gLockY||0); 
  if (updateState) history.replaceState(null,'',location.pathname+location.search); 
  if (!closeLightbox._skipObserverRestore) {
    setupVideoObserver(); // Re-enable grid videos
    if (state.lbReturnFocus?.isConnected) state.lbReturnFocus.focus({preventScroll:true});
  }
  state.lbReturnFocus = null;
  closeLightbox._skipObserverRestore = false;
}
function boot(){
  // Consent can open or close after gallery hydration. Preserve autoplay once
  // the overlay is gone, but never decode videos behind the modal.
  let consentOpen = document.body.classList.contains('mc-consent-open');
  const consentGateObserver = new MutationObserver(() => {
    const open = document.body.classList.contains('mc-consent-open');
    if (open === consentOpen) return;
    consentOpen = open;
    if (open) {
      state.observer?.disconnect();
      document.querySelectorAll('#galleryGrid video').forEach(v => v.pause());
    } else if (!$('#lbRoot') && !motionPreference.matches) {
      setupVideoObserver();
    }
  });
  consentGateObserver.observe(document.body, {attributes:true,attributeFilter:['class']});
  const onMotionChange = () => {
    if (motionPreference.matches) {
      state.observer?.disconnect();
      $$('#galleryGrid video').forEach(v => v.pause());
    } else setupVideoObserver();
  };
  if (motionPreference.addEventListener) motionPreference.addEventListener('change', onMotionChange);
  else motionPreference.addListener(onMotionChange);
  const seal = $('#gxSeal');
  if(seal) seal.innerHTML=luxeSeal(); 
  state.items=buildInterleavedItems(); 
  renderFilters(); 
  renderGrid();
  // Same-document navigation to /gallery/#id must open the corresponding work
  // and malformed/unknown fragments must leave the grid usable.
  window.addEventListener('hashchange', syncGalleryFragment);
  $('#resetFilter')?.addEventListener('click',()=>{state.filter='all'; renderFilters(); renderGrid();}); 

  const hash=galleryHashId();
  if(hash){ 
    const idx=state.visible.findIndex(item=>item.id===hash); 
    if(idx>=0) setTimeout(()=>openLightbox(idx),350); 
  } 
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
