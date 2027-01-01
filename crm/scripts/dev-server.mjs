// Lokal sinov serveri: CRM Worker'i xotiradagi bazalar va SOXTA namuna ma'lumotlar bilan (haqiqiy ma'lumot yo'q).
//
//   node scripts/dev-server.mjs [port]      (standart: 8790)
//   http://localhost:8790/dev-login          — admin sifatida kirish (faqat shu serverda)
//   http://localhost:8790/dev-login?as=6001  — menejer sifatida kirish
//   http://localhost:8790/dev-robots         — robotlarni keyingi ish kuni 09:05 da ishlagandek bir marta yurgizish
//
// Telegram'ga hech narsa yuborilmaydi (fetch soxta).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/index.js';
import { sendDue } from '../src/push.js';
import { isWorkday, loadDaysOff } from '../src/calendar.js';
import { distribute, sweepPay } from '../src/operator.js';
import { runRobots } from '../src/robots.js';
import { startOfDay } from '../src/util.js';
import { addBotBusiness, addBotCampaign, createEnv, fakeTelegram, OWNER, sheetRow, syncSheet } from '../test/helpers.js';

const PORT = Number(process.argv[2]) || 8790;
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const realFetch = globalThis.fetch;
const tg = fakeTelegram();
const env = createEnv();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// Push: har ishga tushishda yangi sinov kaliti. Haqiqiy brauzer push serverlariga ulanadi (fetch faqat shu manzillarga ochiq)
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
env.VAPID_JWK = JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey));
const fakeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!init?.headers?.authorization?.startsWith('vapid ')) return fakeFetch(input, init);
  const res = await realFetch(input, init);
  console.log(new Date().toISOString().slice(11, 19), 'push', new URL(input).host, res.status);
  return res;
};

