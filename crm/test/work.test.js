// Menejer ishi: natija, navbat, hisobot, matnlar va tuzatilgan xatolarning regressiya testlari (hammasi soxta ma'lumot)

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { addBotBusiness, api, createEnv, fakeTelegram, login, OWNER, sheetRow, syncSheet } from './helpers.js';
import { normSearch, startOfDay } from '../src/util.js';
import { backfillSearch } from '../src/sync.js';

const tg = fakeTelegram();
after(() => tg.restore());
const MANAGER = 6001;
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;

async function setup() {
  const env = createEnv();
  const admin = await login(env, tg);
  await api(env, admin, 'POST', '/users', { tg_id: MANAGER, name: 'Dilnoza', role: 'manager' });
  const manager = await login(env, tg, String(MANAGER));
  return { env, admin, manager };
}
const row = (n, extra = {}) => sheetRow({ Sana: '2026-12-10', Nomi: `Biznes ${n}`, Havola: `https://www.instagram.com/biznes_${n}/`, Aloqa: `+99890111220${n}`, Holat: 'Yangi', Soha: 'Kafe', Viloyat: 'Toshkent', ...extra });
const lead = (env, where = '1 = 1') => env.DB.raw.prepare(`SELECT * FROM leads WHERE ${where} ORDER BY id LIMIT 1`).get();
// Xodim faqat o'z mijozini ko'radi: testda mijozlar unga biriktiriladi
const own = (env, where = '1 = 1') => env.DB.raw.prepare(`UPDATE leads SET owner_id = ${MANAGER} WHERE ${where}`).run();
// Xodim yopishni so'raydi, admin tasdiqlaydi
const approve = (env, admin, id, body = { ok: true }) => api(env, admin, 'POST', `/leads/${id}/ask`, { at: lead(env, `id = ${id}`).ask_at, ...body });
const next = (title = 'Qayta qo‘ng‘iroq', days = 1) => ({ title, due_at: now() + days * DAY });

