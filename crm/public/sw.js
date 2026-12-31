// Fon skripti: CRM yopiq bo'lganda ham bildirishnoma ko'rsatadi. Faqat push va bosish: fayllarni keshlamaydi,
// aks holda CRM yangilanishi qurilmada eskicha qolib ketadi.
/* global self, clients */
'use strict';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const RECENT = 10 * 60;
const MANY = 3; // bundan ko'p eslatma bitta bildirishnomaga jamlanadi
const LATE = 4 * 3600; // qurilma oflayn bo'lib, signal kech kelgan bo'lsa

const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Tashkent' });

// Signalda matn yo'q: nima ko'rsatishni CRM'dan so'raymiz. Har signalga kamida bitta bildirishnoma chiqishi shart.
function notesFrom(d) {
  const within = (from) => [
    ...d.reminders.filter((r) => r.pushed_at && r.pushed_at > from).map((r) => {
      const left = Math.ceil((r.due_at - d.at) / 60);
      return {
        title: `${hhmm(r.due_at)} ${r.title}${left > 0 ? ` (${left} daqiqa qoldi)` : ''}`,
        body: [r.lead_name, r.note].filter(Boolean).join('\n'),
        tag: `t:${r.id}:${r.due_at}`,
        data: { lead: r.lead_id, task: r.id }
      };
    }),
    ...(d.new_leads && d.new_at > from ? [{ title: 'Yangi mijozlar', body: `Sizga ${d.new_leads} ta mijoz yuborildi`, tag: 'new', data: {} }] : []),
    ...(d.asks && d.ask_at > from ? [{ title: 'Yopish so‘rovi', body: `${d.asks} ta biznes tasdig‘ingizni kutmoqda`, tag: 'ask', data: {} }] : [])
  ];
  // Sinov xabari: undan keyin haqiqiy eslatma ketgan bo'lsa, o'sha ko'rsatiladi
  const later = d.test_at ? within(d.test_at - 1) : [];
  if (later.length) return later;
  if (d.test_at) return [{ title: 'Bildirishnoma ishlayapti', body: 'Eslatmalar CRM yopiq bo‘lsa ham shu yerda chiqadi.', tag: 'test', data: {} }];
  const recent = within(d.at - RECENT);
  return recent.length ? recent : within(d.at - LATE);
}

async function show() {
  let notes = [];
  let live = new Map(); // hali ko'rilmagan vazifalar: belgi -> qisqa matn
  try {
    const res = await fetch('/api/due', { credentials: 'same-origin', cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      notes = notesFrom(d);
      // Eng yaqini oldin, bir soatdan ko'p kechikkanlar oxirida (sahifadagi ro'yxat kabi)
      const near = d.reminders.filter((r) => r.due_at >= d.at - 3600);
      const old = d.reminders.filter((r) => r.due_at < d.at - 3600).reverse();
      live = new Map([...near, ...old].map((r) => [`t:${r.id}:${r.due_at}`, `${hhmm(r.due_at)} ${r.title}: ${r.lead_name}`]));
    }
  } catch { /* aloqa yo'q: umumiy matn chiqadi */ }
  if (!notes.length) notes = [{ title: 'Miqyos CRM', body: 'CRM’da eslatma bor. Ochish uchun bosing.', tag: 'crm', data: {} }];
  // Ko'p yig'ilsa, 10 ta alohida emas, bitta jamlangan bildirishnoma (bosilsa CRM'da ro'yxat ochiladi)
  const shown = await self.registration.getNotifications();
  const tasks = notes.filter((n) => n.tag.startsWith('t:'));
  if (tasks.length) {
    const tags = new Set(tasks.map((n) => n.tag));
    for (const n of shown) for (const t of n.data?.tags || [n.tag]) if (live.has(t)) tags.add(t);
    if (tags.size > MANY || shown.some((n) => n.tag === 'sum')) {
      const lines = [...live].filter(([t]) => tags.has(t)).map(([, text]) => text);
      for (const n of shown) if (n.tag.startsWith('t:')) n.close();
      notes = [{ title: `${lines.length} ta eslatma`, body: `${lines.slice(0, 4).join('\n')}${lines.length > 4 ? `\nva yana ${lines.length - 4} ta` : ''}`, tag: 'sum', data: { panel: true, tags: [...tags] } },
        ...notes.filter((n) => !n.tag.startsWith('t:'))];
    }
  }
  await Promise.all(notes.map((n) => self.registration.showNotification(n.title, {
    body: n.body, tag: n.tag, data: n.data, icon: '/icon-192.png', lang: 'uz', renotify: n.tag === 'sum', requireInteraction: n.tag !== 'test'
  })));
}
self.addEventListener('push', (e) => e.waitUntil(show()));

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { lead, task, panel } = e.notification.data || {};
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => new URL(c.url).pathname === '/');
    if (open) {
      open.postMessage({ open: true, lead, task, panel });
      try { return await open.focus(); } catch { /* yangi oyna ochiladi */ }
    }
    return self.clients.openWindow(lead ? `/#/bugun?lead=${lead}&task=${task}` : panel ? '/#/bugun?eslatma=1' : '/#/bugun');
  })());
});