env.ASSETS = {
  async fetch(request) {
    let path = new URL(request.url).pathname;
    if (path === '/') path = '/index.html';
    const file = normalize(join(PUBLIC, path));
    if (!file.startsWith(normalize(PUBLIC))) return new Response('no', { status: 403 });
    try {
      return new Response(await readFile(file), { headers: { 'content-type': MIME[extname(file)] || 'application/octet-stream' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  }
};

/* ---------- Namuna ma'lumotlar (soxta) ---------- */
const DAY = 86400;
async function seed() {
  const at = Math.floor(Date.now() / 1000);
  const soha = ['Kafe', 'Go‘zallik saloni', 'Kiyim do‘koni', 'Fitnes zal', 'O‘quv markazi', 'Gul do‘koni', 'Avtoservis', 'Shirinliklar'];
  const viloyat = ['Toshkent', 'Samarqand', 'Buxoro', 'Farg‘ona', 'Andijon', 'Namangan'];
  const holat = ['Yangi', 'Yangi', 'Yangi', 'Yozildi', 'Yuborilmagan', 'Rejalashtirilgan'];
  const nomlar = ['Bahor', 'Navro‘z', 'Oqtepa', 'Lazzat', 'Zarafshon', 'Guliston', 'Orzu', 'Mehr', 'Sevgi', 'Yulduz', 'Ipak yo‘li', 'Diyor', 'Shams', 'Nur', 'Afrosiyob'];
  const rows = [];
  for (let i = 0; i < 64; i += 1) {
    const s = soha[i % soha.length];
    const name = `${nomlar[i % nomlar.length]} ${s.toLowerCase()}${i >= nomlar.length ? ` ${i}` : ''}`;
    const handle = `demo_${i}_${s.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '')}`;
    rows.push(sheetRow({
      Sana: `2026-12-${String(1 + (i % 16)).padStart(2, '0')}`,
      Nomi: `${name} (@${handle})`,
      Soha: s,
      Viloyat: viloyat[i % viloyat.length],
      Havola: `https://www.instagram.com/${handle}/`,
      'Blogerlarga nima bera oladi': 'Bepul xizmat yoki mahsulot (reels evaziga)',
      Aloqa: i % 3 ? `+99890${String(1000000 + i * 7919).slice(-7)} (bio)` : '',
      Manba: 'vidIQ ig_profile',
      Holat: i === 5 || i === 9 ? 'Javob berdi' : holat[i % holat.length],
      Izoh: i % 4 === 0 ? 'Instagram Direct orqali yozish kerak' : ''
    }));
  }
  // Takror qator (bir xil telefon) — dublikat sifatida birlashadi
  rows.push(sheetRow({ Sana: '2026-12-16', Nomi: 'Navro‘z go‘zallik saloni (takror)', Aloqa: rows[1].data.Aloqa, Holat: 'Yangi', Manba: 'vidIQ' }));

  const b1 = await addBotBusiness(env, { company: 'Shirin Dunyo qandolat', phone: '+998935551122', username: 'shirin_dunyo', category: 'cafe', registered_at: at - 2 * DAY, access_until: at + 5 * DAY });
  const b2 = await addBotBusiness(env, { company: 'Malika Beauty Studio', phone: '+998935551133', category: 'beauty', ref: 'ig-dekabr', registered_at: at - 6 * DAY, access_until: at + 1 * DAY });
  addBotCampaign(env, b2);
  const b3 = await addBotBusiness(env, { company: 'Sport Life fitnes', phone: '+998935551144', access_plan: 'paid', access_until: at + 80 * DAY, registered_at: at - 20 * DAY });
  addBotCampaign(env, b3);
  addBotCampaign(env, b3);
  const b4 = await addBotBusiness(env, { company: 'Kitob uyi', phone: '+998935551155', ref: 'insta-reels', registered_at: at - 3 * DAY, access_until: at + 4 * DAY });
  addBotCampaign(env, b4);
  await addBotBusiness(env, { company: 'Avto Detailing Pro', phone: '+998935551166', moderation: 'pending', access_plan: null, access_until: null, registered_at: at - 3600 });

  await syncSheet(env, rows);

  // Qo'lda: Instagram reklamadan, vazifalar va izohlar bilan
  env.DB.raw.prepare("INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (?, 'Sarvar', 'admin', 1, ?)").run(OWNER, at);
  env.DB.raw.prepare("INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (6001, 'Menejer Dilnoza', 'manager', 1, ?)").run(at);
  env.DB.raw.prepare("UPDATE crm_users SET pass_hash = 'dev', login = CASE tg_id WHEN 6001 THEN 'dilnoza' ELSE 'sarvar' END").run(); // parol o'rnatish oynasi chiqmasin
  const ids = env.DB.raw.prepare("SELECT id, name FROM leads WHERE source = 'sheet' AND in_pipeline = 0 ORDER BY id").all();
  const task = (leadId, title, due, by = OWNER) =>
    env.DB.raw.prepare('INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(leadId, title, due, by, OWNER, at);
  const note = (leadId, text, kind = 'note') =>
    env.DB.raw.prepare('INSERT INTO activities (lead_id, user_id, kind, text, created_at) VALUES (?, ?, ?, ?, ?)').run(leadId, OWNER, kind, text, at - 7200);
  const pipe = (leadId, stage) => env.DB.raw.prepare('UPDATE leads SET in_pipeline = 1, stage = ? WHERE id = ?').run(stage, leadId);
  pipe(ids[2].id, 'talks');
  pipe(ids[3].id, 'contact');
  pipe(ids[7].id, 'new');
  pipe(ids[11].id, 'lost');
  env.DB.raw.prepare("UPDATE leads SET lost_reason = 'Hozir byudjet yo‘q' WHERE id = ?").run(ids[11].id);
  task(ids[2].id, 'Qo‘ng‘iroq qilish', at - 3 * 3600);
  task(ids[3].id, 'Taklif yuborish', at + 2 * 3600);
  // Menejerga yuborilgan mijozlar va 19 daqiqadan keyingi vazifa (eslatma darhol chiqadi)
  env.DB.raw.prepare(`UPDATE leads SET owner_id = 6001, in_pipeline = 1, assigned_at = ?, assigned_by = ? WHERE id IN (${ids.slice(20, 26).map((x) => x.id).join(',')})`).run(at, OWNER);
  task(ids[20].id, 'Qayta qo‘ng‘iroq', at + 19 * 60, 6001);
  env.DB.raw.prepare('UPDATE tasks SET note = ? WHERE lead_id = ?').run('Egasi bilan gaplashdik, narxni so‘radi. Taklifni aytib, uchrashuv kunini kelishish kerak.', ids[20].id);
  note(ids[2].id, 'Egasi bilan gaplashdik: 2 ta reels uchun bepul xizmat berishga tayyor, narxni so‘radi.', 'call');
  const bot1 = env.DB.raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(b1);
  // Reja, summa, aloqa shaxslari va birlashtiriladigan dublikat juftlik
  env.DB.raw.prepare('UPDATE crm_users SET daily_plan = 40 WHERE tg_id = 6001').run();
  const ymd = (ts) => new Date((ts + 5 * 3600) * 1000).toISOString().slice(0, 10);
  const deal = (id, sum, day) => env.DB.raw.prepare('UPDATE leads SET amount = ?, pay_date = ?, paid_base = 0 WHERE id = ?').run(sum, day, id);
  deal(ids[2].id, 199000, ymd(at));
  deal(ids[3].id, 499000, ymd(at - 3 * DAY));
  deal(ids[20].id, 199000, null);
  const person = (id, name, role, phone, decides) => env.DB.raw.prepare('INSERT INTO lead_people (lead_id, name, role, phone, decides, search, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, role, phone, decides, name.toLowerCase(), at);
  person(ids[20].id, 'Aziz', 'egasi', '998901112233', 1);
  person(ids[20].id, 'Dilnoza', 'marketolog', null, 0);
  env.DB.raw.prepare('UPDATE leads SET dup_of = ? WHERE id = ?').run(ids[20].id, ids[30].id);
  const did = (id, outcome, by) => env.DB.raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (?, ?, 'call', ?, ?, ?)").run(id, by, outcome, outcome, at - 60);
  ids.slice(20, 26).forEach((x, i) => did(x.id, ['no_answer', 'interested', 'thinking', 'callback', 'refused', 'no_answer'][i], 6001));
  // 4 marta ko'tarmagan mijoz: beshinchisida 30 kunlik qayta qo'ng'iroq chiqadi
  for (const d of [3, 2, 1]) env.DB.raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (?, 6001, 'call', 'Ko‘tarmadi', 'no_answer', ?)").run(ids[25].id, at - d * DAY);
  env.DB.raw.prepare("UPDATE leads SET attempts = 4, last_outcome = 'no_answer', last_contact_at = ? WHERE id = ?").run(at - 60, ids[25].id);
  // Operator shartlari va haqi: ikkita faol biznes, bittasi to'lagan (summasi tasdiqlanmagan)
  env.DB.raw.prepare('INSERT INTO operators (tg_id, auto_leads, starts, ends, bonus, pay_until) VALUES (6001, 10, ?, ?, 10000, ?)').run(ymd(at - 10 * DAY), ymd(at + 4 * DAY), ymd(at + 40 * DAY));
  for (const [b, plan] of [[b4, 'trial'], [b3, 'paid']]) {
    const l = env.DB.raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(b);
    env.DB.raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (?, 6001, 'call', 'Qiziqdi', 'interested', ?)").run(l.id, at - 2 * 3600);
    env.DB.raw.prepare('UPDATE leads SET owner_id = 6001, assigned_at = ?, assigned_by = ?, last_contact_at = ? WHERE id = ?').run(at - DAY, OWNER, at - 2 * 3600, l.id);
    env.BOT_DB.raw.prepare('UPDATE users SET access_plan = ? WHERE tg_id = ?').run(plan, b);
  }
  task(bot1.id, 'Birinchi vazifani joylashga yordam berish', at + DAY);
}

await seed();
setInterval(() => sendDue(env).catch(console.error), 15000); // Clock (Durable Object) o'rniga

const server = createServer(async (req, res) => {
  try {
    const url = `http://localhost:${PORT}${req.url}`;
    if (req.url === '/dev-robots') {
      let at = startOfDay() + DAY + 9 * 3600 + 300;
      while (!isWorkday(at, await loadDaysOff(env.DB))) at += DAY;
      await sweepPay(env, Math.floor(Date.now() / 1000));
      await distribute(env, at);
      const n = await runRobots(env, at);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(`${n} ta vazifa`);
    }
    if (req.url.startsWith('/dev-login')) {
      const who = new URL(url).searchParams.get('as') || String(OWNER);
      // Faqat lokal: havolani soxta Telegram'dan olib, darhol kiradi
      const before = tg.calls.length;
      await worker.fetch(new Request(`http://localhost:${PORT}/auth/request`, { method: 'POST', headers: { origin: `http://localhost:${PORT}`, 'content-type': 'application/json' }, body: JSON.stringify({ who }) }), env);
      const msg = tg.calls.slice(before).find((c) => c.method === 'sendMessage') || tg.calls.at(-1);
      const t = new URL(msg.body.reply_markup.inline_keyboard[0][0].url).searchParams.get('t');
      const r = await worker.fetch(new Request(`http://localhost:${PORT}/auth`, { method: 'POST', body: new URLSearchParams({ t }) }), env);
      // Lokal http: Secure cookie'siz
      const cookie = (r.headers.get('set-cookie') || '').replace('; Secure', '');
      res.writeHead(303, { location: '/', 'set-cookie': cookie });
      return res.end();
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, duplex: 'half' }), env);
    const headers = Object.fromEntries(r.headers);
    if (headers['set-cookie']) headers['set-cookie'] = headers['set-cookie'].replace('; Secure', '');
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end('error');
  }
});
server.listen(PORT, () => console.log(`Miqyos CRM (soxta ma'lumot): http://localhost:${PORT}/dev-login`));