test('jadval sinxroni qo‘lda tuzatilgan maydon va qo‘shilgan telefonga tegmaydi', async () => {
  const { env, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const { id } = lead(env);
  const r = await api(env, manager, 'PATCH', `/leads/${id}`, { name: 'To‘g‘ri nom', category: 'Restoran', add_phone: '+998 93 555 66 77' });
  assert.equal(r.status, 200);
  await syncSheet(env, [row(1, { Soha: 'Boshqa soha', Holat: 'Yozildi', Viloyat: 'Buxoro' })]);
  const l = lead(env);
  assert.equal(l.name, 'To‘g‘ri nom');
  assert.equal(l.category, 'Restoran');
  assert.equal(l.region, 'Buxoro'); // tegilmagan maydon jadvaldan yangilanadi
  assert.equal(l.sheet_status, 'Yozildi');
  assert.match(l.phones, /93 555 66 77/);
  assert.match(l.phones, /90 111 22 01/);
  const c = await api(env, manager, 'GET', `/leads/${id}`);
  assert.ok(c.data.activities.some((a) => a.text.includes('To‘g‘ri nom')));
});

test('qidiruv: kirill/lotin, @, pastki chiziq, raqamli akkaunt', async () => {
  const { env, manager } = await setup();
  await syncSheet(env, [row(1, { Nomi: 'Гўзал салон', Havola: 'https://www.instagram.com/shop2024777/' }), row(2, { Nomi: 'Lola_100% kafe' }), row(3, { Nomi: 'Lolaxon kafe' })]);
  own(env);
  const find = async (q) => (await api(env, manager, 'GET', `/leads?q=${encodeURIComponent(q)}`)).data.leads.map((l) => l.name);
  assert.deepEqual(await find('gozal'), ['Гўзал салон']);
  assert.deepEqual(await find('Гўзал'), ['Гўзал салон']);
  assert.deepEqual(await find('@shop2024777'), ['Гўзал салон']);
  assert.deepEqual(await find('lola_100%'), ['Lola_100% kafe']);
  assert.deepEqual(await find('kafe lolahon'), ['Lolaxon kafe']);
  assert.deepEqual(await find('90 111 22 02'), ['Lola_100% kafe']);
  assert.deepEqual(await find('@'), (await find('')));
  assert.equal(normSearch('Чой Хонаси'), 'choy honasi');
});

test('0003 eski ma’lumotli bazaga qo‘llanadi, qidiruv matni qayta yoziladi', async () => {
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of files.filter((x) => x < '0003')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO leads (name, source, search, created_at, updated_at) VALUES ('Чойхона', 'manual', 'чойхона', 1, 1)").run();
  db.prepare("INSERT INTO activities (lead_id, kind, text, created_at) VALUES (1, 'call', 'x', 777)").run();
  db.exec(readFileSync(new URL('0003_work.sql', dir), 'utf8'));
  const l = db.prepare('SELECT * FROM leads').get();
  assert.equal(l.last_contact_at, 777);
  assert.equal(l.attempts, 0);
  assert.equal(l.manual_fields, '');
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM templates').get().n >= 4);

  const env = createEnv();
  for (let i = 0; i < 5; i += 1) env.DB.raw.prepare("INSERT INTO leads (name, source, search, created_at, updated_at) VALUES ('Чойхона', 'manual', 'eski', 1, 1)").run();
  assert.equal(await backfillSearch(env.DB, 2), 2);
  assert.equal(await backfillSearch(env.DB, 2), 2);
  assert.equal(await backfillSearch(env.DB, 2), 1);
  assert.equal(await backfillSearch(env.DB, 2), 0);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM leads WHERE search LIKE '%choyhona%'").get().n, 5);
});

test('ko‘tarmadi: sovuq mijoz voronkaga chiqmaydi, vazifa va urinish yoziladi', async () => {
  const { env, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const { id } = lead(env);
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'no_answer' })).status, 400);
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'no_answer', next: next() })).data.ok, true);
  let l = lead(env);
  assert.deepEqual([l.in_pipeline, l.attempts, l.owner_id, l.last_outcome], [0, 1, MANAGER, 'no_answer']);
  const t = env.DB.raw.prepare('SELECT * FROM tasks').get();
  assert.equal(t.assignee_id, MANAGER);
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'interested', note: 'Narx so‘radi', next: next('Taklif yuborish', 0), close_tasks: [t.id] });
  l = lead(env);
  assert.deepEqual([l.in_pipeline, l.attempts, l.stage], [1, 0, 'contact']);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM tasks WHERE done_at IS NULL').get().n, 1);
  // Voronkada keyingi qadamsiz saqlanmaydi, hech narsa yarmida yozilmaydi
  const before = env.DB.raw.prepare('SELECT COUNT(*) AS n FROM activities').get().n;
  const open = env.DB.raw.prepare('SELECT id FROM tasks WHERE done_at IS NULL').get().id;
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'thinking', close_tasks: [open] })).status, 400);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM activities').get().n, before);
});

test('rad etdi: sabab majburiy, vazifalar yopiladi, voronkaga chiqmaydi; qayta tiklanadi', async () => {
  const { env, admin, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const { id } = lead(env);
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'no_answer', next: next() });
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'refused' })).status, 400);
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'refused', lost_code: 'other' })).status, 400);
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'refused', lost_code: 'expensive', lost_note: 'keyingi yil' })).data.asked, true);
  assert.equal((await approve(env, admin, id)).data.ok, true);
  let l = lead(env);
  assert.deepEqual([l.stage, l.in_pipeline, l.lost_reason, l.lost_code], ['lost', 0, 'Qimmat: keyingi yil', 'expensive']);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM tasks WHERE done_at IS NULL').get().n, 0);
  assert.equal((await api(env, manager, 'GET', '/today')).data.today.total, 0);
  // Yangi vazifa qo'yilsa, mijoz qaytadi va vazifasi ko'rinadi
  await api(env, manager, 'POST', `/leads/${id}/tasks`, { title: 'Qayta gaplashish', due_at: now() });
  l = lead(env);
  assert.deepEqual([l.stage, l.lost_reason], ['contact', null]);
  assert.equal((await api(env, manager, 'GET', '/today')).data.today.total, 1);
});

