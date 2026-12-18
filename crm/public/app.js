// Miqyos CRM interfeysi. Hamma matn textContent orqali (innerHTML yo'q): lid ma'lumoti ishonchsiz
// (bot foydalanuvchisi yozgan nom, agent internetdan olgan matn). Havola faqat http(s) bo'lsa bosiladi.
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const drawer = $('#drawer');
  const scrim = $('#scrim');
  const state = { me: null, users: [], stages: [], sources: {}, base: { q: '', page: 0 }, mobileStage: null, openId: null };

  /* ---------- DOM yordamchilari ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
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
    });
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
  // Toshkent vaqti bo'yicha kun + soat -> unix
  const tsAt = (dayOffset, hour = 10) => (dayIndex(nowSec()) + dayOffset) * 86400 - TZ + hour * 3600;

  const stageLabel = (id) => state.stages.find((s) => s.id === id)?.label || id;
  const isManual = (id) => Boolean(state.stages.find((s) => s.id === id)?.manual);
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
  const VIEWS = { bugun: renderToday, voronka: renderPipeline, baza: renderBase, sozlamalar: renderSettings };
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
    fn();
  }
  const refresh = () => route();

  /* ---------- Kirish ---------- */
  function renderLogin() {
    $('#tabs').hidden = true;
    $('#addLead').hidden = true;
    closeDrawer();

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

  /* ---------- Bugun ---------- */
  function rowItem({ name, meta = [], side = [], onClick }) {
    return h('li', null, h('button', { class: 'row', type: 'button', onclick: onClick }, h('span', { class: 'name' }, name), h('span', { class: 'meta' }, meta.filter(Boolean).map((m) => (m instanceof Node ? m : h('span', null, m)))), h('span', { class: 'side' }, side.filter(Boolean))));
  }
  function section(title, count, list, { warn = false, aside = null, empty = 'Hech narsa yo‘q' } = {}) {
    return h('section', { class: 'sec' },
      h('div', { class: `sec-head${warn ? ' warn' : ''}` }, h('h2', null, title), count != null ? h('span', { class: 'count' }, String(count)) : null, aside ? h('span', { class: 'aside' }, aside) : null),
      list.length ? h('ul', { class: 'rows' }, list) : h('p', { class: 'empty' }, empty));
  }
  const taskRow = (t) =>
    rowItem({
      name: t.title,
      meta: [t.lead_name, t.phones, t.assignee_id && state.users.length > 1 ? userName(t.assignee_id) : null],
      side: [h('span', { class: `due${t.due_at < nowSec() ? ' late' : ''}` }, fmtWhen(t.due_at))],
      onClick: () => openLead(t.lead_id)
    });
  const leadRow = (l, extra = []) =>
    rowItem({
      name: l.name,
      meta: [l.category, l.region, l.phones, botLine(l.bot)],
      side: [stageTag(l.stage), ...extra],
      onClick: () => openLead(l.id)
    });

  async function renderToday() {
    const d = await run(() => api('GET', '/today'));
    if (!d) return;
    const out = [h('h1', { class: 'page-title' }, 'Bugun')];
    if (d.sync.sheet_stale) {
      out.push(h('div', { class: 'banner' }, d.sync.sheet_synced_at
        ? `Agentlar jadvali ${ago(d.sync.sheet_synced_at)} sinxron bo‘lgan. Apps Script triggerini tekshiring.`
        : 'Agentlar jadvali hali ulanmagan. Sozlamalar bo‘limidagi yo‘riqnomaga qarang.'));
    }
    out.push(
      section('Muddati o‘tgan', d.overdue.length, d.overdue.map(taskRow), { warn: true, empty: 'Muddati o‘tgan vazifa yo‘q' }),
      section('Bugungi vazifalar', d.today.length, d.today.map(taskRow), { empty: 'Bugunga boshqa vazifa yo‘q' }),
      section('Sinov yoki ta’rif tugayapti', d.ending.length, d.ending.map((l) => leadRow(l)), { warn: d.ending.length > 0, aside: 'Bot ma’lumoti', empty: 'Hozircha yo‘q' }),
      section('Yangi lidlar', d.fresh.length, d.fresh.map((l) => leadRow(l, [h('span', { class: 'tag' }, state.sources[l.source] || l.source)])), { aside: 'Keyingi qadam qo‘yilmagan', empty: 'Yangi lid yo‘q' }),
      section('Keyingi qadamsiz', d.no_task.length, d.no_task.map((l) => leadRow(l)), { aside: 'Voronkada, lekin vazifa yo‘q', empty: 'Hammasida keyingi qadam bor' }),
      section('Shu hafta', d.upcoming.length, d.upcoming.map(taskRow), { empty: 'Haftaga reja yo‘q' })
    );
    view.replaceChildren(...out);
  }

  /* ---------- Voronka ---------- */
  async function renderPipeline() {
    const d = await run(() => api('GET', '/pipeline'));
    if (!d) return;
    const by = Object.fromEntries(d.stages.map((s) => [s.id, []]));
    for (const l of d.leads) (by[l.stage] || (by[l.stage] = [])).push(l);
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
        l.next_task ? h('span', { class: `due${l.next_task.due_at < nowSec() ? ' late' : ''}` }, fmtWhen(l.next_task.due_at)) : h('span', { class: 'tag red' }, 'qadam yo‘q'),
        l.owner_id && state.users.length > 1 ? h('span', null, userName(l.owner_id)) : null));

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
    const cur = state.mobileStage && by[state.mobileStage] ? state.mobileStage : first;
    const chips = h('div', { class: 'stage-chips' }, d.stages.map((s) =>
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(s.id === cur), onclick: () => { state.mobileStage = s.id; renderPipeline(); } },
        s.label, h('span', { class: 'n' }, String(by[s.id].length)))));
    const mobile = h('div', { class: 'mobile-list' }, chips,
      by[cur].length ? h('ul', { class: 'rows' }, by[cur].map((l) => leadRow(l, l.next_task ? [h('span', { class: `due${l.next_task.due_at < nowSec() ? ' late' : ''}` }, fmtWhen(l.next_task.due_at))] : []))) : h('p', { class: 'empty' }, 'Bu bosqichda hech kim yo‘q'));

    view.replaceChildren(
      h('h1', { class: 'page-title' }, 'Voronka'),
      h('div', { class: 'board' }, cols),
      mobile
    );
  }

  /* ---------- Baza ---------- */
  let facets = null;
  async function renderBase() {
    if (!facets) facets = await run(() => api('GET', '/facets'));
    if (!facets) return;
    const b = state.base;
    const params = new URLSearchParams();
    for (const k of ['q', 'status', 'region', 'source', 'pipeline']) if (b[k]) params.set(k, b[k]);
    params.set('page', String(b.page || 0));
    const d = await run(() => api('GET', `/leads?${params}`));
    if (!d) return;

    const search = h('input', { type: 'search', class: 'field', placeholder: 'Nom, telefon, Instagram…', value: b.q || '', 'aria-label': 'Qidiruv' });
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { b.q = search.value.trim(); b.page = 0; renderBase().then(() => { const s = $('input[type="search"]'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }); }, 300);
    });
    const select = (key, label, options) => {
      const el = h('select', { 'aria-label': label, onchange: () => { b[key] = el.value; b.page = 0; renderBase(); } },
        h('option', { value: '' }, label),
        options.map(([v, t]) => h('option', { value: v, selected: b[key] === v ? true : null }, t)));
      return el;
    };
    const toolbar = h('div', { class: 'toolbar' },
      search,
      select('status', 'Jadvaldagi holat', facets.statuses.map((x) => [x.v, `${x.v} (${x.n})`])),
      select('region', 'Viloyat', facets.regions.map((x) => [x.v, `${x.v} (${x.n})`])),
      select('source', 'Manba', facets.sources.map((x) => [x.v, `${facets.source_labels[x.v] || x.v} (${x.n})`])),
      select('pipeline', 'Hammasi', [['1', 'Faqat voronkadagilar'], ['0', 'Faqat sovuq baza']]));

    const pages = Math.max(1, Math.ceil(d.total / d.page_size));
    const pager = h('div', { class: 'pager' },
      h('button', { class: 'btn btn-small', type: 'button', disabled: d.page <= 0 ? true : null, onclick: () => { b.page -= 1; renderBase(); } }, 'Oldingi'),
      h('span', null, `${d.page + 1} / ${pages}`),
      h('button', { class: 'btn btn-small', type: 'button', disabled: d.page + 1 >= pages ? true : null, onclick: () => { b.page += 1; renderBase(); } }, 'Keyingi'));

    const rows = d.leads.map((l) => rowItem({
      name: l.name,
      meta: [l.category, l.region, l.phones, l.instagram ? `@${l.instagram}` : null],
      side: [l.in_pipeline ? stageTag(l.stage) : h('span', { class: 'tag' }, l.sheet_status || 'Baza'), l.dup_of ? h('span', { class: 'tag red' }, 'dublikat?') : null],
      onClick: () => openLead(l.id)
    }));
    view.replaceChildren(
      h('h1', { class: 'page-title' }, 'Baza'),
      toolbar,
      h('section', { class: 'sec' },
        h('div', { class: 'sec-head' }, h('h2', null, 'Bizneslar'), h('span', { class: 'count' }, String(d.total)), h('span', { class: 'aside' }, 'Agentlar jadvali, bot va qo‘lda qo‘shilganlar')),
        rows.length ? h('ul', { class: 'rows' }, rows) : h('p', { class: 'empty' }, 'Topilmadi')),
      pages > 1 ? pager : null
    );
  }

  /* ---------- Lid kartasi ---------- */
  function openDrawer(...content) {
    drawer.replaceChildren(...content);
    drawer.hidden = false;
    scrim.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeDrawer() {
    drawer.hidden = true;
    scrim.hidden = true;
    document.body.style.overflow = '';
    state.openId = null;
  }
  scrim.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });

  async function openLead(id, opts = {}) {
    const d = await run(() => api('GET', `/leads/${id}`));
    if (!d) return;
    state.openId = id;
    const l = d.lead;
    const reload = async (msg) => { if (msg) toast(msg); await openLead(id); refresh(); };

    // Bosqich tugmalari
    const lostForm = h('form', { class: 'form', hidden: !opts.askLost, onsubmit: async (e) => {
      e.preventDefault();
      if (await run(() => api('POST', `/leads/${id}/stage`, { stage: 'lost', reason: lostForm.reason.value }))) reload('Yo‘qotildi deb belgilandi');
    } },
    h('label', null, 'Yo‘qotish sababi', h('input', { name: 'reason', required: true, placeholder: 'Masalan: narx qimmat, javob bermadi' })),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-warn btn-small', type: 'submit' }, 'Yo‘qotildi')));
    // Botdagi biznesning bosqichi bot holatidan: qo'lda faqat "Yo'qotildi" (va undan qaytarish)
    const manualStages = l.bot
      ? (l.stage === 'lost' ? [{ id: 'contact', label: 'Qayta tiklash' }] : d.stages.filter((s) => s.id === 'lost'))
      : d.stages.filter((s) => s.manual);
    const stageBtns = h('div', { class: 'stages' }, manualStages.map((s) =>
      h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(l.in_pipeline && l.effective_stage === s.id),
        onclick: async () => {
          if (s.id === 'lost') { lostForm.hidden = false; lostForm.reason.focus(); return; }
          if (await run(() => api('POST', `/leads/${id}/stage`, { stage: s.id }))) reload(`Bosqich: ${s.label}`);
        }
      }, s.label)));
    const autoNote = l.bot ? h('p', { class: 'empty' }, `Botda ro‘yxatdan o‘tgan: bosqich bot holatidan hisoblanadi (${stageLabel(l.effective_stage)}).`) : null;
    const pipeBtn = l.in_pipeline
      ? h('button', { class: 'btn-link', type: 'button', onclick: async () => { if (await run(() => api('POST', `/leads/${id}/pipeline`, { on: false }))) reload('Bazaga qaytarildi'); } }, 'Voronkadan bazaga qaytarish')
      : h('button', { class: 'btn btn-primary btn-small', type: 'button', onclick: async () => { if (await run(() => api('POST', `/leads/${id}/pipeline`, { on: true }))) reload('Voronkaga qo‘shildi'); } }, 'Voronkaga qo‘shish');

    // Aloqa
    const contactBtns = [];
    for (const k of d.keys) {
      if (k.kind === 'phone') contactBtns.push(h('a', { class: 'chip', href: `tel:+${k.value}` }, k.label));
      if (k.kind === 'ig') contactBtns.push(h('a', { class: 'chip', href: `https://instagram.com/${encodeURIComponent(k.value)}`, target: '_blank', rel: 'noopener noreferrer' }, `IG @${k.value}`));
      if (k.kind === 'tg') contactBtns.push(h('a', { class: 'chip', href: `https://t.me/${encodeURIComponent(k.value)}`, target: '_blank', rel: 'noopener noreferrer' }, `TG @${k.value}`));
      if (k.kind === 'email') contactBtns.push(h('a', { class: 'chip', href: `mailto:${k.value}` }, k.value));
    }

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
    const ownerSel = h('select', { class: 'field', 'aria-label': 'Mas’ul', onchange: async () => { if (await run(() => api('PATCH', `/leads/${id}`, { owner_id: ownerSel.value ? Number(ownerSel.value) : null }))) reload('Mas’ul o‘zgardi'); } },
      h('option', { value: '' }, '— mas’ul yo‘q —'),
      state.users.filter((u) => u.active).map((u) => h('option', { value: String(u.tg_id), selected: Number(l.owner_id) === u.tg_id ? true : null }, u.name)));

    // Vazifalar
    let dueOffset = 1;
    const dueBtns = h('div', { class: 'seg' }, [['Bugun', 0], ['Ertaga', 1], ['3 kun', 3], ['Hafta', 7]].map(([t, off]) =>
      h('button', { type: 'button', 'aria-pressed': String(off === dueOffset), onclick: (e) => { dueOffset = off; for (const b of dueBtns.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t)));
    const timeSel = h('select', { class: 'field', 'aria-label': 'Soat' }, [9, 10, 11, 12, 14, 15, 16, 17, 18, 19].map((x) => h('option', { value: String(x), selected: x === 10 ? true : null }, `${pad(x)}:00`)));
    const taskForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const title = taskForm.title.value.trim();
      if (!title) return;
      if (await run(() => api('POST', `/leads/${id}/tasks`, { title, due_at: tsAt(dueOffset, Number(timeSel.value)) }))) reload('Vazifa qo‘shildi');
    } },
    h('div', { class: 'quick' }, ['Qo‘ng‘iroq qilish', 'Taklif yuborish', 'Javobini so‘rash', 'Uchrashuv'].map((t) =>
      h('button', { class: 'chip', type: 'button', onclick: () => { taskForm.title.value = t; } }, t))),
    h('input', { name: 'title', class: 'field', placeholder: 'Keyingi qadam', required: true, maxlength: '300' }),
    h('div', { class: 'actions' }, dueBtns, timeSel, h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Qo‘shish')));
    const tasks = h('ul', { class: 'tasklist' }, d.tasks.map((t) => h('li', { class: t.done_at ? 'done' : '' },
      h('input', { type: 'checkbox', checked: t.done_at ? true : null, 'aria-label': 'Bajarildi', onchange: async (e) => {
        const undo = !e.target.checked;
        const answer = undo ? '' : prompt('Natija (ixtiyoriy):');
        if (answer === null) { e.target.checked = false; return; } // "Bekor qilish": vazifa ochiq qoladi
        const result = answer || '';
        if (await run(() => api('POST', `/tasks/${t.id}/done`, { undo, result }))) reload(undo ? 'Qayta ochildi' : 'Bajarildi');
      } }),
      h('span', { class: 't' }, t.title, h('br'), h('span', { class: `due${!t.done_at && t.due_at < nowSec() ? ' late' : ''}` }, fmtWhen(t.due_at)), t.assignee_id && state.users.length > 1 ? ` · ${userName(t.assignee_id)}` : ''))));

    // Izoh / qo'ng'iroq
    let noteKind = 'note';
    const kindBtns = h('div', { class: 'seg' }, [['Izoh', 'note'], ['Qo‘ng‘iroq', 'call']].map(([t, k]) =>
      h('button', { type: 'button', 'aria-pressed': String(k === noteKind), onclick: (e) => { noteKind = k; for (const b of kindBtns.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t)));
    const noteForm = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const text = noteForm.text.value.trim();
      if (!text) return;
      if (await run(() => api('POST', `/leads/${id}/notes`, { text, kind: noteKind }))) reload('Saqlandi');
    } }, kindBtns, h('textarea', { name: 'text', placeholder: 'Nima gaplashildi, nima kelishildi…', required: true, maxlength: '4000' }), h('div', { class: 'actions' }, h('button', { class: 'btn btn-small', type: 'submit' }, 'Saqlash')));

    const kindLabel = { note: 'Izoh', call: 'Qo‘ng‘iroq', stage: 'Bosqich', task: 'Vazifa', sheet: 'Jadval', bot: 'Bot', system: 'Tizim' };
    const timeline = h('ul', { class: 'timeline' }, d.activities.map((a) => h('li', { dataset: { kind: a.kind } },
      h('div', { class: 'when' }, `${kindLabel[a.kind] || a.kind} · ${fmtWhen(a.created_at)}${a.user_id && userName(a.user_id) ? ` · ${userName(a.user_id)}` : ''}`),
      h('div', { class: 'text' }, a.text))));

    // Tahrirlash: nom, soha, viloyat, manzil va yangi aloqa (telefon, Instagram, Telegram)
    const editForm = h('form', { class: 'form', hidden: true, onsubmit: async (e) => {
      e.preventDefault();
      const v = (n) => editForm.elements.namedItem(n).value;
      const res = await run(() => api('PATCH', `/leads/${id}`, {
        name: v('name'), category: v('category'), region: v('region'), address: v('address'),
        add_phone: v('add_phone'), add_instagram: v('add_instagram'), add_telegram: v('add_telegram')
      }));
      if (!res) return;
      reload(res.conflicts && res.conflicts.length ? 'Saqlandi. Ba’zi aloqalar boshqa lidda bor, ular qo‘shilmadi' : 'Saqlandi');
    } },
    h('label', null, 'Biznes nomi', h('input', { name: 'name', required: true, maxlength: '300', value: l.name })),
    h('div', { class: 'two' },
      h('label', null, 'Soha', h('input', { name: 'category', maxlength: '200', value: l.category || '' })),
      h('label', null, 'Viloyat', h('input', { name: 'region', maxlength: '100', value: l.region || '' }))),
    h('label', null, 'Manzil', h('input', { name: 'address', maxlength: '300', value: l.address || '' })),
    h('label', null, 'Telefon qo‘shish', h('input', { name: 'add_phone', inputmode: 'tel', placeholder: '+998 90 123 45 67' })),
    h('div', { class: 'two' },
      h('label', null, 'Instagram qo‘shish', h('input', { name: 'add_instagram', placeholder: '@akkaunt' })),
      h('label', null, 'Telegram qo‘shish', h('input', { name: 'add_telegram', placeholder: '@username' }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary btn-small', type: 'submit' }, 'Saqlash'),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => { editForm.hidden = true; editBtn.hidden = false; } }, 'Bekor qilish')));
    const editBtn = h('button', { class: 'btn btn-small', type: 'button', onclick: () => { editForm.hidden = false; editBtn.hidden = true; editForm.elements.namedItem('name').focus(); } }, 'Tahrirlash');

    const sec = (title, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('h2', null, title)), ...kids);
    openDrawer(
      h('div', { class: 'drawer-head' },
        h('button', { class: 'btn btn-small close', type: 'button', onclick: closeDrawer, 'aria-label': 'Yopish' }, 'Yopish'),
        h('h2', null, l.name),
        h('div', { class: 'contacts' },
          l.in_pipeline ? stageTag(l.effective_stage) : h('span', { class: 'tag' }, 'Sovuq baza'),
          h('span', { class: 'tag' }, state.sources[l.source] || l.source),
          l.sheet_status ? h('span', { class: 'tag ink' }, `Jadval: ${l.sheet_status}`) : null)),
      h('div', { class: 'drawer-body' },
        l.dup ? h('div', { class: 'warnbox' }, 'Ehtimoliy dublikat: ', h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(l.dup.id) }, l.dup.name),
          ' bilan bir xil telefon yoki akkaunt. ', h('button', { class: 'btn-link', type: 'button', onclick: async () => { if (await run(() => api('PATCH', `/leads/${id}`, { clear_dup: true }))) reload('Belgi olib tashlandi'); } }, 'Bu boshqa biznes')) : null,
        sec('Bosqich', stageBtns, autoNote, lostForm, l.stage === 'lost' && l.lost_reason ? h('p', null, `Sabab: ${l.lost_reason}`) : null, h('p', null, pipeBtn)),
        sec('Aloqa', contactBtns.length ? h('div', { class: 'contacts' }, contactBtns) : h('p', { class: 'empty' }, 'Telefon yoki akkaunt yo‘q'), l.contact ? h('p', { class: 'empty' }, l.contact) : null),
        botBox ? sec('Botdagi holati', botBox) : null,
        sec('Keyingi qadam', tasks, taskForm),
        sec('Izoh yoki qo‘ng‘iroq', noteForm),
        sec('Ma’lumot',
          dl([['Soha', l.category], ['Viloyat', l.region], ['Manzil', l.address], ['Havola', l.link ? extLink(l.link, l.link) : null], ['Blogerlarga beradi', l.offer],
            ['Jadvaldagi sana', l.sheet_date], ['Jadval manbasi', l.source_note], ['Oxirgi aloqa', l.sheet_last_contact], ['Jadval izohi', l.sheet_note], ['Qo‘shilgan', fmtDate(l.created_at)]]),
          h('label', { class: 'form' }, h('span', null, 'Mas’ul'), ownerSel),
          h('p', null, editBtn), editForm),
        sec('Tarix', timeline))
    );
    if (opts.askLost) lostForm.reason.focus();
  }

  /* ---------- Yangi lid ---------- */
  function openNewLead() {
    const warn = h('div', { class: 'warnbox', hidden: true });
    const sourceSel = h('select', { name: 'source' }, ['instagram', 'manual', 'call', 'referral'].map((k) => h('option', { value: k }, state.sources[k])));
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
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Qo‘shish'), h('button', { class: 'btn', type: 'button', onclick: closeDrawer }, 'Bekor qilish')));

    const payload = (force) => ({
      name: form.name.value, phone: form.phone.value, instagram: form.instagram.value, telegram: form.telegram.value,
      category: form.category.value, region: form.region.value, note: form.note.value, source: sourceSel.value, force
    });
    function showDups(list, withForce) {
      warn.hidden = !list.length;
      warn.replaceChildren(
        'Bu aloqa bazada bor: ',
        ...list.flatMap((x, i) => [i ? ', ' : '', h('button', { class: 'btn-link', type: 'button', onclick: () => openLead(x.id) }, x.name), ` (${x.value})`]),
        withForce ? h('div', null, h('button', { class: 'btn btn-small btn-warn', type: 'button', onclick: () => submit(true) }, 'Baribir yangi lid ochish')) : '');
    }
    async function submit(force) {
      const r = await run(() => api('POST', '/leads', payload(force)));
      if (!r) return;
      if (!r.ok && r.duplicates) return showDups(r.duplicates, true);
      toast('Lid qo‘shildi');
      facets = null;
      refresh();
      openLead(r.id);
    }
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
    openDrawer(h('div', { class: 'modal' }, h('button', { class: 'btn btn-small close', type: 'button', onclick: closeDrawer, style: 'float:right' }, 'Yopish'), h('h2', null, 'Yangi lid'), form));
    form.name.focus();
  }

  /* ---------- Sozlamalar ---------- */
  async function renderSettings() {
    const d = await run(() => api('GET', '/settings'));
    if (!d) return;
    state.users = d.users;
    const admin = state.me.role === 'admin';
    const s = d.sync;
    const sec = (title, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('h2', null, title)), ...kids);

    const userRows = d.users.filter((u) => u.active).map((u) => rowItem({
      name: u.name,
      meta: [`Telegram ID: ${u.tg_id}`, u.role === 'admin' ? 'Admin' : 'Menejer', u.has_password ? `Login: ${u.login}` : 'Paroli yo‘q'],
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
        h('button', { class: 'btn btn-small close', type: 'button', onclick: closeDrawer, style: 'float:right' }, 'Yopish'),
        h('h2', null, u.name),
        h('h3', null, 'Login va parol'),
        h('p', { class: 'empty' }, 'Yangi parol saqlansa, uning ochiq sessiyalari yopiladi.'),
        credForm,
        h('h3', null, 'CRM’dan chiqarish'),
        h('button', { class: 'btn btn-small', type: 'button', onclick: async () => {
          if (!confirm(`${u.name} CRM’dan chiqarilsinmi?`)) return;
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

    view.replaceChildren(
      h('h1', { class: 'page-title' }, 'Sozlamalar'),
      sec('Foydalanuvchilar', h('ul', { class: 'rows' }, userRows), userForm),
      sec('Agentlar jadvali',
        h('dl', { class: 'kv' },
          h('dt', null, 'Oxirgi sinxron'), h('dd', null, s.sheet_synced_at ? `${fmtWhen(s.sheet_synced_at)} (${ago(s.sheet_synced_at)})` : 'Hali bo‘lmagan'),
          h('dt', null, 'Jadvaldagi qatorlar'), h('dd', null, String(s.sheet_rows_total)),
          h('dt', null, 'Botdan olingan'), h('dd', null, s.bot_pulled_at ? ago(s.bot_pulled_at) : 'Hali yo‘q')),
        s.sheet_stale ? h('p', { class: 'warnbox' }, 'Sinxron bir soatdan beri bo‘lmagan. Jadvalda Kengaytmalar → Apps Script → Triggerlar bo‘limida syncCrm triggeri borligini tekshiring.') : null,
        wb),
      admin ? sec('Eksport', h('p', null, h('a', { class: 'btn btn-small', href: '/api/export.csv' }, 'Hamma lidlar (CSV)'))) : null,
      sec('Hisob', h('p', null, `${state.me.name} · ${state.me.role === 'admin' ? 'Admin' : 'Menejer'}${state.me.login ? ` · login: ${state.me.login}` : ''}`),
        h('details', { class: 'tg-login' },
          h('summary', null, 'Login yoki parolni o‘zgartirish'),
          credentialsForm({ login: state.me.login, onDone: (r) => { state.me.login = r.login; toast('Saqlandi. Boshqa qurilmalardagi sessiyalar yopildi.'); renderSettings(); } })),
        h('button', { class: 'btn btn-small', type: 'button', onclick: async () => { await fetch('/api/logout', { method: 'POST' }); state.me = null; renderLogin(); } }, 'Chiqish'))
    );
  }

  /* ---------- Ishga tushirish ---------- */
  async function boot() {
    let me;
    try {
      me = await api('GET', '/me');
    } catch {
      return;
    }
    state.me = me.user;
    state.users = me.users;
    state.stages = me.stages;
    state.sources = me.sources;
    if (!state.me.has_password) return renderSetPassword();
    $('#tabs').hidden = false;
    $('#addLead').hidden = false;
    if (!location.hash) location.hash = '#/bugun';
    route();
  }
  $('#addLead').addEventListener('click', openNewLead);
  window.addEventListener('hashchange', () => { closeDrawer(); route(); });
  boot();
})();
