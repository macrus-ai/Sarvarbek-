// Miqyos CRM interfeysi. Hamma matn textContent orqali (innerHTML yo'q): lid ma'lumoti ishonchsiz
// (bot foydalanuvchisi yozgan nom, agent internetdan olgan matn). Havola faqat http(s) bo'lsa bosiladi.
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const drawer = $('#drawer');
  const scrim = $('#scrim');
  const state = { me: null, users: [], stages: [], sources: {}, outcomes: [], lostCodes: {}, templates: [], base: { q: '', page: 0 }, queue: { source: null, region: '' }, who: null, period: 'today', pipeFilter: null, mobileStage: null, openId: null };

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

  const stageLabel = (id) => state.stages.find((s) => s.id === id)?.label || id;
  const isManual = (id) => Boolean(state.stages.find((s) => s.id === id)?.manual);
  const outcomeLabel = (id) => state.outcomes.find((o) => o.id === id)?.label || '';
  const userName = (id) => state.users.find((u) => u.tg_id === Number(id))?.name || '';

  function stageTag(stage) {
    const cls = { paid: 'green', ending: 'red', lost: 'red', registered: 'blue', active: 'blue' }[stage] || '';
    return h('span', { class: `tag ${cls}` }, stageLabel(stage));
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
    // Kechikib kelgan eski javob yangi sahifa ustiga chizilmasin
    const my = ++routeSeq;
    if (name !== 'bugun') api('GET', '/due').then((d) => setBadge(d.due)).catch(() => {});
    return fn(() => my === routeSeq && Boolean(state.me));
  }
  const refresh = () => route();

  /* ---------- Kirish ---------- */
  function renderLogin() {
    $('#tabs').hidden = true;
    $('#addLead').hidden = true;
    $('#meLink').hidden = true;
    hideDrawer();

    // 1. Login va parol (asosiy)
    const loginIn = h('input', { name: 'login', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
    const passIn = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const passNote = h('p', { class: 'warnbox', hidden: true });
    const passForm = h(
      'form',
      {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          const btn = passForm.querySelector('button');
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
      h('label', null, 'Parol', passIn),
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
          h('h1', null, 'Kirish'),
          passForm,
          h('details', { class: 'tg-login' },
            h('summary', null, 'Birinchi marta kiryapsizmi yoki parolni unutdingizmi?'),
            h('p', null, '@miqyosbot sizga bir martalik kirish tugmasini yuboradi. Kirgach, login va parolingizni o‘rnatasiz. Botda /start bosilgan bo‘lishi kerak.'),
            form)))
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
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, submitText)));
    return form;
  }

  // Telegram orqali kirgan, lekin paroli yo'q foydalanuvchi: avval login va parol o'rnatadi
  function renderSetPassword() {
    $('#tabs').hidden = true;
    $('#addLead').hidden = true;
    $('#meLink').hidden = true;
    const form = credentialsForm({ submitText: 'Saqlash va davom etish', onDone: (r) => {
      state.me.login = r.login;
      state.me.has_password = true;
      toast('Saqlandi. Endi login va parol bilan kirasiz.');
      boot();
    } });
    view.replaceChildren(
      h('div', { class: 'login-wrap' },
        h('section', { class: 'login' },
          h('h1', null, 'Login va parol o‘rnating'),
          h('p', null, 'Keyingi safar shu login va parol bilan kirasiz, Telegram kerak bo‘lmaydi.'),
          form))
    );
    form.login.focus();
  }

  /* ---------- Umumiy qismlar ---------- */
  function rowItem({ name, meta = [], side = [], onClick }) {
    return h('li', null, h('button', { class: 'row', type: 'button', onclick: onClick }, h('span', { class: 'name' }, name), h('span', { class: 'meta' }, meta.filter(Boolean).map((m) => (m instanceof Node ? m : h('span', null, m)))), h('span', { class: 'side' }, side.filter(Boolean))));
  }
  // list: qatorlar. count: haqiqiy jami son (ro'yxat qisqartirilgan bo'lsa, ostida aytiladi)
  function section(title, count, list, { warn = false, aside = null, empty = 'Hech narsa yo‘q' } = {}) {
    return h('section', { class: 'sec' },
      h('div', { class: `sec-head${warn ? ' warn' : ''}` }, h('h2', null, title), count != null ? h('span', { class: 'count' }, String(count)) : null, aside ? h('span', { class: 'aside' }, aside) : null),
      list.length ? h('ul', { class: 'rows' }, list) : h('p', { class: 'empty' }, empty),
      count > list.length && list.length ? h('p', { class: 'empty' }, `Yana ${count - list.length} ta bor. Yuqoridagilarni bajarsangiz, ular chiqadi.`) : null);
  }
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
  const manyUsers = () => state.users.filter((u) => u.active).length > 1;

  async function copyText(text, msg = 'Nusxa olindi') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = h('textarea', { class: 'offscreen' });
      t.value = text;
      document.body.append(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) return toast('Nusxa olib bo‘lmadi, matnni qo‘lda belgilang', true);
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

  // Kun va soat tanlagich. value() -> unix
  function whenPicker(days = 1, ts = null) {
    let day = ts ? dayIndex(ts) : dayIndex(nowSec()) + days;
    const today = dayIndex(nowSec());
    const curHour = parts(nowSec()).hh;
    const dateIn = h('input', { type: 'date', class: 'field', 'aria-label': 'Sana' });
    const hour = h('select', { class: 'field', 'aria-label': 'Soat' }, Array.from({ length: 14 }, (_, i) => i + 8).map((x) => h('option', { value: String(x) }, `${pad(x)}:00`)));
    hour.value = String(Math.min(21, Math.max(8, ts ? parts(ts).hh : 10)));
    const seg = choice('seg', '', [[0, 'Bugun'], [1, 'Ertaga'], [3, '3 kun'], [7, 'Hafta']], null, (v) => { day = today + v; show(); });
    function show() {
      dateIn.value = new Date(day * 86400000).toISOString().slice(0, 10);
      seg.set(day - today);
      // Bugun uchun o'tib ketgan soat taklif qilinmasin
      if (day === today && Number(hour.value) <= curHour) hour.value = String(Math.min(21, curHour + 1));
    }
    dateIn.addEventListener('change', () => { if (dateIn.value) { day = Date.parse(`${dateIn.value}T00:00:00Z`) / 86400000; show(); } });
    if (ts) { dateIn.value = new Date(day * 86400000).toISOString().slice(0, 10); seg.set(day - today); } else show();
    const el = h('div', { class: 'when-pick' }, seg, dateIn, hour);
    return { el, value: () => day * 86400 - TZ + Number(hour.value) * 3600, setDays: (d) => { day = today + d; if (!ts) hour.value = '10'; show(); } };
  }
  function assigneeSelect(selected) {
    return h('select', { class: 'field', name: 'assignee', 'aria-label': 'Kim bajaradi' }, state.users.filter((u) => u.active).map((u) =>
      h('option', { value: String(u.tg_id), selected: u.tg_id === Number(selected) ? true : null }, u.tg_id === state.me.tg_id ? `${u.name} (men)` : u.name)));
  }

  // Tayyor matnlar: {biznes} va {xodim} o'rniga nomlar qo'yiladi
  const fillText = (body, lead) => body.replaceAll('{biznes}', lead.name).replaceAll('{xodim}', state.me.name);
  function textsBox(lead, channel, title) {
    const list = state.templates.filter((t) => t.channel === channel);
    if (!list.length) return null;
    return h('details', { class: 'texts' }, h('summary', null, title), list.map((t) => {
      const text = fillText(t.body, lead);
      return h('details', { class: 'text-item' }, h('summary', null, t.title), h('p', { class: 'script' }, text),
        channel === 'message' ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => copyText(text, 'Nusxa olindi. Endi suhbatga qo‘ying.') }, 'Nusxa olish') : null);
    }));
  }

  function contactButtons(keys, big = false) {
    const out = [];
    for (const k of keys) {
      if (k.kind === 'phone') {
        out.push(h('span', { class: 'phone' },
          h('a', { class: big ? 'btn btn-primary btn-call' : 'chip chip-call', href: `tel:+${k.value}` }, big ? `Qo‘ng‘iroq: ${k.label}` : k.label),
          h('button', { class: 'btn-link', type: 'button', 'aria-label': `${k.label} raqamidan nusxa olish`, onclick: () => copyText(`+${k.value}`, 'Raqam nusxalandi') }, 'Nusxa')));
      }
      const ext = (href, text) => h('a', { class: 'chip', href, target: '_blank', rel: 'noopener noreferrer' }, text);
      if (k.kind === 'ig') out.push(ext(`https://instagram.com/${encodeURIComponent(k.value)}`, `Instagram @${k.value}`));
      if (k.kind === 'tg') out.push(ext(`https://t.me/${encodeURIComponent(k.value)}`, `Telegram @${k.value}`));
      if (k.kind === 'email') out.push(h('a', { class: 'chip', href: `mailto:${k.value}` }, k.value));
    }
    return out;
  }

  // "Nima bo'ldi?": aloqa natijasi va keyingi qadam bitta saqlashda
  function outcomePanel(lead, tasks, onSaved) {
    const open = tasks.filter((t) => !t.done_at);
    let cur = null;
    let code = null;
    const note = h('textarea', { name: 'note', maxlength: '4000', placeholder: 'Izoh: nima dedi, nima kelishildi (ixtiyoriy)' });
    const title = h('input', { name: 'title', class: 'field', maxlength: '300', 'aria-label': 'Keyingi qadam' });
    const when = whenPicker(1);
    const hint = h('p', { class: 'empty', hidden: true });
    const reasons = choice('quick', 'chip', Object.entries(state.lostCodes), null, (v) => { code = v; });
    const closing = open.map((t) => ({ t, box: h('input', { type: 'checkbox', checked: dayIndex(t.due_at) <= dayIndex(nowSec()) ? true : null }) }));
    const nextBox = h('fieldset', null, h('legend', null, 'Keyingi qadam'), hint, title, when.el);
    const lostBox = h('fieldset', null, h('legend', null, 'Sababi'), reasons);
    const closeBox = closing.length ? h('fieldset', null, h('legend', null, 'Shu vazifalar bajarildi'), closing.map(({ t, box }) => h('label', { class: 'check' }, box, h('span', null, t.title, ' ', dueTag(t.due_at))))) : null;
    const details = h('div', { class: 'outcome-more', hidden: true }, note, lostBox, nextBox, closeBox,
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Saqlash')));
    const buttons = choice('outcomes', 'chip', state.outcomes.map((o) => [o.id, o.label]), null, (id) => {
      cur = state.outcomes.find((o) => o.id === id);
      details.hidden = false;
      lostBox.hidden = !cur.lost;
      nextBox.hidden = Boolean(cur.lost);
      if (closeBox) closeBox.hidden = Boolean(cur.lost); // rad etsa, hamma vazifa o'zi yopiladi
      if (!cur.next) return;
      const tired = id === 'no_answer' && lead.attempts >= 2;
      title.value = tired ? 'Instagram yoki Telegramga yozish' : cur.next.title;
      hint.hidden = !tired;
      hint.textContent = `Bu ${lead.attempts + 1}-marta ko‘tarmadi. Endi yozib ko‘rish yaxshiroq.`;
      when.setDays(tired ? 0 : cur.next.days);
    });
    const form = h('form', { class: 'form outcome', onsubmit: async (e) => {
      e.preventDefault();
      if (!cur) return;
      if (cur.lost && !code) return toast('Sababini tanlang', true);
      const text = note.value.trim();
      if (cur.lost && code === 'other' && !text) { toast('Sababini izohga yozing', true); return note.focus(); }
      const step = title.value.trim();
      const r = await run(() => api('POST', `/leads/${lead.id}/outcome`, {
        outcome: cur.id,
        note: cur.lost ? '' : text,
        lost_code: code, lost_note: cur.lost ? text : '',
        next: !cur.lost && step ? { title: step, due_at: when.value() } : null,
        close_tasks: closing.filter((c) => c.box.checked).map((c) => c.t.id)
      }));
      if (!r) return;
      draft.clear();
      return onSaved(cur);
    } }, buttons, details);
    const draft = keepDraft(form, `out:${lead.id}`);
    drafts.delete(`out:${lead.id}:title`);
    // Tugallanmagan izoh ko'rinib tursin: natijani tanlash qoladi
    if (draft.restored && note.value) form.append(h('p', { class: 'empty' }, `Saqlanmagan izohingiz bor: “${note.value.slice(0, 80)}”. Davom etish uchun natijani tanlang.`));
    return form;
  }

  // Kimning ishi: menejerda standart "Meniki", adminda "Hammasi"
  const whoOf = () => (manyUsers() ? state.who || (state.me.role === 'admin' ? 'all' : 'me') : 'all');
  function whoFilter() {
    if (!manyUsers()) return null;
    const others = state.me.role === 'admin' ? state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id).map((u) => [String(u.tg_id), u.name]) : [];
    return choice('quick who', 'chip', [['me', 'Meniki'], ['all', 'Hammasi'], ...others], whoOf(), (v) => {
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
  const taskRow = (t) =>
    rowItem({
      name: t.title,
      meta: [t.lead_name, t.phones, t.assignee_id && manyUsers() ? userName(t.assignee_id) : null],
      side: [dueTag(t.due_at)],
      onClick: () => openLead(t.lead_id)
    });
  const leadRow = (l, extra = []) =>
    rowItem({
      name: l.name,
      meta: [l.category, l.region, l.phones, botLine(l.bot), l.last_contact_at ? `Aloqa: ${ago(l.last_contact_at)}` : null],
      side: [stageTag(l.stage), ...extra],
      onClick: () => openLead(l.id)
    });

  async function renderToday(fresh) {
    const d = await run(() => api('GET', `/today?who=${whoOf()}`));
    if (!d || !fresh()) return;
    setBadge(d.due);
    const out = [h('h1', { class: 'page-title' }, 'Bugun'), whoFilter()];
    if (d.sync.sheet_stale) {
      out.push(h('div', { class: 'banner' }, d.sync.sheet_synced_at
        ? `Agentlar jadvali ${ago(d.sync.sheet_synced_at)} yangilangan. Sozlamalar bo‘limiga qarang.`
        : 'Agentlar jadvali hali ulanmagan. Sozlamalar bo‘limidagi yo‘riqnomaga qarang.'));
    }
    const add = (title, g, row, opts) => { if (g.items.length || opts?.always) out.push(section(title, g.total, g.items.map((x) => row(x)), opts)); };
    add('Muddati o‘tgan', d.overdue, taskRow, { warn: true });
    add('Bugungi vazifalar', d.today, taskRow, { always: true, empty: d.overdue.total ? 'Bugunga boshqa vazifa yo‘q' : 'Bugunga vazifa yo‘q. “Qo‘ng‘iroqlar” bo‘limidan yangi bizneslarga qo‘ng‘iroq qilishingiz mumkin.' });
    add('Sinov yoki ta’rif tugayapti', d.ending, leadRow, { warn: true, aside: 'Bot ma’lumoti' });
    add('Yangi', d.fresh, (l) => leadRow(l, [h('span', { class: 'tag' }, state.sources[l.source] || l.source)]), { aside: 'Hali hech kim gaplashmagan' });
    add('Keyingi qadamsiz', d.no_task, leadRow, { warn: true, aside: 'Unutilib qolmasin: vazifa qo‘ying' });
    add('Keyingi 7 kun', d.upcoming, taskRow);
    view.replaceChildren(...out.filter(Boolean));
  }

  /* ---------- Qo'ng'iroqlar navbati: bittadan mijoz ---------- */
  async function renderQueue(fresh, skip = null) {
    const q = state.queue;
    if (!facets) facets = await run(() => api('GET', '/facets'));
    if (!facets || !fresh()) return;
    if (!q.source) {
      const s = await run(() => api('GET', '/queue'));
      if (!s || !fresh()) return;
      q.source = s.bot ? 'bot' : 'cold';
    }
    const d = await run(() => api('POST', '/queue/next', { source: q.source, region: q.region, skip }));
    if (!d || !fresh()) return;
    const s = d.stats;
    const go = () => route();
    const region = h('select', { class: 'field', 'aria-label': 'Viloyat', onchange: () => { q.region = region.value; go(); } },
      h('option', { value: '' }, 'Hamma viloyat'), facets.regions.map((x) => h('option', { value: x.v, selected: q.region === x.v ? true : null }, x.v)));
    const top = [
      h('h1', { class: 'page-title' }, 'Qo‘ng‘iroqlar'),
      h('p', { class: 'day-line' }, 'Bugun siz: ', h('b', null, String(s.calls)), ' qo‘ng‘iroq, ', h('b', null, String(s.talked)), ' suhbat'),
      h('div', { class: 'toolbar' }, choice('quick', 'chip', [['bot', `Botdan kelganlar (${s.bot})`], ['cold', `Sovuq baza (${s.cold})`]], q.source, (v) => { q.source = v; go(); }), region)
    ];
    if (!d.card) {
      view.replaceChildren(...top, h('div', { class: 'done-box' },
        h('h2', null, 'Bu ro‘yxat tugadi'),
        h('p', null, q.region ? 'Boshqa viloyatni tanlab ko‘ring.' : q.source === 'bot' ? 'Endi sovuq bazaga o‘tishingiz mumkin.' : 'Qo‘ng‘iroq qilinmagan raqam qolmadi.')));
      return;
    }
    const l = { ...d.card.lead, id: d.card.lead.id };
    const facts = [['Soha', l.category], ['Viloyat', l.region], ['Manzil', l.address], ['Bot', botLine(l.bot)], ['Blogerlarga beradi', l.offer], ['Jadval izohi', l.sheet_note]].filter(([, v]) => v);
    const notes = d.card.activities.filter((a) => a.kind === 'note' || a.kind === 'call').slice(0, 3);
    view.replaceChildren(...top, h('article', { class: 'call-card' },
      h('h2', null, l.name),
      h('div', { class: 'contacts' }, contactButtons(d.card.keys, true)),
      h('dl', { class: 'kv' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
      notes.length ? h('ul', { class: 'timeline' }, notes.map((a) => h('li', { dataset: { kind: a.kind } }, h('div', { class: 'when' }, fmtWhen(a.created_at)), h('div', { class: 'text' }, a.text)))) : null,
      textsBox(l, 'call', 'Nima deyman?'),
      textsBox(l, 'message', 'Xabar matnlari'),
      h('h3', null, 'Nima bo‘ldi?'),
      outcomePanel(l, d.card.tasks, (o) => { toast(`${o.label}. Keyingisi`); window.scrollTo(0, 0); return route(); }),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => { window.scrollTo(0, 0); return renderQueue(fresh, l.id); } }, 'O‘tkazib yuborish'),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => openLead(l.id) }, 'To‘liq karta'))));
  }

  /* ---------- Voronka ---------- */
  const SILENT = 7 * 86400;
  const PIPE_FILTERS = [
    ['none', 'Qadamsiz', (l) => !l.next_task && !['paid', 'lost'].includes(l.stage)],
    ['late', 'Muddati o‘tgan', (l) => l.next_task && l.stage !== 'lost' && lateDays(l.next_task.due_at) > 0],
    ['today', 'Bugun', (l) => l.next_task && l.stage !== 'lost' && dayIndex(l.next_task.due_at) === dayIndex(nowSec())],
    ['silent', '7 kundan beri aloqa yo‘q', (l) => l.last_contact_at && nowSec() - l.last_contact_at > SILENT && !['paid', 'lost'].includes(l.stage)]
  ];
  const stepTag = (l) => (l.stage === 'lost' ? null : l.next_task ? dueTag(l.next_task.due_at) : l.stage === 'paid' ? null : h('span', { class: 'tag red' }, 'qadam yo‘q'));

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
      h('span', { class: 'name' }, l.name),
      h('span', { class: 'meta' },
        l.phones ? h('span', null, l.phones.split(',')[0]) : null,
        l.bot ? h('span', null, botLine(l.bot)) : null,
        stepTag(l),
        l.owner_id && manyUsers() ? h('span', null, userName(l.owner_id)) : null));

    const cols = d.stages.map((s) => {
      const body = h('div', { class: 'col-body' }, by[s.id].map(card));
      const col = h('section', { class: 'col', dataset: { stage: s.id, auto: String(!s.manual) } },
        h('div', { class: 'col-head' }, h('h3', null, s.label), h('span', { class: 'n' }, String(by[s.id].length))),
        notes[s.id] ? h('div', { class: 'col-note' }, notes[s.id]) : null,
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
      by[cur].length ? h('ul', { class: 'rows' }, by[cur].map((l) => leadRow(l, [stepTag(l)]))) : h('p', { class: 'empty' }, 'Bu bosqichda hech kim yo‘q'));
    const counters = h('div', { class: 'quick' }, PIPE_FILTERS.map(([id, label, test]) => {
      const n = mine.filter(test).length;
      return h('button', { class: `chip${n && id !== 'today' ? ' chip-warn' : ''}`, type: 'button', 'aria-pressed': String(state.pipeFilter === id), disabled: !n && state.pipeFilter !== id ? true : null, onclick: () => { state.pipeFilter = state.pipeFilter === id ? null : id; return route(); } },
        label, h('span', { class: 'n' }, String(n)));
    }));

    view.replaceChildren(...[
      h('h1', { class: 'page-title' }, 'Voronka'),
      h('div', { class: 'filters' }, whoFilter(), counters),
      h('div', { class: 'board' }, cols),
      mobile
    ]);
  }

  /* ---------- Baza ---------- */
  let facets = null;
  async function renderBase(fresh) {
    if (!facets) facets = await run(() => api('GET', '/facets'));
    if (!facets || !fresh()) return;
    const b = state.base;
    const box = h('div', null);
    let seq = 0;
    // Faqat ro'yxat yangilanadi: qidiruv maydoni joyida qoladi, kechikkan eski javob tashlab yuboriladi
    async function load() {
      const my = ++seq;
      const params = new URLSearchParams();
      for (const k of ['q', 'status', 'region', 'source', 'pipeline', 'contacted', 'owner']) if (b[k]) params.set(k, b[k]);
      params.set('page', String(b.page || 0));
      const d = await run(() => api('GET', `/leads?${params}`));
      if (!d || my !== seq || !fresh()) return;
      const pages = Math.max(1, Math.ceil(d.total / d.page_size));
      const turn = (n) => { b.page += n; window.scrollTo(0, 0); return load(); };
      const pager = h('div', { class: 'pager' },
        h('button', { class: 'btn btn-small', type: 'button', disabled: d.page <= 0 ? true : null, onclick: () => turn(-1) }, 'Oldingi'),
        h('span', null, `${d.page + 1} / ${pages}`),
        h('button', { class: 'btn btn-small', type: 'button', disabled: d.page + 1 >= pages ? true : null, onclick: () => turn(1) }, 'Keyingi'));
      const rows = d.leads.map((l) => rowItem({
        name: l.name,
        meta: [l.category, l.region, l.phones, l.instagram ? `@${l.instagram}` : null, l.owner_id && manyUsers() ? userName(l.owner_id) : null],
        side: [
          l.in_pipeline || l.stage === 'lost' ? stageTag(l.stage) : h('span', { class: 'tag' }, l.sheet_status || 'Baza'),
          l.last_contact_at ? h('span', { class: 'muted' }, `${outcomeLabel(l.last_outcome) || 'Aloqa'}, ${ago(l.last_contact_at)}`) : null,
          l.dup_of ? h('span', { class: 'tag red' }, 'dublikat?') : null
        ],
        onClick: () => openLead(l.id)
      }));
      box.replaceChildren(...[
        h('section', { class: 'sec' },
          h('div', { class: 'sec-head' }, h('h2', null, 'Bizneslar'), h('span', { class: 'count' }, String(d.total)), h('span', { class: 'aside' }, 'Agentlar jadvali, bot va qo‘lda qo‘shilganlar')),
          rows.length ? h('ul', { class: 'rows' }, rows) : h('p', { class: 'empty' }, 'Topilmadi. Qidiruv yoki filtrlarni o‘zgartirib ko‘ring.')),
        pages > 1 ? pager : null
      ].filter(Boolean));
    }
    const search = h('input', { type: 'search', class: 'field', placeholder: 'Nom, telefon, Instagram…', value: b.q || '', 'aria-label': 'Qidiruv' });
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { b.q = search.value.trim(); b.page = 0; load(); }, 300);
    });
    const select = (key, label, options) => {
      const el = h('select', { 'aria-label': label, onchange: () => { b[key] = el.value; b.page = 0; load(); } },
        h('option', { value: '' }, label),
        options.map(([v, t]) => h('option', { value: v, selected: b[key] === v ? true : null }, t)));
      return el;
    };
    const toolbar = h('div', { class: 'toolbar' },
      search,
      select('contacted', 'Aloqa: hammasi', [['0', 'Aloqa qilinmagan'], ['1', 'Aloqa qilingan']]),
      manyUsers() ? select('owner', 'Mas’ul: hammasi', [['me', 'Meniki'], ['-', 'Mas’ulsiz'], ...state.users.filter((u) => u.active && u.tg_id !== state.me.tg_id).map((u) => [String(u.tg_id), u.name])]) : null,
      select('region', 'Viloyat', facets.regions.map((x) => [x.v, `${x.v} (${x.n})`])),
      select('status', 'Jadvaldagi holat', facets.statuses.map((x) => [x.v, `${x.v} (${x.n})`])),
      select('source', 'Manba', facets.sources.map((x) => [x.v, `${facets.source_labels[x.v] || x.v} (${x.n})`])),
      select('pipeline', 'Voronka va baza', [['1', 'Faqat voronkadagilar'], ['0', 'Faqat sovuq baza']]));
    await load();
    if (!fresh()) return;
    view.replaceChildren(h('h1', { class: 'page-title' }, 'Baza'), toolbar, box);
  }

  /* ---------- Hisobot ---------- */
  async function renderReport(fresh) {
    const d = await run(() => api('GET', `/report?period=${state.period}`));
    if (!d || !fresh()) return;
    const cols = [['calls', 'Qo‘ng‘iroq'], ['talked', 'Suhbat'], ['positive', 'Qiziqdi yoki o‘ylaydi'], ['messages', 'Xabar'], ['registered', 'Botga qo‘shildi'], ['lost', 'Yo‘qotildi'], ['open', 'Ochiq vazifa'], ['overdue', 'Muddati o‘tgan']];
    view.replaceChildren(...[
      h('h1', { class: 'page-title' }, 'Hisobot'),
      h('div', { class: 'toolbar' }, choice('quick', 'chip', [['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', '7 kun'], ['month', '30 kun']], d.period, (v) => { state.period = v; return route(); })),
      sec('Xodimlar', h('table', { class: 'report' },
        h('thead', null, h('tr', null, h('th', null, 'Xodim'), cols.map(([, t]) => h('th', null, t)))),
        h('tbody', null, d.rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.name),
          cols.map(([k, t]) => h('td', { 'data-label': t, class: k === 'overdue' && r[k] ? 'bad' : null }, String(r[k]))))))),
      h('p', { class: 'empty' }, 'Qo‘ng‘iroqlar “Nima bo‘ldi?” tugmalaridan sanaladi. Ochiq va muddati o‘tgan vazifalar hozirgi holat.')),
      d.reasons.length ? sec('Nega rad etishdi', h('ul', { class: 'rows reasons' }, d.reasons.map((r) => h('li', null, h('span', null, r.label), h('b', null, String(r.n)))))) : null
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
    drawer.hidden = false;
    scrim.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function hideDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true;
    scrim.hidden = true;
    document.body.style.overflow = '';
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
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });
  window.addEventListener('popstate', () => { if (!history.state?.drawer) hideDrawer(); });
  const closeBtn = () => h('button', { class: 'btn btn-small close', type: 'button', onclick: closeDrawer }, 'Yopish');

  /* ---------- Lid kartasi ---------- */
  let leadSeq = 0;
  async function openLead(id, opts = {}) {
    const my = ++leadSeq;
    const d = await run(() => api('GET', `/leads/${id}`));
    if (!d || my !== leadSeq) return;
    const scroll = state.openId === id && !drawer.hidden ? drawer.scrollTop : 0;
    state.openId = id;
    const l = d.lead;
    const reload = async (msg) => {
      if (msg) toast(msg);
      if (state.openId === id && !drawer.hidden) await openLead(id);
      refresh();
    };
    const post = async (path, body, msg, method = 'POST') => { if (await run(() => api(method, path, body))) return reload(msg); };

    // Bosqich
    let lostCode = null;
    const lostForm = h('form', { class: 'form', hidden: !opts.askLost, onsubmit: async (e) => {
      e.preventDefault();
      if (!lostCode) return toast('Sababini tanlang', true);
      return post(`/leads/${id}/stage`, { stage: 'lost', code: lostCode, reason: lostForm.reason.value }, 'Yo‘qotildi deb belgilandi');
    } },
    h('b', null, 'Yo‘qotish sababi'),
    choice('quick', 'chip', Object.entries(state.lostCodes), null, (v) => { lostCode = v; }),
    h('input', { name: 'reason', class: 'field', maxlength: '500', placeholder: 'Izoh (“Boshqa” tanlansa, yozish shart)', 'aria-label': 'Izoh' }),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-warn btn-small', type: 'submit' }, 'Yo‘qotildi')));
    // Botdagi biznesning bosqichi bot holatidan: qo'lda faqat "Yo'qotildi" (va undan qaytarish)
    const manualStages = l.stage === 'lost'
      ? [{ id: 'contact', label: 'Qayta tiklash' }]
      : l.bot ? d.stages.filter((s) => s.id === 'lost') : d.stages.filter((s) => s.manual);
    const stageBtns = h('div', { class: 'stages' }, manualStages.map((s) =>
      h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(Boolean(l.in_pipeline) && l.effective_stage === s.id),
        onclick: async () => {
          if (s.id === 'lost') { lostForm.hidden = false; lostForm.scrollIntoView({ block: 'nearest' }); return; }
          return post(`/leads/${id}/stage`, { stage: s.id }, `Bosqich: ${s.label}`);
        }
      }, s.label)));
    const autoNote = l.bot ? h('p', { class: 'empty' }, `Botda ro‘yxatdan o‘tgan: bosqich bot holatidan hisoblanadi (${stageLabel(l.effective_stage)}).`) : null;
    const pipeBtn = l.stage === 'lost' ? null : l.in_pipeline
      ? h('button', { class: 'btn-link', type: 'button', onclick: () => post(`/leads/${id}/pipeline`, { on: false }, 'Bazaga qaytarildi') }, 'Voronkadan bazaga qaytarish')
      : h('button', { class: 'btn btn-small', type: 'button', onclick: () => post(`/leads/${id}/pipeline`, { on: true }, 'Voronkaga qo‘shildi') }, 'Voronkaga qo‘shish');

    // Bot holati
    let botBox = null;
    if (l.bot) {
      const b = l.bot;
      const big = b.plan === 'paid' ? (b.days_left > 0 ? `To‘lagan · ${b.days_left} kun` : 'Ta’rif tugagan')
        : b.plan === 'trial' ? (b.days_left > 0 ? `Sinov · ${b.days_left} kun` : 'Sinov tugagan')
        : b.moderation === 'pending' ? 'Moderatsiyada' : 'Botda';
      botBox = h('div', { class: 'botbox' },
        h('span', { class: 'muted' }, '@miqyosbot ma’lumoti'),
        h('span', { class: 'big' }, big),
        h('span', null, `Vazifalar: ${b.ads} ta, faol: ${b.active_ads} ta`),
        b.until ? h('span', { class: 'muted' }, `Muddat: ${fmtDate(b.until)}`) : null,
        b.username ? h('span', { class: 'muted' }, `Telegram: @${b.username}`) : null,
        b.ref ? h('span', { class: 'muted' }, `Belgi: ${b.ref}`) : null,
        b.managed ? h('span', { class: 'muted' }, 'Jamoa kiritgan biznes (Telegrami yo‘q)') : null,
        h('span', { class: 'muted' }, 'Ta’rifni bot admin panelida o‘zgartiring.'));
    }

    // Ma'lumotlar
    const dl = (pairs) => h('dl', { class: 'kv' }, pairs.filter(([, v]) => v).map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    const ownerSel = h('select', { class: 'field', onchange: () => post(`/leads/${id}`, { owner_id: ownerSel.value ? Number(ownerSel.value) : null }, 'Mas’ul o‘zgardi', 'PATCH') },
      h('option', { value: '' }, '— mas’ul yo‘q —'),
      state.users.filter((u) => u.active).map((u) => h('option', { value: String(u.tg_id), selected: Number(l.owner_id) === u.tg_id ? true : null }, u.name)));

    // Vazifalar
    const taskItem = (t) => {
      const more = h('div', { class: 'task-more', hidden: true });
      const li = h('li', { class: t.done_at ? 'done' : '' });
      const show = (el) => { more.replaceChildren(el); more.hidden = false; el.querySelector('input')?.focus(); };
      const askDone = () => {
        const f = h('form', { class: 'actions', onsubmit: (e) => { e.preventDefault(); return post(`/tasks/${t.id}/done`, { undo: false, result: f.result.value.trim() }, 'Bajarildi'); } },
          h('input', { name: 'result', class: 'field grow', maxlength: '1000', placeholder: 'Natija (ixtiyoriy)', 'aria-label': 'Natija' }),
          h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Bajarildi'),
          h('button', { class: 'btn btn-small', type: 'button', onclick: () => { more.hidden = true; box.checked = false; } }, 'Bekor'));
        show(f);
      };
      const edit = () => {
        const when = whenPicker(0, t.due_at);
        const who = manyUsers() ? assigneeSelect(t.assignee_id) : null;
        const f = h('form', { class: 'form', onsubmit: (e) => {
          e.preventDefault();
          return post(`/tasks/${t.id}`, { title: f.title.value, due_at: when.value(), assignee_id: who ? Number(who.value) : undefined }, 'Vazifa o‘zgardi', 'PATCH');
        } },
        h('input', { name: 'title', class: 'field', required: true, maxlength: '300', value: t.title, 'aria-label': 'Vazifa' }), when.el, who,
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Saqlash'),
          h('button', { class: 'btn btn-small', type: 'button', onclick: () => { more.hidden = true; } }, 'Bekor'),
          h('button', { class: 'btn btn-warn btn-small', type: 'button', onclick: () => post(`/tasks/${t.id}`, null, 'Vazifa o‘chirildi', 'DELETE') }, 'O‘chirish')));
        show(f);
      };
      const box = h('input', { type: 'checkbox', checked: t.done_at ? true : null, 'aria-label': `Bajarildi: ${t.title}`, onchange: () => (t.done_at ? post(`/tasks/${t.id}/done`, { undo: true }, 'Qayta ochildi') : box.checked ? askDone() : (more.hidden = true)) });
      li.append(box, h('div', { class: 't' }, t.title, h('br'), t.done_at ? h('span', { class: 'due' }, fmtWhen(t.due_at)) : dueTag(t.due_at), t.assignee_id && manyUsers() ? ` · ${userName(t.assignee_id)}` : '', more),
        ...(t.done_at ? [] : [h('button', { class: 'btn-link', type: 'button', onclick: edit }, 'O‘zgartirish')]));
      return li;
    };
    const openTasks = d.tasks.filter((t) => !t.done_at);
    const doneTasks = d.tasks.filter((t) => t.done_at);
    const taskWhen = whenPicker(1);
    const taskWho = manyUsers() ? assigneeSelect(state.me.tg_id) : null;
    const taskForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const title = taskForm.title.value.trim();
      if (!title) return;
      if (!(await run(() => api('POST', `/leads/${id}/tasks`, { title, due_at: taskWhen.value(), assignee_id: taskWho ? Number(taskWho.value) : undefined })))) return;
      taskDraft.clear();
      return reload('Vazifa qo‘shildi');
    } },
    h('div', { class: 'quick' }, ['Qo‘ng‘iroq qilish', 'Taklif yuborish', 'Javobini so‘rash', 'Uchrashuv'].map((t) =>
      h('button', { class: 'chip', type: 'button', onclick: () => { taskForm.title.value = t; } }, t))),
    h('input', { name: 'title', class: 'field', placeholder: 'Nima qilish kerak?', required: true, maxlength: '300', 'aria-label': 'Yangi vazifa' }),
    taskWhen.el, taskWho,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Vazifa qo‘shish')));
    const taskDraft = keepDraft(taskForm, `task:${id}`);

    // Izoh
    const noteForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const text = noteForm.text.value.trim();
      if (!text) return;
      if (!(await run(() => api('POST', `/leads/${id}/notes`, { text, kind: 'note' })))) return;
      noteDraft.clear();
      return reload('Saqlandi');
    } }, h('textarea', { name: 'text', placeholder: 'Eslab qolish kerak bo‘lgan narsa…', required: true, maxlength: '4000', 'aria-label': 'Izoh' }), h('div', { class: 'actions' }, h('button', { class: 'btn btn-small', type: 'submit' }, 'Izohni saqlash')));
    const noteDraft = keepDraft(noteForm, `note:${id}`);

    const kindLabel = { note: 'Izoh', call: 'Qo‘ng‘iroq', message: 'Xabar', stage: 'Bosqich', task: 'Vazifa', sheet: 'Jadval', bot: 'Bot', system: 'Tizim' };
    const timeline = h('ul', { class: 'timeline' }, d.activities.map((a) => h('li', { dataset: { kind: a.kind } },
      h('div', { class: 'when' }, `${kindLabel[a.kind] || a.kind} · ${fmtWhen(a.created_at)}${a.user_id && userName(a.user_id) ? ` · ${userName(a.user_id)}` : ''}`),
      h('div', { class: 'text' }, a.text))));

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
      h('label', null, 'Soha', h('input', { name: 'category', maxlength: '200', value: l.category || '' })),
      h('label', null, 'Viloyat', h('input', { name: 'region', maxlength: '100', value: l.region || '' }))),
    h('label', null, 'Manzil', h('input', { name: 'address', maxlength: '300', value: l.address || '' })),
    h('label', null, 'Telefon qo‘shish', h('input', { name: 'add_phone', inputmode: 'tel', placeholder: '+998 90 123 45 67' })),
    h('div', { class: 'two' },
      h('label', null, 'Instagram qo‘shish', h('input', { name: 'add_instagram', autocapitalize: 'none', placeholder: '@akkaunt' })),
      h('label', null, 'Telegram qo‘shish', h('input', { name: 'add_telegram', autocapitalize: 'none', placeholder: '@username' }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Saqlash'),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => { editDraft.clear(); return openLead(id); } }, 'Bekor qilish')));
    const editDraft = keepDraft(editForm, `edit:${id}`);
    const editBtn = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { editForm.hidden = false; editBtn.hidden = true; editForm.elements.namedItem('name').focus(); } }, 'Tahrirlash');
    if (editDraft.restored) { editForm.hidden = false; editBtn.hidden = true; }

    const lastLine = l.last_contact_at
      ? h('p', { class: 'last-line' }, `Oxirgi aloqa: ${[outcomeLabel(l.last_outcome), ago(l.last_contact_at), userName(l.last_contact_by)].filter(Boolean).join(', ')}${l.attempts ? `. Ketma-ket ${l.attempts} marta ko‘tarmadi` : ''}`)
      : h('p', { class: 'last-line' }, 'Hali hech kim gaplashmagan');
    const contactBtns = contactButtons(d.keys);
    openDrawer(
      h('div', { class: 'drawer-head' },
        closeBtn(),
        h('h2', null, l.name),
        h('div', { class: 'contacts' },
          l.in_pipeline || l.stage === 'lost' ? stageTag(l.effective_stage) : h('span', { class: 'tag' }, 'Sovuq baza'),
          h('span', { class: 'tag' }, state.sources[l.source] || l.source),
          l.owner_id && manyUsers() ? h('span', { class: 'tag blue' }, userName(l.owner_id)) : null,
          l.sheet_status ? h('span', { class: 'tag ink' }, `Jadval: ${l.sheet_status}`) : null)),
      h('div', { class: 'drawer-body' },
        l.dup ? h('div', { class: 'warnbox' }, 'Ehtimoliy dublikat: ', h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(l.dup.id) }, l.dup.name),
          ' bilan bir xil telefon yoki akkaunt. ', h('button', { class: 'btn-link', type: 'button', onclick: () => post(`/leads/${id}`, { clear_dup: true }, 'Belgi olib tashlandi', 'PATCH') }, 'Bu boshqa biznes')) : null,
        sec('Aloqa', contactBtns.length ? h('div', { class: 'contacts' }, contactBtns) : h('p', { class: 'empty' }, 'Telefon yoki akkaunt yo‘q. Pastdagi “Tahrirlash” orqali qo‘shing.'), l.contact ? h('p', { class: 'empty' }, l.contact) : null, lastLine,
          textsBox(l, 'call', 'Nima deyman?'), textsBox(l, 'message', 'Xabar matnlari')),
        sec('Nima bo‘ldi?', outcomePanel(l, d.tasks, (o) => reload(`Saqlandi: ${o.label}`))),
        sec('Vazifalar', openTasks.length ? h('ul', { class: 'tasklist' }, openTasks.map(taskItem)) : null,
          h('details', { class: 'texts', open: openTasks.length || drafts.has(`task:${id}:title`) ? drafts.has(`task:${id}:title`) || null : true }, h('summary', null, 'Yangi vazifa'), taskForm),
          doneTasks.length ? h('details', { class: 'texts' }, h('summary', null, `Bajarilganlar (${doneTasks.length})`), h('ul', { class: 'tasklist' }, doneTasks.map(taskItem))) : null),
        sec('Bosqich', stageBtns, autoNote, lostForm, l.stage === 'lost' && l.lost_reason ? h('p', null, `Sabab: ${l.lost_reason}`) : null, pipeBtn ? h('p', null, pipeBtn) : null),
        botBox ? sec('Botdagi holati', botBox) : null,
        sec('Izoh', noteForm),
        sec('Ma’lumot',
          dl([['Soha', l.category], ['Viloyat', l.region], ['Manzil', l.address], ['Havola', l.link ? extLink(l.link, l.link) : null], ['Blogerlarga beradi', l.offer],
            ['Jadvaldagi sana', l.sheet_date], ['Jadval manbasi', l.source_note], ['Jadvaldagi aloqa', l.sheet_last_contact], ['Jadval izohi', l.sheet_note], ['Qo‘shilgan', fmtDate(l.created_at)]]),
          h('div', { class: 'form' }, h('label', null, 'Mas’ul', ownerSel)),
          h('p', null, editBtn), editForm),
        sec('Tarix', timeline))
    );
    drawer.scrollTop = scroll;
    if (opts.askLost) lostForm.scrollIntoView({ block: 'center' });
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
      h('label', null, 'Soha', h('input', { name: 'category', placeholder: 'Kafe, salon, do‘kon…' })),
      h('label', null, 'Viloyat', h('input', { name: 'region', placeholder: 'Toshkent' }))),
    h('label', null, 'Izoh', h('textarea', { name: 'note', placeholder: 'Nima so‘radi, qayerdan bildi…' })),
    warn,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Qo‘shish'), h('button', { class: 'btn', type: 'button', onclick: () => { draft.clear(); closeDrawer(); } }, 'Bekor qilish')));

    const payload = (force) => ({
      name: form.name.value, phone: form.phone.value, instagram: form.instagram.value, telegram: form.telegram.value,
      category: form.category.value, region: form.region.value, note: form.note.value, source: sourceSel.value, force
    });
    function showDups(list, withForce) {
      warn.hidden = !list.length;
      warn.replaceChildren(
        'Bu aloqa bazada bor: ',
        ...list.flatMap((x, i) => [i ? ', ' : '', h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(x.id) }, x.name), ` (${x.value})`]),
        withForce ? h('div', null, h('button', { class: 'btn btn-small btn-warn', type: 'button', onclick: () => submit(true) }, 'Baribir yangi mijoz ochish')) : '');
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
      meta: [`Telegram ID: ${u.tg_id}`, u.role === 'admin' ? 'Admin' : 'Menejer', u.login ? `Login: ${u.login}` : u.has_password ? null : 'Paroli yo‘q'],
      side: [admin && u.tg_id !== state.me.tg_id ? h('span', { class: 'tag' }, 'Boshqarish') : null],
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
        h('button', { class: 'btn btn-small', type: 'button', onclick: async () => {
          if (!confirm(`${u.name} CRM’dan chiqarilsinmi? Mijozlari mas’ulsiz qoladi, ochiq vazifalari sizga o‘tadi.`)) return;
          if (await run(() => api('DELETE', `/users/${u.tg_id}`))) { toast('O‘chirildi'); closeDrawer(); renderSettings(); }
        } }, 'Chiqarish')));
    };
    const userForm = admin ? h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      if (await run(() => api('POST', '/users', { tg_id: f.tg_id.value, name: f.name.value, role: f.role.value }))) { toast('Qo‘shildi'); renderSettings(); }
    } },
    h('div', { class: 'two' },
      h('label', null, 'Telegram ID', h('input', { name: 'tg_id', inputmode: 'numeric', required: true, placeholder: '123456789' })),
      h('label', null, 'Ismi', h('input', { name: 'name', required: true }))),
    h('label', null, 'Roli', h('select', { name: 'role' }, h('option', { value: 'manager' }, 'Menejer'), h('option', { value: 'admin' }, 'Admin'))),
    h('p', { class: 'empty' }, 'Qo‘shgandan keyin ro‘yxatda uni bosib login va parol berishingiz mumkin. Yoki u o‘zi Telegram orqali kirib o‘rnatadi: buning uchun avval @miqyosbot da /start bosishi kerak. Telegram ID’ni @userinfobot dan bilish mumkin.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Qo‘shish'))) : null;

    const wb = admin ? h('label', { class: 'form' }, h('span', null,
      h('input', { type: 'checkbox', checked: s.writeback ? true : null, onchange: async (e) => {
        if (await run(() => api('POST', '/settings', { writeback: e.target.checked }))) toast(e.target.checked ? 'Yoqildi' : 'O‘chirildi');
      } }), ' Jadvalning Holat ustuniga qaytib yozish'),
    h('span', { class: 'hint' }, 'Faqat uchta qiymat: “Javob berdi”, “Qo‘shildi”, “Rad etdi”. Shunda follow-up agenti javob bergan bizneslarga eslatma yozmaydi.')) : null;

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
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Saqlash'),
        t.id ? h('button', { class: 'btn btn-warn btn-small', type: 'button', onclick: async () => {
          if (!confirm('Bu matn o‘chirilsinmi?')) return;
          if (await run(() => api('DELETE', `/templates/${t.id}`))) { draft.clear(); toast('O‘chirildi'); closeDrawer(); return renderSettings(); }
        } }, 'O‘chirish') : null));
      const draft = keepDraft(form, `tpl:${t.id || 'new'}`);
      openDrawer(h('div', { class: 'modal' }, closeBtn(), h('h2', null, t.id ? 'Matnni tahrirlash' : 'Yangi matn'), form));
    };
    const tplSec = admin ? sec('Tayyor matnlar',
      h('ul', { class: 'rows' }, d.templates.map((t) => rowItem({ name: t.title, meta: [t.channel === 'call' ? 'Qo‘ng‘iroqda aytiladi' : 'Xabar'], side: [h('span', { class: 'tag' }, 'Tahrirlash')], onClick: () => openTemplate(t) }))),
      h('p', null, h('button', { class: 'btn btn-small', type: 'button', onclick: () => openTemplate() }, 'Yangi matn'))) : null;

    view.replaceChildren(...[
      h('h1', { class: 'page-title' }, 'Sozlamalar'),
      sec('Foydalanuvchilar', h('ul', { class: 'rows' }, userRows), userForm),
      tplSec,
      sec('Agentlar jadvali',
        h('dl', { class: 'kv' },
          h('dt', null, 'Oxirgi sinxron'), h('dd', null, s.sheet_synced_at ? `${fmtWhen(s.sheet_synced_at)} (${ago(s.sheet_synced_at)})` : 'Hali bo‘lmagan'),
          h('dt', null, 'Jadvaldagi qatorlar'), h('dd', null, String(s.sheet_rows_total)),
          h('dt', null, 'Botdan olingan'), h('dd', null, s.bot_pulled_at ? ago(s.bot_pulled_at) : 'Hali yo‘q')),
        s.sheet_stale ? h('p', { class: 'warnbox' }, 'Sinxron bir soatdan beri bo‘lmagan. Jadvalda Kengaytmalar → Apps Script → Triggerlar bo‘limida syncCrm triggeri borligini tekshiring.') : null,
        wb),
      admin ? sec('Eksport', h('p', null, h('a', { class: 'btn btn-small', href: '/api/export.csv' }, 'Hamma mijozlar (CSV)'))) : null,
      sec('Hisob', h('p', null, `${state.me.name} · ${state.me.role === 'admin' ? 'Admin' : 'Menejer'}${state.me.login ? ` · login: ${state.me.login}` : ''}`),
        h('details', { class: 'tg-login' },
          h('summary', null, 'Login yoki parolni o‘zgartirish'),
          credentialsForm({ login: state.me.login, onDone: (r) => { state.me.login = r.login; toast('Saqlandi. Boshqa qurilmalardagi sessiyalar yopildi.'); renderSettings(); } })),
        h('button', { class: 'btn btn-small', type: 'button', onclick: async () => { await fetch('/api/logout', { method: 'POST' }); state.me = null; drafts.clear(); renderLogin(); } }, 'Chiqish'))
    ].filter(Boolean));
  }

  /* ---------- Ishga tushirish ---------- */
  async function boot() {
    let me;
    try {
      me = await api('GET', '/me');
    } catch (e) {
      if (e.message === 'login') return;
      view.replaceChildren(h('div', { class: 'done-box' }, h('h2', null, 'CRM ochilmadi'), h('p', null, e.message), h('button', { class: 'btn btn-primary', type: 'button', onclick: boot }, 'Qayta urinish')));
      return;
    }
    state.me = me.user;
    state.users = me.users;
    state.stages = me.stages;
    state.sources = me.sources;
    state.outcomes = me.outcomes;
    state.lostCodes = me.lost_codes;
    state.templates = me.templates;
    try { state.who = localStorage.getItem('crm-who'); } catch { /* xotira yopiq */ }
    if (state.who && !['me', 'all'].includes(state.who) && !(state.me.role === 'admin' && userName(state.who))) state.who = null;
    if (!state.me.has_password) return renderSetPassword();
    $('#tabs').hidden = false;
    $('#addLead').hidden = false;
    $('#meLink').hidden = false;
    $('#meLink').textContent = state.me.name;
    if (!location.hash) location.hash = '#/bugun';
    route();
  }
  $('#addLead').addEventListener('click', openNewLead);
  window.addEventListener('hashchange', () => { hideDrawer(); route(); });
  if (history.state?.drawer) history.replaceState(null, '');
  boot();
})();