test('botdagi biznes bosqichi natijadan o‘zgarmaydi, faqat yo‘qotildi bo‘ladi', async () => {
  const { env, admin, manager } = await setup();
  await addBotBusiness(env, { company: 'Botdagi', access_until: now() + 6 * DAY });
  await syncSheet(env, []);
  own(env);
  const { id } = lead(env);
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'interested', next: next() });
  assert.equal(lead(env).stage, 'new');
  assert.equal((await api(env, manager, 'GET', `/leads/${id}`)).data.lead.effective_stage, 'registered');
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'refused', lost_code: 'not_interested' });
  await approve(env, admin, id);
  assert.equal((await api(env, manager, 'GET', `/leads/${id}`)).data.lead.effective_stage, 'lost');
});

test('navbat: ikki adminga bitta raqam tushmaydi, o‘tkazish, manbalar, tugash', async () => {
  const { env, admin, manager } = await setup();
  env.DB.raw.prepare("UPDATE crm_users SET role = 'admin' WHERE tg_id = ?").run(MANAGER);
  await addBotBusiness(env, { company: 'Botdagi', phone: '+998935550001', access_until: now() + 6 * DAY });
  await addBotBusiness(env, { company: 'To‘lagan', phone: '+998935550002', access_plan: 'paid', access_until: now() + 30 * DAY });
  await syncSheet(env, [row(1), row(2), row(3, { Aloqa: '' }), row(4, { Holat: 'Rad etdi' })]);
  const take = async (cookie, body = {}) => (await api(env, cookie, 'POST', '/queue/next', { source: 'cold', ...body })).data;
  const a = await take(manager);
  const b = await take(admin);
  assert.ok(a.card && b.card);
  assert.notEqual(a.card.lead.id, b.card.lead.id);
  assert.equal((await take(manager)).card.lead.id, a.card.lead.id); // sahifa yangilansa, o'sha mijoz
  assert.equal(a.stats.bot, 1);
  // O'tkazib yuborilgani bo'shaydi, boshqasi qolmagani uchun qaytib keladi
  assert.equal((await take(manager, { skip: a.card.lead.id })).card.lead.id, a.card.lead.id);
  assert.equal(lead(env, `id = ${a.card.lead.id}`).owner_id, null); // ko'rishning o'zi mas'ul qilmaydi
  for (let i = 0; i < 2; i += 1) await api(env, manager, 'POST', `/leads/${a.card.lead.id}/outcome`, { outcome: 'callback', next: next() });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1); // qayta yuborilgan so'rov ikki marta yozilmaydi
  assert.equal((await take(manager)).card, null);
  const s = (await api(env, manager, 'GET', '/queue')).data;
  assert.deepEqual([s.calls, s.talked], [1, 1]);
  assert.equal((await take(manager, { source: 'bot' })).card.lead.name, 'Botdagi');
  // Eski bandi qayta ko'rsatilsa, muddati yangilanadi: boshqasiga chiqmaydi
  env.DB.raw.prepare('UPDATE leads SET queue_at = 1 WHERE queue_by = ?').run(MANAGER);
  await take(manager, { source: 'bot', skip: 'abc' });
  assert.equal((await take(admin, { source: 'bot' })).card, null);
  await take(admin);
  // 2 soat ishlanmagan band mijoz boshqasiga beriladi
  env.DB.raw.prepare('UPDATE leads SET queue_at = ? WHERE id = ?').run(now() - 3 * 3600, b.card.lead.id);
  assert.equal((await take(manager)).card.lead.id, b.card.lead.id);
});

