/* Miqyos admin panel: moderatsiya, foydalanuvchilar, reklama vazifalari, so'rovlar va sozlamalar.
   Kirish: botga /admin yuboriladi, bot bir martalik havola beradi (sessiya cookie'da). */
(() => {
  'use strict';

  const root = document.getElementById('admin');
  const toastEl = document.getElementById('toast');

  const state = {
    me: null,
    stats: null,
    bot: null,
    filters: {
      moderation: { role: '', followers: '', region: '', page: 1 },
      users: { q: '', role: '', status: '', followers: '', region: '', page: 1 },
      ads: { q: '', moderation: '', status: '', page: 1 },
      requests: { status: '', page: 1 }
    },
    chart: 'users',
    apps: new Map(), // ekrandagi so'rovlar (natijani tekshirish oynasi uchun)
    options: null, // vazifani tahrirlash uchun toifalar, hududlar (bir marta yuklanadi)
    busy: false
  };

  /* ---------- Yordamchilar ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const money = (n) => `${fmt(n)} so‘m`;
  const pad = (n) => String(n).padStart(2, '0');
  const date = (ts) => {
    if (!ts) return '—';
    const d = new Date(ts * 1000);
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const MODERATION = { pending: 'Moderatsiyada', approved: 'Tasdiqlangan', rejected: 'Rad etilgan' };
  const AD_STATUS = { active: 'Faol', closed: 'Yopiq' };
  const APP_STATUS = { pending: 'Kutilmoqda', accepted: 'Qabul qilingan', rejected: 'Rad etilgan' };
  const ROLE = { blogger: 'Bloger', business: 'Biznes' };
  // Obunachilar oraliqlari (bot/src/constants.js dagi FOLLOWERS bilan bir xil)
  const FOLLOWER_OPTIONS = [
    ['0-1000', '1 000 gacha'],
    ['1000-5000', '1 000 – 5 000'],
    ['5000-10000', '5 000 – 10 000'],
    ['10000-50000', '10 000 – 50 000'],
    ['50000-100000', '50 000 – 100 000'],
    ['100000+', '100 000+']
  ];

  // Hududlar (bot/src/constants.js dagi REGIONS bilan bir xil)
  const REGION_OPTIONS = [
    ['tashkent_city', 'Toshkent shahri'],
    ['tashkent', 'Toshkent viloyati'],
    ['andijan', 'Andijon'],
    ['bukhara', 'Buxoro'],
    ['fergana', 'Farg‘ona'],
    ['jizzakh', 'Jizzax'],
    ['namangan', 'Namangan'],
    ['navoi', 'Navoiy'],
    ['kashkadarya', 'Qashqadaryo'],
    ['karakalpakstan', 'Qoraqalpog‘iston'],
    ['samarkand', 'Samarqand'],
    ['syrdarya', 'Sirdaryo'],
    ['surkhandarya', 'Surxondaryo'],
    ['khorezm', 'Xorazm']
  ];
  const regionSelect = (value) =>
    `<select class="control" name="region" aria-label="Hudud">${options([['', 'Hudud: hammasi'], ...REGION_OPTIONS], value)}</select>`;

  const pill = (cls, text) => `<span class="pill pill-${esc(cls)}">${esc(text)}</span>`;
  const userPill = (u) => (u.registered ? pill(u.moderation || 'muted', MODERATION[u.moderation] || '—') : pill('muted', 'Ro‘yxatdan o‘tmoqda'));
  const TEAM = 'Jamoa kiritgan';
  const teamPill = (x) => (x.managed ? ` ${pill('role', TEAM)}` : '');
  const adPill = (c) => (c.moderation !== 'approved' ? pill(c.moderation, MODERATION[c.moderation]) : pill(c.status, AD_STATUS[c.status]));

  let toastTimer;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3200);
  }

  const ERRORS = {
    not_managed: 'Bu biznesni endi jamoa boshqarmaydi: egasi o‘zi javob beradi.',
    already_decided: 'Bu so‘rov bo‘yicha qaror allaqachon qabul qilingan.',
    campaign_full: 'Bu vazifada bo‘sh o‘rin qolmagan.',
    result_decided: 'Bu natija bo‘yicha qaror allaqachon qabul qilingan.',
    result_missing: 'Bloger hali natija yubormagan.',
    too_many_campaigns: 'Bu biznesda faol vazifalar soni chegaraga yetgan. Avval bittasini yoping.',
    access_expired: 'Bu biznesning ta’rif muddati tugagan. Avval biznes kartasida ta’rifni uzaytiring.',
    trial_ads_used: 'Bu biznesning ta’rifidagi vazifalar ishlatilgan. Biznes kartasida ta’rif oching.',
    slots_limit: 'Blogerlar soni ta’rif chegarasidan ko‘p: bepul va bitta vazifada 5, 1 oylikda 10 tagacha.',
    duplicate_phone: 'Bu telefon raqami bilan boshqa biznes bor.',
    forbidden: 'Biznes bloklangan: avval uni tasdiqlang.',
    image_too_large: 'Rasm hajmi 5 MB dan oshmasin.',
    image_invalid: 'Bu rasmni yuklab bo‘lmadi. JPG yoki PNG rasm tanlang.',
    image_failed: 'Rasm yuklanmadi. Botni bloklamaganingizni tekshirib, qaytadan urinib ko‘ring.',
    unauthorized: 'Sessiya tugagan. Botga /admin yuborib, qaytadan kiring.',
    already: 'Bu bo‘yicha qaror allaqachon qabul qilingan.',
    not_found: 'Topilmadi: o‘chirilgan bo‘lishi mumkin.',
    network: 'Internet aloqasini tekshiring.',
    server: 'Serverda xatolik. Birozdan keyin urinib ko‘ring.'
  };
  const errorText = (e) => ERRORS[e.code] || ERRORS.server;

  // raw — rasm (Blob): so'rov tanasi o'zgarishsiz yuboriladi
  async function api(path, { method = 'GET', body, raw } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: {
          ...(method !== 'GET' ? { 'x-ovoza-admin': '1' } : {}),
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        body: raw || (body ? JSON.stringify(body) : undefined)
      });
    } catch {
      throw Object.assign(new Error('network'), { code: 'network' });
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* bo'sh javob */
    }
    if (res.status === 401) {
      state.bot = data?.bot || state.bot;
      showLogin();
      throw Object.assign(new Error('unauthorized'), { code: 'unauthorized', silent: true });
    }
    if (!res.ok) throw Object.assign(new Error(data?.error || 'server'), { code: data?.error || 'server', data });
    return data;
  }

  /* ---------- Ikonkalar ---------- */
  const ICONS = {
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    megaphone: '<path d="M3 11v2a2 2 0 0 0 2 2h1l5 4V5L6 9H5a2 2 0 0 0-2 2z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
    download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    userPlus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
    bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };
  const icon = (name) =>
    `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  const logo = `<svg class="logo" viewBox="7 7 86 86" aria-hidden="true"><polygon points="9,82 36,18 36,41.5 18.9,82" fill="#6A63F5"/><polygon points="18.9,82 36,41.5 36,60.7 27,82" fill="#3A33B8"/><polygon points="36,18 63,82 53.1,82 36,41.5" fill="#4F46E5"/><polygon points="36,41.5 53.1,82 45,82 36,60.7" fill="#262080"/><polygon points="55,82 63,82 59,72.5" fill="#1E1A66"/><polygon points="37,82 64,18 64,41.5 46.9,82" fill="#FF8B78"/><polygon points="46.9,82 64,41.5 64,60.7 55,82" fill="#E0533D"/><polygon points="64,18 91,82 81.1,82 64,41.5" fill="#FF6B57"/><polygon points="64,41.5 81.1,82 73,82 64,60.7" fill="#B8392A"/></svg>`;

  /* ---------- Karkas ---------- */
  // [manzil, nom, ikonka, guruh]
  const ROUTES = [
    ['', 'Bosh sahifa', 'home', 'Asosiy'],
    ['moderation', 'Moderatsiya', 'shield', 'Asosiy'],
    ['users', 'Foydalanuvchilar', 'users', 'Ma’lumotlar'],
    ['ads', 'Reklama vazifalari', 'megaphone', 'Ma’lumotlar'],
    ['requests', 'So‘rovlar', 'inbox', 'Ma’lumotlar'],
    ['settings', 'Sozlamalar', 'gear', 'Tizim']
  ];

  const currentRoute = () => location.hash.replace(/^#\/?/, '').split('?')[0];
  const initials = (name) =>
    String(name || 'A').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'A';

  function shell(content) {
    const route = currentRoute();
    const s = state.stats;
    const pending = s ? s.pendingUsers + s.pendingAds : 0;
    const counts = { moderation: pending, requests: s ? s.waitingApplications : 0 };
    let group = '';
    const nav = ROUTES.map(([id, label, ic, g]) => {
      const title = g !== group ? `<div class="nav-group">${esc(g)}</div>` : '';
      group = g;
      return `${title}<a href="#/${id}" ${route === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${esc(label)}</span>${
        counts[id] ? `<span class="count">${fmt(counts[id])}</span>` : ''
      }</a>`;
    }).join('');
    const name = state.me?.name || 'Admin';
    const q = route === 'users' ? state.filters.users.q : '';
    return `<div class="layout">
      <aside class="side glass">
        <div class="brand"><span class="logo-box">${logo}</span><div><b>Miqyos</b><small>Boshqaruv markazi</small></div></div>
        <nav class="nav" aria-label="Bo‘limlar">${nav}</nav>
        <div class="side-foot">
          <div class="who"><span class="avatar sm">${esc(initials(name))}</span><span><b>${esc(name)}</b><small>ID ${esc(state.me?.id)}</small></span></div>
          <button type="button" class="btn" data-act="logout">${icon('logout')}<span>Chiqish</span></button>
        </div>
      </aside>
      <div class="content">
        <header class="topbar glass">
          <form class="search" data-form="search" role="search">
            ${icon('search')}
            <label class="sr-only" for="top-q">Foydalanuvchini qidirish</label>
            <input id="top-q" name="q" type="search" placeholder="Ism, kompaniya, @username, telefon yoki ID" value="${esc(q)}">
          </form>
          <div class="top-actions">
            <button type="button" class="round hide-sm" data-act="export" title="Excel’ga yuklab olish" aria-label="Excel’ga yuklab olish">${icon('download')}</button>
            <a class="round light" href="#/moderation" title="Moderatsiya" aria-label="Moderatsiya${pending ? `: ${pending} ta kutmoqda` : ''}">${icon('bell')}${pending ? '<span class="dot"></span>' : ''}</a>
            <div class="me"><span class="avatar">${esc(initials(name))}</span><div><b>${esc(name)}</b><small>Admin</small></div></div>
          </div>
        </header>
        <main class="main" id="main">${content}</main>
      </div>
    </div>`;
  }

  const loading = '<div class="empty"><div class="spinner" style="margin:0 auto"></div></div>';

  function showLogin() {
    const bot = state.bot ? `@${esc(state.bot)}` : 'Miqyos botiga';
    const link = state.bot ? `<a class="btn btn-primary" href="https://t.me/${esc(state.bot)}" target="_blank" rel="noopener">Botni ochish</a>` : '';
    root.innerHTML = `<div class="login"><div class="card">
      <span class="logo-box">${logo}</span>
      <h1>Miqyos admin panel</h1>
      <ol>
        <li>Telegramda ${bot} <code>/admin</code> buyrug‘ini yuboring.</li>
        <li>Bot yuborgan “Admin panelni ochish” tugmasini bosing.</li>
      </ol>
      <p class="muted small">Havola 10 daqiqa ichida bir marta ishlaydi. Faqat adminlar (ADMIN_IDS) kira oladi.</p>
      ${link}
    </div></div>`;
  }

  async function refreshStats() {
    state.stats = await api('/api/admin/stats');
    return state.stats;
  }

  async function render() {
    const route = currentRoute();
    const views = { '': viewDashboard, moderation: viewModeration, users: viewUsers, ads: viewAds, requests: viewRequests, settings: viewSettings };
    const view = views[route] || viewDashboard;
    root.innerHTML = shell(loading);
    try {
      await refreshStats();
      root.innerHTML = shell(await view());
    } catch (e) {
      if (!e.silent) root.innerHTML = shell(`<div class="empty">${esc(errorText(e))}</div>`);
    }
  }

  /* ---------- Bosh sahifa ---------- */
  const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
  const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

  function greeting() {
    const h = new Date().getHours();
    if (h >= 5 && h < 11) return 'Xayrli tong';
    if (h >= 11 && h < 17) return 'Xayrli kun';
    if (h >= 17 && h < 22) return 'Xayrli kech';
    return 'Xayrli tun';
  }

  // Server kunni Toshkent vaqtida (UTC+5) beradi; brauzer qaysi zonada bo'lsa ham o'sha kun ko'rinadi
  const tashkentDay = (ts) => new Date((ts + 5 * 3600) * 1000);

  // Grafik: so'nggi 14 kun, ustunlar
  function barChart(daily, kind) {
    const values = daily.map((d) => d[kind] || 0);
    const max = Math.max(...values);
    // O'qdagi qiymatlar "chiroyli" sonlarga yaxlitlanadi
    const step = max <= 4 ? 1 : Math.ceil(max / 4 / (max > 40 ? 10 : 1)) * (max > 40 ? 10 : 1);
    const top = Math.max(4, step * 4);
    const axis = [4, 3, 2, 1, 0].map((k) => `<span>${fmt((top / 4) * k)}</span>`).join('');
    const bars = daily
      .map((d, i) => {
        const v = d[kind] || 0;
        const day = tashkentDay(d.date);
        const label = `${day.getUTCDate()}-${MONTHS[day.getUTCMonth()]}: ${v}`;
        return `<div class="bar ${i === daily.length - 1 ? 'today' : ''}" style="--h:${(v / top) * 100}%;--i:${i}" title="${esc(label)}"><b>${fmt(v)}</b></div>`;
      })
      .join('');
    const labels = daily.map((d) => `<span>${tashkentDay(d.date).getUTCDate()}</span>`).join('');
    return `<div class="bars ${kind === 'applications' ? 'apps' : ''}" role="img" aria-label="So‘nggi 14 kun">
      <div class="axis" aria-hidden="true">${axis}</div><div class="plot">${bars}</div><div class="labels" aria-hidden="true">${labels}</div></div>`;
  }

  // Donut: foydalanuvchilar tarkibi
  function donut(parts) {
    const total = parts.reduce((n, p) => n + p.value, 0);
    const r = 60;
    const c = 2 * Math.PI * r;
    const gap = parts.filter((p) => p.value).length > 1 ? 6 : 0;
    let offset = 0;
    const arcs = parts
      .filter((p) => p.value)
      .map((p) => {
        const len = Math.max(0, (p.value / total) * c - gap);
        const arc = `<circle r="${r}" cx="80" cy="80" stroke="${p.color}" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}"/>`;
        offset += (p.value / total) * c;
        return arc;
      })
      .join('');
    const legend = parts
      .map((p) => `<a href="${p.href}"><i style="background:${p.color}"></i><span>${esc(p.label)}</span><b>${fmt(p.value)}</b></a>`)
      .join('');
    return `<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 160 160" aria-hidden="true">
        <circle r="${r}" cx="80" cy="80" stroke="var(--field)"/>${arcs}</svg>
        <div class="center"><strong>${fmt(total)}</strong><span>jami</span></div></div>
      <div class="legend">${legend}</div></div>`;
  }

  async function viewDashboard() {
    const s = state.stats;
    const kpi = ({ label, value, sub = '', href = '', ic, alert = false, tag = '' }) => {
      const el = href ? 'a' : 'div';
      return `<${el} class="kpi ${alert ? 'alert' : ''}" ${href ? `href="${href}"` : ''}>
        <span class="ic">${icon(ic)}</span>${tag ? `<span class="tag">${tag}</span>` : ''}
        <strong>${fmt(value)}</strong><span class="lbl">${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</${el}>`;
    };
    const pending = s.pendingUsers + s.pendingAds;
    const d = new Date();
    const first = String(state.me?.name || '').trim().split(/\s+/)[0];
    const daily = s.daily || [];
    const kind = state.chart;
    const sum = daily.reduce((n, x) => n + (x[kind] || 0), 0);
    const chartBtn = (k, label) => `<button type="button" data-act="chart" data-kind="${k}" aria-pressed="${kind === k}">${label}</button>`;
    return `<div class="head"><div><h1>${greeting()}${first ? `, ${esc(first)}` : ''}</h1>
        <p>${WEEKDAYS[d.getDay()]}, ${d.getDate()}-${MONTHS[d.getMonth()]} · ${pending ? `${pending} ta ish tasdiqlashni kutmoqda` : 'hamma narsa tartibda'}</p></div>
        <div class="btn-row">${exportButton}<a class="btn btn-primary" href="#/moderation">${icon('shield')}<span>Moderatsiya</span></a></div></div>
      <div class="overview">
        <section class="card">
          <div class="card-head"><div><h2>${kind === 'users' ? 'Yangi foydalanuvchilar' : 'Yangi so‘rovlar'}</h2>
            <p>So‘nggi 14 kunda ${fmt(sum)} ta</p></div>
            <div class="seg" role="group" aria-label="Grafik">${chartBtn('users', 'Foydalanuvchilar')}${chartBtn('applications', 'So‘rovlar')}</div></div>
          ${daily.length ? barChart(daily, kind) : '<p class="empty">Ma’lumot yo‘q</p>'}
        </section>
        <section class="card">
          <div class="card-head"><div><h2>Foydalanuvchilar tarkibi</h2><p>Bosib, ro‘yxatni oching</p></div></div>
          ${donut([
            // Moderatsiyadagilar blogerlar/bizneslardan ayirib, alohida bo'lak qilib ko'rsatiladi
            { label: 'Blogerlar', value: Math.max(0, s.bloggers - (s.pendingBloggers || 0)), color: 'var(--c-blogger)', href: '#/users?role=blogger' },
            { label: 'Bizneslar', value: Math.max(0, s.businesses - (s.pendingBusinesses || 0)), color: 'var(--c-business)', href: '#/users?role=business' },
            { label: 'Moderatsiyada', value: s.pendingUsers, color: 'var(--c-pending)', href: '#/users?status=pending' },
            { label: 'Ro‘yxatdan o‘tayotganlar', value: s.incomplete, color: 'var(--c-incomplete)', href: '#/users?status=incomplete' }
          ])}
        </section>
      </div>
      <div class="kpis">
        ${s.teamApplications ? kpi({ label: 'Jamoa javobini kutmoqda', value: s.teamApplications, sub: 'Jamoa kiritgan bizneslarning so‘rov va natijalari', href: '#/requests?status=team', ic: 'inbox', alert: true, tag: pill('pending', 'Yangi') }) : ''}
        ${kpi({ label: 'Profil tasdiq kutmoqda', value: s.pendingUsers, href: '#/moderation', ic: 'shield', alert: s.pendingUsers > 0, tag: s.pendingUsers ? pill('pending', 'Yangi') : '' })}
        ${kpi({ label: 'Vazifa tasdiq kutmoqda', value: s.pendingAds, href: '#/moderation', ic: 'clock', alert: s.pendingAds > 0, tag: s.pendingAds ? pill('pending', 'Yangi') : '' })}
        ${kpi({ label: 'Blogerlar', value: s.bloggers, href: '#/users?role=blogger', ic: 'star' })}
        ${kpi({ label: 'Bizneslar', value: s.businesses, href: '#/users?role=business', ic: 'briefcase' })}
        ${kpi({ label: 'Faol reklama vazifalari', value: s.activeAds, href: '#/ads', ic: 'megaphone' })}
        ${kpi({ label: 'So‘rovlar', value: s.applications, sub: `Qabul qilingan: ${fmt(s.accepted)} · kutilmoqda: ${fmt(s.waitingApplications)}`, href: '#/requests', ic: 'inbox' })}
        ${kpi({ label: 'Ro‘yxatdan o‘tmoqda', value: s.incomplete, sub: 'Savollarni oxirigacha javob bermaganlar', href: '#/users?status=incomplete', ic: 'userPlus' })}
        ${kpi({ label: 'Yangi: 7 kunda', value: s.week.users, sub: `Vazifalar: ${fmt(s.week.ads)} · so‘rovlar: ${fmt(s.week.applications)}`, ic: 'users', tag: s.week.users ? pill('approved', `+${fmt(s.week.users)}`) : '' })}
      </div>`;
  }

  /* ---------- Moderatsiya ---------- */
  const fact = (label, value) => (value ? `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>` : '');
  const link = (url, text) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text || url.replace(/^https?:\/\/(www\.)?/, ''))}</a>` : '');
  const tgLink = (u) => (u.username ? link(`https://t.me/${u.username}`, `@${u.username}`) : '');
  const photo = (src, alt = '') => (src ? `<button type="button" class="photo" data-act="zoom" data-src="${esc(src)}"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></button>` : '');

  // Kartochka tepasidagi rasm: ustida holat va toifa yorliqlari
  const cover = (src, alt, tag, price = '') => `<div class="cover">${photo(src, alt)}
    <div class="chips"><span class="chip">${icon('clock')}Moderatsiyada</span>${tag ? `<span class="chip">${esc(tag)}</span>` : ''}</div>
    ${price ? `<span class="chip price">${esc(price)}</span>` : ''}</div>`;

  const VIDEO_STYLE = { self: 'jonli suratga oladi', ai: 'AI yordamida', both: 'jonli va AI' };

  function userFacts(u) {
    if (u.role === 'business') {
      return [
        fact('Kompaniya', esc(u.company)),
        fact('Toifa', esc(u.category)),
        fact('Hudud', esc(u.region)),
        fact('Ism', esc(u.name)),
        fact('Telegram', tgLink(u)),
        fact('Telefon', esc(u.phone))
      ].join('');
    }
    return [
      fact('Ism', esc(u.name)),
      fact('Platforma', esc(u.platform)),
      fact('Profil', link(u.profileUrl, u.profile) || esc(u.profile)),
      fact('Obunachilar', esc(u.followers)),
      ...(u.views || []).map((v) => fact(v.label, v.value ? esc(v.value) : '<span class="muted">kiritilmagan</span>')),
      fact('Yo‘nalish', esc(u.niche)),
      fact('Video', VIDEO_STYLE[u.videoStyle] || '<span class="muted">ko‘rsatilmagan</span>'),
      fact('Auditoriya', esc(u.region)),
      fact('Telegram', tgLink(u)),
      fact('Telefon', esc(u.phone)),
      fact('Statistika', u.statsImage ? 'skrinshot bor' : 'yuborilmagan'),
      u.statsImage2 ? fact('Hududlar', 'skrinshot bor') : ''
    ].join('');
  }

  function userCard(u) {
    const title = u.role === 'business' ? u.company : u.name;
    return `<article class="card item">
      ${u.statsImage ? cover(u.statsImage, 'Statistika', ROLE[u.role]) : `<div class="item-tags">${userPill(u)}${pill('role', ROLE[u.role] || '')}</div>`}
      <div class="item-head"><div class="person"><span class="avatar sm">${esc(initials(title))}</span><div><h3>${esc(title)}</h3>
        <span class="muted small">${esc(ROLE[u.role] || '')} · ${date(u.registeredAt)}</span></div></div></div>
      <dl class="facts">${userFacts(u)}</dl>
      <div class="btn-row">
        <button type="button" class="btn btn-soft" data-act="open-user" data-id="${u.id}">${icon('eye')}<span>Batafsil</span></button>
        <button type="button" class="btn btn-ok" data-act="user-mod" data-id="${u.id}" data-action="approve">${icon('check')}<span>Tasdiqlash</span></button>
      </div>
      <button type="button" class="btn btn-danger" data-act="user-mod" data-id="${u.id}" data-action="reject">Rad etish</button>
    </article>`;
  }

  const dealName = (c) => (c.dealType === 'money' ? '💵 Pul' : '🤝 Barter') + (c.contentMode === 'ugc' ? ' · 🎬 UGC' : '');

  function adFacts(c) {
    return [
      fact('Biznes', `${esc(c.business.company)}${c.business.contact ? ` <span class="muted">(${esc(c.business.contact)})</span>` : ''}`),
      fact('Toifa', esc(c.category)),
      fact('Hudud', esc([c.region, c.city].filter(Boolean).join(', '))),
      fact('Turi', dealName(c)),
      fact(c.dealType === 'money' ? 'To‘lov' : 'Sovg‘a qiymati', money(c.value)),
      ...(c.contentMode === 'ugc' ? [fact('UGC video', `${c.usageMonths} oy · ${c.adsAllowed ? 'pullik reklamada ham' : 'faqat o‘z sahifasida'}`)] : []),
      ...(c.contentMode === 'ugc' && c.videoSpec ? [fact('Video talablari', esc(`${c.videoSpec.seconds} soniya · ${c.videoSpec.orientation === 'vertical' ? 'vertikal 9:16' : 'gorizontal 16:9'} · yuz: ${{ any: 'farqi yo‘q', yes: 'ko‘rinadi', no: 'ko‘rinmaydi' }[c.videoSpec.face]} · til: ${{ any: 'farqi yo‘q', uz: 'o‘zbek', ru: 'rus' }[c.videoSpec.lang]}${c.videoSpec.subtitles ? ' · subtitr' : ''} · ${c.videoSpec.revisions} ta tuzatish`))] : []),
      fact('Platformalar', esc(c.platforms.join(', '))),
      fact('Format', esc(c.format)),
      fact('Talab', [c.minFollowers ? `${fmt(c.minFollowers)}+ obunachi` : '', c.minViews ? `${fmt(c.minViews)}+ o‘rtacha ko‘rish` : ''].filter(Boolean).join(' · ') || 'yo‘q'),
      fact('Muddat', `${c.days} kun`),
      fact('O‘rinlar', `${c.accepted} / ${c.slots}`)
    ].join('');
  }

  function adCard(c) {
    return `<article class="card item">
      ${c.image?.url ? cover(c.image.url, c.title, c.category, money(c.value)) : ''}
      ${c.image?.url ? '' : `<div class="item-tags">${adPill(c)}</div>`}
      <div class="item-head"><div><h3>${esc(c.title)}</h3><span class="muted small">${esc(c.business.company)} · ${date(c.createdAt)}</span></div></div>
      <dl class="facts">${adFacts(c)}</dl>
      ${c.description ? `<p class="quote">${esc(c.description)}</p>` : ''}
      <div class="btn-row">${adActions(c)}</div>
    </article>`;
  }

  function adActions(c) {
    const buttons = [];
    if (c.moderation === 'pending') {
      buttons.push(`<button type="button" class="btn btn-ok" data-act="ad-mod" data-id="${c.id}" data-action="approve">${icon('check')}<span>Tasdiqlash</span></button>`);
      buttons.push(`<button type="button" class="btn btn-danger" data-act="ad-mod" data-id="${c.id}" data-action="reject">Rad etish</button>`);
    }
    if (c.status === 'active' && c.moderation === 'approved') {
      buttons.push(`<button type="button" class="btn btn-danger" data-act="ad-close" data-id="${c.id}" data-managed="${c.managed ? 1 : ''}">Yopish</button>`);
    }
    if (c.moderation !== 'rejected') {
      buttons.push(`<button type="button" class="btn btn-soft" data-act="ad-edit" data-id="${c.id}">${icon('pencil')}<span>Tahrirlash</span></button>`);
    }
    return buttons.join('');
  }

  async function viewModeration() {
    const f = state.filters.moderation;
    // Obunachilar faqat blogerlarda bor: oraliq tanlansa rol "Bloger" bo'ladi
    if (f.followers && f.role === 'business') f.role = 'blogger';
    const [users, ads] = await Promise.all([
      api(`/api/admin/users?${query({ status: 'pending', ...f })}`),
      api('/api/admin/campaigns?moderation=pending&status=active')
    ]);
    const filtered = f.role || f.followers || f.region;
    const usersHtml = users.users.length
      ? `<div class="queue">${users.users.map(userCard).join('')}</div>${pager(users, 'moderation')}`
      : `<div class="card empty">${filtered ? 'Bu filtrga mos profil yo‘q.' : 'Tasdiq kutayotgan profil yo‘q.'}</div>`;
    const filters = `<form class="filters" data-form="moderation">
        <select class="control" name="role" aria-label="Rol">${options([['', 'Barcha rollar'], ['blogger', 'Blogerlar'], ['business', 'Bizneslar']], f.role)}</select>
        <select class="control" name="followers" aria-label="Obunachilar soni">${options([['', 'Obunachilar: hammasi'], ...FOLLOWER_OPTIONS], f.followers)}</select>
        ${regionSelect(f.region)}
      </form>`;
    const adsHtml = ads.campaigns.length ? `<div class="queue">${ads.campaigns.map(adCard).join('')}</div>` : '<div class="card empty">Tasdiq kutayotgan vazifa yo‘q.</div>';
    return `<div class="head"><div><h1>Moderatsiya</h1><p>Tasdiqlansa foydalanuvchiga botda xabar boradi</p></div></div>
      <h2 class="section-title">Profillar ${users.total ? pill('pending', users.total) : ''}</h2>${filters}${usersHtml}
      <h2 class="section-title">Reklama vazifalari ${ads.total ? pill('pending', ads.total) : ''}</h2>${adsHtml}`;
  }

  /* ---------- Ro'yxatlar ---------- */
  function pager(data, kind) {
    if (data.total <= data.pageSize) return `<div class="pager"><span>Jami: ${fmt(data.total)}</span></div>`;
    const from = (data.page - 1) * data.pageSize + 1;
    const to = Math.min(data.total, data.page * data.pageSize);
    return `<div class="pager"><span>${fmt(from)}–${fmt(to)} / ${fmt(data.total)}</span><div class="btn-row">
      <button type="button" class="btn" data-act="page" data-kind="${kind}" data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>Oldingi</button>
      <button type="button" class="btn" data-act="page" data-kind="${kind}" data-page="${data.page + 1}" ${to >= data.total ? 'disabled' : ''}>Keyingi</button>
    </div></div>`;
  }

  const options = (pairs, selected) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const query = (obj) => new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== '' && v != null)).toString();

  // Bosh sahifadagi havolalar filtr bilan ochiladi (#/users?role=blogger)
  function applyHashFilters(kind) {
    const q = location.hash.split('?')[1];
    if (!q) return;
    const params = new URLSearchParams(q);
    const f = state.filters[kind];
    // Havoladagi filtr oldingi tanlovlar o'rniga to'liq qo'llanadi
    for (const key of Object.keys(f)) f[key] = params.get(key) || '';
    f.page = 1;
    history.replaceState(null, '', `#/${kind}`);
  }

  // Filtrga mos sonlar: jami, blogerlar, bizneslar (rol yoki holat o'zgarsa ham yangilanadi)
  function userCounts(data) {
    const c = data.counts || {};
    const chip = (label, value, color) =>
      `<span class="count-chip"><i style="background:${color}"></i>${label}: <strong>${fmt(value || 0)}</strong></span>`;
    return `<div class="counts" aria-live="polite">${chip('Jami', data.total, 'var(--ink)')}${chip('Blogerlar', c.bloggers, 'var(--c-blogger)')}${chip('Bizneslar', c.businesses, 'var(--c-business)')}</div>`;
  }

  async function viewUsers() {
    applyHashFilters('users');
    const f = state.filters.users;
    const data = await api(`/api/admin/users?${query(f)}`);
    const rows = data.users
      .map(
        (u) => `<tr data-open="user" data-id="${u.id}">
          <td data-label="Ism"><strong>${esc(u.role === 'business' ? u.company || u.name : u.name)}</strong><span class="sub">${u.managed ? TEAM : `${u.username ? `@${esc(u.username)} · ` : ''}ID ${u.id}`}</span></td>
          <td data-label="Rol">${u.role ? pill('role', ROLE[u.role]) : '—'}</td>
          <td data-label="Ma’lumot">${u.role === 'business' ? esc(u.category || '') : `${esc(u.platform || '')}${u.followers ? ` · ${esc(u.followers)}` : ''}<span class="sub">${esc(u.niche || '')}</span>`}</td>
          <td data-label="Hudud">${esc(u.region || '—')}</td>
          <td data-label="Telefon" class="num">${esc(u.phone || '—')}</td>
          <td data-label="Holat">${userPill(u)}</td>
          <td data-label="Sana" class="num">${date(u.registeredAt || u.createdAt)}</td>
        </tr>`
      )
      .join('');
    return `<div class="head"><div><h1>Foydalanuvchilar</h1><p>Bloger va bizneslar</p></div><div class="btn-row">${exportButton}<button type="button" class="btn btn-primary" data-act="biz-new">${icon('briefcase')}<span>Biznes qo‘shish</span></button></div></div>
      <form class="filters" data-form="users">
        <label class="sr-only" for="u-q">Qidiruv</label>
        <input id="u-q" class="control" name="q" type="search" placeholder="Ism, kompaniya, @username, telefon yoki ID" value="${esc(f.q)}">
        <select class="control" name="role" aria-label="Rol">${options([['', 'Barcha rollar'], ['blogger', 'Blogerlar'], ['business', 'Bizneslar'], ['managed', 'Jamoa kiritgan bizneslar']], f.role)}</select>
        <select class="control" name="status" aria-label="Holat">${options([['', 'Barcha holatlar'], ['pending', 'Moderatsiyada'], ['approved', 'Tasdiqlangan'], ['rejected', 'Rad etilgan'], ['incomplete', 'Ro‘yxatdan o‘tmoqda']], f.status)}</select>
        <select class="control" name="followers" aria-label="Obunachilar soni">${options([['', 'Obunachilar: hammasi'], ...FOLLOWER_OPTIONS], f.followers)}</select>
        ${regionSelect(f.region)}
        <button class="btn btn-primary" type="submit">Qidirish</button>
      </form>
      ${userCounts(data)}
      ${data.users.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Ism</th><th>Rol</th><th>Ma’lumot</th><th>Hudud</th><th>Telefon</th><th>Holat</th><th>Sana</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<div class="card empty">Hech kim topilmadi.</div>'}
      ${pager(data, 'users')}`;
  }

  async function viewAds() {
    applyHashFilters('ads');
    const f = state.filters.ads;
    const data = await api(`/api/admin/campaigns?${query(f)}`);
    const rows = data.campaigns
      .map(
        (c) => `<tr data-open="ad" data-id="${c.id}">
          <td data-label="Vazifa">${c.image ? `<img class="thumb" src="${esc(c.image.thumb)}" alt="" loading="lazy">` : ''}<strong>${esc(c.title)}</strong><span class="sub">${esc(c.category)}</span></td>
          <td data-label="Biznes">${esc(c.business.company)}${c.managed ? `<span class="sub">${TEAM}</span>` : ''}</td>
          <td data-label="Hudud">${esc(c.region || '—')}</td>
          <td data-label="Qiymati" class="num">${money(c.value)}<span class="sub">${dealName(c)}</span></td>
          <td data-label="O‘rinlar" class="num">${c.accepted} / ${c.slots}</td>
          <td data-label="So‘rovlar" class="num">${c.applications}${c.pending ? ` <span class="sub">${c.pending} ta yangi</span>` : ''}</td>
          <td data-label="Holat">${adPill(c)}</td>
          <td data-label="Sana" class="num">${date(c.createdAt)}</td>
        </tr>`
      )
      .join('');
    return `<div class="head"><div><h1>Reklama vazifalari</h1><p>Barcha bizneslarning vazifalari</p></div></div>
      <form class="filters" data-form="ads">
        <label class="sr-only" for="a-q">Qidiruv</label>
        <input id="a-q" class="control" name="q" type="search" placeholder="Vazifa, kompaniya yoki manzil" value="${esc(f.q)}">
        <select class="control" name="moderation" aria-label="Moderatsiya">${options([['', 'Barcha moderatsiya holatlari'], ['pending', 'Moderatsiyada'], ['approved', 'Tasdiqlangan'], ['rejected', 'Rad etilgan']], f.moderation)}</select>
        <select class="control" name="status" aria-label="Holat">${options([['', 'Faol va yopiq'], ['active', 'Faol'], ['closed', 'Yopiq']], f.status)}</select>
        <button class="btn btn-primary" type="submit">Qidirish</button>
      </form>
      ${data.campaigns.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Vazifa</th><th>Biznes</th><th>Hudud</th><th>Qiymati</th><th>O‘rinlar</th><th>So‘rovlar</th><th>Holat</th><th>Sana</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<div class="card empty">Vazifa topilmadi.</div>'}
      ${pager(data, 'ads')}`;
  }

  const RESULT_STATUS = { submitted: ['pending', 'Natija yuborilgan'], confirmed: ['approved', 'Bajarildi'], disputed: ['rejected', 'Muammo bor'] };
  function appPills(a) {
    const r = a.result && RESULT_STATUS[a.result.status];
    return `${pill(a.status, APP_STATUS[a.status])}${r ? ` ${pill(r[0], r[1])}` : ''}${a.complaint ? ` ${pill('rejected', 'Shikoyat')}` : ''}`;
  }

  const COMPLAINT_REASON = { no_product: 'Mahsulot yoki pul berilmadi', no_answer: 'Javob bermayapti', extra_demand: 'Vazifada yo‘q narsa so‘radi', other: 'Boshqa' };
  const complaintText = (a) =>
    a.complaint ? `<span class="sub">Shikoyat: ${esc(COMPLAINT_REASON[a.complaint.reason] || a.complaint.reason)}${a.complaint.note ? ` — ${esc(a.complaint.note)}` : ''}</span>` : '';

  // Jamoa boshqaradigan biznes: javobni jamoa beradi
  function appActions(a) {
    state.apps.set(a.id, a);
    if (!a.managed) return '';
    if (a.status === 'pending') {
      return `<div class="btn-row app-actions"><button type="button" class="btn btn-ok" data-act="app-decide" data-id="${a.id}" data-decision="accept">Qabul qilish</button>
        <button type="button" class="btn btn-danger" data-act="app-decide" data-id="${a.id}" data-decision="reject">Rad etish</button></div>`;
    }
    if (a.result?.status === 'submitted') {
      return `<div class="btn-row app-actions"><button type="button" class="btn btn-ok" data-act="app-result" data-id="${a.id}">${icon('eye')}<span>Natijani tekshirish</span></button></div>`;
    }
    return '';
  }

  async function viewRequests() {
    applyHashFilters('requests');
    const f = state.filters.requests;
    const data = await api(`/api/admin/applications?${query(f)}`);
    const rows = data.applications
      .map(
        (a) => `<tr>
          <td data-label="Sana" class="num">${date(a.createdAt)}</td>
          <td data-label="Bloger"><a href="#" data-act="open-user" data-id="${a.blogger.id}">${esc(a.blogger.name)}</a><span class="sub">${esc(a.blogger.platform || '')} · ${esc(a.blogger.followers || '')}</span></td>
          <td data-label="Vazifa"><a href="#" data-act="open-ad" data-id="${a.campaign.id}">${esc(a.campaign.title)}</a></td>
          <td data-label="Biznes"><a href="#" data-act="open-user" data-id="${a.business.id}">${esc(a.business.company)}</a>${a.managed ? `<span class="sub">${TEAM}</span>` : ''}</td>
          <td data-label="Holat">${appPills(a)}</td>
          <td data-label="Xabar">${esc(a.message || '—')}${complaintText(a)}${appActions(a)}</td>
        </tr>`
      )
      .join('');
    return `<div class="head"><div><h1>So‘rovlar</h1><p>Blogerlarning vazifalarga yuborgan so‘rovlari</p></div>
      <button type="button" class="btn btn-danger" data-act="close-unanswered">Javobsizlarni yopish</button></div>
      <form class="filters" data-form="requests">
        <select class="control" name="status" aria-label="Holat">${options([['', 'Barcha so‘rovlar'], ['team', 'Jamoa javobini kutmoqda'], ['pending', 'Kutilmoqda'], ['accepted', 'Qabul qilingan'], ['rejected', 'Rad etilgan'], ['complaint', 'Shikoyatlar']], f.status)}</select>
        <button class="btn btn-primary" type="submit">Ko‘rsatish</button>
      </form>
      ${data.applications.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Sana</th><th>Bloger</th><th>Vazifa</th><th>Biznes</th><th>Holat</th><th>Xabar</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<div class="card empty">So‘rov topilmadi.</div>'}
      ${pager(data, 'requests')}`;
  }

  /* ---------- Sozlamalar ---------- */
  async function viewSettings() {
    const s = await api('/api/admin/settings');
    state.bot = s.bot || state.bot;
    const KINDS = [
      ['blogger', 'Yangi blogerlar', '/ulash bloger'],
      ['business', 'Yangi bizneslar', '/ulash biznes'],
      ['ads', 'Reklama vazifalari', '/ulash elon']
    ];
    const rows = KINDS.map(([kind, label, cmd]) => {
      const g = s.groups[kind];
      return `<div class="setting"><div><strong>${esc(label)}</strong><span class="sub">${
        g ? esc(g.title || `Guruh ID ${g.id}`) : kind === 'ads' && s.groups.business ? 'Hozircha bizneslar guruhiga keladi' : `Ulash uchun guruhda ${esc(cmd)} yozing`
      }</span></div>${g ? `<button type="button" class="btn btn-danger" data-act="unbind" data-kind="${kind}">Uzish</button>` : pill('muted', 'Ulanmagan')}</div>`;
    }).join('');
    return `<div class="head"><div><h1>Sozlamalar</h1></div></div>
      <div class="grid">
        <section class="card"><h2>Moderatsiya guruhlari</h2>
          <div class="grid" style="gap:8px">${rows}</div>
          <p class="muted small" style="margin-top:12px">Guruhni ulash: botni guruhga qo‘shing va guruhda <code>/ulash</code> (hammasi), <code>/ulash bloger</code>, <code>/ulash biznes</code> yoki <code>/ulash elon</code> yozing. Guruh ulanmagan bo‘lsa, xabarlar adminlarga shaxsan keladi.</p>
        </section>
        <section class="card"><h2>Hisob</h2>
          <p>${esc(state.me?.name || 'Admin')} · Telegram ID <b>${esc(state.me?.id)}</b>${s.bot ? ` · Bot: <a href="https://t.me/${esc(s.bot)}" target="_blank" rel="noopener">@${esc(s.bot)}</a>` : ''}</p>
          <p class="muted small" style="margin:8px 0 12px">Adminlar ro‘yxati GitHub’dagi ADMIN_IDS secretida. U yerdan olib tashlangan admin panelga kira olmaydi.</p>
          <button type="button" class="btn" data-act="logout">Chiqish</button>
        </section>
      </div>`;
  }

  /* ---------- Batafsil oyna ---------- */
  function openDrawer(html) {
    closeDrawer();
    const bg = document.createElement('div');
    bg.className = 'drawer-bg';
    bg.dataset.act = 'close-drawer';
    const panel = document.createElement('aside');
    panel.className = 'drawer';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.innerHTML = html;
    document.body.append(bg, panel);
    panel.querySelector('.close')?.focus();
  }

  function closeDrawer() {
    document.querySelectorAll('.drawer, .drawer-bg').forEach((el) => el.remove());
  }

  const drawerHead = (title, sub, statusPill) =>
    `<div class="drawer-head"><div><h2>${esc(title)}</h2><span class="muted small">${sub}</span></div>
      <button type="button" class="close" data-act="close-drawer" aria-label="Yopish">✕</button></div>${statusPill ? `<div>${statusPill}</div>` : ''}`;

  async function openUser(id) {
    openDrawer(loading);
    try {
      const { user: u, campaigns, applications } = await api(`/api/admin/users/${id}`);
      const actions = [];
      if (u.registered && u.moderation !== 'approved') actions.push(`<button type="button" class="btn btn-ok" data-act="user-mod" data-id="${u.id}" data-action="approve">Tasdiqlash</button>`);
      if (u.registered && u.role === 'blogger' && u.moderation !== 'approved') actions.push(`<button type="button" class="btn btn-soft" data-act="user-mod" data-id="${u.id}" data-action="approve_ugc">Faqat UGC uchun</button>`);
      if (u.registered && u.moderation === 'pending') actions.push(`<button type="button" class="btn btn-danger" data-act="user-mod" data-id="${u.id}" data-action="reject">Rad etish</button>`);
      if (u.registered && u.moderation === 'approved') actions.push(`<button type="button" class="btn btn-danger" data-act="user-mod" data-id="${u.id}" data-action="block">Bloklash</button>`);
      if (u.role === 'business' && u.registered && u.moderation === 'approved') {
        if (u.managed) actions.unshift(`<button type="button" class="btn btn-soft" data-act="biz-claim" data-id="${u.id}">Biznesga topshirish</button>`);
        actions.unshift(`<button type="button" class="btn btn-primary" data-act="ad-new" data-id="${u.id}">${icon('megaphone')}<span>Vazifa qo‘shish</span></button>`);
      }
      if (u.managed) {
        actions.push(`<button type="button" class="btn btn-soft" data-act="biz-edit" data-id="${u.id}">${icon('pencil')}<span>Tahrirlash</span></button>`);
      }
      actions.push(`<button type="button" class="btn btn-danger" data-act="user-delete" data-id="${u.id}">O‘chirish</button>`);
      const related = campaigns
        ? `<h3 class="section-title" style="margin:6px 0 0">Reklama vazifalari (${campaigns.length})</h3><div class="related">${
            campaigns.map((c) => `<a class="row" href="#" data-act="open-ad" data-id="${c.id}"><span>${esc(c.title)}</span>${adPill(c)}</a>`).join('') || '<p class="muted small">Yo‘q</p>'
          }</div>`
        : `<h3 class="section-title" style="margin:6px 0 0">So‘rovlari (${applications.length})</h3><div class="related">${
            applications.map((a) => `<a class="row" href="#" data-act="open-ad" data-id="${a.campaign.id}"><span>${esc(a.campaign.title)} <span class="sub">${esc(a.business.company)}</span></span>${pill(a.status, APP_STATUS[a.status])}</a>`).join('') || '<p class="muted small">Yo‘q</p>'
          }</div>`;
      openDrawer(`${drawerHead(u.role === 'business' ? u.company || u.name : u.name, `${esc(ROLE[u.role] || '—')} · ${u.managed ? '' : `ID ${u.id} · `}${date(u.registeredAt || u.createdAt)}`, `${userPill(u)}${teamPill(u)}`)}
        ${u.managed ? '<p class="notice">Bu biznesni jamoa boshqaradi: blogerlarning so‘rovlari vazifalar guruhiga va “So‘rovlar” bo‘limiga keladi.</p>' : ''}
        <section class="card"><dl class="facts">${userFacts(u)}${fact('Til', u.lang === 'ru' ? 'Ruscha' : 'O‘zbekcha')}</dl></section>
        ${u.role === 'business' && u.moderation === 'approved' ? accessCard(u) : ''}
        ${u.role === 'blogger' ? videoStyleCard(u) : ''}
        ${photo(u.statsImage, 'Statistika')}
        ${photo(u.statsImage2, 'Hududlar')}
        <div class="btn-row">${actions.join('')}</div>
        ${related}`);
    } catch (e) {
      if (!e.silent) openDrawer(`${drawerHead('Xatolik', '', '')}<p>${esc(errorText(e))}</p>`);
    }
  }

  async function openAd(id) {
    openDrawer(loading);
    try {
      const { campaign: c, applications } = await api(`/api/admin/campaigns/${id}`);
      const related = applications
        .map(
          (a) => `<a class="row" href="#" data-act="open-user" data-id="${a.blogger.id}"><span>${esc(a.blogger.name)} <span class="sub">${esc(a.blogger.platform || '')} · ${esc(a.blogger.followers || '')}</span></span><span>${appPills(a)}</span></a>${appActions(a)}`
        )
        .join('');
      openDrawer(`${drawerHead(c.title, `${date(c.createdAt)} · ID ${c.id}`, `${adPill(c)}${teamPill(c)}`)}
        ${photo(c.image?.url, c.title)}
        <section class="card"><dl class="facts">${adFacts(c)}</dl></section>
        ${c.description ? `<p class="quote">${esc(c.description)}</p>` : ''}
        <div class="btn-row">${adActions(c)}<button type="button" class="btn" data-act="open-user" data-id="${c.business.id}">Biznes profili</button></div>
        <h3 class="section-title" style="margin:6px 0 0">So‘rovlar (${applications.length})</h3>
        <div class="related">${related || '<p class="muted small">Hali so‘rov yo‘q</p>'}</div>`);
    } catch (e) {
      if (!e.silent) openDrawer(`${drawerHead('Xatolik', '', '')}<p>${esc(errorText(e))}</p>`);
    }
  }

  /* ---------- Vazifani tahrirlash ---------- */
  const FIELD_ERRORS = {
    title: 'Nomi 3–80 belgi bo‘lsin',
    category: 'Toifani tanlang',
    value: 'Qiymat 1 000 so‘mdan katta bo‘lsin',
    platforms: 'Kamida bitta platforma tanlang',
    format: 'Formatni yozing (2–80 belgi)',
    minFollowers: 'Obunachilar sonini to‘g‘ri yozing',
    minViews: 'Ko‘rishlar sonini to‘g‘ri yozing',
    days: 'Muddat 1–90 kun',
    slots: 'O‘rinlar 1–100, qabul qilingan blogerlardan kam bo‘lmasin',
    region: 'Kamida bitta hududni tanlang',
    city: 'Shahar nomi juda uzun',
    description: 'Tavsif 600 belgidan oshmasin',
    company: 'Nomi 2–80 belgi bo‘lsin',
    name: 'Ism 2–60 belgi bo‘lsin',
    phone: 'Raqamni +998 90 123 45 67 ko‘rinishida yozing',
    consent: 'Biznesning roziligisiz qo‘shib bo‘lmaydi',
    review: 'Matn 300 belgidan oshmasin',
    note: 'Matn 300 belgidan oshmasin',
    plan: 'Ta’rif turini tanlang',
    from: 'Boshlanish sanasini tanlang',
    until: 'Tugash sanasi boshlanishidan keyin bo‘lsin'
  };

  const field = (name, label, control, hint = '') =>
    `<label class="field" data-field="${name}"><span>${esc(label)}</span>${control}${hint ? `<small class="muted">${esc(hint)}</small>` : ''}<em class="err" hidden></em></label>`;
  const input = (name, value, attrs = '') => `<input class="control" name="${name}" value="${esc(value ?? '')}" ${attrs}>`;
  // Summa maydonining nomi vazifa turiga bog'liq (tur almashtirilsa, darhol o'zgaradi)
  const valueLabel = (dealType) => (dealType === 'money' ? 'Bitta blogerga to‘lov (so‘m)' : 'Sovg‘a qiymati (so‘m)');
  const drawerError = (e) => {
    if (!e.silent) openDrawer(`${drawerHead('Xatolik', '', '')}<p>${esc(errorText(e))}</p>`);
  };
  async function loadOptions() {
    state.options = state.options || (await api('/api/admin/campaign-options'));
    return state.options;
  }

  // id — mavjud vazifani tahrirlash; businessId — shu biznes nomidan yangi vazifa
  async function editAd(id, businessId = null) {
    openDrawer(loading);
    try {
      const opts = await loadOptions();
      let c;
      if (businessId) {
        const { user: u } = await api(`/api/admin/users/${businessId}`);
        c = {
          managed: u.managed, business: { id: u.id, company: u.company }, category: u.category, platforms: ['Instagram'], accepted: 0,
          days: 14, slots: 3, raw: { category: u.raw?.category, region: 'all' }
        };
      } else c = (await api(`/api/admin/campaigns/${id}`)).campaign;
      const L = opts.limits;
      const sectors = opts.sectors
        .map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((i) => `<option value="${esc(i.id)}" ${i.id === c.raw.category ? 'selected' : ''}>${esc(i.label)}</option>`).join('')}</optgroup>`)
        .join('');
      // Eski toifa endi ro'yxatda bo'lmasa ham tanlangan holda ko'rinadi
      const known = opts.sectors.some((g) => g.items.some((i) => i.id === c.raw.category));
      const picked = String(c.raw.region || 'all').split(',');
      const regions = opts.regions
        .map((r) => `<label class="check"><input type="checkbox" name="region" value="${esc(r.id)}" ${picked.includes(r.id) ? 'checked' : ''}><span>${esc(r.label)}</span></label>`)
        .join('');
      const platforms = opts.platforms
        .map((pl) => `<label class="check"><input type="checkbox" name="platforms" value="${esc(pl)}" ${c.platforms.includes(pl) ? 'checked' : ''}><span>${esc(pl)}</span></label>`)
        .join('');
      const notice = businessId
        ? `Vazifa darhol tasdiqlangan holda chiqadi, mos blogerlarga botda xabar boradi.${c.managed ? '' : ' Biznesga ham “nomingizdan vazifa joylandi” degan xabar boradi, so‘rovlar uning o‘ziga keladi. Avval u bilan kelishing.'}`
        : c.managed
          ? 'Holat va so‘rovlar o‘zgarmaydi, blogerlarga qayta xabar yuborilmaydi.'
          : 'Saqlangach, biznesga botda “vazifangiz tahrirlandi” degan xabar boradi. Holat va so‘rovlar o‘zgarmaydi.';
      openDrawer(`${drawerHead(businessId ? 'Yangi vazifa' : 'Vazifani tahrirlash', `${businessId ? '' : `ID ${c.id} · `}${esc(c.business.company)}`, '')}
        <p class="notice">${notice}</p>
        <form class="edit-form" data-edit-ad="${c.id || ''}" data-business="${c.business.id}" data-managed="${c.managed ? 1 : ''}" novalidate>
          ${field('dealType', 'Vazifa turi', `<select class="control" name="dealType"><option value="barter" ${c.dealType === 'money' ? '' : 'selected'}>🤝 Barter (mahsulot yoki xizmat evaziga)</option><option value="money" ${c.dealType === 'money' ? 'selected' : ''}>💵 Pul (blogerga to‘lanadi)</option></select>`)}
          ${businessId ? field('contentMode', 'Kontent turi', `<select class="control" name="contentMode"><option value="post">Post: bloger o‘z sahifasida chiqaradi</option><option value="ugc">🎬 UGC video: bloger videoni biznesga topshiradi</option></select>`, 'Yaratilgandan keyin o‘zgartirib bo‘lmaydi. UGC’da obunachi va ko‘rish talabi yo‘q') : ''}
          ${businessId || c.contentMode === 'ugc' ? `<div class="two">${field('usageMonths', 'UGC: ishlatish muddati', `<select class="control" name="usageMonths">${[1, 3, 6, 12].map((n) => `<option value="${n}" ${Number(c.usageMonths || 3) === n ? 'selected' : ''}>${n} oy</option>`).join('')}</select>`, 'Faqat UGC video uchun')}
            ${field('adsAllowed', 'UGC: pullik reklamada ishlatish', `<select class="control" name="adsAllowed"><option value="" ${c.adsAllowed ? '' : 'selected'}>Yo‘q</option><option value="1" ${c.adsAllowed ? 'selected' : ''}>Ha</option></select>`)}</div>
            <div class="two">${field('specFace', 'UGC: blogerning yuzi', `<select class="control" name="specFace">${[['any', 'Farqi yo‘q'], ['yes', 'Ko‘rinadi'], ['no', 'Ko‘rinmaydi']].map(([v, t]) => `<option value="${v}" ${(c.videoSpec?.face || 'any') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
            ${field('specLang', 'UGC: video tili', `<select class="control" name="specLang">${[['any', 'Farqi yo‘q'], ['uz', 'O‘zbek'], ['ru', 'Rus']].map(([v, t]) => `<option value="${v}" ${(c.videoSpec?.lang || 'any') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}</div>
            ${field('specSubtitles', 'UGC: subtitr', `<select class="control" name="specSubtitles"><option value="" ${c.videoSpec?.subtitles ? '' : 'selected'}>Shart emas</option><option value="1" ${c.videoSpec?.subtitles ? 'selected' : ''}>Kerak</option></select>`)}` : ''}
          ${field('title', 'Nomi', input('title', c.title, `maxlength="${L.titleMax}" required`))}
          ${field('category', 'Toifa', `<select class="control" name="category">${known ? '' : `<option value="${esc(c.raw.category)}" selected>${esc(c.category)}</option>`}${sectors}</select>`)}
          <div class="two">
            ${field('value', valueLabel(c.dealType), input('value', c.value, 'type="number" inputmode="numeric" min="1000" step="1000"'))}
            ${field('minFollowers', 'Kerakli obunachilar', input('minFollowers', c.minFollowers || '', 'type="number" inputmode="numeric" min="0" placeholder="Talab yo‘q"'))}
          </div>
          ${field('minViews', 'Kerakli o‘rtacha ko‘rish', input('minViews', c.minViews || '', 'type="number" inputmode="numeric" min="0" placeholder="Talab yo‘q"'))}
          ${field('platforms', 'Platformalar', `<div class="checks">${platforms}</div>`)}
          ${field('format', 'Format', input('format', c.format, `maxlength="${L.formatMax}" placeholder="Masalan: 1 Reels + 2 Stories"`))}
          <div class="two">
            ${field('days', 'Muddat (kun)', input('days', c.days, `type="number" inputmode="numeric" min="1" max="${L.daysMax}"`))}
            ${field('slots', 'O‘rinlar', input('slots', c.slots, `type="number" inputmode="numeric" min="${Math.max(1, c.accepted)}" max="${L.slotsMax}"`), c.accepted ? `Qabul qilingan: ${c.accepted}` : '')}
          </div>
          <div class="field" data-field="region" role="group" aria-label="Hudud"><span>Hudud</span><div class="checks">${regions}</div><small class="muted">Bir nechta hududni belgilash mumkin</small><em class="err" hidden></em></div>
          ${field('city', 'Shahar yoki manzil', input('city', c.city, `maxlength="${L.cityMax}" placeholder="Ixtiyoriy"`))}
          ${field('description', 'Tavsif', `<textarea class="control" name="description" rows="5" maxlength="${L.descriptionMax}" placeholder="Ixtiyoriy">${esc(c.description)}</textarea>`)}
          ${field('image', c.image ? 'Rasmni almashtirish' : 'Rasm', '<input class="control" name="image" type="file" accept="image/*">', c.image ? 'Tanlanmasa, hozirgi rasm qoladi' : 'Ixtiyoriy, lekin rasmli vazifa yaxshiroq ko‘rinadi')}
          <div class="btn-row sticky-actions">
            <button type="button" class="btn btn-soft" data-act="${businessId ? 'open-user' : 'open-ad'}" data-id="${businessId || c.id}">Bekor qilish</button>
            <button type="submit" class="btn btn-primary">${icon('check')}<span>${businessId ? 'Vazifani joylash' : 'Saqlash'}</span></button>
          </div>
        </form>`);
      document.querySelector('.edit-form [name="title"]')?.focus();
    } catch (e) {
      if (!e.silent) openDrawer(`${drawerHead('Xatolik', '', '')}<p>${esc(errorText(e))}</p>`);
    }
  }

  // Rasm brauzerda kichraytiriladi (eng uzun tomoni 1600px, JPEG)
  async function shrinkImage(file) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw Object.assign(new Error('image'), { code: 'image_invalid' });
    }
    const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw Object.assign(new Error('image'), { code: 'image_invalid' });
    return blob;
  }

  function clearFieldErrors(form) {
    form.querySelectorAll('.field').forEach((f) => {
      f.classList.remove('bad');
      f.querySelector('.err').hidden = true;
    });
  }

  // Xato maydonlarni qizil qiladi. Maydon xatosi bo'lmasa, umumiy xabar chiqadi.
  function showFormError(form, e) {
    const fields = e.code === 'duplicate_phone' ? ['phone'] : e.data?.fields || [];
    const messages = e.code === 'duplicate_phone' ? { phone: `Bu raqam bilan biznes bor: ${e.data?.company || ''}` } : FIELD_ERRORS;
    if (!fields.length) {
      if (!e.silent) toast(errorText(e));
      return;
    }
    fields.forEach((name) => {
      const f = form.querySelector(`[data-field="${name}"]`);
      if (!f) return;
      f.classList.add('bad');
      const err = f.querySelector('.err');
      err.textContent = messages[name] || 'Tekshiring';
      err.hidden = false;
    });
    form.querySelector('.bad')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('Ba’zi maydonlarni tuzating');
  }

  // Formani yuboradi: xato bo'lsa maydonlarda ko'rsatadi, muvaffaqiyatda save() qaytargan funksiya bajariladi
  async function submitForm(form, save) {
    if (state.busy) return;
    clearFieldErrors(form);
    const button = form.querySelector('[type=submit]');
    state.busy = true;
    button.disabled = true;
    let next = null;
    try {
      next = await save();
    } catch (e) {
      showFormError(form, e);
    } finally {
      state.busy = false;
      button.disabled = false;
    }
    if (next) {
      await render();
      next();
    }
  }

  async function saveAd(form) {
    const fd = new FormData(form);
    const num = (k) => (String(fd.get(k) || '').trim() === '' ? '' : Number(fd.get(k)));
    const body = {
      title: String(fd.get('title') || '').trim(),
      category: fd.get('category'),
      dealType: fd.get('dealType'),
      // Tahrirda tur o'zgarmaydi (server joriy qiymatni oladi); faqat yangi vazifada yuboriladi
      contentMode: fd.get('contentMode') || undefined,
      usageMonths: fd.get('usageMonths') ? Number(fd.get('usageMonths')) : undefined,
      adsAllowed: fd.get('adsAllowed') === '1',
      // Maydonlar formada bo'lsagina yuboriladi; qolgan talablar server tomonda joriy qiymatida qoladi
      videoSpec: fd.get('specFace') ? { face: fd.get('specFace'), lang: fd.get('specLang'), subtitles: fd.get('specSubtitles') === '1' } : undefined,
      value: num('value'),
      platforms: fd.getAll('platforms'),
      format: String(fd.get('format') || '').trim(),
      minFollowers: num('minFollowers'),
      minViews: num('minViews'),
      days: num('days'),
      slots: num('slots'),
      region: fd.getAll('region'),
      city: String(fd.get('city') || '').trim(),
      description: String(fd.get('description') || '').trim()
    };
    const { editAd: editId, business, managed } = form.dataset;
    const file = fd.get('image');
    await submitForm(form, async () => {
      // Rasm avval tekshiriladi: yaroqsiz bo'lsa, vazifa ham yaratilmaydi
      const image = file?.size ? await shrinkImage(file) : null;
      let id = Number(editId);
      if (id) await api(`/api/admin/campaigns/${id}`, { method: 'PATCH', body });
      else {
        id = (await api(`/api/admin/businesses/${business}/campaigns`, { method: 'POST', body })).id;
        // Rasm yuklanmay qolsa, qayta bosilganda ikkinchi vazifa yaratilmasin
        form.dataset.editAd = id;
      }
      if (image) await api(`/api/admin/campaigns/${id}/image`, { method: 'PUT', raw: image });
      toast(!editId ? (managed ? 'Vazifa joylandi. Mos blogerlarga xabar boradi.' : 'Vazifa joylandi. Biznesga va mos blogerlarga xabar boradi.') : managed ? 'Saqlandi' : 'Saqlandi. Biznesga botda xabar bordi.');
      // Orqadagi ro'yxat ham yangilanadi, keyin vazifa oynasi qayta ochiladi
      return () => openAd(id);
    });
  }

  /* ---------- Jamoa kiritgan biznes ---------- */
  async function editBusiness(id = null) {
    openDrawer(loading);
    try {
      const opts = await loadOptions();
      const u = id ? (await api(`/api/admin/users/${id}`)).user : { lang: 'uz' };
      const category = u.raw?.category || '';
      const sectors = opts.sectors
        .map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((i) => `<option value="${esc(i.id)}" ${i.id === category ? 'selected' : ''}>${esc(i.label)}</option>`).join('')}</optgroup>`)
        .join('');
      openDrawer(`${drawerHead(id ? 'Biznesni tahrirlash' : 'Biznes qo‘shish', id ? esc(u.company) : 'Jamoa nomidan', '')}
        <p class="notice">${
          id
            ? 'Telefon so‘rov qabul qilingan blogerlarga ko‘rinadi.'
            : 'Biznes darhol tasdiqlanadi. Keyin uning nomidan vazifa qo‘shasiz. So‘rovlarga jamoa javob beradi, so‘ng biznesni havola orqali egasiga topshirasiz.'
        }</p>
        <form class="edit-form" data-edit-biz="${id || ''}" novalidate>
          ${field('company', 'Biznes nomi', input('company', u.company, 'maxlength="80"'))}
          ${field('category', 'Toifa', `<select class="control" name="category"><option value="">Tanlang</option>${sectors}</select>`)}
          ${field('name', 'Mas’ul shaxs', input('name', u.name, 'maxlength="60"'))}
          ${field('phone', 'Telefon', input('phone', u.phone, 'type="tel" inputmode="tel" placeholder="+998 90 123 45 67"'), 'So‘rovi qabul qilingan blogerga ko‘rinadi')}
          ${field('lang', 'Xabarlar tili', `<select class="control" name="lang">${options([['uz', 'O‘zbekcha'], ['ru', 'Ruscha']], u.lang)}</select>`)}
          ${id ? '' : field('consent', 'Rozilik', '<span class="check"><input type="checkbox" name="consent" value="1"><span>Biznes platformaga qo‘shilishga va telefoni blogerlarga berilishiga rozi</span></span>')}
          <div class="btn-row sticky-actions">
            <button type="button" class="btn btn-soft" ${id ? `data-act="open-user" data-id="${id}"` : 'data-act="close-drawer"'}>Bekor qilish</button>
            <button type="submit" class="btn btn-primary">${icon('check')}<span>${id ? 'Saqlash' : 'Qo‘shish'}</span></button>
          </div>
        </form>`);
      document.querySelector('.edit-form [name="company"]')?.focus();
    } catch (e) {
      drawerError(e);
    }
  }

  function saveBusiness(form) {
    const fd = new FormData(form);
    const body = Object.fromEntries(['company', 'category', 'name', 'phone', 'lang'].map((k) => [k, String(fd.get(k) || '').trim()]));
    const id = Number(form.dataset.editBiz);
    return submitForm(form, async () => {
      if (id) await api(`/api/admin/businesses/${id}`, { method: 'PATCH', body });
      const newId = id || (await api('/api/admin/businesses', { method: 'POST', body: { ...body, consent: fd.get('consent') === '1' } })).id;
      toast(id ? 'Saqlandi' : 'Biznes qo‘shildi. Endi vazifa qo‘shing.');
      return () => openUser(newId);
    });
  }

  /* ---------- Biznes ta'rifi (bepul sinov / pullik) ---------- */
  const PLAN = { trial: 'Bepul davr', single: 'Bitta vazifa', paid: '1 oy' };
  const FREE_UNTIL = '2027-02-01'; // src/access.js bilan bir xil
  // Tayyor paketlar: tanlansa tugash sanasi va izoh o'zi to'ladi (narxlar: src/access.js, PRICE_TEXT)
  const PACKAGES = {
    free: { plan: 'trial', ads: 2, until: (from) => [addDays(from, 14), FREE_UNTIL].sort().at(-1), label: 'Bepul davr: 2 ta vazifa' },
    single: { plan: 'single', ads: 1, until: (from) => addDays(from, 30), label: '1 ta vazifa — 49 000 so‘m' },
    m1: { plan: 'paid', until: (from) => addMonths(from, 1), label: '1 oy — 199 000 so‘m' },
    keys: { plan: 'paid', until: (from) => addMonths(from, 1), label: 'Keysga rozilik uchun 1 oy bepul' }
  };
  const addMonths = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
  };
  function applyPackage(form) {
    const p = PACKAGES[form.elements.package.value];
    const from = form.elements.from.value;
    if (!p || !from) return;
    form.elements.plan.value = p.plan;
    form.elements.ads.value = p.ads || '';
    form.elements.until.value = p.until(from);
    form.elements.note.value = p.label;
  }
  const dmy = (ymd) => (ymd ? ymd.split('-').reverse().join('.') : '—');
  const addDays = (ymd, n) => {
    const d = ymd ? new Date(`${ymd}T00:00:00Z`) : new Date(Date.now() + 5 * 3600 * 1000);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  // Bloger videosi: moderator profilni ko'rib tuzatadi. Biznes "AI video" yoki "Jonli va AI video" belgisini ko'radi
  const videoStyleCard = (u) => `<section class="card"><h3 class="section-title" style="margin:0 0 8px">Video uslubi</h3>
      <select class="control" id="video-style" aria-label="Video uslubi">
        <option value="">Ko‘rsatilmagan</option>
        ${Object.entries(VIDEO_STYLE).map(([id, label]) => `<option value="${id}"${u.videoStyle === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
      </select>
      <p class="muted small">AI tanlansa, biznes so‘rovda “AI video” belgisini ko‘radi. Blogerga xabar bormaydi.</p>
      <div class="btn-row"><button type="button" class="btn btn-soft" data-act="video-style" data-id="${u.id}">Saqlash</button></div>
    </section>`;

  function accessCard(u) {
    const a = u.access;
    const status = !a ? pill('muted', 'Belgilanmagan') : a.active ? pill('active', `Ochiq · ${a.daysLeft} kun qoldi`) : pill('rejected', 'Yopilgan');
    return `<section class="card"><h3 class="section-title" style="margin:0 0 8px">Ta’rif ${status}</h3><dl class="facts">
        ${a ? fact('Turi', esc(PLAN[a.plan] || a.plan)) : ''}
        ${a ? fact('Muddati', `${esc(dmy(a.from))} – ${esc(dmy(a.until))}`) : ''}
        ${a?.adsLimit ? fact('Vazifalar', `${a.adsUsed} / ${a.adsLimit}`) : ''}
        ${a?.note ? fact('Izoh', esc(a.note)) : ''}
      </dl>
      <p class="muted small">Tugash kuni soat 00:00 da bot faol vazifalarni o‘zi yopadi va biznesga xabar beradi. Bir kun oldin eslatma boradi.</p>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-act="biz-access" data-id="${u.id}">${a?.plan === 'paid' ? 'Ta’rifni uzaytirish' : 'Ta’rif ochish'}</button></div>
    </section>`;
  }

  async function editAccess(id) {
    openDrawer(loading);
    try {
      const { user: u } = await api(`/api/admin/users/${id}`);
      const a = u.access;
      const today = addDays(null, 0);
      // Uzaytirishda yangi davr eski tugash sanasidan boshlanadi (agar u hali kelmagan bo'lsa)
      const from = a?.plan === 'paid' && a.active ? a.until : today;
      const first = a?.plan === 'trial' && !a.active && today < FREE_UNTIL ? 'free' : 'single';
      const p = PACKAGES[first];
      openDrawer(`${drawerHead('Ta’rif', esc(u.company || u.name), '')}
        <p class="notice">Biznes shu sanalar oralig‘ida vazifa joylay oladi. Bepul va bitta vazifada 5 tagacha bloger, 1 oylikda 10 tagacha bloger va 5 tagacha faol vazifa. Tugash kuni bot dostupni o‘zi yopadi.</p>
        <form class="edit-form" data-access="${id}" novalidate>
          ${field('package', 'Paket', `<select class="control" name="package">${options([...Object.entries(PACKAGES).map(([k, p]) => [k, p.label]), ['', 'Boshqa (qo‘lda)']], first)}</select>`, 'Bepul davrni faqat biznes o‘zi rozi bo‘lganda oching')}
          ${field('plan', 'Turi', `<select class="control" name="plan">${options(Object.entries(PLAN), p.plan)}</select>`)}
          ${field('ads', 'Vazifalar soni', input('ads', p.ads || '', 'type="number" inputmode="numeric" min="1" max="50"'), '1 oylik ta’rifda hisobga olinmaydi')}
          ${field('from', 'Ochilgan sana', input('from', from, 'type="date"'))}
          ${field('until', 'Tugash sanasi', input('until', p.until(from), 'type="date"'), 'Shu kuni soat 00:00 da dostup yopiladi')}
          ${field('note', 'Izoh', input('note', p.label, 'maxlength="200" placeholder="Masalan: 1 oy — 199 000 so‘m, Click"'), 'Faqat jamoaga ko‘rinadi')}
          <div class="btn-row sticky-actions">
            <button type="button" class="btn btn-soft" data-act="open-user" data-id="${id}">Bekor qilish</button>
            <button type="submit" class="btn btn-primary">${icon('check')}<span>Saqlash</span></button>
          </div>
        </form>`);
    } catch (e) {
      drawerError(e);
    }
  }

  function saveAccess(form) {
    const fd = new FormData(form);
    const body = Object.fromEntries(['plan', 'from', 'until', 'ads', 'note'].map((k) => [k, String(fd.get(k) || '').trim()]));
    const id = Number(form.dataset.access);
    return submitForm(form, async () => {
      const { access } = await api(`/api/admin/users/${id}/access`, { method: 'POST', body });
      toast(access.active ? `Ta’rif ochildi: ${dmy(access.from)} – ${dmy(access.until)}. Biznesga xabar bordi.` : 'Saqlandi');
      return () => openUser(id);
    });
  }

  async function claimBusiness(id) {
    openDrawer(loading);
    try {
      const { link: url, expiresAt } = await api(`/api/admin/businesses/${id}/claim`, { method: 'POST' });
      openDrawer(`${drawerHead('Biznesga topshirish', `${date(expiresAt)} gacha amal qiladi`, '')}
        <p class="notice">Havolani faqat biznes egasiga yuboring. Uni birinchi bo‘lib tasdiqlagan odam biznesni, vazifalarni va so‘rovlarni oladi.</p>
        <div class="field"><span>Bir martalik havola</span><input class="control" id="claim-link" readonly value="${esc(url)}"></div>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="copy-claim">Nusxa olish</button>
          <button type="button" class="btn btn-soft" data-act="open-user" data-id="${id}">Biznes profili</button></div>
        <p class="muted small">Yangi havola olinsa, eskisi ishlamaydi.</p>`);
    } catch (e) {
      drawerError(e);
    }
  }

  /* ---------- Biznes nomidan natijani tekshirish ---------- */
  function openResult(id) {
    const a = state.apps.get(id);
    if (!a?.result) return;
    const r = a.result;
    openDrawer(`${drawerHead('Natijani tekshirish', `${esc(a.campaign.title)} · ${esc(a.business.company)}`, '')}
      <section class="card"><dl class="facts">${fact('Bloger', esc(a.blogger.name))}${r.video ? fact('Video', 'Botda yuborilgan: jamoa guruhidagi xabarda') : fact('Post', link(r.postUrl))}${fact('Ko‘rishlar', r.views == null ? '' : fmt(r.views))}${fact('Izoh', esc(r.note))}</dl></section>
      <form class="edit-form" data-result="${a.id}" novalidate>
        ${field('decision', 'Qaror', `<select class="control" name="decision">${options([['confirm', 'Bajarildi'], ['dispute', 'Muammo bor']], 'confirm')}</select>`, 'Bajarildi: hamkorlik saytdagi keyslarda chiqadi')}
        ${field('rating', 'Biznesning bahosi', `<select class="control" name="rating">${options([['', 'Bahosiz'], ['5', '5'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1']], '')}</select>`)}
        ${field('review', 'Biznesning fikri yoki muammo izohi', '<textarea class="control" name="review" rows="4" maxlength="300" placeholder="Ixtiyoriy"></textarea>', 'Faqat biznesning o‘z so‘zlarini yozing')}
        <div class="btn-row sticky-actions">
          <button type="button" class="btn btn-soft" data-act="close-drawer">Bekor qilish</button>
          <button type="submit" class="btn btn-primary">${icon('check')}<span>Saqlash</span></button>
        </div>
      </form>`);
  }

  function saveResult(form) {
    const fd = new FormData(form);
    const text = String(fd.get('review') || '').trim();
    const confirm = fd.get('decision') === 'confirm';
    const body = confirm ? { decision: 'confirm', review: text, rating: fd.get('rating') } : { decision: 'dispute', note: text };
    return submitForm(form, async () => {
      await api(`/api/admin/applications/${form.dataset.result}/result`, { method: 'POST', body });
      toast(confirm ? 'Tasdiqlandi: keys saytga qo‘shildi' : 'Blogerga xabar bordi');
      return closeDrawer;
    });
  }

  /* ---------- Excel'ga yuklab olish ---------- */
  // Hamma ma'lumot: blogerlar, bizneslar, reklama vazifalari va so'rovlar — to'rt varaqli bitta fayl.
  // Server 500 tadan beradi, fayl brauzerda yasaladi (xlsx.js).
  const exportButton = `<button type="button" class="btn btn-soft" data-act="export">${icon('download')}<span>Excel’ga yuklab olish</span></button>`;

  const dateCell = (ts) => (ts ? date(ts) : '');
  const yesNo = (v, yes, no) => (v ? yes : no);
  const LANG = { uz: 'O‘zbekcha', ru: 'Ruscha' };

  // [sarlavha, qiymat, ustun kengligi]
  const EXPORT_SHEETS = [
    {
      name: 'Blogerlar',
      kind: 'users',
      filter: (r) => r.role === 'blogger',
      columns: [
        ['Telegram ID', (r) => r.id, 13],
        ['Ism', (r) => r.name, 20],
        ['Telegram', (r) => (r.username ? `@${r.username}` : ''), 18],
        ['Telefon', (r) => r.phone, 18],
        ['Platforma', (r) => r.platform, 11],
        ['Profil', (r) => r.profile, 38],
        ['Obunachilar', (r) => r.followers, 18],
        ['Reels (o‘rtacha)', (r) => r.reels, 16],
        ['Postlar (o‘rtacha)', (r) => r.posts, 16],
        ['Istoriya (o‘rtacha)', (r) => r.stories, 16],
        ['Qamrov (30 kun)', (r) => r.accounts, 18],
        ['Ko‘rishlar (Telegram, YouTube)', (r) => r.views, 18],
        ['Reels va postlar (eski)', (r) => r.legacy, 16],
        ['Yo‘nalish', (r) => r.niche, 22],
        ['Video uslubi', (r) => r.videoStyle, 18],
        ['Auditoriya hududi', (r) => r.region, 20],
        ['Statistika skrinshoti', (r) => yesNo(r.stats, 'bor', 'yo‘q'), 12],
        ['Holat', (r) => MODERATION[r.moderation] || r.moderation, 14],
        ['Yangi vazifalar haqida xabar', (r) => yesNo(r.notifyAds, 'yoqilgan', 'o‘chirilgan'), 14],
        ['Til', (r) => LANG[r.lang] || r.lang, 11],
        ['Ro‘yxatdan o‘tgan', (r) => dateCell(r.registeredAt), 17],
        ['So‘rovlar', (r) => r.applications, 10]
      ]
    },
    {
      name: 'Bizneslar',
      kind: 'users',
      filter: (r) => r.role === 'business',
      columns: [
        ['Telegram ID', (r) => (r.managed ? 'jamoa kiritgan' : r.id), 13],
        ['Kompaniya', (r) => r.company, 26],
        ['Toifa', (r) => r.category, 18],
        ['Hudud', (r) => r.region, 20],
        ['Kontakt (ism)', (r) => r.name, 20],
        ['Telegram', (r) => (r.username ? `@${r.username}` : ''), 18],
        ['Telefon', (r) => r.phone, 18],
        ['Holat', (r) => MODERATION[r.moderation] || r.moderation, 14],
        ['Til', (r) => LANG[r.lang] || r.lang, 11],
        ['Ro‘yxatdan o‘tgan', (r) => dateCell(r.registeredAt), 17],
        ['Vazifalar', (r) => r.campaigns, 10]
      ]
    },
    {
      name: 'Vazifalar',
      kind: 'campaigns',
      columns: [
        ['ID', (r) => r.id, 7],
        ['Nomi', (r) => r.title, 28],
        ['Biznes', (r) => r.company, 24],
        ['Kontakt', (r) => r.contact, 18],
        ['Toifa', (r) => r.category, 18],
        ['Hudud', (r) => r.region, 20],
        ['Shahar', (r) => r.city, 14],
        ['Sovg‘a qiymati yoki to‘lov (so‘m)', (r) => r.value, 14],
        ['Platformalar', (r) => r.platforms, 18],
        ['Format', (r) => r.format, 26],
        ['Kerakli obunachilar', (r) => r.minFollowers, 12],
        ['Kerakli ko‘rish', (r) => r.minViews, 12],
        ['Vazifa turi', (r) => r.dealType, 10],
        ['Kontent', (r) => r.contentMode, 11],
        ['UGC muddati (oy)', (r) => r.usageMonths, 11],
        ['UGC reklama', (r) => r.adsAllowed, 10],
        ['Muddat (kun)', (r) => r.days, 9],
        ['O‘rinlar', (r) => r.slots, 9],
        ['Holat', (r) => AD_STATUS[r.status] || r.status, 10],
        ['Moderatsiya', (r) => MODERATION[r.moderation] || r.moderation, 14],
        ['So‘rovlar', (r) => r.applications, 10],
        ['Qabul qilingan', (r) => r.accepted, 10],
        ['Kutilmoqda', (r) => r.pending, 10],
        ['Yaratilgan', (r) => dateCell(r.createdAt), 17],
        ['Tavsif', (r) => r.description, 40]
      ]
    },
    {
      name: 'So‘rovlar',
      kind: 'applications',
      columns: [
        ['ID', (r) => r.id, 7],
        ['Holat', (r) => APP_STATUS[r.status] || r.status, 14],
        ['Sana', (r) => dateCell(r.createdAt), 17],
        ['Vazifa ID', (r) => r.campaignId, 9],
        ['Vazifa', (r) => r.title, 28],
        ['Biznes', (r) => r.company, 24],
        ['Bloger ID', (r) => r.bloggerId, 13],
        ['Bloger', (r) => r.bloggerName, 20],
        ['Telegram', (r) => (r.bloggerUsername ? `@${r.bloggerUsername}` : ''), 18],
        ['Telefon', (r) => r.bloggerPhone, 18],
        ['Platforma', (r) => r.platform, 11],
        ['Obunachilar', (r) => r.followers, 18],
        ['Profil', (r) => r.profile, 38],
        ['Xabar', (r) => r.message, 40]
      ]
    }
  ];

  async function fetchAllRows(kind, onProgress) {
    const rows = [];
    for (let page = 1; page <= 1000; page += 1) {
      const data = await api(`/api/admin/export/${kind}?page=${page}`);
      rows.push(...data.rows);
      onProgress(rows.length);
      if (!data.rows.length || rows.length >= data.total) break;
    }
    return rows;
  }

  function saveFile(bytes, filename) {
    const url = URL.createObjectURL(
      new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function exportExcel(button) {
    if (state.busy) return;
    if (!window.OvozaXlsx) {
      toast('Sahifani yangilab, qaytadan urinib ko‘ring.');
      return;
    }
    state.busy = true;
    button.disabled = true;
    const label = button.innerHTML;
    // Dumaloq tugmada (tepa qator) matn sig'maydi, jarayon xabarda ko'rinadi
    const compact = button.classList.contains('round');
    const progress = (text) => {
      if (compact) toast(text);
      else button.innerHTML = `${icon('download')}<span>${esc(text)}</span>`;
    };
    try {
      const data = {};
      for (const [kind, title] of [['users', 'Foydalanuvchilar'], ['campaigns', 'Vazifalar'], ['applications', 'So‘rovlar']]) {
        data[kind] = await fetchAllRows(kind, (n) => progress(`${title}: ${fmt(n)}`));
      }
      progress('Fayl tayyorlanmoqda…');
      const sheets = EXPORT_SHEETS.map((s) => {
        const rows = s.filter ? data[s.kind].filter(s.filter) : data[s.kind];
        return {
          name: s.name,
          header: s.columns.map(([h]) => h),
          widths: s.columns.map(([, , w]) => w),
          rows: rows.map((r) => s.columns.map(([, get]) => get(r)))
        };
      });
      const d = new Date();
      saveFile(window.OvozaXlsx.build(sheets), `miqyos-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.xlsx`);
      const count = (name) => sheets.find((s) => s.name === name).rows.length;
      toast(`Yuklab olindi: ${fmt(count('Blogerlar'))} bloger, ${fmt(count('Bizneslar'))} biznes, ${fmt(count('Vazifalar'))} vazifa`);
    } catch (e) {
      if (!e.silent) toast(errorText(e));
    } finally {
      button.innerHTML = label;
      button.disabled = false;
      state.busy = false;
    }
  }

  /* ---------- Amallar ---------- */
  async function act(button, fn, done) {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      await fn();
      toast(done);
      closeDrawer();
      await render();
    } catch (e) {
      if (!e.silent) toast(errorText(e));
      button.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  // Hamma javobsiz so'rovni yopadi: ro'yxat avval to'liq yig'iladi, keyin bloger boshiga bitta so'rov yuboriladi
  async function closeUnanswered(button) {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      const byBlogger = new Map();
      let total = 0;
      for (let page = 1; ; page++) {
        const data = await api(`/api/admin/applications?status=pending&page=${page}`);
        for (const a of data.applications) {
          if (a.managed) continue;
          if (!byBlogger.has(a.blogger.id)) byBlogger.set(a.blogger.id, new Set());
          byBlogger.get(a.blogger.id).add(a.id);
        }
        if (data.applications.length < data.pageSize) break;
      }
      for (const ids of byBlogger.values()) total += ids.size;
      if (!total) return toast('Javobsiz so‘rov yo‘q');
      if (!window.confirm(`${total} ta javobsiz so‘rov yopilsinmi? ${byBlogger.size} ta blogerga bittadan xabar boradi. Buni qaytarib bo‘lmaydi.`)) return;
      let closed = 0;
      let unsent = 0;
      let done = 0;
      for (const [bloggerId, set] of byBlogger) {
        const ids = [...set];
        for (let i = 0; i < ids.length; i += 50) {
          const res = await api('/api/admin/applications/close-unanswered', { method: 'POST', body: { bloggerId, ids: ids.slice(i, i + 50) } });
          closed += res.closed;
          if (res.closed && !res.notified) unsent++;
        }
        toast(`Yopilmoqda: ${++done} / ${byBlogger.size}`);
      }
      await render();
      toast(`${closed} ta so‘rov yopildi${unsent ? `, ${unsent} ta blogerga xabar bormadi` : ''}`);
    } catch (e) {
      if (!e.silent) toast(errorText(e));
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  const MOD_TEXT = {
    approve: ['', 'Tasdiqlandi. Foydalanuvchiga botda xabar bordi.'],
    approve_ugc: ['', 'Faqat UGC uchun tasdiqlandi. Blogerga botda xabar bordi.'],
    reject: ['Profil rad etilsinmi? Foydalanuvchiga xabar boradi.', 'Rad etildi'],
    block: ['Foydalanuvchi bloklansinmi? U ilovadan foydalana olmaydi, biznes bo‘lsa vazifalari yopiladi.', 'Bloklandi']
  };

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act], tr[data-open]');
    if (!el) return;
    if (el.tagName === 'A' && el.dataset.act) event.preventDefault();
    const id = Number(el.dataset.id);
    if (el.matches('tr[data-open]')) {
      if (el.dataset.open === 'user') openUser(id);
      else openAd(id);
      return;
    }
    switch (el.dataset.act) {
      case 'open-user':
        openUser(id);
        break;
      case 'open-ad':
        openAd(id);
        break;
      case 'close-drawer':
        closeDrawer();
        break;
      case 'zoom': {
        const box = document.createElement('div');
        box.className = 'lightbox';
        box.dataset.act = 'close-zoom';
        box.innerHTML = `<img src="${esc(el.dataset.src)}" alt="">`;
        document.body.append(box);
        break;
      }
      case 'close-zoom':
        el.remove();
        break;
      case 'user-mod': {
        const [question, done] = MOD_TEXT[el.dataset.action];
        if (question && !window.confirm(question)) return;
        act(el, () => api(`/api/admin/users/${id}/moderation`, { method: 'POST', body: { action: el.dataset.action } }), done);
        break;
      }
      case 'video-style': {
        const style = document.getElementById('video-style').value || null;
        act(el, () => api(`/api/admin/users/${id}/video-style`, { method: 'POST', body: { style } }), 'Video uslubi saqlandi');
        break;
      }
      case 'user-delete':
        if (!window.confirm('Foydalanuvchi va uning barcha ma’lumotlari (vazifalari, so‘rovlari) butunlay o‘chirilsinmi? Buni qaytarib bo‘lmaydi.')) return;
        act(el, () => api(`/api/admin/users/${id}`, { method: 'DELETE' }), 'O‘chirildi');
        break;
      case 'ad-mod': {
        const approve = el.dataset.action === 'approve';
        if (!approve && !window.confirm('Vazifa rad etilsinmi? U yopiladi va biznesga xabar boradi.')) return;
        act(el, () => api(`/api/admin/campaigns/${id}/moderation`, { method: 'POST', body: { action: el.dataset.action } }), approve ? 'Vazifa tasdiqlandi: blogerlarga ko‘rinadi' : 'Vazifa rad etildi');
        break;
      }
      case 'ad-edit':
        editAd(id);
        break;
      case 'biz-new':
        editBusiness();
        break;
      case 'biz-edit':
        editBusiness(id);
        break;
      case 'biz-claim':
        claimBusiness(id);
        break;
      case 'biz-access':
        editAccess(id);
        break;
      case 'copy-claim': {
        const box = document.getElementById('claim-link');
        box.select();
        navigator.clipboard.writeText(box.value).then(() => toast('Nusxa olindi'), () => toast('Havolani belgilab, qo‘lda nusxa oling'));
        break;
      }
      case 'ad-new':
        editAd(null, id);
        break;
      case 'app-decide': {
        const accept = el.dataset.decision === 'accept';
        if (!window.confirm(accept ? 'So‘rov biznes nomidan qabul qilinsinmi? Blogerga biznesning telefoni yuboriladi.' : 'So‘rov rad etilsinmi? Blogerga xabar boradi.')) return;
        act(el, () => api(`/api/admin/applications/${id}/decision`, { method: 'POST', body: { decision: el.dataset.decision } }), accept ? 'Qabul qilindi. Biznesga bloger kontaktini bering.' : 'Rad etildi');
        break;
      }
      case 'close-unanswered':
        closeUnanswered(el);
        break;
      case 'app-result':
        openResult(id);
        break;
      case 'ad-close':
        if (!window.confirm(el.dataset.managed ? 'Vazifa yopilsinmi? Blogerlar uni ko‘rmaydi.' : 'Vazifa yopilsinmi? Blogerlar uni ko‘rmaydi, biznesga xabar boradi.')) return;
        act(el, () => api(`/api/admin/campaigns/${id}/close`, { method: 'POST' }), 'Vazifa yopildi');
        break;
      case 'unbind':
        if (!window.confirm('Guruh uzilsinmi? Xabarlar boshqa guruhga yoki adminlarga shaxsan keladi.')) return;
        act(el, () => api(`/api/admin/settings/groups/${el.dataset.kind}`, { method: 'DELETE' }), 'Guruh uzildi');
        break;
      case 'page': {
        state.filters[el.dataset.kind].page = Number(el.dataset.page) || 1;
        render();
        break;
      }
      case 'export':
        exportExcel(el);
        break;
      case 'chart':
        // Grafik turi almashadi, ma'lumot qayta yuklanmaydi
        state.chart = el.dataset.kind === 'applications' ? 'applications' : 'users';
        viewDashboard().then((html) => {
          if (currentRoute() === '') root.innerHTML = shell(html);
        });
        break;
      case 'logout':
        api('/api/admin/logout', { method: 'POST' })
          // Chiqqandan keyin /me 401 qaytaradi va kirish sahifasi bot nomi bilan ochiladi
          .then(() => api('/api/admin/me'))
          .catch((e) => {
            if (!e.silent) toast(errorText(e));
          });
        break;
      default:
        break;
    }
  });

  document.addEventListener('submit', (event) => {
    const edit = event.target.closest('form[data-edit-ad]');
    if (edit) {
      event.preventDefault();
      saveAd(edit);
      return;
    }
    const biz = event.target.closest('form[data-edit-biz]');
    const result = event.target.closest('form[data-result]');
    const access = event.target.closest('form[data-access]');
    if (biz || result || access) {
      event.preventDefault();
      if (biz) saveBusiness(biz);
      else if (access) saveAccess(access);
      else saveResult(result);
      return;
    }
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.form;
    if (kind === 'search') {
      // Tepadagi qidiruv: foydalanuvchilar ro'yxatida, boshqa filtrlarsiz
      Object.assign(state.filters.users, { q: String(new FormData(form).get('q') || '').trim(), role: '', status: '', followers: '', region: '', page: 1 });
      if (currentRoute() === 'users') render();
      else location.hash = '#/users';
      return;
    }
    const f = state.filters[kind];
    for (const [key, value] of new FormData(form)) f[key] = String(value).trim();
    f.page = 1;
    render();
  });

  // Filtr tanlansa darhol qo'llanadi
  document.addEventListener('change', (event) => {
    // Vazifa hududi: "Butun O'zbekiston" va alohida hududlar birga tanlanmaydi
    const box = event.target;
    if (box.name === 'region' && box.type === 'checkbox' && box.checked) {
      box.closest('.checks').querySelectorAll('input[name="region"]').forEach((x) => {
        if (x !== box && (box.value === 'all' || x.value === 'all')) x.checked = false;
      });
    }
    if (box.name === 'dealType') {
      const label = box.closest('form')?.querySelector('[data-field="value"] > span');
      if (label) label.textContent = valueLabel(box.value);
    }
    const access = box.closest('form[data-access]');
    if (access && (box.name === 'package' || box.name === 'from')) applyPackage(access);
    const form = event.target.closest('form[data-form]');
    if (form && event.target.tagName === 'SELECT') form.requestSubmit();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const zoom = document.querySelector('.lightbox');
    if (zoom) zoom.remove();
    else closeDrawer();
  });

  window.addEventListener('hashchange', () => {
    closeDrawer();
    render();
  });

  /* ---------- Ishga tushirish ---------- */
  async function boot() {
    try {
      state.me = (await api('/api/admin/me')).admin;
    } catch (e) {
      if (!e.silent) root.innerHTML = `<div class="login"><div class="card"><h1>Xatolik</h1><p>${esc(errorText(e))}</p></div></div>`;
      return;
    }
    await render();
  }

  boot();
})();
