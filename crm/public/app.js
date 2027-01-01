// Miqyos CRM interfeysi. Hamma matn textContent orqali (innerHTML yo'q): lid ma'lumoti ishonchsiz
// (bot foydalanuvchisi yozgan nom, agent internetdan olgan matn). Havola faqat http(s) bo'lsa bosiladi.
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const drawer = $('#drawer');
  const scrim = $('#scrim');
  const state = { me: null, users: [], stages: [], sources: {}, outcomes: [], lostCodes: {}, templates: [], sectors: [], areas: [], daysOff: [], base: { q: '', page: 0 }, sel: new Map(), queue: { source: null, area: '' }, who: null, period: 'today', pipeFilter: null, mobileStage: null, openId: null, expanded: new Set(), moreFilters: false, setTab: null };

  /* ---------- DOM yordamchilari ---------- */
  // Ishlov tugamaguncha tugma yoki forma qayta bosilmaydi (ikki marta saqlanib qolmasin)
  function once(el, fn) {
    let busy = false;
    return (e) => {
      if (busy) return e.preventDefault();
      const r = fn(e);
      if (!(r instanceof Promise)) return;
      const btns = el.tagName === 'FORM' ? [...el.querySelectorAll('[type="submit"]')] : [el];
      const free = btns.filter((b) => !b.disabled);
      busy = true;
      for (const b of free) b.setAttribute('aria-busy', 'true');
      r.finally(() => {
        busy = false;
        for (const b of free) b.removeAttribute('aria-busy');
      });
    };
  }
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'onclick' || k === 'onsubmit') el.addEventListener(k.slice(2), once(el, v));
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const ICONS = {
    check: 'M5 12.5l4.5 4.5L19 7.5',
    bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 21h4',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    x: 'M6 6l12 12M18 6L6 18',
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5'
  };
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', ICONS[name]);
    svg.append(p);
    return svg;
  }
  const wide = () => matchMedia('(min-width: 1001px)').matches;
  const mouse = () => matchMedia('(pointer: fine)').matches;
  // Agent yozgan nom oxiridagi "(@akkaunt)" faqat ko'rsatishda olinadi. Tahrirlash formasida nom to'liq turadi
  const shortName = (n) => String(n || '').replace(/\s*\(@[\w.]+\)\s*$/, '') || String(n || '');
  const safeUrl = (u) => {
    try {
      const x = new URL(String(u));
      return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
    } catch {
      return null;
    }
  };
  const extLink = (href, text) => {
    const u = safeUrl(href);
    return u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, text) : text;
  };

  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = err ? 'toast err' : 'toast';
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 3200);
  }

  /* ---------- API ---------- */
  async function api(method, path, body) {
    const res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin'
    }).catch(() => null);
    if (!res) throw new Error('Internet bilan aloqa yo‘q. Qayta urinib ko‘ring.');
    if (res.status === 401) {
      state.me = null;
      renderLogin();
      throw new Error('login');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi');
    return data;
  }
  const run = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e.message !== 'login') toast(e.message, true);
      return null;
    }
  };

  /* ---------- Sanalar (Toshkent) ---------- */
  const TZ = 5 * 3600;
  const pad = (n) => String(n).padStart(2, '0');
  const parts = (ts) => {
    const d = new Date((Number(ts) + TZ) * 1000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
  };
  const nowSec = () => Math.floor(Date.now() / 1000);
  const dayIndex = (ts) => Math.floor((Number(ts) + TZ) / 86400);
  function fmtDate(ts) {
    const p = parts(ts);
    return `${pad(p.d)}.${pad(p.m)}.${p.y}`;
  }
  const DAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
  const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const todayText = () => { const p = parts(nowSec()); return `${p.d}-${MONTHS[p.m - 1]}, ${DAYS[(dayIndex(nowSec()) + 4) % 7]}`; };
  function fmtWhen(ts) {
    const p = parts(ts);
    const diff = dayIndex(ts) - dayIndex(nowSec());
    const time = `${pad(p.hh)}:${pad(p.mm)}`;
    if (diff === 0) return `bugun ${time}`;
    if (diff === -1) return `kecha ${time}`;
    if (diff === 1) return `ertaga ${time}`;
    return `${pad(p.d)}.${pad(p.m)} ${time}`;
  }
  function ago(ts) {
    const s = nowSec() - Number(ts);
    if (s < 90) return 'hozir';
    if (s < 3600) return `${Math.round(s / 60)} daqiqa oldin`;
    if (s < 86400) return `${Math.round(s / 3600)} soat oldin`;
    return `${Math.round(s / 86400)} kun oldin`;
  }

  const fmtNum = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  const fmtSum = (n) => `${fmtNum(n)}\u00a0so‘m`;
  const fmtDay = (ymd) => String(ymd).split('-').reverse().join('.');

  const stageLabel = (id) => state.stages.find((s) => s.id === id)?.label || id;
  const isManual = (id) => Boolean(state.stages.find((s) => s.id === id)?.manual);
  // Tugmada bir qatorga sig'adigan nom; tarix va xabarlarda to'liq nomi turadi
  const SHORT_OUTCOME = { callback: 'Keyinroq', wrong_number: 'Raqam xato' };
  const outcomeLabel = (id) => state.outcomes.find((o) => o.id === id)?.label || '';
  const userName = (id) => state.users.find((u) => u.tg_id === Number(id))?.name || '';

  // "ending" bosqichiga muddati o'tib ketganlar ham kiradi: ularga "tugayapti" deyilmaydi
  function stageTag(stage, bot) {
    const cls = { paid: 'green', ending: 'red', lost: 'red', registered: 'blue', active: 'blue' }[stage] || '';
    return h('span', { class: `tag ${cls}` }, stage === 'ending' && bot && bot.days_left <= 0 ? (bot.plan === 'paid' ? 'Ta’rif tugagan' : 'Sinov tugagan') : stageLabel(stage));
  }
  function botLine(b) {
    if (!b) return null;
    if (b.plan === 'paid') return b.days_left > 0 ? `Ta’rif: ${b.days_left} kun qoldi` : 'Ta’rif tugagan';
    if (b.plan === 'trial') return b.days_left > 0 ? `Sinov: ${b.days_left} kun, ${b.ads} vazifa` : `Sinov tugagan, ${b.ads} vazifa`;
    if (b.moderation === 'pending') return 'Moderatsiyada';
    return 'Botda';
  }

  /* ---------- Marshrut ---------- */
  const VIEWS = { bugun: renderToday, qongiroq: renderQueue, voronka: renderPipeline, baza: renderBase, hisobot: renderReport, sozlamalar: renderSettings };
  const NAMES = { bugun: 'Bugun', qongiroq: 'Qo‘ng‘iroqlar', voronka: 'Voronka', baza: 'Baza', hisobot: 'Hisobot', sozlamalar: 'Sozlamalar' };
  // Kirish va parol o'rnatish oynasida yuqori panel butunlay yashirin
  function shell(on) {
    document.body.classList.toggle('anon', !on);
    for (const id of ['tabs', 'addLead', 'meLink', 'searchBtn']) $(`#${id}`).hidden = !on;
    if (!on) { view.classList.remove('wide'); if ($('#search').open) $('#search').close(); }
  }
  const logo = () => h('p', { class: 'brand' }, 'Miqyos ', h('span', null, 'CRM'));
  let routeSeq = 0;
  function route() {
    if (!state.me) return;
    if (!state.me.has_password) return renderSetPassword();
    const name = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'bugun';
    const fn = VIEWS[name] || renderToday;
    for (const a of document.querySelectorAll('#tabs a')) {
      if (a.dataset.view === name) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    view.classList.toggle('wide', name === 'voronka');
    $('#pageName').textContent = NAMES[VIEWS[name] ? name : 'bugun'];
    // Kechikib kelgan eski javob yangi sahifa ustiga chizilmasin
    const my = ++routeSeq;
    poll();
    return fn(() => my === routeSeq && Boolean(state.me));
  }
  const refresh = () => route();

  /* ---------- Kirish ---------- */
  function renderLogin() {
    stopReminders();
    facets = null;
    state.sel.clear();
    state.queue = { source: null, area: '' };
    state.setTab = null;
    shell(false);
    hideDrawer();

    // 1. Login va parol (asosiy)
    const loginIn = h('input', { name: 'login', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
    const passIn = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const eye = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Parolni ko‘rsatish', 'aria-pressed': 'false', onclick: () => { const on = passIn.type === 'password'; passIn.type = on ? 'text' : 'password'; eye.setAttribute('aria-pressed', String(on)); } }, icon('eye'));
    const passNote = h('p', { class: 'warnbox', hidden: true });
    const passForm = h(
      'form',
      {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          const btn = passForm.querySelector('[type="submit"]');
          btn.disabled = true;
          passNote.hidden = true;
          const res = await fetch('/auth/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: loginIn.value, password: passIn.value }), credentials: 'same-origin' }).catch(() => null);
          btn.disabled = false;
          if (res && res.ok) return boot();
          const data = res ? await res.json().catch(() => ({})) : {};
          passNote.textContent = res ? data.error || 'Login yoki parol noto‘g‘ri' : 'Internet yoki server bilan aloqa yo‘q. Birozdan keyin qayta urinib ko‘ring.';
          passNote.hidden = false;
          passIn.value = '';
          passIn.focus();
        }
      },
      h('label', null, 'Login', loginIn),
      h('label', null, 'Parol', h('span', { class: 'pass' }, passIn, eye)),
      passNote,
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Kirish')
    );

    // 2. Telegram orqali (birinchi marta yoki parol unutilganda)
    const input = h('input', { class: 'field', name: 'who', placeholder: 'Telegram ID yoki @username', autocomplete: 'off', required: true });
    const note = h('p', { hidden: true });
    const form = h(
      'form',
      {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          const btn = form.querySelector('button');
          btn.disabled = true;
          const res = await fetch('/auth/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who: input.value }) }).catch(() => null);
          note.hidden = false;
          if (!res || !res.ok) {
            note.textContent = 'Internet yoki server bilan aloqa yo‘q. Birozdan keyin qayta urinib ko‘ring.';
            btn.disabled = false;
            return;
          }
          note.textContent = 'Agar siz CRM foydalanuvchisi bo‘lsangiz, @miqyosbot sizga kirish tugmasini yubordi. Telegram’ni oching.';
          setTimeout(() => (btn.disabled = false), 60000);
        }
      },
      h('label', null, 'Telegram', input),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Kirish havolasini olish'),
      note
    );
    view.replaceChildren(
      h('div', { class: 'login-wrap' },
        h('section', { class: 'login' },
          logo(),
          h('h1', null, 'Kirish'),
          passForm,
          h('details', { class: 'fold' },
            h('summary', null, 'Birinchi marta kiryapsizmi yoki parolni unutdingizmi?'),
            h('div', { class: 'fold-body' }, h('p', null, '@miqyosbot sizga bir martalik kirish tugmasini yuboradi. Kirgach, login va parolingizni o‘rnatasiz. Botda /start bosilgan bo‘lishi kerak.'),
            form))))
    );
    loginIn.focus();
  }

  // Login va parol formasi: o'ziniki (targetId yo'q) yoki admin boshqa foydalanuvchiga beradi
  function credentialsForm({ targetId = null, login = '', submitText = 'Saqlash', onDone }) {
    const loginIn = h('input', { name: 'login', value: login || '', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, minlength: '3', maxlength: '32', placeholder: 'masalan: sarvar' });
    const p1 = h('input', { name: 'password', type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
    const p2 = h('input', { name: 'password2', type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
    const form = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      if (p1.value !== p2.value) { toast('Parollar bir xil emas', true); p2.focus(); return; }
      const path = targetId ? `/users/${targetId}/password` : '/password';
      const r = await run(() => api('POST', path, { login: loginIn.value, password: p1.value }));
      if (r) onDone(r);
    } },
    h('label', null, 'Login', loginIn, h('span', { class: 'hint' }, 'Lotin harflari, raqamlar, nuqta, _ yoki -. 3–32 belgi.')),
    h('div', { class: 'two' },
      h('label', null, 'Parol (kamida 8 belgi)', p1),
      h('label', null, 'Parolni takrorlang', p2)),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, submitText)));
    return form;
  }

  // Telegram orqali kirgan, lekin paroli yo'q foydalanuvchi: avval login va parol o'rnatadi
  function renderSetPassword() {
    shell(false);
    const form = credentialsForm({ submitText: 'Saqlash va davom etish', onDone: (r) => {
      state.me.login = r.login;
      state.me.has_password = true;
      toast('Saqlandi. Endi login va parol bilan kirasiz.');
      boot();
    } });
    view.replaceChildren(
      h('div', { class: 'login-wrap' },
        h('section', { class: 'login' },
          logo(),
          h('h1', null, 'Login va parol o‘rnating'),
          h('p', null, 'Keyingi safar shu login va parol bilan kirasiz, Telegram kerak bo‘lmaydi.'),
          form))
    );
    form.login.focus();
  }

  /* ---------- Umumiy qismlar ---------- */
  // Sozlamalardagi oddiy qator: nom, tafsilot, o'ngda yozuv
  function rowItem({ name, meta = [], side = null, extra = null, onClick }) {
    return h('li', null, h('button', { class: 'row r-plain', type: 'button', onclick: onClick }, h('span', { class: 'name' }, name), h('span', { class: 'meta' }, meta.filter(Boolean).join(' · ')), h('span', { class: 'side' }, side), extra));
  }
  // Ro'yxat qatori: kompyuterda ustunlar, telefonda ikki satr va o'ngda qo'ng'iroq tugmasi. cells: [klass, matn yoki element]
  const firstPhone = (phones) => String(phones || '').split(',')[0].trim();
  function dataRow(cls, cells, { phones, name, onClick }) {
    const tel = firstPhone(phones).replace(/\D/g, '');
    return h('li', null,
      h('button', { class: `row ${cls}`, type: 'button', onclick: onClick }, cells.map(([c, v]) => h('span', { class: c, title: typeof v === 'string' ? v : null }, v))),
      tel.length >= 9 ? h('a', { class: 'row-call', href: `tel:+${tel}`, 'aria-label': `Qo‘ng‘iroq qilish: ${name}` }, icon('phone')) : null);
  }
  const pageHead = (title, sub, ...tools) => {
    const t = tools.flat().filter(Boolean);
    return h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, title), sub ? h('span', { class: 'sub' }, sub) : null, t.length ? h('div', { class: 'tools' }, t) : null);
  };
  // list: qatorlar. count: haqiqiy jami son (ro'yxat qisqartirilgan bo'lsa, ostida aytiladi). limit: avval shunchasi ko'rinadi
  function section(title, count, list, { warn = false, late = false, limit = Infinity, empty = 'Hech narsa yo‘q' } = {}) {
    const cut = !state.expanded.has(title) && list.length > limit + 1 ? limit : list.length;
    const ul = list.length ? h('ul', { class: `rows${late ? ' late-list' : ''}` }, list.slice(0, cut)) : h('p', { class: 'empty' }, empty);
    const rest = count > list.length && list.length ? h('p', { class: 'empty under' }, `Yana ${count - list.length} ta bor. Yuqoridagilarni bajarsangiz, ular chiqadi.`) : null;
    if (rest) rest.hidden = cut < list.length;
    const more = cut < list.length ? h('button', { class: 'btn-link', type: 'button', onclick: () => { state.expanded.add(title); ul.append(...list.slice(cut)); more.remove(); if (rest) rest.hidden = false; list[cut].querySelector('button').focus(); } }, `Yana ${list.length - cut} tasini ko‘rsatish`) : null;
    return h('section', { class: 'sec' },
      h('div', { class: `sec-head${warn ? ' warn' : ''}` }, h('h2', null, title), count != null ? h('span', { class: 'count' }, String(count)) : null),
      ul, more, rest);
  }
  const fold = (title, sub, open, ...kids) => h('details', { class: 'fold', open: open || null }, h('summary', null, title, sub ? h('span', { class: 'muted' }, sub) : null), h('div', { class: 'fold-body' }, kids));
  const sec = (title, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('h2', null, title)), ...kids);
  // Bir nechtadan bittasini tanlash. onPick(qiymat) bosilganda chaqiriladi
  function choice(cls, itemCls, options, value, onPick) {
    const box = h('div', { class: cls }, options.map(([v, label]) =>
      h('button', { class: itemCls, type: 'button', dataset: { v: String(v) }, 'aria-pressed': String(v === value), onclick: () => { box.set(v); return onPick?.(v); } }, label)));
    box.set = (v) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
    return box;
  }
  const lateDays = (ts) => Math.max(0, dayIndex(nowSec()) - dayIndex(ts));
  const dueTag = (ts) => (lateDays(ts) ? h('span', { class: 'due late' }, `${lateDays(ts)} kun kechikdi`) : h('span', { class: 'due' }, fmtWhen(ts)));
  const isAdmin = () => state.me?.role === 'admin';
  // Xodim faqat o'z ishini ko'radi: kimniki ekani va filtrlar faqat adminga kerak
  const manyUsers = () => isAdmin() && state.users.filter((u) => u.active).length > 1;

  function copyNow(text) {
    const t = h('textarea', { class: 'offscreen' });
    t.value = text;
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
  async function copyText(text, msg = 'Nusxa olindi') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (!copyNow(text)) return toast('Nusxa olib bo‘lmadi, matnni qo‘lda belgilang', true);
    }
    toast(msg);
  }

  // Yozilayotgan matn yo'qolmasin: kartochka yangilansa yoki yopilsa ham qoralama xotirada turadi
  const drafts = new Map();
  function keepDraft(form, key) {
    const fields = [...form.elements].filter((f) => f.name && f.type !== 'checkbox');
    let restored = false;
    for (const f of fields) {
      const base = f.value;
      const k = `${key}:${f.name}`;
      if (drafts.has(k)) { f.value = drafts.get(k); restored = true; }
      const save = () => (f.value === base ? drafts.delete(k) : drafts.set(k, f.value));
      f.addEventListener('input', save);
      f.addEventListener('change', save);
    }
    return { restored, clear: () => fields.forEach((f) => drafts.delete(`${key}:${f.name}`)) };
  }
  window.addEventListener('beforeunload', (e) => { if (drafts.size) e.preventDefault(); });

  // Soha va viloyat: tayyor guruh nomlari taklif qilinadi, boshqacha yozish ham mumkin
  const groupLists = () => [['sectorList', state.sectors], ['areaList', state.areas]].map(([id, list]) => h('datalist', { id }, list.map((x) => h('option', { value: x.label }))));
  const groupLabel = (list, id) => list.find((x) => x.id === id)?.label || null;

  // Kun va soat tanlagich. value() -> unix
  function whenPicker(days = 1, ts = null) {
    const today = dayIndex(nowSec());
    let day = ts ? dayIndex(ts) : today;
    const off = (d) => (d + 4) % 7 === 0 || state.daysOff.some((x) => !x.work && x.date === new Date(d * 86400000).toISOString().slice(0, 10));
    const dateIn = h('input', { type: 'date', class: 'field', 'aria-label': 'Sana' });
    const hhmm = (p) => `${pad(p.hh)}:${pad(p.mm)}`;
    const time = h('input', { type: 'time', class: 'field', 'aria-label': 'Soat', value: ts ? hhmm(parts(ts)) : '10:00' });
    let last = time.value;
    const setTime = (v) => { time.value = v; last = v; };
    // "Bir soatdan keyin tering": hozirdan sanaladi. Ish vaqti (16:00) tugasa, yakshanba yoki bayram bo'lsa, keyingi ish kuni 10:00
    const moved = h('p', { class: 'hint', role: 'status', hidden: true });
    const soon = choice('quick', 'chip', [[30, '30 daqiqa'], [60, '1 soat'], [120, '2 soat']], null, (min) => {
      const ts = Math.ceil((nowSec() + min * 60) / 300) * 300;
      const p = parts(ts);
      const at = p.hh * 60 + p.mm;
      let late = at > 16 * 60;
      day = dayIndex(ts) + (late ? 1 : 0);
      while (off(day)) { day += 1; late = true; }
      if (at < 9 * 60) late = true;
      setTime(late ? '10:00' : hhmm(p));
      show();
      soon.set(min);
      if (late) tell('Bu vaqt ish vaqtidan tashqarida, eng yaqin ish vaqti qo‘yildi.');
    });
    const tell = (text) => { moved.hidden = false; moved.textContent = text; };
    const clearSoon = () => { soon.set(null); moved.hidden = true; };
    // Bo'sh qoldirilsa, oldingi soat qaytadi
    time.addEventListener('change', () => { clearSoon(); if (time.value) last = time.value; else time.value = last; });
    const seg = choice('seg', null, [[0, 'Bugun'], [1, 'Ertaga'], [3, '3 kun'], [7, 'Hafta']], null, (v) => { if (v) return plan(v); day = today; show(); });
    // Taklif va "Ertaga / 3 kun / Hafta" dam olish kuniga tushsa, keyingi ish kuniga o'tadi. "Bugun" va sanani odam o'zi tanlasa, tegilmaydi
    function plan(d) {
      day = today + d;
      while (off(day)) day += 1;
      show();
      seg.set(d);
      if (day !== today + d) tell('Dam olish kuniga to‘g‘ri keldi, keyingi ish kuni qo‘yildi.');
    }
    function show() {
      clearSoon();
      dateIn.value = new Date(day * 86400000).toISOString().slice(0, 10);
      seg.set(day - today);
      // Bugun uchun o'tib ketgan soat taklif qilinmasin
      const p = parts(nowSec());
      if (day === today && time.value <= hhmm(p)) setTime(p.hh >= 23 ? '23:59' : `${pad(p.hh + 1)}:00`);
    }
    dateIn.addEventListener('change', () => { if (dateIn.value) { day = Date.parse(`${dateIn.value}T00:00:00Z`) / 86400000; show(); if (off(day)) tell('Bu dam olish kuni.'); } });
    if (ts) { dateIn.value = new Date(day * 86400000).toISOString().slice(0, 10); seg.set(day - today); } else plan(days);
    const el = h('div', { class: 'when-pick' }, soon, seg, dateIn, time, moved);
    return { el, value: () => { const [hh, mm] = (time.value || last).split(':').map(Number); return day * 86400 - TZ + hh * 3600 + mm * 60; }, setTs: (x) => { day = dayIndex(x); setTime(hhmm(parts(x))); show(); }, setDays: (d) => { if (!ts) setTime('10:00'); plan(d); } };
  }
  function assigneeSelect(selected) {
    return h('select', { class: 'field', name: 'assignee', 'aria-label': 'Kim bajaradi' }, state.users.filter((u) => u.active).map((u) =>
      h('option', { value: String(u.tg_id), selected: u.tg_id === Number(selected) ? true : null }, u.tg_id === state.me.tg_id ? `${u.name} (men)` : u.name)));
  }

  // Tayyor matnlar: {biznes} va {xodim} o'rniga nomlar qo'yiladi
  const fillText = (body, lead) => body.replaceAll('{biznes}', shortName(lead.name)).replaceAll('{xodim}', state.me.name);
  function textsBox(lead, channel, title, open = false) {
    const list = state.templates.filter((t) => t.channel === channel);
    if (!list.length) return null;
    return fold(title, null, open, h('div', null, list.map((t, i) => {
      const text = fillText(t.body, lead);
      return h('details', { class: 'text-item', open: (open && !i) || null }, h('summary', null, t.title), h('p', { class: 'script' }, text),
        channel === 'message' ? h('button', { class: 'btn', type: 'button', onclick: () => copyText(text, 'Nusxa olindi. Endi suhbatga qo‘ying.') }, icon('copy'), 'Nusxa olish') : null);
    })));
  }

  // Birinchi telefon — asosiy ko'k tugma, yonida nusxa. Qolgan aloqalar oddiy tugma
  // text berilsa ("Yozish" navbati), Instagram va Telegram tugmasi matndan nusxa olib, keyin ochadi
  function contactButtons(keys, text = null) {
    const out = [];
    let main = true;
    for (const k of [...keys.filter((x) => x.kind === 'phone'), ...keys.filter((x) => x.kind !== 'phone')]) {
      if (k.kind === 'phone') {
        out.push(h('span', { class: 'phone' },
          h('a', { class: main ? 'btn btn-primary btn-call' : 'btn', href: `tel:+${k.value}`, 'aria-label': `Qo‘ng‘iroq qilish: ${k.label}` }, icon('phone'), k.label),
          h('button', { class: 'icon-btn', type: 'button', title: 'Raqamdan nusxa olish', 'aria-label': `${k.label} raqamidan nusxa olish`, onclick: () => copyText(`+${k.value}`, 'Raqam nusxalandi') }, icon('copy'))));
        main = false;
      }
      const ext = (href, label) => {
        const a = h('a', { class: text && main ? 'btn btn-primary' : 'btn', href, target: '_blank', rel: 'noopener noreferrer', title: `@${k.value}` }, text ? [icon('copy'), `Nusxa va ${label}`] : label);
        if (!text) return a;
        main = false;
        // Kutmasdan: yangi oyna ochilgach, nusxa olishga ruxsat bo'lmaydi
        a.addEventListener('click', () => (copyNow(text) ? toast('Nusxa olindi. Endi suhbatga qo‘ying.') : copyText(text)));
        return a;
      };
      if (k.kind === 'ig') out.push(ext(`https://instagram.com/${encodeURIComponent(k.value)}`, 'Instagram'));
      if (k.kind === 'tg') out.push(ext(`https://t.me/${encodeURIComponent(k.value)}`, 'Telegram'));
      if (k.kind === 'email') out.push(h('a', { class: 'btn', href: `mailto:${k.value}` }, k.value));
    }
    return out;
  }

  const ASK_HINT = 'So‘rov adminga boradi, u tasdiqlasa yopiladi. Tasdiqlamasa, sizga qayta vazifa qo‘yiladi.';
  // Yangi keyingi qadam shularning o'rnini bosadi: kelajakdagisi ham "bajarildi" bo'lib belgilanadi, mijozda ikkita vazifa qolmaydi
  const WRITE_STEP = 'Instagram yoki Telegramga yozish';
  const FOLLOW_UP = new Set(['Qayta qo‘ng‘iroq', 'Javobini so‘rash', 'Qo‘ng‘iroq qilish', 'Yangi biznes: qo‘ng‘iroq qilish', 'To‘g‘ri raqamni topish', 'Telegramda raqamiga yozish', WRITE_STEP]);
  // "Nima bo'ldi?": aloqa natijasi va keyingi qadam bitta saqlashda
  // write: "Yozish" navbati. "Xabar yozdim" birinchi va tanlangan turadi, telefonga oid natijalar yo'q
  function outcomePanel(lead, tasks, onSaved, write = false) {
    const outcomes = write ? [...state.outcomes].sort((a, b) => Boolean(b.message) - Boolean(a.message)).filter((o) => !['no_answer', 'wrong_number'].includes(o.id)) : state.outcomes;
    let quiet = false;
    let auto = null;
    const open = tasks.filter((t) => !t.done_at);
    let cur = null;
    let code = null;
    const note = h('textarea', { name: 'note', maxlength: '4000', placeholder: 'Nima gaplashildi va xulosa', 'aria-label': 'Izoh' });
    const title = h('input', { name: 'title', class: 'field', maxlength: '300', 'aria-label': 'Keyingi qadam' });
    const when = whenPicker(1);
    const hint = h('p', { class: 'empty', hidden: true });
    const reasons = choice('quick', 'chip', Object.entries(state.lostCodes), null, (v) => { code = v; });
    const closing = open.map((t) => {
      const c = { t, touched: false, box: h('input', { type: 'checkbox', checked: dayIndex(t.due_at) <= dayIndex(nowSec()) ? true : null, onchange: () => { c.touched = true; } }) };
      return c;
    });
    const canWrite = Boolean(lead.instagram || lead.telegram || lead.bot?.username);
    const nextBox = h('fieldset', null, h('legend', null, 'Keyingi qadam'), hint, title, when.el, h('p', { class: 'hint' }, 'CRM 20 daqiqa oldin eslatadi, izohingiz ham eslatmada chiqadi.'));
    const lostBox = h('fieldset', null, h('legend', null, 'Sababi'), reasons, isAdmin() ? null : h('p', { class: 'hint' }, ASK_HINT));
    const closeBox = closing.length ? h('fieldset', null, h('legend', null, 'Shu vazifalar bajarildi'), closing.map(({ t, box }) => h('label', { class: 'check' }, box, h('span', null, t.title, ' ', dueTag(t.due_at))))) : null;
    const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash');
    const details = h('div', { class: 'outcome-more', hidden: true }, note, lostBox, nextBox, closeBox,
      h('div', { class: 'actions save' }, saveBtn, h('span', { class: 'save-hint' }, h('kbd', null, 'Ctrl'), ' + ', h('kbd', null, 'Enter'))));
    const buttons = choice('outcomes', 'outcome-btn', outcomes.map((o, i) => [o.id, [SHORT_OUTCOME[o.id] || o.label, h('kbd', { 'aria-hidden': 'true' }, String(i + 1))]]), null, (id) => {
      cur = state.outcomes.find((o) => o.id === id);
      note.placeholder = cur.message ? 'Izoh (ixtiyoriy)' : 'Nima gaplashildi va xulosa';
      details.hidden = false;
      lostBox.hidden = !cur.lost;
      nextBox.hidden = Boolean(cur.lost);
      if (closeBox) closeBox.hidden = Boolean(cur.lost); // rad etsa, hamma vazifa o'zi yopiladi
      // Telefonda klaviatura keyingi qadamni to'sib qo'ymasin
      saveBtn.textContent = `Saqlash: ${SHORT_OUTCOME[id] || cur.label}`;
      if (quiet) quiet = false;
      else if (mouse()) note.focus();
      else requestAnimationFrame(() => details.scrollIntoView({ block: 'nearest' }));
      if (!cur.next) return;
      for (const c of closing) if (!c.touched) c.box.checked = dayIndex(c.t.due_at) <= dayIndex(nowSec()) || FOLLOW_UP.has(c.t.title) || c.t.title === cur.next.title;
      // Ko'p marta ko'tarmagan mijoz yopilmaydi: sana serverdan keladi (src/work.js restDue)
      const rest = id === 'no_answer' && lead.rest;
      const tired = id === 'no_answer' && !rest && lead.attempts >= 2;
      const lostNumber = id === 'wrong_number' && !canWrite; // yozadigan joyi yo'q
      title.value = lostNumber ? 'To‘g‘ri raqamni topish' : tired ? (canWrite ? WRITE_STEP : 'Telegramda raqamiga yozish') : cur.next.title;
      hint.hidden = false;
      hint.textContent = lostNumber ? 'Instagram va Telegrami yozilmagan. Raqam topilsa, kartaga qo‘shing. Topilmasa, “Rad etdi” → “Mijoz emas yoki xato yozuv” bilan yoping.' : rest ? `Bu ${lead.attempts + 1}-marta ko‘tarmadi. Mijoz yopilmaydi: ${rest.days} kundan keyin qayta qo‘ng‘iroq qo‘yiladi. Hozircha xabar yozib qo‘yishingiz mumkin.` : tired ? `Bu ${lead.attempts + 1}-marta ko‘tarmadi. Endi yozib ko‘rish yaxshiroq.` : 'Vaqtini o‘zgartirmasangiz va u band bo‘lsa, CRM eng yaqin bo‘sh vaqtni qo‘yadi.';
      if (rest) when.setTs(rest.due);
      else when.setDays(tired ? 0 : cur.next.days);
      auto = when.value();
    });
    const form = h('form', { class: 'form outcome', onsubmit: async (e) => {
      e.preventDefault();
      if (!cur) return;
      if (cur.lost && !code) return toast('Sababini tanlang', true);
      const text = note.value.trim();
      if (cur.lost && code === 'other' && !text) { toast('Sababini izohga yozing', true); return note.focus(); }
      if (cur.talked && !cur.lost && !text) { toast('Nima gaplashganingizni yozing', true); return note.focus(); }
      const step = title.value.trim();
      const r = await run(() => api('POST', `/leads/${lead.id}/outcome`, {
        outcome: cur.id,
        note: cur.lost ? '' : text,
        lost_code: code, lost_note: cur.lost ? text : '',
        next: !cur.lost && step ? { title: step, due_at: when.value(), spread: !(cur.id === 'no_answer' && lead.rest) && when.value() === auto } : null,
        close_tasks: closing.filter((c) => c.box.checked).map((c) => c.t.id)
      }));
      if (!r) return;
      draft.clear();
      return onSaved(r.asked ? { ...cur, label: 'yopish so‘rovi adminga yuborildi' } : cur);
    } }, buttons, details);
    const draft = keepDraft(form, `out:${lead.id}`);
    drafts.delete(`out:${lead.id}:title`);
    // Tugallanmagan izoh ko'rinib tursin: natijani tanlash qoladi
    if (draft.restored && note.value) form.append(h('p', { class: 'empty' }, `Saqlanmagan izohingiz bor: “${note.value.slice(0, 80)}”. Davom etish uchun natijani tanlang.`));
    if (write) {
      quiet = true;
      buttons.firstChild.click();
    }
    return form;
  }

  // Kimning ishi: menejerda standart "Meniki", adminda "Hammasi"
  const whoOf = () => (!isAdmin() ? 'me' : manyUsers() ? state.who || (state.me.role === 'admin' ? 'all' : 'me') : 'all');
  function whoFilter() {
    if (!manyUsers()) return null;
    const others = state.me.role === 'admin' ? state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id).map((u) => [String(u.tg_id), u.name]) : [];
    return choice('seg who', null, [['me', 'Meniki'], ['all', 'Hammasi'], ...others], whoOf(), (v) => {
      state.who = v;
      try { localStorage.setItem('crm-who', v); } catch { /* xotira yopiq bo'lsa, shu sessiyada ishlaydi */ }
      return route();
    });
  }
  const isWho = (l) => {
    const w = whoOf();
    return w === 'all' || !l.owner_id || l.owner_id === (w === 'me' ? state.me.tg_id : Number(w));
  };

  function setBadge(n) {
    const b = $('#dueBadge');
    b.textContent = String(n);
    b.hidden = !n;
  }

  /* ---------- Bugun ---------- */
  const taskTime = (ts) => (lateDays(ts) || dayIndex(ts) !== dayIndex(nowSec()) ? dueTag(ts) : h('span', { class: 'due' }, fmtWhen(ts).split(' ')[1]));
  const taskRow = (t) =>
    dataRow('r-task', [
      ['m-end', taskTime(t.due_at)],
      ['name', t.title],
      ['c-lead', shortName(t.lead_name)],
      ['c c-phone m-hide', firstPhone(t.phones)],
      ['c c-note', t.note || ''],
      ...(manyUsers() ? [['c c-who m-hide', userName(t.assignee_id)]] : [])
    ], { phones: t.phones, name: shortName(t.lead_name), onClick: () => openLead(t.lead_id) });
  const leadInfo = (l) => botLine(l.bot) || (l.last_contact_at ? `Aloqa: ${ago(l.last_contact_at)}` : '');
  const leadRow = (l, { side = stageTag(l.stage, l.bot), info = leadInfo(l) } = {}) =>
    dataRow('r-lead', [
      ['name', shortName(l.name)],
      ['c', [l.category, l.region].filter(Boolean).join(' · ')],
      ['c c-phone m-hide', firstPhone(l.phones)],
      ['c c-info', info],
      ['end m-end', side]
    ], { phones: l.phones, name: shortName(l.name), onClick: () => openLead(l.id) });

  // Xodimning yopish so'rovi va adminning javobi
  function askBox(l, done) {
    const answer = async (body, msg) => {
      if (!(await run(() => api('POST', `/leads/${l.id}/ask`, { at: l.ask.at, ...body })))) return;
      toast(msg);
      return done();
    };
    return h('div', { class: 'ask-box' },
      h('p', null, h('b', null, l.ask.reason), h('span', { class: 'muted' }, ` ${userName(l.ask.by)}, ${fmtWhen(l.ask.at)}`)),
      isAdmin() ? h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => {
          const note = prompt('Xodimga nima deysiz? (yozmasangiz ham bo‘ladi)', '');
          return note === null ? null : answer({ ok: false, note }, 'Xodimga qaytarildi, unga vazifa qo‘yildi');
        } }, 'Xodimga qaytarish'),
        h('button', { class: 'btn btn-warn', type: 'button', onclick: () => answer({ ok: true }, 'Yopildi') }, 'Yopish')) : null);
  }

  async function renderToday(fresh) {
    const d = await run(() => api('GET', `/today?who=${whoOf()}`));
    if (!d || !fresh()) return;
    setBadge(d.due);
    const out = [pageHead('Bugun', todayText(), whoFilter())];
    if (d.sync.sheet_stale && isAdmin()) {
      out.push(h('div', { class: 'banner' }, d.sync.sheet_synced_at
        ? `Agentlar jadvali ${ago(d.sync.sheet_synced_at)} yangilangan. `
        : 'Agentlar jadvali hali ulanmagan. ', h('a', { href: '#/sozlamalar', onclick: () => { state.setTab = 'jadval'; } }, 'Sozlamalarda ko‘rish')));
    }
    const add = (title, g, row, opts) => { if (g.items.length || opts?.always) out.push(section(title, g.total, g.items.map((x) => row(x)), opts)); };
    if (d.asks?.items.length) out.push(section('Yopish so‘rovlari', d.asks.total, d.asks.items.map((l) => {
      const li = leadRow(l);
      li.classList.add('ask-row');
      li.append(askBox(l, refresh));
      return li;
    }), { warn: true, limit: 5 }));
    // Botdan yangi kelganlar: xodimga shu yerdan bir bosishda yuboriladi (faqat admin)
    const staff = isAdmin() ? state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id) : [];
    if (d.bot_new?.items.length) {
      const whoSel = h('select', { class: 'field', 'aria-label': 'Kimga yuboriladi' }, staff.length > 1 ? h('option', { value: '' }, 'Kimga?') : null, staff.map((u) => h('option', { value: String(u.tg_id) }, u.name)));
      const el = section('Botdan yangi kelganlar', d.bot_new.total, d.bot_new.items.map((l) => {
        const li = leadRow(l, { side: `${fmtWhen(l.registered_at)}` });
        if (staff.length) li.append(h('button', { class: 'btn btn-send', type: 'button', 'aria-label': `Xodimga yuborish: ${shortName(l.name)}`, onclick: async (e) => {
          if (!whoSel.value) { toast('Avval xodimni tanlang', true); return whoSel.focus(); }
          e.target.disabled = true;
          const r = await run(() => api('POST', '/assign', { ids: [l.id], owner_id: Number(whoSel.value), call: true }));
          if (!r?.ok) { e.target.disabled = false; if (r) toast('Bu mijoz boshqa xodimga berilgan', true); return; }
          toast(`Yuborildi: ${r.name}`);
          return refresh();
        } }, 'Yuborish'));
        return li;
      }), { limit: 5 });
      el.firstChild.append(h('span', { class: 'head-tool' }, staff.length ? [h('span', { class: 'muted' }, 'Kimga:'), whoSel] : h('span', { class: 'muted' }, 'Yuborish uchun Sozlamalarda xodim qo‘shing')));
      out.push(el);
    }
    add('Muddati o‘tgan', d.overdue, taskRow, { warn: true, late: true });
    if (isAdmin() && d.overdue.total) out.at(-1).firstChild.append(h('button', { class: 'btn head-tool', type: 'button', onclick: async () => {
      if (!confirm(`${d.overdue.total} ta vazifa bo‘sh ish vaqtlariga ko‘chadi: avval bugunga, sig‘magani keyingi ish kunlariga. Ko‘chirilsinmi?`)) return;
      const r = await run(() => api('POST', '/tasks/overdue', { who: String(whoOf()) }));
      if (!r) return;
      toast([r.today && `Bugunga ${r.today} ta`, r.later && `keyingi ish kunlariga ${r.later} ta`].filter(Boolean).join(', ') + ' ko‘chirildi');
      return refresh();
    } }, 'Bugunga ko‘chirish'));
    add('Bugungi vazifalar', d.today, taskRow, { always: true, empty: !isAdmin() ? 'Bugunga boshqa vazifa yo‘q' : d.overdue.total ? 'Bugunga boshqa vazifa yo‘q' : 'Bugunga vazifa yo‘q. “Qo‘ng‘iroqlar” bo‘limidan yangi bizneslarga qo‘ng‘iroq qilishingiz mumkin.' });
    add('Sinov va ta’rif muddati', d.ending, (l) => leadRow(l), { warn: true });
    add('Yangi, hali gaplashilmagan', d.fresh, (l) => leadRow(l, { info: botLine(l.bot) || state.sources[l.source] || l.source }), { limit: 5 });
    add('Keyingi qadamsiz', d.no_task, (l) => leadRow(l), { warn: true, limit: 5 });
    add('Keyingi 7 kun', d.upcoming, taskRow, { limit: 10 });
    if (!isAdmin() && !['overdue', 'today', 'ending', 'fresh', 'no_task', 'upcoming'].some((k) => d[k].total)) {
      out.splice(1, out.length, h('div', { class: 'blank' }, h('h2', null, 'Hozircha ish yo‘q'), h('p', null, 'Admin sizga mijoz yuborganda, ular shu yerda chiqadi va CRM xabar beradi.')));
    }
    view.replaceChildren(h('div', { class: manyUsers() ? 'with-who' : null }, out));
  }

  /* ---------- Qo'ng'iroqlar navbati: bittadan mijoz ---------- */
  // Kunlik reja: matnning o'zi yetarli, chiziq faqat ko'z uchun
  function planBar(done, plan) {
    const el = h('div', { class: `plan-bar${done >= plan ? ' full' : ''}`, 'aria-hidden': 'true' }, h('span'));
    el.firstChild.style.width = `${Math.min(100, Math.round((done / plan) * 100))}%`;
    return el;
  }
  const personText = (p) => h('span', { class: 'who' }, h('b', null, p.name), [p.role, p.phone_label].filter(Boolean).map((x) => `, ${x}`), p.decides ? h('span', { class: 'tag blue' }, 'qarorni u beradi') : null);

  async function renderQueue(fresh, skip = null) {
    const q = state.queue;
    if (!facets) facets = await run(() => api('GET', '/facets'));
    if (!facets || !fresh()) return;
    if (!q.source) {
      const s = await run(() => api('GET', '/queue'));
      if (!s || !fresh()) return;
      q.source = !isAdmin() ? (s.mine || !s.write ? 'mine' : 'write') : s.bot ? 'bot' : 'cold';
    }
    const d = await run(() => api('POST', '/queue/next', { source: q.source, area: q.area, skip }));
    if (!d || !fresh()) return;
    const s = d.stats;
    const go = () => route();
    const area = h('select', { class: 'field', 'aria-label': 'Viloyat', onchange: () => { q.area = area.value; go(); } },
      h('option', { value: '' }, 'Hamma viloyat'), facets.areas.filter((x) => x.v !== '-').map((x) => h('option', { value: x.v, selected: q.area === x.v ? true : null }, x.label)));
    const write = q.source === 'write';
    const tabs = isAdmin() ? [['bot', `Botdan kelganlar (${s.bot})`], ['cold', `Sovuq baza (${s.cold})`], ...(s.mine ? [['mine', `Meniki (${s.mine})`]] : []), ['write', `Yozish (${s.write})`]]
      : s.write || write ? [['mine', `Qo‘ng‘iroq (${s.mine})`], ['write', `Yozish (${s.write})`]] : null;
    const top = [
      write ? pageHead('Yozish', `Bugun: ${s.messages} ta xabar yozildi`) : pageHead('Qo‘ng‘iroqlar', `Bugun: ${s.plan ? `${s.calls} / ${s.plan}` : s.calls} qo‘ng‘iroq, ${s.talked} suhbat`, s.plan ? planBar(s.calls, s.plan) : null),
      h('div', { class: 'toolbar queue-tools' }, !tabs ? h('span', null, 'Hali gaplashilmagan: ', h('b', null, String(s.mine))) : choice('seg', null, tabs, q.source, (v) => { q.source = v; go(); }), area)
    ];
    if (!d.card) {
      view.replaceChildren(...top, h('div', { class: 'blank' },
        h('h2', null, 'Bu ro‘yxat tugadi'),
        h('p', null, q.area ? 'Boshqa viloyatni tanlab ko‘ring.' : write ? 'Telefoni yo‘q, yoziladigan mijoz qolmadi. Javoblarni so‘rash vazifalari “Bugun” bo‘limida chiqadi.' : q.source === 'mine' && s.write ? 'Endi “Yozish”ga o‘tishingiz mumkin.' : q.source === 'mine' ? 'Gaplashilmagan mijoz qolmadi. Admin yangisini yuborsa, CRM xabar beradi. Vazifalaringiz “Bugun” bo‘limida.' : q.source === 'bot' ? 'Endi sovuq bazaga o‘tishingiz mumkin.' : 'Qo‘ng‘iroq qilinmagan raqam qolmadi.')));
      return;
    }
    const l = d.card.lead;
    const facts = [['Manzil', l.address], ['Blogerlarga beradi', l.offer], ['Jadval izohi', l.sheet_note]].filter(([, v]) => v);
    const notes = d.card.activities.filter((a) => a.kind === 'note' || a.kind === 'call').slice(0, 3);
    const first = write && state.templates.find((t) => t.channel === 'message');
    const contacts = contactButtons(d.card.keys, first ? fillText(first.body, l) : null);
    const texts = (write ? [textsBox(l, 'message', 'Xabar matnlari', true)] : [textsBox(l, 'call', 'Nima deyman?', wide()), textsBox(l, 'message', 'Xabar matnlari')]).filter(Boolean);
    view.replaceChildren(...top, h('div', { class: 'call-layout' },
      h('article', { class: 'panel call-card' },
        h('div', { class: 'call-head' },
          h('div', null, h('h2', null, shortName(l.name)), h('p', { class: 'muted' }, [l.category, l.region, botLine(l.bot)].filter(Boolean).join(' · '))),
          h('button', { class: 'btn', type: 'button', onclick: () => openLead(l.id) }, 'Karta'),
          h('button', { class: 'btn', type: 'button', onclick: () => { window.scrollTo(0, 0); return renderQueue(fresh, l.id); } }, 'O‘tkazish')),
        contacts.length ? h('div', { class: 'contacts' }, contacts) : h('p', { class: 'empty' }, 'Telefon yoki akkaunt yo‘q. Kartada qo‘shishingiz mumkin.'),
        write ? h('p', { class: 'hint' }, `${first ? `Tugma “${first.title}” matnidan nusxa oladi va akkauntni ochadi. ` : ''}Akkaunt ochilmasa, “Rad etdi” va “Mijoz emas yoki xato yozuv”ni tanlang.`) : null,
        d.card.people?.length ? h('ul', { class: 'people' }, d.card.people.map((p) => h('li', null, personText(p)))) : null,
        facts.length || notes.length ? h('div', { class: 'facts' },
          facts.length ? h('dl', { class: 'kv' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : null,
          notes.length ? h('ul', { class: 'timeline' }, notes.map((a) => h('li', { dataset: { kind: a.kind } }, h('div', { class: 'when' }, fmtWhen(a.created_at)), h('div', { class: 'text' }, a.text)))) : null) : null,
        h('div', { class: 'ask' }, h('h3', null, 'Nima bo‘ldi?'),
          outcomePanel(l, d.card.tasks, (o) => { toast(`${o.label}. Keyingisi`); window.scrollTo(0, 0); return route(); }, write))),
      texts.length ? h('aside', { class: 'panel call-side', 'aria-label': 'Tayyor matnlar' }, texts) : null));
  }

  /* ---------- Voronka ---------- */
  const SILENT = 7 * 86400;
  const PIPE_FILTERS = [
    ['none', 'Qadamsiz', (l) => !l.next_task && !l.ask && !['paid', 'lost'].includes(l.stage)],
    ['late', 'Muddati o‘tgan', (l) => l.next_task && l.stage !== 'lost' && lateDays(l.next_task.due_at) > 0],
    ['today', 'Bugun', (l) => l.next_task && l.stage !== 'lost' && dayIndex(l.next_task.due_at) === dayIndex(nowSec())],
    ['silent', '7 kun aloqasiz', (l) => l.last_contact_at && nowSec() - l.last_contact_at > SILENT && !['paid', 'lost'].includes(l.stage)]
  ];
  const stepTag = (l) => (l.stage === 'lost' ? null : l.ask ? h('span', { class: 'no-step' }, 'yopish so‘ralgan') : l.next_task ? dueTag(l.next_task.due_at) : l.stage === 'paid' ? null : h('span', { class: 'no-step' }, 'qadam yo‘q'));

  async function renderPipeline(fresh) {
    const d = await run(() => api('GET', '/pipeline'));
    if (!d || !fresh()) return;
    const mine = d.leads.filter(isWho);
    const active = PIPE_FILTERS.find((f) => f[0] === state.pipeFilter);
    const leads = active ? mine.filter(active[2]) : mine;
    const by = Object.fromEntries(d.stages.map((s) => [s.id, []]));
    for (const l of leads) (by[l.stage] || (by[l.stage] = [])).push(l);
    const notes = {
      registered: 'Bot holatidan avtomatik',
      active: 'Sinovda, vazifa joylagan',
      ending: '3 kun ichida tugaydi yoki tugagan',
      paid: 'Pullik ta’rif amalda'
    };
    const card = (l) =>
      h('button', {
        class: 'card', type: 'button', draggable: isManual(l.stage) && !l.bot ? 'true' : null,
        onclick: () => openLead(l.id),
        ondragstart: (e) => e.dataTransfer.setData('text/plain', String(l.id))
      },
      h('span', { class: 'name' }, shortName(l.name)),
      l.bot ? h('span', { class: 'line' }, h('span', null, botLine(l.bot))) : l.phones ? h('span', { class: 'line' }, h('span', null, firstPhone(l.phones))) : null,
      l.amount ? h('span', { class: 'line' }, h('span', { class: 'sum' }, fmtSum(l.amount)), l.pay_date ? h('span', null, fmtDay(l.pay_date).slice(0, 5)) : null) : null,
      h('span', { class: 'line' }, stepTag(l) || h('span', null, l.stage === 'lost' ? l.last_contact_at ? ago(l.last_contact_at) : '' : ''), l.owner_id && manyUsers() ? h('span', null, userName(l.owner_id)) : null));

    const cols = d.stages.map((s) => {
      const body = h('div', { class: 'col-body' }, by[s.id].map(card));
      const total = s.id === 'lost' ? 0 : by[s.id].reduce((n, l) => n + (l.amount || 0), 0);
      const col = h('section', { class: 'col', dataset: { stage: s.id, auto: String(!s.manual) } },
        h('div', { class: 'col-head', title: notes[s.id] || null }, h('h3', null, s.label), h('span', { class: 'n' }, String(by[s.id].length)), s.manual ? null : h('span', { class: 'tag' }, 'bot')),
        total ? h('div', { class: 'col-sum' }, 'Kutilmoqda: ', h('span', { class: 'sum' }, fmtSum(total))) : null,
        body);
      if (s.manual) {
        col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
        col.addEventListener('dragleave', () => col.classList.remove('over'));
        col.addEventListener('drop', async (e) => {
          e.preventDefault();
          col.classList.remove('over');
          const id = Number(e.dataTransfer.getData('text/plain'));
          if (!id) return;
          if (s.id === 'lost') return openLead(id, { askLost: true });
          if (await run(() => api('POST', `/leads/${id}/stage`, { stage: s.id }))) refresh();
        });
      }
      return col;
    });

    // Telefonda: bosqich chiplari + tanlangan bosqich ro'yxati
    const first = d.stages.find((s) => by[s.id].length)?.id || 'new';
    const cur = state.mobileStage && by[state.mobileStage]?.length ? state.mobileStage : first;
    const chips = h('div', { class: 'stage-chips' }, d.stages.map((s) =>
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(s.id === cur), onclick: () => { state.mobileStage = s.id; return route(); } },
        s.label, h('span', { class: 'n' }, String(by[s.id].length)))));
    const mobile = h('div', { class: 'mobile-list' }, chips,
      by[cur].length ? h('ul', { class: 'rows' }, by[cur].map((l) => leadRow(l, { side: stepTag(l) }))) : h('p', { class: 'empty' }, 'Bu bosqichda hech kim yo‘q'));
    const counters = h('div', { class: 'pipe-tools' }, PIPE_FILTERS.map(([id, label, test]) => {
      const n = mine.filter(test).length;
      return h('button', { class: `chip${n && id !== 'today' ? ' chip-warn' : ''}`, type: 'button', 'aria-pressed': String(state.pipeFilter === id), disabled: !n && state.pipeFilter !== id ? true : null, onclick: () => { state.pipeFilter = state.pipeFilter === id ? null : id; return route(); } },
        label, h('span', { class: 'n' }, String(n)));
    }));

    // Karta surilganda taxta o'rnida qolsin: yonga va ustun ichida aylantirilgan joy saqlanadi
    const old = view.querySelector('.board');
    const at = old && { x: old.scrollLeft, y: [...old.querySelectorAll('.col-body')].map((x) => x.scrollTop) };
    const board = h('div', { class: 'board' }, cols);
    view.replaceChildren(pageHead('Voronka', null, whoFilter(), counters), board, mobile);
    if (at) {
      board.scrollLeft = at.x;
      board.querySelectorAll('.col-body').forEach((x, i) => { x.scrollTop = at.y[i] || 0; });
    }
  }

  /* ---------- Baza ---------- */
  let facets = null;
  async function renderBase(fresh) {
    if (!facets) facets = await run(() => api('GET', '/facets'));
    if (!facets || !fresh()) return;
    const b = state.base;
    const box = h('div', null);
    let seq = 0;
    let shown = [];
    /* Admin mijozlarni tanlab, xodimga yuboradi. Tanlov sahifadan sahifaga saqlanadi, filtr o'zgarsa tozalanadi */
    const staff = isAdmin() ? state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id) : [];
    const sel = state.sel;
    const bar = h('div', { class: 'sendbar', hidden: true });
    function pickable(l, li) {
      if (!staff.length) return li;
      const cb = h('input', { type: 'checkbox', checked: sel.has(l.id) ? true : null, dataset: { id: l.id }, 'aria-label': `Tanlash: ${l.name}`, onchange: () => { if (cb.checked) sel.set(l.id, l.name); else sel.delete(l.id); drawBar(); } });
      li.classList.add('pick');
      li.prepend(h('label', { class: 'pick-box' }, cb));
      return li;
    }
    const syncChecks = () => { for (const c of box.querySelectorAll('.pick-box input')) c.checked = sel.has(Number(c.dataset.id)); drawBar(); };
    const clearSel = () => { sel.clear(); syncChecks(); };
    // Shu ro'yxatdagi birinchi n ta bo'sh mijoz: telefoni bor, hech kim gaplashmagan, xodimga berilmagan, rad etmagan, qo'shilmagan, to'lamagan
    async function pickFirst(n) {
      if (b.reach === '0') return toast('Bu ro‘yxatda telefoni bor mijoz yo‘q. “Aloqasi yo‘q” filtrini olib tashlang', true);
      // Telefonsizlar sahifada joy olmasin: "Telefoni bor" filtri o'zi yoqiladi va ko'rinib turadi
      if (b.reach !== 'phone') {
        b.reach = 'phone';
        b.page = 0;
        selects.find(([key]) => key === 'reach')[1].value = 'phone';
        await load();
        if (!fresh()) return;
      }
      const free = shown.filter((l) => l.phones && !['lost', 'paid'].includes(l.stage) && !l.last_contact_at && !['Rad etdi', "Qo'shildi", 'Qo‘shildi'].includes(l.sheet_status) && !staff.some((u) => u.tg_id === Number(l.owner_id))).slice(0, n);
      if (!free.length) return toast('Bu sahifada telefoni bor bo‘sh mijoz yo‘q, keyingi sahifaga o‘ting', true);
      sel.clear();
      for (const l of free) sel.set(l.id, l.name);
      syncChecks();
      if (free.length < n) toast(`Bu sahifada telefoni bor ${free.length} ta bo‘sh mijoz bor ekan`);
    }
    const whoSel = h('select', { class: 'field', 'aria-label': 'Kimga yuboriladi' }, staff.length > 1 ? h('option', { value: '' }, 'Kimga?') : null, staff.map((u) => h('option', { value: String(u.tg_id) }, u.name)));
    async function send() {
      if (!whoSel.value) { toast('Xodimni tanlang', true); return whoSel.focus(); }
      const body = { ids: [...sel.keys()], owner_id: Number(whoSel.value) };
      let r = await run(() => api('POST', '/assign', body));
      if (r && !r.ok) {
        if (!confirm(`Tanlanganlardan ${r.taken} tasi boshqa xodimda. Baribir ${userName(whoSel.value)}ga o‘tkazilsinmi?`)) return;
        r = await run(() => api('POST', '/assign', { ...body, force: true }));
      }
      if (!r) return;
      toast(r.count ? `${r.count} ta mijoz yuborildi: ${r.name}` : `Bu mijozlar allaqachon ${r.name}da`);
      sel.clear();
      drawBar();
      return load();
    }
    const countEl = h('b', { 'aria-live': 'polite' });
    bar.append(countEl, whoSel, h('button', { class: 'btn btn-primary', type: 'button', onclick: send }, 'Yuborish'), h('button', { class: 'btn', type: 'button', onclick: clearSel }, 'Bekor'));
    function drawBar() {
      bar.hidden = !sel.size;
      countEl.textContent = `${sel.size} ta tanlandi`;
    }
    // Faqat ro'yxat yangilanadi: qidiruv maydoni joyida qoladi, kechikkan eski javob tashlab yuboriladi
    async function load() {
      const my = ++seq;
      const params = new URLSearchParams();
      for (const k of ['q', 'status', 'sector', 'area', 'reach', 'source', 'pipeline', 'contacted', 'owner']) if (b[k]) params.set(k, b[k]);
      params.set('page', String(b.page || 0));
      const d = await run(() => api('GET', `/leads?${params}`));
      if (!d || my !== seq || !fresh()) return;
      const pages = Math.max(1, Math.ceil(d.total / d.page_size));
      const turn = (n) => { b.page += n; window.scrollTo(0, 0); return load(); };
      const pager = h('div', { class: 'pager' },
        h('button', { class: 'btn', type: 'button', disabled: d.page <= 0 ? true : null, onclick: () => turn(-1) }, 'Oldingi'),
        h('span', null, `${d.page + 1} / ${pages}`),
        h('button', { class: 'btn', type: 'button', disabled: d.page + 1 >= pages ? true : null, onclick: () => turn(1) }, 'Keyingi'));
      const rows = d.leads.map((l) => pickable(l, dataRow('r-base', [
        ['name', shortName(l.name)],
        ['c c-cat', l.category || ''],
        ['c', l.region || ''],
        ['c c-phone m-hide', firstPhone(l.phones) || (l.instagram ? `@${l.instagram}` : '')],
        ['m-end', l.dup_of ? h('span', { class: 'tag red' }, 'dublikat?') : l.in_pipeline || l.stage === 'lost' ? stageTag(l.stage, l.bot) : h('span', { class: 'tag' }, l.sheet_status || 'Baza')],
        ['c c-last', l.last_contact_at ? `${outcomeLabel(l.last_outcome) || 'Aloqa'}, ${ago(l.last_contact_at)}` : ''],
        ...(manyUsers() ? [['c m-hide', userName(l.owner_id)]] : [])
      ], { phones: l.phones, name: shortName(l.name), onClick: () => openLead(l.id) })));
      shown = d.leads;
      total.textContent = `${d.total} ta biznes`;
      drawActive();
      box.classList.toggle('with-who', manyUsers());
      box.classList.toggle('pickable', Boolean(staff.length));
      box.replaceChildren(...[
        rows.length ? h('div', { class: 'cols', 'aria-hidden': 'true' }, h('div', { class: 'row r-base' }, ['Nomi', 'Soha', 'Viloyat', 'Telefon', 'Holat', 'Oxirgi aloqa', ...(manyUsers() ? ['Mas’ul'] : [])].map((x, i) => h('span', { class: { 1: 'c-cat', 5: 'c-last' }[i] }, x)))) : null,
        rows.length ? h('ul', { class: 'rows' }, rows) : h('p', { class: 'empty' }, 'Topilmadi. Qidiruv yoki filtrlarni o‘zgartirib ko‘ring.'),
        pages > 1 ? pager : null
      ].filter(Boolean));
    }
    const search = h('input', { type: 'search', class: 'field', placeholder: 'Nom, telefon, Instagram…', value: b.q || '', 'aria-label': 'Qidiruv' });
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { b.q = search.value.trim(); b.page = 0; clearSel(); load(); }, 300);
    });
    // Filtrlar: ikkitasi doim ko'rinadi (main), qolgani "Filtrlar" ostida. Tanlangani pastda chip bo'lib turadi
    const selects = [];
    const select = (key, label, options, main = false) => {
      const el = h('select', { class: main ? 'f-main' : 'f-more', 'aria-label': label, onchange: () => { b[key] = el.value; b.page = 0; clearSel(); load(); } },
        h('option', { value: '' }, label),
        options.map(([v, t]) => h('option', { value: v, selected: b[key] === v ? true : null }, t)));
      selects.push([key, el]);
      return el;
    };
    const total = h('b', { 'aria-live': 'polite' });
    const chips = h('div', { class: 'active-filters' });
    const moreBtn = h('button', { class: 'btn', type: 'button', 'aria-expanded': String(state.moreFilters), onclick: () => { state.moreFilters = toolbar.classList.toggle('open'); moreBtn.setAttribute('aria-expanded', String(state.moreFilters)); } });
    function drawActive() {
      const on = selects.filter(([, el]) => el.value);
      moreBtn.textContent = on.length ? `Filtrlar (${on.length})` : 'Filtrlar';
      chips.replaceChildren(...on.map(([key, el]) => {
        const text = el.selectedOptions[0].textContent.replace(/ \(\d+\)$/, '');
        return h('button', { class: 'chip', type: 'button', 'aria-label': `Filtrni olib tashlash: ${text}`, onclick: () => { el.value = ''; b[key] = ''; b.page = 0; clearSel(); return load(); } }, text, icon('x'));
      }));
    }
    const toolbar = h('div', { class: `toolbar${state.moreFilters ? ' open' : ''}` },
      search,
      select('contacted', 'Aloqa: hammasi', [['0', 'Aloqa qilinmagan'], ['1', 'Aloqa qilingan']], true),
      manyUsers() ? select('owner', 'Mas’ul: hammasi', [['me', 'Meniki'], ['-', 'Mas’ulsiz'], ...state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id).map((u) => [String(u.tg_id), u.name])], true) : null,
      moreBtn,
      select('sector', 'Soha: hammasi', facets.sectors.map((x) => [x.v, `${x.label} (${x.n})`])),
      select('area', 'Viloyat: hammasi', facets.areas.map((x) => [x.v, `${x.label} (${x.n})`])),
      select('reach', 'Kontakt: hammasi', [['phone', 'Telefoni bor'], ['0', 'Aloqasi yo‘q']]),
      !isAdmin() ? null : select('status', 'Jadvaldagi holat', facets.statuses.map((x) => [x.v, `${x.v} (${x.n})`])),
      !isAdmin() ? null : select('source', 'Manba: hammasi', facets.sources.map((x) => [x.v, `${facets.source_labels[x.v] || x.v} (${x.n})`])),
      !isAdmin() ? null : select('pipeline', 'Voronka va baza', [['1', 'Faqat voronkadagilar'], ['0', 'Faqat sovuq baza']]));
    const picker = staff.length ? h('div', { class: 'picker' }, h('span', { title: 'Telefoni bor, hech kim gaplashmagan va hech kimga berilmagan mijozlar tanlanadi' }, 'Bo‘sh mijozlardan tanlash:'), [10, 20, 50].map((n) => h('button', { class: 'chip', type: 'button', onclick: () => pickFirst(n) }, `${n} ta`))) : isAdmin() ? h('p', { class: 'empty' }, 'Mijozlarni xodimga yuborish uchun avval Sozlamalarda xodim qo‘shing.') : null;
    drawBar();
    await load();
    if (!fresh()) return;
    view.replaceChildren(pageHead('Baza', isAdmin() ? null : 'Sizga biriktirilgan mijozlar'), toolbar, chips, h('div', { class: 'list-head' }, total, picker), box, bar);
  }

  /* ---------- Hisobot ---------- */
  async function renderReport(fresh) {
    const d = await run(() => api('GET', `/report?period=${state.period}`));
    if (!d || !fresh()) return;
    const cols = [['calls', 'Qo‘ng‘iroq'], ['talked', 'Suhbat'], ['positive', 'Qiziqdi yoki o‘ylaydi'], ['messages', 'Xabar'], ['registered', 'Botga qo‘shildi'], ['lost', 'Yo‘qotildi'], ['open', 'Ochiq vazifa'], ['overdue', 'Muddati o‘tgan']];
    const cls = (k, r) => (k === 'calls' && r.plan ? (r.calls >= r.plan ? 'good' : null) : !r[k] ? 'zero' : k === 'overdue' ? 'bad' : null);
    const cell = (r, k) => (k === 'calls' && r.plan ? `${r.calls} / ${r.plan}` : String(r[k]));
    const m = d.money;
    const line = (label, x, bad) => (x.n ? [h('dt', null, label), h('dd', { class: bad ? 'bad' : null }, `${fmtSum(x.sum)} (${x.n} ta)`)] : null);
    const moneySec = sec('Kutilayotgan tushum',
      m.items.length ? [
        h('p', { class: 'money' }, h('b', null, fmtSum(m.month.sum)), h('span', null, `shu oy oxirigacha, ${m.month.n} ta mijozdan`)),
        h('dl', { class: 'kv' }, line('Sanasi o‘tgan', m.late, true), line('Keyingi oylarda', m.later), line('Sanasi yo‘q', m.no_date)),
        fold('Mijozlar ro‘yxati', null, false, h('ul', { class: 'rows' }, m.items.map((x) => rowItem({
          name: x.name,
          meta: [x.pay_date ? fmtDay(x.pay_date) : 'Sanasi yo‘q', x.kind === 'late' ? 'sanasi o‘tgan' : null, x.owner_id && manyUsers() ? userName(x.owner_id) : null],
          side: h('b', null, fmtSum(x.amount)),
          onClick: () => openLead(x.id)
        }))))
      ] : h('p', { class: 'empty' }, 'Hali summa yozilmagan. Mijoz kartasidagi “Kutilayotgan to‘lov”ga summa va sanani yozing.'));
    const funnel = (title, steps) => h('div', null, h('h3', { class: 'funnel-title' }, title),
      steps[0].n ? h('ul', { class: 'reasons' }, steps.map((x) => {
        const fill = h('i');
        fill.style.width = `${(x.n / steps[0].n) * 100}%`;
        return h('li', null, h('span', null, x.label), h('span', null, h('b', null, String(x.n)), x.pct == null ? null : h('span', { class: 'muted' }, ` · ${x.pct}%`)), h('span', { class: 'bar' }, fill));
      })) : h('p', { class: 'empty' }, 'Bu davrda hali hech kim yo‘q'));
    const funnelSec = sec('Konversiya',
      h('div', { class: 'funnels' }, funnel('Biz aloqa qilganlar', d.funnels.sales), funnel('Botda ro‘yxatdan o‘tganlar', d.funnels.bot)),
      h('p', { class: 'empty under' }, 'Tanlangan davrda boshlangan mijozlar bugungacha qayergacha yetgani. Foiz: oldingi qadamdan nechtasi o‘tgani.'));
    // Operator haqi: davr tugmalariga bog'liq emas, shartdagi sanalar bo'yicha
    const askSum = (x) => {
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        if (!(await run(() => api('POST', `/pay/${x.bot_id}`, { amount: form.elements.namedItem('amount').value })))) return;
        toast('Saqlandi');
        closeDrawer();
        return route();
      } },
      h('label', null, 'To‘langan summa (so‘m)', h('input', { name: 'amount', required: true, inputmode: 'numeric', autocomplete: 'off', value: String(x.pay.amount ?? x.pay.hint ?? '') }), h('span', { class: 'hint' }, 'Bot summani bilmaydi, ta’rif bo‘yicha taxmin qo‘yilgan. Tekin ochib bergan bo‘lsangiz, 0 yozing.')),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Tasdiqlash')));
      openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, x.name), h('p', null, `Pullik ta’rif ${fmtDate(x.pay.at)} kuni ochilgan. Bu biznesning birinchi to‘lovi.`), form));
    };
    const payRow = (x) => {
      const p = x.pay;
      const li = rowItem({
        name: shortName(x.name),
        meta: [x.at ? `Vazifasi tasdiqlandi: ${fmtDate(x.at)}` : 'Vazifasi oldin tasdiqlangan', x.counted || !x.at ? null : 'muddatdan keyin, hisobga kirmagan', p && p.amount == null ? 'to‘lov summasi tasdiqlanmagan' : p?.amount ? `to‘ladi: ${fmtSum(p.amount)}` : null],
        side: p && isAdmin() ? h('b', null, p.amount == null ? 'Summani tasdiqlash' : 'O‘zgartirish') : null,
        onClick: () => (p && isAdmin() ? askSum(x) : x.lead_id ? openLead(x.lead_id) : null)
      });
      return li;
    };
    const paySecs = d.pay.map((p) => sec(isAdmin() ? `Operator haqi: ${p.name}` : 'Mening haqim',
      h('p', { class: 'money' }, h('b', null, fmtSum(p.total)), h('span', null, `${fmtDay(p.starts)} dan${p.ends ? ` ${fmtDay(p.ends)} gacha` : ''}`)),
      h('dl', { class: 'kv' },
        h('dt', null, 'Faol bizneslar'), h('dd', null, `${p.active} ta × ${fmtSum(p.bonus)} = ${fmtSum(p.active * p.bonus)}`),
        h('dt', null, 'Birinchi to‘lovlar'), h('dd', null, p.paid ? `${p.paid} ta, ${fmtSum(p.base)}dan ${p.pct}% = ${fmtSum(p.share)}` : 'Hali yo‘q'),
        p.pay_by ? [h('dt', null, 'Qachon beriladi'), h('dd', null, `${fmtDay(p.pay_by)} gacha, keyingi to‘lovlar foizi alohida`)] : null,
        p.waiting ? [h('dt', null, 'Summasi tasdiqlanmagan'), h('dd', null, `${p.waiting} ta to‘lov`)] : null,
        p.late ? [h('dt', null, 'Muddatdan keyin tasdiqlangan'), h('dd', null, `${p.late} ta, hisobga kirmagan`)] : null),
      p.items.length ? fold('Bizneslar ro‘yxati', null, p.waiting > 0 && isAdmin(), h('ul', { class: 'rows' }, p.items.map(payRow))) : null,
      h('p', { class: 'empty under' }, `Faol biznes: ${isAdmin() ? 'operator' : 'siz'} gaplashgan yoki yozgan, keyin birinchi vazifasi tasdiqlangan biznes. “Ko‘tarmadi” hisoblanmaydi. Foiz: 1–9 ta to‘lovda 10%, 10–19 ta 15%, 20 tadan 20%${p.pay_until ? `, ${fmtDay(p.pay_until)} gacha to‘laganlardan` : ', ish davrida to‘laganlardan, sinovdan keyin ham'}. 10 daqiqada yangilanadi.`)));
    const max = Math.max(1, ...d.reasons.map((r) => r.n));
    view.replaceChildren(...[
      pageHead('Hisobot', null, choice('seg', null, [['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', '7 kun'], ['month', '30 kun']], d.period, (v) => { state.period = v; return route(); })),
      h('section', { class: 'sec' },
        d.rows.length === 1
          ? h('dl', { class: 'stats' }, cols.map(([k, t]) => h('div', null, h('dt', null, t), h('dd', { class: cls(k, d.rows[0]) }, cell(d.rows[0], k)))))
          : h('div', { class: 'table-wrap' }, h('table', { class: 'report' },
            h('thead', null, h('tr', null, h('th', null, 'Xodim'), cols.map(([, t]) => h('th', null, t)))),
            h('tbody', null, d.rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.name),
              cols.map(([k, t]) => h('td', { 'data-label': t, class: cls(k, r) }, cell(r, k)))))))),
        h('p', { class: 'empty under' }, 'Qo‘ng‘iroqlar “Nima bo‘ldi?” tugmalaridan sanaladi. Ochiq va muddati o‘tgan vazifalar hozirgi holat.')),
      ...paySecs,
      moneySec,
      funnelSec,
      d.reasons.length ? sec('Nega rad etishdi', h('ul', { class: 'reasons' }, d.reasons.map((r) => {
        const fill = h('i');
        fill.style.width = `${(r.n / max) * 100}%`;
        return h('li', null, h('span', null, r.label), h('b', null, String(r.n)), h('span', { class: 'bar' }, fill));
      }))) : null
    ].filter(Boolean));
  }

  /* ---------- Kartochka oynasi ---------- */
  // Ochilganda tarixga yozuv qo'shiladi: telefondagi "Orqaga" sahifani emas, kartochkani yopadi
  function openDrawer(...content) {
    drawer.replaceChildren(...content);
    if (drawer.hidden) {
      openDrawer.from = document.activeElement;
      if (!history.state?.drawer) history.pushState({ drawer: true }, '');
    }
    const opened = drawer.hidden;
    drawer.hidden = false;
    scrim.hidden = false;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('has-drawer');
    if (opened) { drawer.scrollTop = 0; drawer.focus({ preventScroll: true }); }
  }
  function hideDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true;
    scrim.hidden = true;
    document.body.style.overflow = '';
    document.body.classList.remove('has-drawer');
    state.openId = null;
    if (openDrawer.from?.isConnected) openDrawer.from.focus({ preventScroll: true });
  }
  function closeDrawer() {
    if (drawer.hidden) return;
    const id = state.openId;
    const kept = id && [...drafts.keys()].some((k) => k.split(':')[1] === String(id));
    hideDrawer();
    if (kept) toast('Yozganingiz saqlanib turibdi: kartani qayta ochsangiz, davom etasiz');
    if (history.state?.drawer) history.back();
  }
  scrim.addEventListener('click', closeDrawer);
  // Tugmalar: Esc yopadi, "/" yoki Ctrl+K qidiruv, 1–7 "Nima bo'ldi?" natijasi, Ctrl+Enter saqlaydi
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || $('#search').open) return; // qidiruv o'zi yopiladi
    if (e.key === 'Escape') { if (!drawer.hidden) closeDrawer(); return; }
    if (!state.me?.has_password) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !e.altKey && e.code === 'KeyK') { e.preventDefault(); return openSearch(); }
    if (ctrl && e.key === 'Enter' && e.target.form) { e.preventDefault(); return e.target.form.requestSubmit(); }
    if (ctrl || e.altKey || e.repeat || e.target.closest('input:not([type="checkbox"]), select, textarea')) return;
    if (e.key === '/') { e.preventDefault(); return openSearch(); }
    const btn = /^[1-9]$/.test(e.key) && (drawer.hidden ? view : drawer).querySelectorAll('.outcomes button')[Number(e.key) - 1];
    if (btn) { e.preventDefault(); btn.click(); } // fokus izohga o'tadi: raqamning o'zi yozilib qolmasin
  });
  window.addEventListener('popstate', () => { if (!history.state?.drawer) hideDrawer(); });
  const closeBtn = () => h('button', { class: 'icon-btn close', type: 'button', 'aria-label': 'Yopish', title: 'Yopish (Esc)', onclick: closeDrawer }, icon('x'));

  /* ---------- Global qidiruv ---------- */
  const search = $('#search');
  let searchSeq = 0;
  function openSearch() {
    if (search.open) return;
    const list = h('div', { class: 'search-list' });
    const hint = (t) => list.replaceChildren(h('p', { class: 'empty' }, t));
    const input = h('input', { type: 'text', inputmode: 'search', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Nom, telefon yoki Instagram', 'aria-label': 'Mijoz qidirish' });
    const pick = (id) => { search.close(); return openLead(id); };
    let timer;
    let shownFor = null; // ro'yxat qaysi so'zga tegishli: Enter eski natijani ochib yubormasin
    async function find() {
      clearTimeout(timer);
      const my = ++searchSeq;
      const q = input.value.trim();
      if (q.length < 2) return hint('Kamida 2 ta harf yoki raqam yozing.');
      const d = await run(() => api('GET', `/leads?${new URLSearchParams({ q, page: '0' })}`));
      if (!d || my !== searchSeq || !search.open) return;
      shownFor = q;
      if (!d.leads.length) return hint('Topilmadi.');
      list.replaceChildren(
        h('ul', { class: 'rows' }, d.leads.slice(0, 8).map((l) => h('li', null, h('button', { class: 'row', type: 'button', onclick: () => pick(l.id) },
          h('span', { class: 'name' }, shortName(l.name)),
          h('span', { class: 'c' }, [firstPhone(l.phones) || (l.instagram ? `@${l.instagram}` : ''), l.category, l.region].filter(Boolean).join(' · ')),
          h('span', { class: 'end' }, l.in_pipeline || l.stage === 'lost' ? stageTag(l.stage, l.bot) : h('span', { class: 'tag' }, 'Baza')))))),
        d.total > 8 ? h('button', { class: 'btn-link search-all', type: 'button', onclick: () => {
          search.close();
          state.base = { q, page: 0 };
          state.sel.clear();
          if (location.hash !== '#/baza') { location.hash = '#/baza'; return; }
          closeDrawer();
          return refresh();
        } }, `Hammasini Bazada ko‘rish (${d.total})`) : '');
    }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(find, 220); });
    search.onkeydown = async (e) => {
      if (e.key === 'Enter' && document.activeElement === input) {
        e.preventDefault();
        if (shownFor !== input.value.trim()) await find();
        if (shownFor === input.value.trim()) list.querySelector('.row')?.click();
        return;
      }
      const items = [...list.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      (e.key === 'ArrowDown' ? items[Math.min(i + 1, items.length - 1)] : i > 0 ? items[i - 1] : input)?.focus();
    };
    search.replaceChildren(h('div', { class: 'search-line' }, icon('search'), input, h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Yopish', onclick: () => search.close() }, icon('x'))), list);
    hint('Nom, telefon raqami yoki Instagram nomi bo‘yicha qidiradi.');
    search.showModal();
    input.focus();
  }
  search.addEventListener('click', (e) => { if (e.target === search) search.close(); });
  $('#searchBtn').addEventListener('click', openSearch);

  /* ---------- Lid kartasi ---------- */
  let leadSeq = 0;
  async function openLead(id, opts = {}) {
    const my = ++leadSeq;
    const d = await run(() => api('GET', `/leads/${id}`));
    if (!d || my !== leadSeq) return;
    const scroll = state.openId === id && !drawer.hidden ? drawer.scrollTop : 0;
    state.openId = id;
    const l = d.lead;
    const reload = async (msg, more) => {
      if (msg) toast(msg);
      if (state.openId === id && !drawer.hidden) await openLead(id, more);
      refresh();
    };
    const post = async (path, body, msg, method = 'POST') => { if (await run(() => api(method, path, body))) return reload(msg); };

    // Bosqich
    let lostCode = null;
    const lostForm = h('form', { class: 'form', hidden: !opts.askLost, onsubmit: async (e) => {
      e.preventDefault();
      if (!lostCode) return toast('Sababini tanlang', true);
      return post(`/leads/${id}/stage`, { stage: 'lost', code: lostCode, reason: lostForm.reason.value }, isAdmin() ? 'Yo‘qotildi deb belgilandi' : 'Yopish so‘rovi adminga yuborildi');
    } },
    h('b', null, 'Yo‘qotish sababi'),
    choice('quick', 'chip', Object.entries(state.lostCodes), null, (v) => { lostCode = v; }),
    h('input', { name: 'reason', class: 'field', maxlength: '500', placeholder: 'Izoh (“Boshqa” tanlansa, yozish shart)', 'aria-label': 'Izoh' }),
    isAdmin() ? null : h('p', { class: 'hint' }, ASK_HINT),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-warn', type: 'submit' }, isAdmin() ? 'Yo‘qotildi' : 'Yopishni so‘rash')));
    // Botdagi biznesning bosqichi bot holatidan: qo'lda faqat "Yo'qotildi" (va undan qaytarish)
    const manualStages = l.stage === 'lost'
      ? [{ id: 'contact', label: 'Qayta tiklash' }]
      : l.bot ? d.stages.filter((s) => s.id === 'lost') : d.stages.filter((s) => s.manual);
    const stageBtns = h('div', { class: 'seg', role: 'group', 'aria-label': 'Bosqich' }, manualStages.map((s) =>
      h('button', {
        type: 'button', 'aria-pressed': String(Boolean(l.in_pipeline) && l.effective_stage === s.id),
        onclick: async () => {
          if (s.id === 'lost') { lostForm.hidden = false; lostForm.scrollIntoView({ block: 'nearest' }); return; }
          return post(`/leads/${id}/stage`, { stage: s.id }, `Bosqich: ${s.label}`);
        }
      }, s.label)));
    const autoNote = l.bot && l.stage !== 'lost' ? h('span', { class: 'muted' }, 'Bosqich botdan avtomatik') : null;
    const pipeBtn = l.stage === 'lost' || (l.in_pipeline && !isAdmin()) ? null : l.in_pipeline
      ? h('button', { class: 'btn', type: 'button', onclick: () => post(`/leads/${id}/pipeline`, { on: false }, 'Bazaga qaytarildi') }, 'Voronkadan bazaga qaytarish')
      : h('button', { class: 'btn', type: 'button', onclick: () => post(`/leads/${id}/pipeline`, { on: true }, 'Voronkaga qo‘shildi') }, 'Voronkaga qo‘shish');

    // Bot holati
    let botBox = null;
    if (l.bot) {
      const b = l.bot;
      botBox = h('dl', { class: 'kv' }, [
        ['Vazifalar', `${b.ads} ta, faol: ${b.active_ads} ta`], ['Muddat', b.until ? fmtDate(b.until) : null], ['Telegram', b.username ? `@${b.username}` : null], ['Belgi', b.ref],
        ['Eslatma', b.managed ? 'Jamoa kiritgan biznes (Telegrami yo‘q)' : null], ['Ta’rif', 'Bot admin panelida o‘zgartiriladi']
      ].filter(([, v]) => v).map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    }

    // Ma'lumotlar
    const dl = (pairs) => h('dl', { class: 'kv' }, pairs.filter(([, v]) => v).map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    const ownerSel = h('select', { class: 'field', 'aria-label': 'Mas’ul', onchange: () => post(`/leads/${id}`, { owner_id: ownerSel.value ? Number(ownerSel.value) : null }, 'Mas’ul o‘zgardi', 'PATCH') },
      h('option', { value: '' }, 'Mas’ul yo‘q'),
      state.users.filter((u) => u.active).map((u) => h('option', { value: String(u.tg_id), selected: Number(l.owner_id) === u.tg_id ? true : null }, u.name)));

    // Kutilayotgan to'lov
    const dealForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      if (!(await run(() => api('POST', `/leads/${id}/deal`, { amount: dealForm.amount.value, pay_date: dealForm.pay_date.value })))) return;
      dealDraft.clear();
      return reload('Saqlandi');
    } },
    h('div', { class: 'two' },
      h('label', null, 'Summa, so‘m', h('input', { name: 'amount', inputmode: 'numeric', autocomplete: 'off', maxlength: '20', placeholder: '199 000', value: l.amount ? fmtNum(l.amount) : '' })),
      h('label', null, 'Qachon to‘laydi', h('input', { name: 'pay_date', type: 'date', value: l.pay_date || '' }))),
    l.amount_settled ? h('p', { class: 'empty' }, 'To‘langan: botda pullik ta’rif ochilgan. Keyingi to‘lov kutilsa, yangi summa yoki sanani yozing.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'submit' }, 'Saqlash')));
    const dealDraft = keepDraft(dealForm, `deal:${id}`);

    // Aloqa shaxslari
    const personForm = (p = null) => {
      const f = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        const v = (k) => f.elements.namedItem(k);
        const r = await run(() => api(p ? 'PATCH' : 'POST', p ? `/people/${p.id}` : `/leads/${id}/people`, { name: v('name').value, role: v('role').value, phone: v('phone').value, decides: v('decides').checked }));
        if (!r) return;
        draft.clear();
        return reload(r.conflicts.length ? 'Saqlandi. Bu telefon boshqa mijozda ham bor' : 'Saqlandi');
      } },
      h('div', { class: 'two' },
        h('label', null, 'Ismi', h('input', { name: 'name', required: true, maxlength: '100', autocomplete: 'off', placeholder: 'Dilnoza', value: p?.name || '' })),
        h('label', null, 'Lavozimi', h('input', { name: 'role', maxlength: '100', autocomplete: 'off', placeholder: 'marketolog', value: p?.role || '' }))),
      h('label', null, 'Telefoni (ixtiyoriy)', h('input', { name: 'phone', inputmode: 'tel', autocomplete: 'off', placeholder: '+998 90 123 45 67', value: p?.phone_label || '' })),
      h('label', { class: 'check' }, h('input', { name: 'decides', type: 'checkbox', checked: p?.decides ? true : null }), 'Qarorni u beradi'),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash'),
        p ? h('button', { class: 'btn btn-warn', type: 'button', onclick: () => { if (confirm(`${p.name} olib tashlansinmi? Telefoni mijoz aloqalarida qoladi.`)) { draft.clear(); return post(`/people/${p.id}`, null, 'Olib tashlandi', 'DELETE'); } } }, 'Olib tashlash') : null));
      const draft = keepDraft(f, `person:${id}:${p ? p.id : 'new'}`);
      return { f, restored: draft.restored };
    };
    const personRow = (p) => {
      const { f, restored } = personForm(p);
      f.hidden = !restored;
      return h('li', null, h('div', { class: 'who-line' }, personText(p),
        p.phone ? h('a', { class: 'btn', href: `tel:+${p.phone}`, 'aria-label': `Qo‘ng‘iroq: ${p.name}` }, 'Qo‘ng‘iroq') : null,
        h('button', { class: 'btn-link', type: 'button', onclick: () => { f.hidden = !f.hidden; } }, 'O‘zgartirish')), f);
    };
    const newPerson = personForm();

    // Dublikatni birlashtirish: avval qaysi karta qolishi ko'rsatiladi
    const openMerge = async () => {
      const m = await run(() => api('POST', `/leads/${id}/merge`, { other: l.dup.id }));
      if (!m) return;
      const box = (title, x) => h('div', { class: 'merge-card' }, h('span', { class: 'muted' }, title), h('b', null, x.name),
        dl([['Telefon', x.phones], ['Instagram', x.instagram ? `@${x.instagram}` : null], ['Telegram', x.telegram ? `@${x.telegram}` : null], ['Manba', state.sources[x.source] || x.source],
          ['Botda', x.in_bot ? 'Ro‘yxatdan o‘tgan' : null], ['Mas’ul', userName(x.owner_id)], ['Holati', x.stage === 'lost' ? 'Yo‘qotilgan' : null],
          ['Kutilayotgan summa', x.amount ? fmtSum(x.amount) : null], ['Ochiq vazifa', `${x.open_tasks} ta`], ['Tarix', `${x.history} ta yozuv`]]));
      openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, 'Dublikatni birlashtirish'),
        box('Shu karta qoladi', m.keep), box('Bu karta unga qo‘shiladi', m.drop),
        m.blocked
          ? h('p', { class: 'warnbox' }, 'Ikkala karta ham botda alohida ro‘yxatdan o‘tgan, birlashtirib bo‘lmaydi. Boshqa biznes bo‘lsa, kartada “Bu boshqa biznes”ni bosing.')
          : [h('p', null, `Tarix, telefonlar, vazifalar va aloqa shaxslari bitta kartada qoladi.${m.owner_id ? ` Mas’ul: ${userName(m.owner_id)}.` : ''}`),
            h('p', { class: 'warnbox' }, 'Buni ortga qaytarib bo‘lmaydi. Ikkalasi bitta biznes ekaniga ishonchingiz komilmi?')],
        h('div', { class: 'actions' },
          m.blocked ? null : h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
            const r = await run(() => api('POST', `/leads/${id}/merge`, { other: l.dup.id, confirm: true }));
            if (!r) return;
            for (const k of [...drafts.keys()]) if (k.split(':')[1] === String(m.drop.id)) drafts.delete(k);
            toast('Birlashtirildi');
            await openLead(r.id);
            refresh();
          } }, 'Birlashtirish'),
          h('button', { class: 'btn', type: 'button', onclick: () => openLead(id) }, 'Kartaga qaytish'))));
      drawer.scrollTop = 0;
    };

    // Vazifalar
    const noteArea = (text = '') => h('textarea', { name: 'note', maxlength: '2000', placeholder: 'Izoh: nima haqida gaplashish kerak', 'aria-label': 'Vazifa izohi' }, text || '');
    const taskItem = (t) => {
      const more = h('div', { class: 'task-more', hidden: true });
      const li = h('li', { class: t.done_at ? 'done' : '' });
      const show = (el) => { more.replaceChildren(el); more.hidden = false; el.querySelector('input')?.focus(); };
      const askDone = () => {
        // Xodim oxirgi vazifani natijasiz yopmaydi, keyin keyingi qadam so'raladi (server ham tekshiradi: api.js doneTask)
        const last = !isAdmin() && openTasks.length === 1 && !['lost', 'paid'].includes(l.effective_stage);
        const f = h('form', { class: 'actions', onsubmit: async (e) => {
          e.preventDefault();
          const result = f.result.value.trim();
          if (last && result.length < 10) { toast('Natijani yozing, kamida 10 ta belgi', true); return f.result.focus(); }
          if (!(await run(() => api('POST', `/tasks/${t.id}/done`, { undo: false, result })))) return;
          return reload('Bajarildi', last ? { askNext: true } : undefined);
        } },
          h('input', { name: 'result', class: 'field grow', maxlength: '1000', placeholder: last ? 'Natija: nima bo‘ldi?' : 'Natija (ixtiyoriy)', 'aria-label': 'Natija' }),
          h('button', { class: 'btn btn-primary', type: 'submit' }, 'Bajarildi'),
          h('button', { class: 'btn', type: 'button', onclick: () => { more.hidden = true; box.checked = false; } }, 'Bekor'));
        show(f);
      };
      const edit = () => {
        const when = whenPicker(0, t.due_at);
        const who = manyUsers() ? assigneeSelect(t.assignee_id) : null;
        const f = h('form', { class: 'form', onsubmit: (e) => {
          e.preventDefault();
          return post(`/tasks/${t.id}`, { title: f.title.value, note: f.note.value, due_at: when.value(), assignee_id: who ? Number(who.value) : undefined }, 'Vazifa o‘zgardi', 'PATCH');
        } },
        h('input', { name: 'title', class: 'field', required: true, maxlength: '300', value: t.title, 'aria-label': 'Vazifa' }), noteArea(t.note), when.el, who,
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash'),
          h('button', { class: 'btn', type: 'button', onclick: () => { more.hidden = true; } }, 'Bekor'),
          h('button', { class: 'btn btn-warn', type: 'button', onclick: () => post(`/tasks/${t.id}`, null, 'Vazifa o‘chirildi', 'DELETE') }, 'O‘chirish')));
        show(f);
      };
      const box = h('input', { type: 'checkbox', checked: t.done_at ? true : null, 'aria-label': `Bajarildi: ${t.title}`, onchange: () => (t.done_at ? post(`/tasks/${t.id}/done`, { undo: true }, 'Qayta ochildi') : box.checked ? askDone() : (more.hidden = true)) });
      li.append(box, h('div', { class: 't' }, h('b', null, t.title), t.note ? h('div', { class: 'task-note' }, t.note) : null, h('div', { class: 'sub' }, t.done_at ? fmtWhen(t.due_at) : dueTag(t.due_at), t.assignee_id && manyUsers() ? ` · ${userName(t.assignee_id)}` : ''), more),
        ...(t.done_at ? [] : [h('button', { class: 'btn-link', type: 'button', onclick: edit }, 'O‘zgartirish')]));
      return li;
    };
    const openTasks = d.tasks.filter((t) => !t.done_at);
    const doneTasks = d.tasks.filter((t) => t.done_at);
    const taskWhen = whenPicker(1);
    const taskWho = manyUsers() ? assigneeSelect(l.owner_id || state.me.tg_id) : null;
    const taskForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const title = taskForm.title.value.trim();
      if (!title) return;
      if (!(await run(() => api('POST', `/leads/${id}/tasks`, { title, note: taskForm.note.value, due_at: taskWhen.value(), assignee_id: taskWho ? Number(taskWho.value) : undefined })))) return;
      taskDraft.clear();
      return reload('Vazifa qo‘shildi');
    } },
    h('div', { class: 'quick' }, ['Qo‘ng‘iroq qilish', 'Taklif yuborish', 'Javobini so‘rash', 'Uchrashuv'].map((t) =>
      h('button', { class: 'chip', type: 'button', onclick: () => { taskForm.title.value = t; } }, t))),
    h('input', { name: 'title', class: 'field', placeholder: 'Nima qilish kerak?', required: true, maxlength: '300', 'aria-label': 'Yangi vazifa' }),
    noteArea(),
    taskWhen.el, taskWho,
    h('p', { class: 'hint' }, 'Belgilangan vaqtdan 20 daqiqa oldin CRM eslatadi.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Vazifa qo‘shish')));
    const taskDraft = keepDraft(taskForm, `task:${id}`);

    // Izoh
    const noteForm = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const text = noteForm.text.value.trim();
      if (!text) return;
      if (!(await run(() => api('POST', `/leads/${id}/notes`, { text, kind: 'note' })))) return;
      noteDraft.clear();
      return reload('Saqlandi');
    } }, h('div', { class: 'note-line' }, h('textarea', { name: 'text', class: 'field', rows: '1', placeholder: 'Izoh qo‘shish…', required: true, maxlength: '4000', 'aria-label': 'Izoh' }), h('button', { class: 'btn', type: 'submit' }, 'Saqlash')));
    const noteDraft = keepDraft(noteForm, `note:${id}`);

    const kindLabel = { note: 'Izoh', call: 'Qo‘ng‘iroq', message: 'Xabar', stage: 'Bosqich', task: 'Vazifa', sheet: 'Jadval', bot: 'Bot', system: 'Tizim' };
    const events = d.activities.map((a) => h('li', { dataset: { kind: a.kind } },
      h('div', { class: 'when' }, fmtWhen(a.created_at)),
      h('div', null, h('div', { class: 'text' }, a.text), h('div', { class: 'when' }, [kindLabel[a.kind] || a.kind, a.user_id && userName(a.user_id)].filter(Boolean).join(' · ')))));
    const histKey = `tarix:${id}`;
    const timeline = h('ul', { class: 'timeline' }, state.expanded.has(histKey) ? events : events.slice(0, 6));
    const allEvents = events.length > 6 && !state.expanded.has(histKey) ? h('button', { class: 'btn-link', type: 'button', onclick: () => { state.expanded.add(histKey); timeline.append(...events.slice(6)); allEvents.remove(); } }, `Hamma tarix (${events.length})`) : null;

    // Tahrirlash: faqat o'zgargan maydonlar yuboriladi
    const editForm = h('form', { class: 'form', hidden: true, onsubmit: async (e) => {
      e.preventDefault();
      const body = {};
      for (const k of ['name', 'category', 'region', 'address']) if (editForm.elements.namedItem(k).value.trim() !== (l[k] || '')) body[k] = editForm.elements.namedItem(k).value;
      for (const k of ['add_phone', 'add_instagram', 'add_telegram']) if (editForm.elements.namedItem(k).value.trim()) body[k] = editForm.elements.namedItem(k).value;
      const res = await run(() => api('PATCH', `/leads/${id}`, body));
      if (!res) return;
      editDraft.clear();
      return reload(res.conflicts && res.conflicts.length ? 'Saqlandi. Ba’zi aloqalar boshqa mijozda bor, ular qo‘shilmadi' : 'Saqlandi');
    } },
    h('label', null, 'Biznes nomi', h('input', { name: 'name', required: true, maxlength: '300', value: l.name })),
    h('div', { class: 'two' },
      h('label', null, 'Soha', h('input', { name: 'category', maxlength: '200', list: 'sectorList', value: l.category || '' })),
      h('label', null, 'Viloyat', h('input', { name: 'region', maxlength: '100', list: 'areaList', value: l.region || '' })), groupLists()),
    h('label', null, 'Manzil', h('input', { name: 'address', maxlength: '300', value: l.address || '' })),
    h('label', null, 'Telefon qo‘shish', h('input', { name: 'add_phone', inputmode: 'tel', placeholder: '+998 90 123 45 67' })),
    h('div', { class: 'two' },
      h('label', null, 'Instagram qo‘shish', h('input', { name: 'add_instagram', autocapitalize: 'none', placeholder: '@akkaunt' })),
      h('label', null, 'Telegram qo‘shish', h('input', { name: 'add_telegram', autocapitalize: 'none', placeholder: '@username' }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash'),
      h('button', { class: 'btn', type: 'button', onclick: () => { editDraft.clear(); editForm.reset(); editForm.hidden = true; editBtn.hidden = false; } }, 'Bekor qilish')));
    const editDraft = keepDraft(editForm, `edit:${id}`);
    const editBtn = h('button', { class: 'btn', type: 'button', onclick: () => { editForm.hidden = false; editBtn.hidden = true; editForm.elements.namedItem('name').focus(); } }, 'Tahrirlash');
    if (editDraft.restored) { editForm.hidden = false; editBtn.hidden = true; }

    const lastLine = l.last_contact_at
      ? h('p', { class: 'empty under' }, `Oxirgi aloqa: ${[outcomeLabel(l.last_outcome), ago(l.last_contact_at), userName(l.last_contact_by)].filter(Boolean).join(', ')}${l.attempts ? `. Ketma-ket ${l.attempts} marta ko‘tarmadi` : ''}`)
      : h('p', { class: 'empty under' }, 'Hali hech kim gaplashmagan');
    const contactBtns = contactButtons(d.keys);
    const taskText = drafts.has(`task:${id}:title`) || drafts.has(`task:${id}:note`);
    openDrawer(
      h('div', { class: 'drawer-head' },
        closeBtn(), bellMini(),
        h('h2', null, shortName(l.name)),
        h('div', { class: 'tags' },
          l.in_pipeline || l.stage === 'lost' ? stageTag(l.effective_stage, l.bot) : h('span', { class: 'tag' }, 'Sovuq baza'),
          l.bot ? h('span', { class: 'tag' }, botLine(l.bot)) : null,
          h('span', { class: 'muted' }, [l.category, l.region].filter(Boolean).join(' · '))),
        contactBtns.length ? h('div', { class: 'contacts' }, contactBtns) : h('p', { class: 'empty' }, 'Telefon yoki akkaunt yo‘q. Pastdagi “Ma’lumot”da qo‘shing.')),
      h('div', { class: 'drawer-body' },
        l.dup ? h('div', { class: 'warnbox state-row' }, h('span', null, 'Ehtimoliy dublikat: ', l.dup.id ? h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(l.dup.id) }, l.dup.name) : l.dup.name,
          ' bilan bir xil telefon yoki akkaunt. '), h('button', { class: 'btn-link', type: 'button', onclick: () => post(`/leads/${id}`, { clear_dup: true }, 'Belgi olib tashlandi', 'PATCH') }, 'Bu boshqa biznes'),
          isAdmin() && l.dup.id ? h('div', null, h('button', { class: 'btn', type: 'button', onclick: openMerge }, 'Birlashtirish')) : null) : null,
        h('div', { class: 'state-row' }, stageBtns, autoNote, isAdmin() ? ownerSel : null),
        l.stage === 'lost' && l.lost_reason ? h('p', { class: 'lost-why' }, `Yo‘qotish sababi: ${l.lost_reason}`) : null,
        l.ask_at ? h('div', { class: 'warnbox' }, isAdmin() ? 'Xodim yopishni so‘rayapti' : 'Yopish so‘rovi admin tasdig‘ini kutmoqda. Ishni davom ettirsangiz, so‘rov bekor bo‘ladi.', askBox({ id, ask: { at: l.ask_at, by: l.ask_by, reason: l.ask_reason } }, reload)) : null,
        lostForm,
        d.people.length ? h('section', { class: 'sec' }, h('ul', { class: 'people' }, d.people.map(personRow)), fold('Yana odam qo‘shish', null, newPerson.restored, newPerson.f)) : fold('Kim bilan gaplashamiz', 'ismi, lavozimi, telefoni', newPerson.restored, newPerson.f),
        sec('Nima bo‘ldi?', outcomePanel(l, d.tasks, (o) => reload(`Saqlandi: ${o.label}`)), lastLine),
        sec('Vazifalar', openTasks.length ? h('ul', { class: 'tasklist' }, openTasks.map(taskItem)) : h('p', { class: 'empty' }, 'Ochiq vazifa yo‘q.'),
          opts.askNext ? h('p', { class: 'warnbox', id: 'askNext' }, 'Keyingi qadam yo‘q. Bu mijoz bilan endi nima qilasiz va qachon?') : null,
          fold('Vazifa qo‘shish', null, taskText || opts.askNext, taskForm),
          doneTasks.length ? fold('Bajarilganlar', String(doneTasks.length), false, h('ul', { class: 'tasklist' }, doneTasks.map(taskItem))) : null),
        sec('Tarix', noteForm, timeline, allEvents),
        l.stage === 'lost' ? null : fold('Kutilayotgan to‘lov', l.amount_settled ? 'to‘langan' : l.amount ? [fmtSum(l.amount), l.pay_date ? fmtDay(l.pay_date) : null].filter(Boolean).join(' · ') : 'summa va sana', dealDraft.restored, dealForm),
        textsBox(l, 'call', 'Nima deyman?'), textsBox(l, 'message', 'Xabar matnlari'),
        botBox ? fold('Botdagi holati', botLine(l.bot), false, botBox) : null,
        fold('Ma’lumot', 'manzil, manba, tahrirlash', editDraft.restored,
          dl([['To‘liq nomi', shortName(l.name) !== l.name ? l.name : null], ['Soha', l.category], ['Soha guruhi', l.category && groupLabel(state.sectors, l.sector)], ['Viloyat', l.region], ['Manzil', l.address], ['Aloqa', l.contact], ['Havola', l.link ? extLink(l.link, l.link) : null], ['Blogerlarga beradi', l.offer],
            ['Manba', state.sources[l.source] || l.source], ['Jadvaldagi holat', l.sheet_status], ['Jadvaldagi sana', l.sheet_date], ['Jadval manbasi', l.source_note], ['Jadvaldagi aloqa', l.sheet_last_contact], ['Jadval izohi', l.sheet_note], ['Qo‘shilgan', fmtDate(l.created_at)]]),
          h('div', { class: 'actions' }, editBtn, pipeBtn), editForm))
    );
    drawMini();
    drawer.scrollTop = scroll;
    if (opts.askLost) lostForm.scrollIntoView({ block: 'center' });
    if (opts.askNext) { $('#askNext').scrollIntoView({ block: 'center' }); if (mouse()) taskForm.title.focus({ preventScroll: true }); }
  }

  /* ---------- Yangi lid ---------- */
  function openNewLead() {
    const warn = h('div', { class: 'warnbox', hidden: true });
    const sourceSel = h('select', { name: 'source' }, ['manual', 'instagram', 'call', 'referral'].map((k) => h('option', { value: k }, state.sources[k])));
    const form = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      await submit(false);
    } },
    h('label', null, 'Biznes nomi', h('input', { name: 'name', required: true, maxlength: '300', autocomplete: 'off' })),
    h('div', { class: 'two' },
      h('label', null, 'Telefon', h('input', { name: 'phone', inputmode: 'tel', placeholder: '+998 90 123 45 67' })),
      h('label', null, 'Manba', sourceSel)),
    h('div', { class: 'two' },
      h('label', null, 'Instagram', h('input', { name: 'instagram', placeholder: '@akkaunt' })),
      h('label', null, 'Telegram', h('input', { name: 'telegram', placeholder: '@username' }))),
    h('div', { class: 'two' },
      h('label', null, 'Soha', h('input', { name: 'category', list: 'sectorList', placeholder: 'Kafe, salon, do‘kon…' })),
      h('label', null, 'Viloyat', h('input', { name: 'region', list: 'areaList', placeholder: 'Toshkent shahri' })), groupLists()),
    h('label', null, 'Izoh', h('textarea', { name: 'note', placeholder: 'Nima so‘radi, qayerdan bildi…' })),
    warn,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Qo‘shish'), h('button', { class: 'btn', type: 'button', onclick: () => { draft.clear(); closeDrawer(); } }, 'Bekor qilish')));

    const payload = (force) => ({
      name: form.name.value, phone: form.phone.value, instagram: form.instagram.value, telegram: form.telegram.value,
      category: form.category.value, region: form.region.value, note: form.note.value, source: sourceSel.value, force
    });
    function showDups(list, withForce) {
      warn.hidden = !list.length;
      if (list.some((x) => !x.id)) return warn.replaceChildren('Bu telefon yoki akkaunt bazada bor va sizga biriktirilmagan. Adminga ayting, u mijozni sizga yuboradi.');
      warn.replaceChildren(
        'Bu aloqa bazada bor: ',
        ...list.flatMap((x, i) => [i ? ', ' : '', h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(x.id) }, x.name), ` (${x.value})`]),
        withForce ? h('div', null, h('button', { class: 'btn btn-warn', type: 'button', onclick: () => submit(true) }, 'Baribir yangi mijoz ochish')) : '');
    }
    async function submit(force) {
      const r = await run(() => api('POST', '/leads', payload(force)));
      if (!r) return;
      if (!r.ok && r.duplicates) return showDups(r.duplicates, true);
      draft.clear();
      toast('Mijoz qo‘shildi');
      facets = null;
      refresh();
      return openLead(r.id);
    }
    const draft = keepDraft(form, 'new');
    let timer;
    form.addEventListener('input', (e) => {
      if (!['phone', 'instagram', 'telegram'].includes(e.target.name)) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = new URLSearchParams({ phone: form.phone.value, instagram: form.instagram.value, telegram: form.telegram.value });
        const r = await run(() => api('GET', `/check?${q}`));
        if (r) showDups(r.duplicates, false);
      }, 400);
    });
    openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, 'Yangi mijoz'), form));
    form.name.focus();
  }

  /* ---------- Sozlamalar ---------- */
  async function renderSettings(fresh = () => true) {
    const d = await run(() => api('GET', '/settings'));
    if (!d || !fresh()) return;
    state.users = d.users;
    state.templates = d.templates;
    const admin = state.me.role === 'admin';
    const s = d.sync;
    const userRows = d.users.filter((u) => u.active).map((u) => rowItem({
      name: u.name,
      meta: [u.tg_id < 2 ** 52 ? `Telegram ID: ${u.tg_id}` : null, u.role === 'admin' ? 'Admin' : 'Xodim', u.daily_plan ? `Reja: kuniga ${u.daily_plan} ta qo‘ng‘iroq` : null, u.login ? `Login: ${u.login}` : u.has_password ? null : 'Paroli yo‘q'],
      extra: h('span', { class: 'meta', dataset: { devices: String(u.tg_id) } }),
      side: admin && u.tg_id !== state.me.tg_id ? h('b', null, 'Boshqarish') : u.tg_id === state.me.tg_id ? 'Siz' : null,
      onClick: () => {
        if (!admin || u.tg_id === state.me.tg_id) return;
        openUser(u);
      }
    }));
    // Admin: boshqa foydalanuvchiga login va parol berish yoki uni CRM'dan chiqarish
    const openUser = (u) => {
      const credForm = credentialsForm({ targetId: u.tg_id, login: u.login, submitText: 'Parolni saqlash', onDone: () => {
        toast('Saqlandi. Login va parolni unga o‘zingiz yetkazing.');
        closeDrawer();
        renderSettings();
      } });
      openDrawer(h('div', { class: 'modal' },
        closeBtn(),
        h('h2', null, u.name),
        h('h3', null, 'Login va parol'),
        h('p', { class: 'empty' }, 'Yangi parol saqlansa, uning ochiq sessiyalari yopiladi.'),
        credForm,
        h('h3', null, 'CRM’dan chiqarish'),
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!confirm(`${u.name} CRM’dan chiqarilsinmi? Mijozlari mas’ulsiz qoladi, ochiq vazifalari sizga o‘tadi.`)) return;
          if (await run(() => api('DELETE', `/users/${u.tg_id}`))) { toast('O‘chirildi'); closeDrawer(); renderSettings(); }
        } }, 'Chiqarish')));
    };
    const userForm = admin ? h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const f = e.currentTarget.elements;
      const v = (k) => f.namedItem(k).value.trim();
      const login = v('login').toLowerCase();
      const password = f.namedItem('password').value;
      if (!(await run(() => api('POST', '/users', { name: v('name'), login, password, tg_id: v('tg_id'), role: v('role') })))) return;
      await renderSettings();
      const text = `Miqyos CRM\n${location.origin}\nLogin: ${login}\nParol: ${password}`;
      openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, 'Hisob tayyor'),
        h('p', null, 'Shu ma’lumotni xodimga yuboring. Parol keyin qayta ko‘rsatilmaydi, unutilsa yangisini berasiz.'),
        h('p', { class: 'script creds' }, text),
        h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => copyText(text) }, 'Nusxa olish')),
        h('p', { class: 'empty' }, 'Xodim kirganda bazasi bo‘sh bo‘ladi. Mijozlarni “Baza” bo‘limidan tanlab yuborasiz.')));
    } },
    h('div', { class: 'two' },
      h('label', null, 'Ismi', h('input', { name: 'name', required: true, autocomplete: 'off' })),
      h('label', null, 'Roli', h('select', { name: 'role' }, h('option', { value: 'manager' }, 'Xodim (faqat o‘z mijozlari)'), h('option', { value: 'admin' }, 'Admin (hammasi)')))),
    h('div', { class: 'two' },
      h('label', null, 'Login', h('input', { name: 'login', required: true, minlength: '3', maxlength: '32', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'masalan: dilnoza' })),
      h('label', null, 'Parol (kamida 8 belgi)', h('input', { name: 'password', required: true, minlength: '8', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: newPassword() }))),
    h('label', null, 'Telegram ID (ixtiyoriy)', h('input', { name: 'tg_id', inputmode: 'numeric', autocomplete: 'off', placeholder: '123456789' }), h('span', { class: 'hint' }, 'Berilsa, xodim parolni unutganda Telegram orqali ham kira oladi.')),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Hisob ochish'))) : null;

    const wb = admin ? h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: s.writeback ? true : null, onchange: async (e) => {
        if (await run(() => api('POST', '/settings', { writeback: e.target.checked }))) toast(e.target.checked ? 'Yoqildi' : 'O‘chirildi');
      } }),
      h('span', null, 'Jadvalning Holat ustuniga qaytib yozish', h('br'),
    h('span', { class: 'hint' }, 'Faqat uchta qiymat: “Javob berdi”, “Qo‘shildi”, “Rad etdi”. Shunda follow-up agenti javob bergan bizneslarga eslatma yozmaydi.'))) : null;

    // Tayyor matnlar (admin tahrirlaydi)
    const openTemplate = (t = { title: '', channel: 'message', body: '' }) => {
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        const f = form.elements;
        if (!(await run(() => api('POST', t.id ? `/templates/${t.id}` : '/templates', { title: f.namedItem('title').value, channel: f.namedItem('channel').value, body: f.namedItem('body').value })))) return;
        draft.clear();
        toast('Saqlandi');
        closeDrawer();
        return renderSettings();
      } },
      h('label', null, 'Nomi', h('input', { name: 'title', required: true, maxlength: '100', value: t.title })),
      h('label', null, 'Turi', h('select', { name: 'channel' }, [['call', 'Qo‘ng‘iroqda aytiladi'], ['message', 'Xabar qilib yuboriladi']].map(([v, x]) => h('option', { value: v, selected: v === t.channel ? true : null }, x)))),
      h('label', null, 'Matn', h('textarea', { name: 'body', class: 'tall', required: true, maxlength: '4000' }, t.body), h('span', { class: 'hint' }, '{biznes} o‘rniga biznes nomi, {xodim} o‘rniga xodim ismi qo‘yiladi.')),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash'),
        t.id ? h('button', { class: 'btn btn-warn', type: 'button', onclick: async () => {
          if (!confirm('Bu matn o‘chirilsinmi?')) return;
          if (await run(() => api('DELETE', `/templates/${t.id}`))) { draft.clear(); toast('O‘chirildi'); closeDrawer(); return renderSettings(); }
        } }, 'O‘chirish') : null));
      const draft = keepDraft(form, `tpl:${t.id || 'new'}`);
      openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, t.id ? 'Matnni tahrirlash' : 'Yangi matn'), form));
    };
    const tplSec = admin ? sec('Tayyor matnlar',
      h('ul', { class: 'rows' }, d.templates.map((t) => rowItem({ name: t.title, meta: [t.channel === 'call' ? 'Qo‘ng‘iroqda aytiladi' : 'Xabar'], side: 'Tahrirlash', onClick: () => openTemplate(t) }))),
      h('button', { class: 'btn', type: 'button', onclick: () => openTemplate() }, 'Yangi matn')) : null;

    // Robotlar: vazifani CRM o'zi qo'yadigan qoidalar
    const saveRobot = async (r, change) => {
      if (await run(() => api('POST', '/settings', { robot: { id: r.id, ...change } }))) toast('Saqlandi');
      else renderSettings();
    };
    const planSec = admin ? sec('Kunlik reja',
      h('p', null, 'Har kishi kuniga nechta qo‘ng‘iroq qilishi kerak. “Qo‘ng‘iroqlar” va “Hisobot”da nechtasi bajarilgani ko‘rinadi. 0: reja yo‘q. Yakshanba va dam olish kunlari hisobga olinmaydi.'),
      d.users.filter((u) => u.active).map((u) => h('div', { class: 'form' }, h('label', { class: 'robot-days' }, h('b', { class: 'plan-name' }, u.name),
        h('input', { type: 'number', min: '0', max: '500', value: String(u.daily_plan || 0), 'aria-label': `${u.name}: kunlik reja`, onchange: async (e) => {
          if (await run(() => api('POST', '/settings', { plan: { tg_id: u.tg_id, calls: Number(e.target.value) } }))) toast('Saqlandi');
          else renderSettings();
        } }), ' ta')))) : null;
    const robotSec = admin && d.robots ? sec('Avtomatik vazifalar (robotlar)',
      h('p', null, `Har ish kuni ertalab CRM mijozlarni tekshiradi va kerak bo‘lsa vazifani o‘zi qo‘yadi. Vazifa mas’ul xodimga, mas’ul bo‘lmasa sizga tushadi (“Operator” yoqilgan bo‘lsa, navbati bilan operatorga). Bir odamda bajarilmagan robot vazifasi ${d.robots.cap} taga yetsa, yangisi qo‘yilmaydi (sinovi tugayotganlardan tashqari).`),
      h('div', { class: 'robots' }, d.robots.rules.map((r) => h('div', { class: 'form robot' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.on ? true : null, onchange: (e) => saveRobot(r, { on: e.target.checked }) }), h('span', null, h('b', null, r.label), h('br'), h('span', { class: 'hint' }, r.hint))),
        h('label', { class: 'robot-days' }, h('input', { type: 'number', min: '1', max: String(r.max), value: String(r.days), 'aria-label': `${r.label}: necha kun`, onchange: (e) => saveRobot(r, { days: Number(e.target.value) }) }), ' kun')))),
      h('p', { class: 'empty' }, d.robots.last ? `Oxirgi tekshiruv: ${fmtWhen(d.robots.last.at)}, ${d.robots.last.count} ta vazifa qo‘yildi.` : 'Hali ishlamagan. Birinchi tekshiruv keyingi ish kuni 09:00 dan keyin.')) : null;

    // Operator: har kuni mijoz avtomatik yuborilishi va haq shartlari
    const today = new Date((nowSec() + 5 * 3600) * 1000).toISOString().slice(0, 10);
    const operatorForm = (u) => {
      const o = d.operators.find((x) => x.tg_id === u.tg_id);
      const input = (name, label, attrs, hint) => h('label', null, label, h('input', { name, ...attrs }), hint ? h('span', { class: 'hint' }, hint) : null);
      const send = async (change, msg) => {
        if (!(await run(() => api('POST', '/settings', { operator: { tg_id: u.tg_id, ...change } })))) return;
        toast(msg);
        return renderSettings();
      };
      // Soha va viloyat faqat sovuq baza navbatini belgilaydi
      const pick = (name, label, list, value) => h('label', null, label, h('select', { name, onchange: () => showLeft() }, h('option', { value: '' }, 'Farqi yo‘q'), list.map((x) => h('option', { value: x.id, selected: x.id === value ? true : null }, x.label))));
      const left = h('p', { class: 'hint', role: 'status' });
      const showLeft = () => {
        const [sector, area] = ['sector', 'area'].map((k) => form.elements.namedItem(k).value);
        const n = d.cold.filter((x) => (!sector || x.sector === sector) && (!area || x.area === area)).reduce((a, x) => a + x.n, 0);
        left.textContent = `Telefoni bor bo‘sh mijoz: ${n} ta.${sector || area ? ' Botdan kelganlar baribir birinchi beriladi. Tanlanganlar tugasa, boshqalaridan to‘ldiriladi.' : ''}`;
      };
      const form = h('form', { class: 'form', onsubmit: (e) => {
        e.preventDefault();
        const v = (k) => form.elements.namedItem(k).value;
        return send({ auto_leads: Number(v('auto_leads')), starts: v('starts'), ends: v('ends'), bonus: v('bonus'), pay_until: v('pay_until'), sector: v('sector'), area: v('area') }, 'Saqlandi');
      } },
      input('auto_leads', 'Har ish kuni nechta mijoz', { type: 'number', min: '0', max: '50', required: true, value: String(o ? o.auto_leads : 10) }, '0: yuborilmaydi, faqat haq hisoblanadi.'),
      h('div', { class: 'two' }, pick('sector', 'Avval qaysi soha', state.sectors, o?.sector), pick('area', 'Avval qaysi viloyat', state.areas, o?.area)),
      left,
      h('div', { class: 'two' },
        input('starts', 'Boshlanish kuni', { type: 'date', required: true, value: o?.starts || today }),
        input('ends', 'Oxirgi kuni', { type: 'date', value: o?.ends || '' }, 'Bo‘sh: muddatsiz.')),
      h('div', { class: 'two' },
        input('bonus', 'Har faol biznes uchun (so‘m)', { inputmode: 'numeric', required: true, autocomplete: 'off', value: String(o ? o.bonus : 10000) }),
        input('pay_until', 'Foiz: shu kungacha to‘lasa', { type: 'date', value: o?.pay_until || '' }, 'Bo‘sh: xodim ishlab turgan davrda.')),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, o ? 'Saqlash' : 'Yoqish'),
        o ? h('button', { class: 'btn', type: 'button', onclick: () => { if (confirm(`${u.name}: mijoz yuborish to‘xtaydi va haq hisobi yashiriladi. Davom etamizmi?`)) return send({ remove: true }, 'O‘chirildi'); } }, 'Shartni o‘chirish') : null));
      showLeft();
      const last = o?.last_at ? `Oxirgi yuborish: ${fmtWhen(o.last_at)}, ${o.last_count} ta mijoz.` : o?.auto_leads ? 'Hali yuborilmagan.' : null;
      return fold(u.name, !o ? 'yoqilmagan' : o.auto_leads ? [`kuniga ${o.auto_leads} ta mijoz`, groupLabel(state.sectors, o.sector), groupLabel(state.areas, o.area)].filter(Boolean).join(', ') : 'faqat haq hisobi', Boolean(o), last ? h('p', { class: 'empty' }, last) : null, form);
    };
    const managers = d.users.filter((u) => u.active && u.role === 'manager');
    const operatorSec = admin && d.operators ? sec('Operator',
      h('p', null, 'Har ish kuni 09:00 dan keyin CRM operatorga mijozni o‘zi yuboradi: avval botda ro‘yxatdan o‘tganlar, keyin telefoni bor sovuq baza. Hali gaplashilmagan mijozlari shu songacha to‘ldiriladi, shuning uchun ishlanmaganlari ustiga yig‘ilib ketmaydi. Egasiz bizneslarning robot vazifalari ham sizga emas, mijoz bilan birga operatorga boradi.'),
      h('p', null, 'Haqi “Hisobot” bo‘limida ko‘rinadi: operatorga faqat o‘ziniki.'),
      managers.length ? managers.map(operatorForm) : h('p', { class: 'empty' }, 'Avval “Foydalanuvchilar” bo‘limida xodim qo‘shing.')) : null;

    // Dam olish kunlari: rasmiylari tayyor, hayit kunlarini admin qo'shadi
    const weekday = (ymd) => ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'][new Date(ymd).getUTCDay()];
    const saveDay = async (day, msg) => {
      const r = await run(() => api('POST', '/settings', { day_off: day }));
      if (!r) return;
      state.daysOff = r.days_off;
      toast(msg);
      return renderSettings();
    };
    const dayForm = h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      return saveDay({ date: dayForm.elements.namedItem('date').value, label: dayForm.elements.namedItem('label').value }, 'Qo‘shildi');
    } },
    h('div', { class: 'two' },
      h('label', null, 'Sana', h('input', { name: 'date', type: 'date', required: true, min: today })),
      h('label', null, 'Nomi', h('input', { name: 'label', maxlength: '60', placeholder: 'Ramazon hayiti' }))),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Qo‘shish')));
    const dayAction = (x) => (x.work ? 'Dam olamiz' : x.own ? 'O‘chirish' : 'Ishlaymiz');
    const daysSec = admin ? sec('Dam olish kunlari',
      h('p', null, 'Bu kunlarda va yakshanbada CRM operatorga mijoz yubormaydi, robotlar vazifa qo‘ymaydi, kunlik reja va soatlik hisobot bo‘lmaydi. Vazifani qo‘lda istalgan kunga qo‘yish mumkin.'),
      h('p', null, 'Ramazon va Qurbon hayiti kunlari oldindan aniq bo‘lmaydi. E’lon qilingach, shu yerga o‘zingiz qo‘shing.'),
      dayForm,
      h('ul', { class: 'rows days-off' }, state.daysOff.filter((x) => !x.sunday || x.own).map((x) => h('li', { class: x.work ? 'is-work' : null },
        h('span', null, h('b', null, `${fmtDay(x.date)}, ${weekday(x.date)}`), h('span', { class: 'muted' }, x.work ? `${x.label}: ishlaymiz` : x.label)),
        h('button', { class: 'btn', type: 'button', 'aria-label': `${fmtDay(x.date)}: ${dayAction(x)}`, onclick: () => saveDay({ date: x.date, ...(x.own ? { reset: true } : { work: true }) }, 'Saqlandi') }, dayAction(x)))))) : null;

    const tabs = [
      admin && ['xodimlar', 'Foydalanuvchilar', sec('Foydalanuvchilar', h('ul', { class: 'rows' }, userRows), fold('Yangi xodim qo‘shish', null, false, userForm))],
      ['eslatma', 'Eslatmalar', sec('Eslatmalar', h('p', null, 'Vazifa vaqtidan 20 daqiqa oldin CRM sahifasida eslatma va ovoz chiqadi. Bildirishnoma yoqilsa, CRM yopiq bo‘lsa ham telefon yoki kompyuterda chiqadi.'), pushBox(), h('div', { id: 'devBox' }))],
      operatorSec && ['operator', 'Operator', operatorSec],
      planSec && ['reja', 'Kunlik reja', planSec],
      daysSec && ['dam', 'Dam olish kunlari', daysSec],
      robotSec && ['robotlar', 'Avtomatik vazifalar', robotSec],
      admin && ['matnlar', 'Tayyor matnlar', tplSec],
      admin && ['jadval', 'Agentlar jadvali', sec('Agentlar jadvali',
        h('dl', { class: 'kv' },
          h('dt', null, 'Oxirgi sinxron'), h('dd', null, s.sheet_synced_at ? `${fmtWhen(s.sheet_synced_at)} (${ago(s.sheet_synced_at)})` : 'Hali bo‘lmagan'),
          h('dt', null, 'Qatorlar'), h('dd', null, String(s.sheet_rows_total)),
          h('dt', null, 'Botdan olingan'), h('dd', null, s.bot_pulled_at ? ago(s.bot_pulled_at) : 'Hali yo‘q')),
        s.sheet_stale ? h('p', { class: 'warnbox' }, 'Sinxron bir soatdan beri bo‘lmagan. Jadvalda Kengaytmalar → Apps Script → Triggerlar bo‘limida syncCrm triggeri borligini tekshiring.') : null,
        wb)],
      admin && ['eksport', 'Eksport', sec('Eksport', h('p', null, 'To‘liq zaxira uchun uchala faylni ham yuklab oling. Excel’da ochiladi (CSV).'), h('div', { class: 'actions' },
        h('a', { class: 'btn', href: '/api/export.csv' }, 'Mijozlar'), h('a', { class: 'btn', href: '/api/export.csv?tur=tarix' }, 'Tarix'), h('a', { class: 'btn', href: '/api/export.csv?tur=vazifalar' }, 'Vazifalar')))],
      ['hisob', 'Hisob', sec('Hisob', h('p', null, `${state.me.name} · ${state.me.role === 'admin' ? 'Admin' : 'Xodim'}${state.me.login ? ` · login: ${state.me.login}` : ''}`),
        fold('Login yoki parolni o‘zgartirish', null, false,
          credentialsForm({ login: state.me.login, onDone: (r) => { state.me.login = r.login; toast('Saqlandi. Boshqa qurilmalardagi sessiyalar yopildi.'); renderSettings(); } })),
        h('div', { class: 'logout' }, h('button', { class: 'btn', type: 'button', onclick: async () => { await fetch('/api/logout', { method: 'POST' }); state.me = null; drafts.clear(); renderLogin(); } }, 'Hisobdan chiqish')))]
    ].filter(Boolean);
    const body = h('div', { class: 'set-body' });
    const show = (id) => {
      state.setTab = id;
      body.replaceChildren(tabs.find((t) => t[0] === id)[2]);
      drawPushBox();
    };
    if (!tabs.some((t) => t[0] === state.setTab)) state.setTab = tabs[0][0];
    view.replaceChildren(pageHead('Sozlamalar'), h('div', { class: 'settings' }, choice('set-nav', null, tabs.map(([id, label]) => [id, label]), state.setTab, show), body));
    show(state.setTab);
  }

  const newPassword = () => [...crypto.getRandomValues(new Uint8Array(10))].map((n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('');

  /* ---------- Eslatmalar: CRM sahifasining o'zida ---------- */
  // Har 30 soniyada (va sahifaga qaytganda) vazifalar so'raladi. Eslatma alohida oynada chiqadi: ochiq karta va
  // yozilayotgan matnga tegmaydi. "Tushundim" bosilmaguncha turadi, sahifa yangilansa ham qaytadi.
  const reminders = $('#reminders');
  const TITLE = document.title;
  const alerted = new Set();
  let pollSeq = 0;
  const canNotify = () => typeof Notification === 'function';

  /* Push: CRM yopiq bo'lsa ham eslatma (public/sw.js). iPhone'da faqat bosh ekranga qo'shilgan CRM'da ishlaydi. */
  const canPush = () => Boolean(state.pushKey) && canNotify() && 'serviceWorker' in navigator && 'PushManager' in window;
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const swReady = 'serviceWorker' in navigator ? navigator.serviceWorker.register('/sw.js').catch(() => null) : Promise.resolve(null);
  let pushOn = null; // shu qurilmaning obuna manzili
  async function subscribePush() {
    if (!(await swReady)) throw new Error('Brauzer bildirishnomaga ruxsat bermadi');
    const reg = await navigator.serviceWorker.ready;
    const opts = { userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(state.pushKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) };
    let sub;
    try {
      sub = await reg.pushManager.subscribe(opts);
    } catch (e) {
      // Kalit almashgan bo'lsa, eski obuna bekor qilinib, qaytadan olinadi
      const old = await reg.pushManager.getSubscription();
      if (!old) throw new Error('Bildirishnoma yoqilmadi. Internetni tekshirib, qayta urinib ko‘ring.', { cause: e });
      await old.unsubscribe();
      sub = await reg.pushManager.subscribe(opts);
    }
    await api('POST', '/push', { endpoint: sub.endpoint });
    pushOn = sub.endpoint;
  }
  const pushOff = () => { try { return localStorage.getItem('crm-push') === 'off'; } catch { return false; } };
  const setPushOff = (off) => { try { if (off) localStorage.setItem('crm-push', 'off'); else localStorage.removeItem('crm-push'); } catch { /* xotira yopiq */ } };
  // Har ochilganda obuna joriy sessiyaga bog'lanadi (chiqib, qayta kirilgan bo'lishi mumkin)
  async function syncPush() {
    pushOn = null;
    if (!canPush() || Notification.permission !== 'granted' || pushOff()) return;
    try { await subscribePush(); } catch { return; }
    reminders.querySelector('.push-ask')?.remove();
    if (/^#\/sozlamalar/.test(location.hash) && drawer.hidden) drawPushBox();
  }
  async function enablePush() {
    // Ruxsat bosilgan zahoti so'raladi: iPhone kechiksa rad etadi
    const p = await Notification.requestPermission();
    if (p !== 'granted') return toast('Ruxsat berilmadi. Brauzer sozlamalarida CRM uchun bildirishnomani yoqing.');
    setPushOff(false);
    if (!(await run(async () => { await subscribePush(); return true; }))) return;
    toast('Yoqildi. CRM yopiq bo‘lsa ham eslatma chiqadi.');
    reminders.querySelector('.push-ask')?.remove();
    drawPushBox();
  }
  async function disablePush() {
    const endpoint = pushOn;
    if (!(await run(() => api('POST', '/push/off', { endpoint })))) return;
    setPushOff(true);
    pushOn = null;
    const reg = await swReady;
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
    toast('Shu qurilmada o‘chirildi');
    drawPushBox();
  }
  function pushBox() {
    const btn = (cls, label, fn) => h('button', { class: cls, type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } finally { b.disabled = false; } } }, label);
    const box = (...kids) => h('div', { id: 'pushBox' }, ...kids);
    if (!state.pushKey) return box(h('p', { class: 'empty' }, 'CRM yopiq paytdagi bildirishnoma hali sozlanmagan. CRM brauzerda ochiq tursin.'));
    if (!canPush()) {
      return box(h('p', { class: 'warnbox' }, isIos
        ? 'iPhone’da: Safari’da CRM’ni oching, “Ulashish” → “Bosh ekranga qo‘shish” ni bosing. Keyin CRM’ni yangi belgidan ochib kiring va shu yerda bildirishnomani yoqing (iOS 16.4 yoki yangiroq).'
        : 'Bu brauzer CRM yopiq paytdagi bildirishnomani qo‘llamaydi. Chrome’da oching.'));
    }
    if (Notification.permission === 'denied') return box(h('p', { class: 'warnbox' }, 'Bildirishnoma brauzerda taqiqlangan. Manzil qatoridagi belgini bosib, CRM uchun “Bildirishnomalar”ga ruxsat bering va sahifani yangilang.'));
    if (!pushOn) return box(h('p', null, 'Har qurilmada bir marta yoqiladi.'), h('div', { class: 'actions' }, btn('btn btn-primary', 'Bildirishnomani yoqish', enablePush)));
    return box(h('p', null, 'Shu qurilmada yoqilgan: CRM yopiq bo‘lsa ham eslatma chiqadi.'),
      h('div', { class: 'actions' },
        btn('btn', 'Sinov xabari', async () => { if (await run(() => api('POST', '/push/test', { endpoint: pushOn }))) toast('Yuborildi. Bildirishnoma bir necha soniyada chiqadi.'); }),
        btn('btn-link', 'O‘chirish', disablePush)));
  }
  const drawPushBox = () => { $('#pushBox')?.replaceWith(pushBox()); drawDevices(); };
  // Ulangan qurilmalar: o'ziniki "Eslatmalar"da, admin uchun xodimlarniki "Foydalanuvchilar" qatorida
  async function drawDevices() {
    if (!$('#devBox') && !$('[data-devices]')) return;
    const d = await api('GET', '/push/devices').catch(() => null);
    if (!d || !state.me) return;
    const mine = d.devices.filter((x) => x.tg_id === state.me.tg_id);
    $('#devBox')?.replaceChildren(h('h3', null, 'Ulangan qurilmalar'), mine.length
      ? h('ul', { class: 'rows' }, mine.map((x) => h('li', null, h('div', { class: 'row r-plain still' }, h('span', { class: 'name' }, x.name), h('span', { class: 'meta' }, `CRM oxirgi ochilgan: ${fmtWhen(x.seen_at)}`), h('span', { class: 'side' }, x.here ? 'Shu qurilma' : null)))))
      : h('p', { class: 'empty' }, 'Hali birorta qurilma ulanmagan: CRM yopiq bo‘lsa eslatma kelmaydi.'));
    document.querySelectorAll('[data-devices]').forEach((el) => {
      const names = d.devices.filter((x) => String(x.tg_id) === el.dataset.devices).map((x) => x.name);
      el.textContent = names.length ? `Bildirishnoma: ${names.join('; ')}` : 'Bildirishnoma ulanmagan';
    });
  }
  // Bildirishnomadan ochilgan mijoz: eslatma ko'rildi deb belgilanadi
  function openPushed(lead, task) {
    if (task) api('POST', '/due/ack', { ids: [task] }).then(poll).catch(() => null);
    return openLead(lead);
  }
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (!e.data?.open || !state.me?.has_password) return;
    if (e.data.lead) return openPushed(Number(e.data.lead), Number(e.data.task));
    if (e.data.panel) showPanel(true);
    poll();
  });
  // Boshqa joyda ko'rilgan eslatmaning bildirishnomasi ekranda qolib ketmasin
  async function closeOldNotes(d) {
    const reg = canPush() && Notification.permission === 'granted' && (await swReady);
    if (!reg) return;
    const live = new Set(d.reminders.map((r) => `t:${r.id}:${r.due_at}`));
    if (d.new_leads) live.add('new');
    if (d.reminders.length) live.add('sum');
    for (const n of await reg.getNotifications()) if ((['new', 'sum'].includes(n.tag) || n.tag.startsWith('t:')) && !live.has(n.tag)) n.close();
  }
  let audio = null;
  // Brauzer ovozga faqat foydalanuvchi sahifani bir marta bosgandan keyin ruxsat beradi
  document.addEventListener('pointerdown', () => {
    try { audio = audio || new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch { /* ovozsiz */ }
  });
  function beep() {
    if (!audio || audio.state !== 'running') return;
    [0, 0.25, 0.5].forEach((d, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = [660, 880, 990][i];
      g.gain.setValueAtTime(0.18, audio.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + d + 0.22);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + d);
      o.stop(audio.currentTime + d + 0.23);
    });
  }
  function systemNote(title, body, onclick) {
    // Push yoqilgan bo'lsa, bildirishnomani fon skripti ko'rsatadi (ikki marta chiqmasin)
    if (pushOn || !canNotify() || Notification.permission !== 'granted' || document.hasFocus()) return;
    try {
      const n = new Notification(title, { body });
      n.onclick = () => { window.focus(); n.close(); onclick(); };
    } catch { /* Android Chrome bunga ruxsat bermaydi, sahifadagi eslatma yetarli */ }
  }
  function notifyBtn() {
    if (!canPush() || pushOn || Notification.permission !== 'default') return null;
    return h('button', { class: 'btn-link push-ask', type: 'button', onclick: enablePush }, 'CRM yopiq bo‘lsa ham eslatilsin');
  }
  function stopReminders() {
    pollSeq += 1;
    alerted.clear();
    due = null;
    showPanel(false);
    hidePopup();
    bell.hidden = true;
    reminders.replaceChildren();
    reminders.dataset.key = '';
    document.title = TITLE;
  }
  const leftText = (ts, at) => {
    const m = Math.ceil((ts - at) / 60);
    if (m > 0) return `${m} daqiqa qoldi`;
    return m > -60 ? 'Vaqti keldi' : 'Vaqti o‘tdi';
  };
  async function poll() {
    if (!state.me?.has_password) return;
    const my = ++pollSeq;
    const d = await api('GET', '/due').catch(() => null); // aloqa uzilsa, keyingi safar
    if (d && my === pollSeq && state.me) { drawReminders(d); closeOldNotes(d).catch(() => null); }
  }
  /* Tepadagi qo'ng'iroqcha: hamma eslatma bitta ro'yxatda. Yangisi kelganda tepada bitta kichik oyna chiqib, o'zi yopiladi;
     ko'rilmaguncha qo'ng'iroqchadagi son turadi. */
  const bell = $('#bell');
  const popup = $('#popup');
  const POPUP_SEC = 15;
  let due = null; // oxirgi /due javobi
  let popupTimer = null;
  const noteKey = (r) => `${r.id}:${r.due_at}`;
  const hhmm = (ts) => new Date((ts + TZ) * 1000).toISOString().slice(11, 16);
  const ackDue = async (body) => { if (await run(() => api('POST', '/due/ack', body))) await poll(); };
  const openFrom = (r) => { showPanel(false); hidePopup(); ackDue({ ids: [r.id] }); return openLead(r.lead_id); };
  const showNew = () => {
    showPanel(false);
    hidePopup();
    ackDue({ leads_at: due.at });
    facets = null;
    hideDrawer();
    history.replaceState(null, '', '#/bugun');
    window.scrollTo(0, 0);
    return route();
  };
  function showPanel(on) {
    if (on) hidePopup();
    reminders.hidden = !on;
    bell.setAttribute('aria-expanded', String(on));
  }
  function hidePopup() {
    clearInterval(popupTimer);
    popup.hidden = true;
    popup.dataset.keys = '';
  }
  // Karta ochiq paytda tepadagi qo'ng'iroqcha uning ostida qoladi: ro'yxat karta sarlavhasidan ham ochiladi
  const bellMini = () => h('button', { class: 'icon-btn bell-mini', type: 'button', hidden: true, onclick: (e) => { e.stopPropagation(); showPanel(reminders.hidden); } }, icon('bell'), h('span', { class: 'badge' }));
  function drawMini() {
    const mini = drawer.querySelector('.bell-mini');
    if (!mini) return;
    mini.hidden = $('#bellCount').hidden;
    mini.querySelector('.badge').textContent = $('#bellCount').textContent;
    mini.setAttribute('aria-label', bell.getAttribute('aria-label') || 'Eslatmalar');
  }
  function drawPanel(d) {
    const n = d.reminders.length + (d.new_leads ? 1 : 0);
    // O'zgarish bo'lmasa qayta chizilmaydi: bosilayotgan tugma ostidan chiqib ketmasin
    const key = JSON.stringify([d.new_leads, d.reminders.map((r) => [noteKey(r), r.title, r.note, leftText(r.due_at, d.at)])]);
    if (key === reminders.dataset.key) return;
    const scroll = reminders.querySelector('.notes')?.scrollTop || 0;
    reminders.dataset.key = key;
    // Eng yaqini tepada, bir soatdan ko'p kechikkanlar pastda (yangisi oldin)
    const old = d.reminders.filter((r) => r.due_at < d.at - 3600).reverse();
    const items = [...d.reminders.filter((r) => r.due_at >= d.at - 3600), ...old].map((r) => h('li', { class: r.due_at <= d.at ? 'note late' : 'note' },
      h('button', { class: 'note-open', type: 'button', onclick: () => openFrom(r) },
        h('span', { class: 'note-time' }, h('b', null, hhmm(r.due_at)), h('span', null, r.due_at < d.at - 3600 ? ago(r.due_at) : leftText(r.due_at, d.at))),
        h('span', { class: 'note-main' },
          h('b', null, r.title),
          h('span', { class: 'note-lead' }, [shortName(r.lead_name), firstPhone(r.phones)].filter(Boolean).join(' · ')),
          r.note ? h('span', { class: 'note-text' }, r.note) : null)),
      h('button', { class: 'icon-btn note-ok', type: 'button', title: 'Tushundim', 'aria-label': `Tushundim: ${r.title}, ${shortName(r.lead_name)}`, onclick: () => ackDue({ ids: [r.id] }) }, icon('check'))));
    if (d.new_leads) {
      items.unshift(h('li', { class: 'note new' }, h('button', { class: 'note-open', type: 'button', onclick: showNew },
        h('span', { class: 'note-time' }, h('b', null, `+${d.new_leads}`), h('span', null, 'yangi')),
        h('span', { class: 'note-main' }, h('b', null, `Sizga ${d.new_leads} ta mijoz yuborildi`), h('span', { class: 'note-lead' }, 'Ko‘rish uchun bosing')))));
    }
    reminders.replaceChildren(...[
      h('div', { class: 'notes-head' }, h('h2', null, 'Eslatmalar'),
        n > 1 ? h('button', { class: 'btn-link', type: 'button', onclick: () => ackDue({ ids: d.reminders.map((r) => r.id), leads_at: d.at }) }, 'Hammasini tushundim') : null),
      n ? h('ul', { class: 'notes' }, items) : h('p', { class: 'empty' }, 'Yangi eslatma yo‘q. Vazifa vaqtidan 20 daqiqa oldin shu yerda chiqadi.'),
      notifyBtn()
    ].filter(Boolean));
    if (n) reminders.querySelector('.notes').scrollTop = scroll;
  }
  // Bitta oyna: bitta eslatma bo'lsa o'zi, ko'p bo'lsa jami soni va eng yaqin uchtasi
  function drawPopup(d, fresh, isNew) {
    if (!reminders.hidden) return;
    const n = fresh.length + (isNew ? 1 : 0);
    const one = n === 1 ? fresh[0] : null;
    const btn = (cls, label, fn) => h('button', { class: `btn ${cls}`, type: 'button', onclick: fn }, label);
    popup.replaceChildren(...[
      h('div', { class: 'popup-head' }, h('b', null, one ? `${leftText(one.due_at, d.at)} · ${hhmm(one.due_at)}` : n === 1 ? 'Yangi mijozlar' : `${n} ta eslatma`),
        h('button', { class: 'icon-btn popup-x', type: 'button', 'aria-label': 'Yopish', onclick: hidePopup }, icon('x'))),
      one ? h('p', { class: 'popup-title' }, one.title) : null,
      one ? h('p', null, [shortName(one.lead_name), firstPhone(one.phones)].filter(Boolean).join(' · ')) : null,
      one?.note ? h('p', { class: 'note-text' }, one.note) : null,
      isNew ? h('p', { class: n === 1 ? 'popup-title' : null }, `Sizga ${d.new_leads} ta mijoz yuborildi`) : null,
      ...(one ? [] : [...fresh.filter((r) => r.due_at >= d.at - 3600), ...fresh.filter((r) => r.due_at < d.at - 3600).reverse()].slice(0, 3).map((r) => h('p', { class: 'popup-line' }, h('b', null, hhmm(r.due_at)), ` ${r.title}: ${shortName(r.lead_name)}`))),
      h('div', { class: 'actions' }, one
        ? [btn('btn-primary', 'Mijozni ochish', () => openFrom(one)), btn('', 'Tushundim', () => { hidePopup(); ackDue({ ids: [one.id] }); })]
        : n === 1 ? btn('btn-primary', 'Ko‘rish', showNew) : btn('btn-primary', 'Hammasini ko‘rish', (e) => { e.stopPropagation(); showPanel(true); }))
    ].filter(Boolean));
    popup.dataset.keys = JSON.stringify([...fresh.map(noteKey), ...(isNew ? ['new'] : [])]);
    popup.hidden = false;
    clearInterval(popupTimer);
    // Vaqt faqat sahifa ko'rinib turganda va sichqoncha ustida bo'lmaganda sanaladi.
    // Mijoz kartasi ochiq bo'lsa qo'ng'iroqcha uning ostida qoladi, shuning uchun oyna yopilmay turadi
    let left = POPUP_SEC;
    popupTimer = setInterval(() => { if (!document.hidden && drawer.hidden && !popup.matches(':hover, :focus-within') && (left -= 1) <= 0) hidePopup(); }, 1000);
  }
  function drawReminders(d) {
    due = d;
    setBadge(d.due);
    const n = d.reminders.length + (d.new_leads ? 1 : 0);
    document.title = n ? `(${n}) Eslatma · ${TITLE}` : TITLE;
    bell.hidden = false;
    bell.classList.toggle('on', n > 0);
    bell.setAttribute('aria-label', n ? `Eslatmalar: ${n} ta` : 'Eslatmalar');
    $('#bellCount').hidden = !n;
    $('#bellCount').textContent = d.reminders.length >= 20 ? '20+' : String(n);
    drawMini();
    drawPanel(d);
    // Oynadagi eslatmalar boshqa joyda ko'rib bo'lingan bo'lsa, oyna ham yopiladi
    if (!popup.hidden) {
      const live = new Set([...d.reminders.map(noteKey), ...(d.new_leads ? ['new'] : [])]);
      if (!JSON.parse(popup.dataset.keys).some((k) => live.has(k))) hidePopup();
    }
    const fresh = d.reminders.filter((r) => !alerted.has(noteKey(r)));
    const newKey = d.new_leads ? `new:${d.new_leads}` : null;
    const isNew = Boolean(newKey) && !alerted.has(newKey);
    if (!d.new_leads) for (const k of alerted) if (k.startsWith('new:')) alerted.delete(k);
    if (!fresh.length && !isNew) return;
    fresh.forEach((r) => alerted.add(noteKey(r)));
    if (isNew) alerted.add(newKey);
    drawPopup(d, fresh, isNew);
    beep();
    if (fresh.length === 1) systemNote(`${leftText(fresh[0].due_at, d.at)}: ${fresh[0].title}`, [fresh[0].lead_name, fresh[0].note].filter(Boolean).join('\n'), () => openFrom(fresh[0]));
    else if (fresh.length) systemNote(`${fresh.length} ta eslatma`, 'Ko‘rish uchun bosing', () => showPanel(true));
    if (isNew) systemNote('Yangi mijozlar', `Sizga ${d.new_leads} ta mijoz yuborildi`, showNew);
  }
  bell.addEventListener('click', () => { const on = reminders.hidden; showPanel(on); if (on) poll(); });
  document.addEventListener('click', (e) => { if (!reminders.hidden && e.target.isConnected && !reminders.contains(e.target) && !bell.contains(e.target)) showPanel(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || reminders.hidden) return;
    e.stopImmediatePropagation();
    showPanel(false);
    (drawer.hidden ? bell : drawer).focus();
  }, true);
  window.addEventListener('hashchange', () => showPanel(false));
  setInterval(poll, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('online', poll);

  /* ---------- Ishga tushirish ---------- */
  async function boot() {
    let me;
    try {
      me = await api('GET', '/me');
    } catch (e) {
      if (e.message === 'login') return;
      view.replaceChildren(h('div', { class: 'blank' }, h('h2', null, 'CRM ochilmadi'), h('p', null, e.message), h('button', { class: 'btn btn-primary', type: 'button', onclick: boot }, 'Qayta urinish')));
      return;
    }
    state.me = me.user;
    state.users = me.users;
    state.stages = me.stages;
    state.sources = me.sources;
    state.outcomes = me.outcomes;
    state.lostCodes = me.lost_codes;
    state.templates = me.templates;
    state.pushKey = me.push_key;
    state.sectors = me.sectors;
    state.areas = me.areas;
    state.daysOff = me.days_off;
    try { state.who = localStorage.getItem('crm-who'); } catch { /* xotira yopiq */ }
    if (state.who && !['me', 'all'].includes(state.who) && !(state.me.role === 'admin' && userName(state.who))) state.who = null;
    if (!state.me.has_password) return renderSetPassword();
    shell(true);
    // Bildirishnoma bosilib ochilgan: mijoz kartasi (kirish so'ralgan bo'lsa ham, kirgandan keyin)
    const want = location.hash.match(/[?&]lead=(\d+)(?:&task=(\d+))?/);
    const wantPanel = /[?&]eslatma=1/.test(location.hash);
    if (want || wantPanel) history.replaceState(null, '', '#/bugun');
    if (!location.hash) location.hash = '#/bugun';
    route();
    if (want) openPushed(Number(want[1]), Number(want[2]));
    if (wantPanel) showPanel(true);
    syncPush();
  }
  $('#addLead').addEventListener('click', openNewLead);
  window.addEventListener('hashchange', () => { hideDrawer(); route(); });
  if (history.state?.drawer) history.replaceState(null, '');
  boot();
})();