test('Bugun: menejer faqat o‘z vazifasini ko‘radi; bugungi vazifa kechikkan sanalmaydi', async () => {
  const { env, admin, manager } = await setup();
  const mk = async (name, phone) => (await api(env, admin, 'POST', '/leads', { name, phone })).data.id;
  const a = await mk('Birinchi', '901110001');
  const b = await mk('Ikkinchi', '901110002');
  await api(env, admin, 'PATCH', `/leads/${b}`, { owner_id: OWNER });
  await api(env, admin, 'POST', `/leads/${a}/tasks`, { title: 'Adminniki', due_at: startOfDay() });
  await api(env, admin, 'POST', `/leads/${a}/tasks`, { title: 'Menejerniki', due_at: startOfDay() - 60, assignee_id: MANAGER });
  assert.equal((await api(env, admin, 'POST', `/leads/${a}/tasks`, { title: 'X', due_at: now(), assignee_id: 999 })).status, 400);
  const mine = (await api(env, manager, 'GET', '/today')).data;
  assert.deepEqual([mine.overdue.items.map((t) => t.title), mine.today.total, mine.due], [['Menejerniki'], 0, 1]);
  const all = (await api(env, admin, 'GET', '/today')).data;
  assert.deepEqual([all.overdue.total, all.today.total, all.fresh.items.map((l) => l.name)], [1, 1, ['Ikkinchi']]);
  assert.equal(mine.fresh.total, 0); // adminniki, menejerga ko'rinmaydi
});

test('vazifa: ko‘chirish, o‘chirish huquqi, ikki marta bajarildi', async () => {
  const { env, admin, manager } = await setup();
  const { id } = (await api(env, admin, 'POST', '/leads', { name: 'A', phone: '901110003' })).data;
  await api(env, admin, 'POST', `/leads/${id}/tasks`, { title: 'Eski', due_at: now() });
  const t = env.DB.raw.prepare('SELECT id FROM tasks').get().id;
  assert.equal((await api(env, manager, 'PATCH', `/tasks/${t}`, { title: 'X', due_at: now() })).status, 404);
  own(env);
  assert.equal((await api(env, manager, 'DELETE', `/tasks/${t}`)).status, 403);
  assert.equal((await api(env, manager, 'PATCH', `/tasks/${t}`, { title: 'Yangi', due_at: now() + DAY })).status, 200);
  await api(env, manager, 'POST', `/tasks/${t}/done`, { result: 'Taklif yuborildi' });
  await api(env, manager, 'POST', `/tasks/${t}/done`, {});
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE text LIKE 'Vazifa bajarildi%'").get().n, 1);
  assert.equal((await api(env, admin, 'DELETE', `/tasks/${t}`)).status, 200);
});

test('noto‘g‘ri telefon jim yutilmaydi, null so‘rov 500 bermaydi', async () => {
  const { env, manager } = await setup();
  const r = await api(env, manager, 'POST', '/leads', { name: 'A', phone: '12345' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /tanib/);
  assert.equal((await api(env, manager, 'POST', '/leads', null)).status, 400);
});

test('jadvaldagi nomi o‘zgargan qator: lid yangi qatorga ko‘chadi, qisqa ro‘yxat hech narsani o‘chirmaydi', async () => {
  const { env } = await setup();
  const base = [1, 2, 3, 4, 5, 6].map((n) => row(n));
  await syncSheet(env, base);
  const changed = row(1, { Nomi: 'Yangi nom', Holat: 'Yozildi' });
  await syncSheet(env, [changed, ...base.slice(1)]);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 6);
  const l = lead(env, "phones LIKE '%22 01%'");
  assert.equal(l.sheet_key, changed.key);
  assert.equal(l.sheet_status, 'Yozildi');
  await syncSheet(env, []);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM sheet_rows WHERE missing_at IS NOT NULL').get().n, 1);
});

