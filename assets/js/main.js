/* Miqyos — sayt skriptlari: til, menyu, tablar, katalog, kalkulyator va Telegram bot havolalari. */
(() => {
  'use strict';

  const CONFIG = Object.assign({ botUsername: 'miqyosbot', defaultLang: 'uz' }, window.OVOZA_CONFIG || {});
  const I18N = window.OVOZA_I18N;
  const DATA = window.OVOZA_DATA;
  const LANG_KEY = 'ovoza-lang';
  // ru/ dagi sahifalar tayyor ruscha keladi (scripts/ru-sahifalar.mjs): tili o'zgarmaydi
  const FIXED_LANG = document.documentElement.dataset.fixedLang;

  let lang = 'uz';
  const filter = { cat: 'all', platform: 'all', deal: 'all', q: '' };

  /* ---------- Yordamchilar ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function t(key, ...args) {
    const value = I18N.ui[lang][key] ?? I18N.ui.uz[key];
    if (typeof value === 'function') return value(...args);
    return value ?? key;
  }

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const group3 = (n, sep) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const money = (n) => `${group3(n, ' ')} ${t('currency')}`;
  const parseNum = (s) => {
    const digits = String(s).replace(/\D/g, '').slice(0, 9);
    return digits ? parseInt(digits, 10) : 0;
  };
  const norm = (s) => String(s).toLowerCase().replace(/[‘’'ʻʼ`´]/g, '').replace(/ё/g, 'е').trim();

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* xotira yopiq bo'lsa, tanlov eslab qolinmaydi */ }
  }

  /* ---------- Telegram bot havolalari ---------- */
  const botLink = (role) => `https://t.me/${CONFIG.botUsername}?start=${role}-${lang}`;

  function updateBotLinks() {
    $$('[data-bot-start]').forEach((a) => {
      a.href = botLink(a.dataset.botStart);
    });
  }

  /* ---------- Til ---------- */
  function collectI18n() {
    $$('[data-i18n]').forEach((el) => { el._uz = el.innerHTML; });
    $$('[data-i18n-ph]').forEach((el) => { el._uzPh = el.getAttribute('placeholder') || ''; });
    $$('[data-i18n-aria]').forEach((el) => { el._uzAria = el.getAttribute('aria-label') || ''; });
  }

  // Muddatli matn: <span data-until="YYYY-MM-DD"> shu kun 00:00 dan (Toshkent) olib tashlanadi
  function dropExpired() {
    $$('[data-until]').forEach((el) => {
      if (Date.now() >= Date.parse(`${el.dataset.until}T00:00:00+05:00`)) el.remove();
    });
  }

  function translateStatic() {
    const ru = lang === 'ru' ? I18N.ru : null;
    $$('[data-i18n]').forEach((el) => {
      const v = ru && ru[el.dataset.i18n];
      el.innerHTML = v != null ? v : el._uz;
    });
    $$('[data-i18n-ph]').forEach((el) => {
      const v = ru && ru[el.dataset.i18nPh];
      el.setAttribute('placeholder', v != null ? v : el._uzPh);
    });
    $$('[data-i18n-aria]').forEach((el) => {
      const v = ru && ru[el.dataset.i18nAria];
      el.setAttribute('aria-label', v != null ? v : el._uzAria);
    });
  }

  function setLang(next) {
    lang = next === 'ru' ? 'ru' : 'uz';
    document.documentElement.lang = lang;
    translateStatic();
    dropExpired();
    fitMarks();
    $$('[data-lang]').forEach((b) => {
      const on = b.dataset.lang === lang;
      if (b.tagName !== 'A') b.setAttribute('aria-pressed', String(on));
      else if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    updateBurger();
    renderChips();
    renderCampaigns();
    updateCalc();
    updateBotLinks();
    storageSet(LANG_KEY, lang);
    // "Real keyslar" bo'limi (cases.js) ham tilni almashtirsin
    document.dispatchEvent(new CustomEvent('miqyos:lang', { detail: lang }));
  }

  // Tugma havola bo'lsa, boshqa tildagi sahifaga o'tadi (tanlov eslab qolinadi).
  // Shu sahifaning o'z tili bosilsa, joyida almashtiriladi.
  function onLangClick(e) {
    const b = e.currentTarget;
    const next = b.dataset.lang;
    if (b.tagName === 'A' && next !== (FIXED_LANG || 'uz')) {
      storageSet(LANG_KEY, next);
      return;
    }
    e.preventDefault();
    setLang(next);
  }

  /* ---------- Menyu ---------- */
  function updateBurger() {
    const burger = $('.burger');
    const open = burger.getAttribute('aria-expanded') === 'true';
    burger.setAttribute('aria-label', t(open ? 'menuClose' : 'menuOpen'));
    $('use', burger).setAttribute('href', open ? '#i-close' : '#i-menu');
  }

  function setMenu(open) {
    $('.site-header').classList.toggle('is-open', open);
    $('.burger').setAttribute('aria-expanded', String(open));
    updateBurger();
  }

  function initNav() {
    const header = $('.site-header');
    const burger = $('.burger');

    burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
    $('#nav').addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('click', (e) => { if (!header.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && header.classList.contains('is-open')) {
        setMenu(false);
        burger.focus();
      }
    });

    const wide = window.matchMedia('(min-width: 961px)');
    const onWide = (e) => { if (e.matches) setMenu(false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide);

    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Ko'rinib turgan bo'limni menyuda belgilash
    if ('IntersectionObserver' in window) {
      const links = $$('#nav a[href^="#"]:not(.nav-cta)');
      const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
      // Menyuda yo'q bo'limlar ham kuzatiladi: ularga o'tilganda eski belgi olib tashlanadi
      const targets = [...new Set([
        ...$$('main section[id]'),
        ...[...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean)
      ])].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      const active = new Set();
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) active.add(entry.target);
          else active.delete(entry.target);
        });
        // Ichma-ich bo'limlarda (masalan, Xizmatlar ichidagi Tarif) eng ichkarisi olinadi
        const current = targets.filter((el) => active.has(el)).pop();
        const link = current && byId.get(current.id);
        links.forEach((a) => a.removeAttribute('aria-current'));
        if (link) link.setAttribute('aria-current', 'true');
      }, { rootMargin: '-45% 0px -50% 0px' });
      targets.forEach((el) => io.observe(el));
    }
  }

  /* ---------- Tablar ---------- */
  function selectTab(group, tab, onChange) {
    $$('[role="tab"]', group).forEach((btn) => {
      const on = btn === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(btn.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    if (onChange) onChange(tab);
  }

  function initTabs(group, onChange) {
    if (!group) return;
    const tabs = $$('[role="tab"]', group);
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => selectTab(group, tab, onChange));
      tab.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = tabs[(i + step + tabs.length) % tabs.length];
        next.focus();
        selectTab(group, next, onChange);
      });
    });
  }

  /* ---------- Reklama vazifalari katalogi ---------- */
  function catName(id, l = lang) {
    const cat = DATA.categories.find((c) => c.id === id);
    return cat ? cat[l] : id;
  }

  // Vazifa turi: 'barter' (mahsulot/xizmat evaziga) yoki 'money' (pul to'lanadi)
  function dealOf(c) {
    return c.deal === 'money' ? 'money' : 'barter';
  }

  function matches(c, ignoreCat) {
    if (!ignoreCat && filter.cat !== 'all' && c.cat !== filter.cat) return false;
    if (filter.platform !== 'all' && !c.platforms.includes(filter.platform)) return false;
    if (filter.deal !== 'all' && dealOf(c) !== filter.deal) return false;
    const q = norm(filter.q);
    if (q) {
      const hay = norm([
        c.title.uz, c.title.ru, c.seller.uz, c.seller.ru, c.city.uz, c.city.ru,
        catName(c.cat, 'uz'), catName(c.cat, 'ru'), c.platforms.join(' '),
        dealOf(c) === 'money' ? 'pul pullik деньги платная' : 'barter бартер',
        c.ugc ? 'ugc video видео' : ''
      ].join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderChips() {
    if (!$('#cat-chips')) return;
    const cats = [{ id: 'all' }, ...DATA.categories];
    $('#cat-chips').innerHTML = cats.map((c) => {
      const label = c.id === 'all' ? t('allCats') : c[lang];
      return `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="false">${esc(label)}<span class="chip-n"></span></button>`;
    }).join('');
    updateChips();
  }

  function updateChips() {
    $$('#cat-chips .chip').forEach((chip) => {
      const id = chip.dataset.cat;
      const n = DATA.campaigns.filter((c) => (id === 'all' || c.cat === id) && matches(c, true)).length;
      chip.setAttribute('aria-pressed', String(filter.cat === id));
      $('.chip-n', chip).textContent = n;
    });
  }

  function metaRow(label, value) {
    return `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
  }

  function cardHTML(c) {
    const deal = dealOf(c);
    return `<article class="camp camp-${deal}">
      <div class="camp-top"><span class="camp-tags"><span class="deal-badge deal-badge-${deal}">${esc(t(deal === 'money' ? 'dealMoney' : 'dealBarter'))}</span>${c.ugc ? `<span class="deal-badge deal-badge-ugc">${esc(t('ugcTag'))}</span>` : ''}<span class="tag">${esc(catName(c.cat))}</span></span><span class="slots">${esc(t('slotsLeft', c.slots - c.taken))}</span></div>
      <h3 class="camp-title">${esc(c.title[lang])}</h3>
      <p class="camp-seller"><svg class="i" aria-hidden="true"><use href="#i-pin"></use></svg><span>${esc(c.seller[lang])} · ${esc(c.city[lang])}</span></p>
      <div class="camp-value"><span>${esc(t(deal === 'money' ? 'valueMoney' : 'value'))}</span><strong>${money(c.value)}</strong></div>
      <dl class="camp-meta">${metaRow(t('format'), c.format[lang])}${metaRow(t('requirement'), c.ugc ? t('noFollowers') : t('followers', c.minFollowers))}${metaRow(t('deadline'), t('days', c.days))}${c.ugc ? metaRow(t('usage'), t('months', c.usageMonths)) : ''}</dl>
      <ul class="camp-platforms" aria-label="${esc(t('platforms'))}">${c.platforms.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <a class="btn btn-soft btn-block" href="${botLink('blogger')}" data-bot-start="blogger" target="_blank" rel="noopener">${esc(t('applyInBot'))}<svg class="i" aria-hidden="true"><use href="#i-arrow"></use></svg></a>
    </article>`;
  }

  // Sahifa uzayib ketmasligi uchun avval bir nechta vazifa ko'rinadi (telefonda 3 ta, kompyuterda 6 ta),
  // qolgani "Yana ko'rsatish" tugmasi bilan ochiladi.
  let showAll = false;
  // bloger.html da filtrlar yo'q: data-limit nechta karta ko'rinishini aytadi.
  const pageSize = () => Number($('#cat-grid').dataset.limit) || (window.matchMedia('(max-width: 620px)').matches ? 3 : 6);

  function renderCampaigns() {
    if (!$('#cat-grid')) return;
    const list = DATA.campaigns.filter((c) => matches(c, false));
    const shown = showAll ? list : list.slice(0, pageSize());
    const rest = list.length - shown.length;
    $('#cat-grid').innerHTML = shown.map(cardHTML).join('');
    if (!$('#cat-count')) return;
    $('#cat-count').textContent = t('found', list.length);
    $('#cat-empty').hidden = list.length > 0;
    $('#cat-more-wrap').hidden = rest <= 0;
    $('#cat-more').textContent = t('showMore', rest);
  }

  function initCatalog() {
    if (!$('#cat-chips')) return;
    $('#cat-more').addEventListener('click', () => {
      showAll = true;
      renderCampaigns();
    });
    $('#cat-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      filter.cat = chip.dataset.cat;
      updateChips();
      renderCampaigns();
    });
    $('#cat-search').addEventListener('input', (e) => {
      filter.q = e.target.value;
      updateChips();
      renderCampaigns();
    });
    $('#cat-platform').addEventListener('change', (e) => {
      filter.platform = e.target.value;
      updateChips();
      renderCampaigns();
    });
    const dealSel = $('#cat-deal');
    if (dealSel) {
      dealSel.addEventListener('change', (e) => {
        filter.deal = e.target.value;
        updateChips();
        renderCampaigns();
      });
    }
    $('#cat-reset').addEventListener('click', () => {
      filter.cat = 'all';
      filter.platform = 'all';
      filter.deal = 'all';
      filter.q = '';
      $('#cat-search').value = '';
      $('#cat-platform').value = 'all';
      if (dealSel) dealSel.value = 'all';
      updateChips();
      renderCampaigns();
    });
  }

  /* ---------- Kalkulyator ---------- */
  function updateCalc() {
    if (!$('#calc')) return;
    const cost = parseNum($('#calc-cost').value);
    const ad = parseNum($('#calc-ad').value);
    const n = Math.max(1, parseInt($('#calc-count').value, 10) || 1);
    const barter = cost * n;
    const paid = ad * n;
    const max = Math.max(barter, paid);
    const saving = paid - barter;

    $('#calc-count-out').textContent = n;
    $('#res-paid').textContent = money(paid);
    $('#res-barter').textContent = money(barter);
    $('#bar-paid').style.width = max ? `${(paid / max) * 100}%` : '0%';
    $('#bar-barter').style.width = max ? `${(barter / max) * 100}%` : '0%';
    $('#res-saving').textContent = money(Math.max(0, saving));

    let note = t('noSaving');
    if (!max) note = t('calcEmpty');
    else if (saving > 0) note = t('saveNote', Math.round((saving / paid) * 100));
    $('#res-note').textContent = note;
  }

  function initCalc() {
    if (!$('#calc')) return;
    ['#calc-cost', '#calc-ad'].forEach((sel) => {
      const input = $(sel);
      input.addEventListener('input', updateCalc);
      input.addEventListener('blur', () => { input.value = group3(parseNum(input.value), ' '); });
    });
    $('#calc-count').addEventListener('input', updateCalc);
    $('#calc').addEventListener('submit', (e) => e.preventDefault());
  }

  /* ---------- Bosh sarlavhadagi asosiy ibora ---------- */
  // <mark> ichidagi ibora sarlavha eniga to'liq cho'ziladi: shrift o'lchami o'lchab topiladi.
  function fitMarks() {
    $$('.hero h1 mark').forEach((m) => {
      const box = m.parentElement.clientWidth;
      if (!box) return;
      // "Harakatni kamaytirish" yoqilganda * ga qisqa transition beriladi: o'chirilmasa, eski o'lcham o'lchanadi
      m.style.transition = 'none';
      m.style.fontSize = '100px';
      const w = m.getBoundingClientRect().width;
      if (!w) { m.style.fontSize = ''; return; }
      m.style.fontSize = `${Math.min(240, Math.floor((100 * box / w) * 10) / 10)}px`;
    });
  }

  function initFit() {
    if (!$('.hero h1 mark')) return;
    if (document.fonts) {
      if (document.fonts.ready) document.fonts.ready.then(fitMarks);
      // Til almashganda kirill harflari shrifti keyinroq yuklanadi: yuklanib bo'lgach qayta o'lchanadi
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', fitMarks);
    }
    let raf = 0;
    window.addEventListener('resize', () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(fitMarks);
    });
  }

  /* ---------- Bo'limlar ko'ringanda yengil ko'tariladi ---------- */
  // Faqat hali ekranga chiqmagan bloklar yashiriladi; skript ishlamasa, hammasi ko'rinib turadi.
  function initReveal() {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    const stagger = '.steps li, .flow li, .why li, .deal-type, .service';
    $$(`.section-head, .not-shop, .ugc-band, .benefit-panel, .offer, .calc-result, .faq-list, .signup-card, .swap, .rq, .case-cta, .hero-stage > *, ${stagger}`).forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (!rect.height || rect.top < window.innerHeight) return;
      if (el.matches(stagger)) {
        const i = Array.prototype.indexOf.call(el.parentElement.children, el);
        el.style.transitionDelay = `${Math.min(i, 5) * 70}ms`;
      }
      el.classList.add('rv');
      io.observe(el);
    });
  }

  /* ---------- Telefondagi pastki tugmalar ---------- */
  // Bosh blokdagi tugmalar ekrandan chiqib ketganda paydo bo'ladi,
  // ro'yxatdan o'tish bo'limi ko'ringanda yashirinadi (u yerda o'z tugmalari bor).
  function initMobileCta() {
    const bar = $('#m-cta');
    const heroCtas = $('.hero-ctas');
    const signup = $('#royxat');
    if (!bar || !heroCtas || !signup || !('IntersectionObserver' in window)) return;
    const visible = new Map([[heroCtas, true], [signup, false]]);
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => visible.set(entry.target, entry.isIntersecting));
      bar.classList.toggle('is-visible', !visible.get(heroCtas) && !visible.get(signup));
    });
    io.observe(heroCtas);
    io.observe(signup);
  }

  /* ---------- Ishga tushirish ---------- */
  function init() {
    if (!I18N || !DATA) return;
    collectI18n();
    initNav();
    initTabs($('#how-tabs'));
    initCatalog();
    initCalc();
    initMobileCta();
    initFit();
    $$('[data-lang]').forEach((b) => b.addEventListener('click', onLangClick));
    $('#year').textContent = String(new Date().getFullYear());
    setLang(FIXED_LANG || storageGet(LANG_KEY) || CONFIG.defaultLang);
    initReveal();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