test('yo‘qotilgan mijoz jadvalda javob bersa qaytadi', async () => {
  const { env, admin, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const { id } = lead(env);
  await api(env, manager, 'POST', `/leads/${id}/stage`, { stage: 'lost', code: 'no_answer' });
  await approve(env, admin, id);
  assert.equal(lead(env).stage, 'lost');
  await syncSheet(env, [row(1, { Holat: 'Javob berdi' })]);
  assert.deepEqual([lead(env).stage, lead(env).in_pipeline], ['contact', 1]);
});

test('hisobot: admin hammani, menejer faqat o‘zini ko‘radi', async () => {
  const { env, admin, manager } = await setup();
  await syncSheet(env, [row(1), row(2)]);
  own(env, 'id = (SELECT MIN(id) FROM leads)');
  const ids = env.DB.raw.prepare('SELECT id FROM leads ORDER BY id').all().map((x) => x.id);
  await api(env, manager, 'POST', `/leads/${ids[0]}/outcome`, { outcome: 'interested', next: next() });
  await api(env, admin, 'POST', `/leads/${ids[1]}/outcome`, { outcome: 'refused', lost_code: 'expensive' });
  const all = (await api(env, admin, 'GET', '/report?period=today')).data;
  assert.equal(all.rows.length, 2);
  assert.deepEqual(all.reasons, [{ label: 'Qimmat', n: 1 }]);
  const mine = (await api(env, manager, 'GET', '/report?period=week')).data;
  assert.equal(mine.rows.length, 1);
  assert.deepEqual([mine.rows[0].calls, mine.rows[0].talked, mine.rows[0].positive, mine.reasons.length], [1, 1, 1, 0]);
});

test('matnlar: hamma o‘qiydi, faqat admin o‘zgartiradi', async () => {
  const { env, admin, manager } = await setup();
  assert.ok((await api(env, manager, 'GET', '/me')).data.templates.length >= 4);
  assert.equal((await api(env, manager, 'POST', '/templates', { title: 'A', body: 'B' })).status, 403);
  assert.equal((await api(env, admin, 'POST', '/templates/1', { title: 'A', channel: 'call', body: '{biznes}' })).status, 200);
  assert.equal((await api(env, admin, 'POST', '/templates', { title: '', body: 'B' })).status, 400);
  assert.equal((await api(env, admin, 'DELETE', '/templates/1')).status, 200);
});

test('foydalanuvchilar: ega chiqarilmaydi, loginlar yashirin, chiqarilganning ishi egasiz qolmaydi', async () => {
  const { env, admin, manager } = await setup();
  await api(env, admin, 'POST', '/users', { tg_id: 7001, name: 'Ikkinchi admin', role: 'admin' });
  const second = await login(env, tg, '7001');
  assert.equal((await api(env, second, 'DELETE', `/users/${OWNER}`)).status, 400);
  await api(env, admin, 'POST', '/password', { login: 'egasi', password: 'parol-12345' });
  const users = (await api(env, manager, 'GET', '/me')).data.users;
  assert.equal(users.find((u) => u.tg_id === OWNER).login, null);
  const { id } = (await api(env, manager, 'POST', '/leads', { name: 'A', phone: '901110004' })).data;
  await api(env, manager, 'PATCH', `/leads/${id}`, { owner_id: MANAGER });
  await api(env, manager, 'POST', `/leads/${id}/tasks`, { title: 'T', due_at: now() });
  await api(env, admin, 'DELETE', `/users/${MANAGER}`);
  assert.equal(lead(env).owner_id, null);
  assert.equal(env.DB.raw.prepare('SELECT assignee_id AS a FROM tasks').get().a, OWNER);
});

test('login qulfi: begona manzildagi xatolar xodimni qulflamaydi', async () => {
  const { env, admin } = await setup();
  await api(env, admin, 'POST', '/password', { login: 'egasi', password: 'parol-12345' });
  const attempt = (ip, password) => {
    const url = 'https://crm.test/auth/password';
    return import('../src/index.js').then((m) => m.default.fetch(new Request(url, { method: 'POST', headers: { origin: 'https://crm.test', 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ login: 'egasi', password }) }), env));
  };
  for (let i = 0; i < 5; i += 1) assert.equal((await attempt('1.1.1.1', 'xato')).status, 401);
  assert.equal((await attempt('1.1.1.1', 'parol-12345')).status, 429);
  assert.equal((await attempt('2.2.2.2', 'parol-12345')).status, 200);
});

test('kaliti o‘zgargan yoki CRM o‘zi yozgan "Javob berdi" yo‘qotilgan mijozni qaytarmaydi', async () => {
  const { env, admin, manager } = await setup();
  const base = [1, 2, 3, 4, 5, 6].map((n) => row(n, n === 1 ? { Holat: 'Javob berdi' } : {}));
  await syncSheet(env, base);
  own(env, "sheet_status = 'Javob berdi'");
  const { id } = lead(env, "sheet_status = 'Javob berdi'");
  await api(env, manager, 'POST', `/leads/${id}/stage`, { stage: 'lost', code: 'expensive' });
  await approve(env, admin, id);
  await syncSheet(env, [row(1, { Holat: 'Javob berdi', Nomi: 'Boshqa nom' }), ...base.slice(1)]);
  assert.equal(lead(env, `id = ${id}`).stage, 'lost');
  const two = lead(env, "phones LIKE '%22 02%'").id;
  env.DB.raw.prepare("UPDATE leads SET wb_status = 'Javob berdi' WHERE id = ?").run(two);
  await syncSheet(env, [base[0], row(2, { Holat: 'Javob berdi' }), ...base.slice(2)]);
  assert.equal(lead(env, `id = ${two}`).in_pipeline, 0);
});

test('5 marta ko‘tarmadi: yopilmaydi, 30 kundan keyin qayta qo‘ng‘iroq; bir kundagi urinishlar yetmaydi', async () => {
  const { env, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const raw = env.DB.raw;
  const { id } = lead(env);
  const today = startOfDay(now());
  const tries = (days) => {
    raw.exec("DELETE FROM activities WHERE outcome IS NOT NULL");
    for (const d of days) raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, created_at, outcome) VALUES (?, ?, 'call', 'Ko‘tarmadi', ?, 'no_answer')").run(id, MANAGER, today - d * DAY + 36000);
    raw.prepare('UPDATE leads SET attempts = ? WHERE id = ?').run(days.length, id);
  };
  const rest = async () => (await api(env, manager, 'GET', `/leads/${id}`)).data.lead.rest;
  tries([3, 2, 1]);
  assert.equal(await rest(), null); // 4-urinish
  tries([1, 1, 1, 1]);
  assert.equal(await rest(), null); // atigi 2 xil kun
  tries([9, 2, 2, 1]);
  raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, created_at, outcome) VALUES (?, ?, 'call', 'x', ?, 'callback')").run(id, MANAGER, today - 1.5 * DAY);
  assert.equal(await rest(), null); // suhbatdan oldingi kunlar sanalmaydi
  tries([3, 2, 2, 1]);
  const { due, days } = await rest();
  assert.equal(days, 30);
  assert.ok(due >= today + 30 * DAY + 36000 && due < today + 32 * DAY);
  assert.notEqual(new Date((due + 5 * 3600) * 1000).getUTCDay(), 0);
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'no_answer' })).data.ok, true);
  const open = raw.prepare('SELECT * FROM tasks WHERE done_at IS NULL').all();
  assert.deepEqual(open.map((x) => [Number(x.due_at), Number(x.assignee_id), x.title]), [[due, MANAGER, 'Qayta qo‘ng‘iroq']]);
  assert.notEqual(lead(env).stage, 'lost');
  assert.equal(lead(env).attempts, 5);
});

test('yopish so‘rovi: xodim yopolmaydi, admin tasdiqlaydi yoki qaytaradi, ish davom etsa bekor bo‘ladi', async () => {
  const { env, admin, manager } = await setup();
  await syncSheet(env, [row(1)]);
  own(env);
  const raw = env.DB.raw;
  const { id } = lead(env);
  const today = async (cookie) => (await api(env, cookie, 'GET', '/today')).data;
  const ask = () => api(env, manager, 'POST', `/leads/${id}/stage`, { stage: 'lost', code: 'expensive', reason: 'narx' });
  const open = () => raw.prepare('SELECT * FROM tasks WHERE done_at IS NULL').all();
  await api(env, manager, 'POST', `/leads/${id}/tasks`, { title: 'T', due_at: now() + 600 });

  assert.equal((await ask()).data.asked, true);
  assert.deepEqual([lead(env).stage, open().length], ['new', 0]);
  let d = await today(admin);
  assert.deepEqual([d.asks.total, d.asks.items[0].ask.reason, d.asks.items[0].ask.by, d.fresh.total + d.no_task.total], [1, 'Qimmat: narx', MANAGER, 0]);
  d = await today(manager);
  assert.deepEqual([d.asks.total, d.fresh.total + d.no_task.total], [0, 0]);
  assert.equal((await api(env, admin, 'GET', '/due')).data.asks, 1);
  assert.equal((await api(env, manager, 'GET', '/due')).data.asks, 0);
  assert.equal((await approve(env, manager, id)).status, 403);
  assert.equal(lead(env).stage, 'new');

  // Qaytarildi: xodimga vazifa, izoh bilan
  assert.equal((await approve(env, admin, id, { ok: false, note: 'Chegirma ayting' })).data.ok, true);
  assert.deepEqual(open().map((t) => [t.assignee_id, t.note]), [[MANAGER, 'Chegirma ayting']]);
  assert.equal(lead(env).ask_at, null);
  assert.equal((await approve(env, admin, id)).status, 409);

  // Xodim ishni davom ettirsa, so'rov bekor; eski so'rovga javob o'tmaydi
  await ask();
  const old = lead(env).ask_at;
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'interested', note: 'Qayta o‘yladi', next: next() });
  assert.equal(lead(env).ask_at, null);
  assert.equal((await approve(env, admin, id, { ok: true, at: old })).status, 409);

  // Tasdiqlandi: yopiladi, hisobotda xodimniki
  await ask();
  await approve(env, admin, id);
  assert.deepEqual([lead(env).stage, lead(env).lost_code, lead(env).ask_at, open().length], ['lost', 'expensive', null, 0]);
  assert.equal(raw.prepare("SELECT user_id FROM activities WHERE outcome = 'lost:expensive'").get().user_id, MANAGER);

  // Bazaga qaytarish ham faqat admin
  await api(env, manager, 'POST', `/leads/${id}/tasks`, { title: 'T', due_at: now() });
  assert.equal((await api(env, manager, 'POST', `/leads/${id}/pipeline`, { on: false })).status, 403);
  assert.equal((await api(env, admin, 'POST', `/leads/${id}/stage`, { stage: 'lost', code: 'expensive' })).data.asked, false);
  assert.equal(lead(env).stage, 'lost');
});

test('yopish so‘rovi kutayotganda biznes botda ro‘yxatdan o‘tsa yoki jadvalda javob bersa, so‘rov bekor bo‘ladi', async () => {
  const { env, admin, manager } = await setup();
  await syncSheet(env, [row(1), row(2)]);
  own(env);
  const [one, two] = env.DB.raw.prepare('SELECT id FROM leads ORDER BY id').all().map((x) => x.id);
  for (const id of [one, two]) await api(env, manager, 'POST', `/leads/${id}/stage`, { stage: 'lost', code: 'expensive' });
  const old = [one, two].map((id) => lead(env, `id = ${id}`).ask_at);
  assert.ok(old.every(Boolean));
  const { phones } = lead(env, `id = ${one}`);
  await addBotBusiness(env, { company: 'Biznes', phone: phones.replace(/\D/g, ''), registered_at: now() + 5 });
  await syncSheet(env, []); // bot sinxroni
  assert.ok(lead(env, `id = ${one}`).bot_tg_id);
  const second = lead(env, `id = ${two}`);
  const n = /(\d)$/.exec(second.phones)[1];
  await syncSheet(env, [row(Number(n), { Holat: 'Javob berdi' })]);
  for (const [i, id] of [one, two].entries()) {
    const l = lead(env, `id = ${id}`);
    assert.equal(l.ask_at, null);
    assert.notEqual(l.stage, 'lost');
    assert.equal((await approve(env, admin, id, { ok: true, at: old[i] })).status, 409);
    assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE lead_id = ? AND text LIKE 'Yopish so‘rovi bekor bo‘ldi%'").get(id).n, 1);
  }
});

test('yozish navbati: telefonsizlar, kimga chiqadi, xabar soni, javob vaqtlari yoyiladi', async () => {
  const { env, admin, manager } = await setup();
  const no = { Aloqa: '' };
  await syncSheet(env, [
    row(1, no), row(2, no), row(3, no), row(4, { ...no, Holat: 'Yozildi' }), row(5, { ...no, Holat: 'Yozildi' }),
    row(6, { ...no, Havola: '' }), row(7, { ...no, Nomi: 'Zo‘r SMM agentligi' }), row(8), row(9, { ...no, Nomi: 'Бизнес РЕКЛАМА' , Soha: 'Реклама' })
  ]);
  const id = (n) => lead(env, `name = 'Biznes ${n}'`).id;
  const take = async (cookie, source) => (await api(env, cookie, 'POST', '/queue/next', { source })).data;
  // Xodim bo'sh mijozni hech qaysi manbadan ololmaydi
  for (const s of ['write', 'write_own', 'cold', 'bot']) assert.equal((await take(manager, s)).card, null);
  // Bo'sh ro'yxat: "Yozildi", agentlik, aloqasiz va telefoni borlar kirmaydi
  assert.deepEqual([(await take(admin, 'write')).stats.write, (await take(admin, 'cold')).stats.cold], [3, 1]);
  // Yuborilganlar: telefonsiz "Yozildi" yozishga, aloqasiz esa qo'ng'iroq ro'yxatida qoladi
  own(env, `id IN (${id(4)}, ${id(6)})`);
  const w = await take(manager, 'write');
  assert.equal(w.card.lead.id, id(4));
  assert.deepEqual([w.stats.write, w.stats.mine], [1, 1]);
  assert.equal((await take(manager, 'mine')).card.lead.id, id(6));
  // Yozilgach navbatdan chiqadi, xabar sanaladi, qo'ng'iroq sanalmaydi
  const due = startOfDay() + 40 * DAY + 10 * 3600;
  const seen = [];
  for (let i = 0; i < 3; i += 1) {
    const { card } = await take(admin, 'write');
    seen.push(card.lead.id);
    assert.equal((await api(env, admin, 'POST', `/leads/${card.lead.id}/outcome`, { outcome: 'wrote', next: { title: 'Javobini so‘rash', due_at: due, spread: true } })).status, 200);
  }
  assert.deepEqual(seen.sort(), [id(1), id(2), id(3)].sort());
  const end = await take(admin, 'write');
  assert.equal(end.card, null);
  assert.deepEqual([end.stats.messages, end.stats.calls, end.stats.write], [3, 0, 0]);
  const dues = env.DB.raw.prepare('SELECT due_at FROM tasks ORDER BY due_at').all().map((t) => t.due_at);
  assert.equal(new Set(dues).size, 3);
  assert.ok(dues[0] >= due);
  // Vaqtni odam o'zi tanlasa, o'zgarmaydi
  await api(env, manager, 'POST', `/leads/${id(4)}/outcome`, { outcome: 'wrote', next: { title: 'Javob', due_at: due + 7 * 3600 } });
  assert.equal(env.DB.raw.prepare("SELECT due_at FROM tasks WHERE title = 'Javob'").get().due_at, due + 7 * 3600);
  // "Ko'tarmadi" ham: hammasi ertaga aynan 10:00 ga to'planmaydi
  const tomorrow = due + 2 * DAY;
  for (let i = 1; i <= 3; i += 1) {
    await api(env, admin, 'POST', `/leads/${id(i)}/outcome`, { outcome: 'no_answer', next: { title: `Qayta ${i}`, due_at: tomorrow, spread: true } });
  }
  assert.equal(new Set(env.DB.raw.prepare("SELECT due_at FROM tasks WHERE title LIKE 'Qayta _'").all().map((t) => t.due_at)).size, 3);
  // Telefoni topilsa, qo'ng'iroq navbatiga o'tadi
  await syncSheet(env, [row(1, no), row(5, { ...no, Nomi: 'Biznes 50', Holat: 'Yangi', Havola: 'https://www.instagram.com/biznes_50/' })]);
  const fifty = id(50);
  assert.equal((await take(admin, 'write')).card.lead.id, fifty);
  assert.equal((await api(env, admin, 'PATCH', `/leads/${fifty}`, { add_phone: '+998 93 555 66 88' })).status, 200);
  const s = (await api(env, admin, 'GET', '/queue')).data;
  assert.deepEqual([s.write, s.cold], [0, 2]);
});
