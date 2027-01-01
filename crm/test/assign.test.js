// Xodim oqimi: hisob ochish, mijoz yuborish, faqat o'zinikini ko'rish, vazifa izohi va 20 daqiqa oldin eslatma (soxta ma'lumot)

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { pullBot } from '../src/sync.js';
import { addBotBusiness, api, createEnv, fakeTelegram, login, OWNER, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
const rows = (n) => Array.from({ length: n }, (_, i) => sheetRow({ Sana: '2026-12-10', Nomi: `Biznes ${i}`, Aloqa: `+9989011130${String(i).padStart(2, '0')}`, Holat: 'Yangi', Soha: 'Kafe', Viloyat: 'Toshkent' }));

// Admin va ikki xodim (Telegramsiz, login va parol bilan)
async function setup(n = 12) {
  const env = createEnv();
  const admin = await login(env, tg);
  await syncSheet(env, rows(n));
  const make = async (name, loginName) => {
    const r = await api(env, admin, 'POST', '/users', { name, login: loginName, password: `${loginName}-parol-1` });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const res = await req(env, 'POST', '/auth/password', { body: { login: loginName, password: `${loginName}-parol-1` } });
    return { id: r.data.tg_id, cookie: cookieOf(res) };
  };
  const a = await make('Dilnoza', 'dilnoza');
  const b = await make('Malika', 'malika');
  const ids = env.DB.raw.prepare('SELECT id FROM leads ORDER BY id').all().map((l) => Number(l.id));
  const assign = async (list, who, extra = {}) => (await api(env, admin, 'POST', '/assign', { ids: list, owner_id: who.id, ...extra })).data;
  return { env, admin, a, b, ids, assign };
}
const leadOf = (env, id) => env.DB.raw.prepare('SELECT * FROM leads WHERE id = ?').get(id);

test('hisob: Telegramsiz ochiladi, xatoda yarim hisob qolmaydi, Telegramga xabar ketmaydi', async () => {
  const { env, admin, a, b } = await setup(1);
  assert.ok(a.id > 2 ** 52 && b.id === a.id + 1);
  const count = () => env.DB.raw.prepare('SELECT COUNT(*) AS n FROM crm_users').get().n;
  const before = count();
  for (const body of [{ name: 'X' }, { name: 'X', login: 'dilnoza', password: 'boshqa-parol-1' }, { name: 'X', login: 'yangi', password: 'qisqa' }, { name: 'X', tg_id: 7001, login: 'dilnoza', password: 'boshqa-parol-1' }]) {
    assert.equal((await api(env, admin, 'POST', '/users', body)).status, 400);
  }
  assert.equal(count(), before);
  const sent = tg.calls.length;
  await req(env, 'POST', '/auth/request', { body: { who: String(a.id) } });
  assert.equal(tg.calls.length, sent);
});

test('yangi xodimda hech narsa yo‘q; 10 ta yuborilsa, faqat o‘shalar chiqadi', async () => {
  const { env, a, b, ids, assign } = await setup();
  const seen = async (who) => {
    const get = async (p) => (await api(env, who.cookie, 'GET', p)).data;
    const t = await get('/today?who=all');
    const f = await get('/facets');
    return [t.fresh.total + t.no_task.total + t.overdue.total + t.today.total + t.upcoming.total + t.ending.total, (await get('/pipeline')).leads.length, (await get('/leads?owner=-')).total + (await get('/leads')).total, (await get('/queue')).mine, f.areas.reduce((n, x) => n + x.n, 0), (await get('/due')).new_leads];
  };
  assert.deepEqual(await seen(a), [0, 0, 0, 0, 0, 0]);
  assert.equal((await api(env, a.cookie, 'POST', '/queue/next', { source: 'cold' })).data.card, null);
  assert.equal((await api(env, a.cookie, 'POST', '/assign', { ids, owner_id: a.id })).status, 403);

  const r = await assign(ids.slice(0, 10), a);
  assert.deepEqual([r.ok, r.count, r.name], [true, 10, 'Dilnoza']);
  assert.deepEqual(await seen(a), [10, 10, 10, 10, 10, 10]);
  assert.deepEqual(await seen(b), [0, 0, 0, 0, 0, 0]);
  assert.ok((await api(env, a.cookie, 'POST', '/queue/next', {})).data.card);
  // Xabar ko'rilgach qayta chiqmaydi
  await api(env, a.cookie, 'POST', '/due/ack', { leads_at: now() });
  assert.equal((await api(env, a.cookie, 'GET', '/due')).data.new_leads, 0);
});

test('begona mijoz: xodimga hamma manzil 404, dublikat tekshiruvi nomini aytmaydi', async () => {
  const { env, admin, a, b, ids, assign } = await setup(3);
  await assign([ids[0]], a);
  await api(env, admin, 'POST', `/leads/${ids[0]}/tasks`, { title: 'T', due_at: now() + DAY });
  const task = env.DB.raw.prepare('SELECT id, assignee_id FROM tasks').get();
  assert.equal(task.assignee_id, a.id); // admin qo'ygan vazifa mas'ul xodimga tushadi
  const id = ids[0];
  for (const [m, p, body] of [
    ['GET', `/leads/${id}`], ['PATCH', `/leads/${id}`, { name: 'X' }], ['POST', `/leads/${id}/stage`, { stage: 'talks' }],
    ['POST', `/leads/${id}/pipeline`, { on: false }], ['POST', `/leads/${id}/notes`, { text: 'x' }],
    ['POST', `/leads/${id}/tasks`, { title: 'x', due_at: now() }], ['POST', `/leads/${id}/outcome`, { outcome: 'wrote' }],
    ['POST', `/tasks/${task.id}/done`, {}], ['PATCH', `/tasks/${task.id}`, { title: 'x', due_at: now() }], ['DELETE', `/tasks/${task.id}`]
  ]) assert.equal((await api(env, b.cookie, m, p, body)).status, 404, `${m} ${p}`);
  const dup = (await api(env, b.cookie, 'GET', '/check?phone=901113000')).data.duplicates;
  assert.deepEqual(dup.map((d) => [d.id, d.name]), [[null, 'boshqa mijoz']]);
  const add = await api(env, b.cookie, 'POST', '/leads', { name: 'Yangi', phone: '901113000', force: true });
  assert.equal(add.status, 400);
  assert.doesNotMatch(add.data.error, /Biznes 0/);
  // Belgilangan dublikat ham boshqa xodimning mijozini oshkor qilmaydi
  await assign([ids[1]], b);
  env.DB.raw.prepare('UPDATE leads SET dup_of = ? WHERE id = ?').run(id, ids[1]);
  const card = await api(env, b.cookie, 'GET', `/leads/${ids[1]}`);
  assert.deepEqual([card.data.lead.dup.id, card.data.lead.dup.name, card.data.lead.dup_of], [null, 'boshqa mijoz', undefined]);
  // Xodim mas'ulni o'zgartirmaydi va vazifani boshqaga bermaydi
  assert.equal((await api(env, b.cookie, 'PATCH', `/leads/${ids[1]}`, { owner_id: a.id })).status, 403);
  assert.equal((await api(env, b.cookie, 'POST', `/leads/${ids[1]}/tasks`, { title: 'x', due_at: now(), assignee_id: a.id })).status, 403);
});

test('qayta yuborish: ogohlantiradi, vazifalar yangi xodimga o‘tadi, yo‘qotilgan qayta ochiladi', async () => {
  const { env, admin, a, b, ids, assign } = await setup(3);
  await assign(ids, a);
  await api(env, a.cookie, 'POST', `/leads/${ids[0]}/tasks`, { title: 'T', due_at: now() + 600 });
  await api(env, a.cookie, 'POST', '/due/ack', { ids: [1] });
  await api(env, a.cookie, 'POST', `/leads/${ids[1]}/outcome`, { outcome: 'refused', lost_code: 'expensive' });
  assert.deepEqual(await assign(ids, b), { ok: false, taken: 3 });
  assert.equal(leadOf(env, ids[0]).owner_id, a.id);
  assert.equal((await assign(ids, b, { force: true })).count, 3);
  const t = env.DB.raw.prepare('SELECT assignee_id, remind_ack_at FROM tasks').get();
  assert.deepEqual([t.assignee_id, t.remind_ack_at], [b.id, null]);
  const l = leadOf(env, ids[1]);
  assert.deepEqual([l.stage, l.in_pipeline, l.lost_reason], ['new', 1, null]);
  assert.equal((await api(env, a.cookie, 'GET', '/leads')).data.total, 0);
  assert.equal((await api(env, admin, 'POST', '/assign', { ids: [], owner_id: b.id })).status, 400);
  assert.equal((await api(env, admin, 'POST', '/assign', { ids, owner_id: 12345 })).status, 400);
  // Bitta kartada mas'ul almashtirilsa ham vazifa ko'chadi
  await api(env, admin, 'PATCH', `/leads/${ids[0]}`, { owner_id: a.id });
  assert.equal(env.DB.raw.prepare('SELECT assignee_id AS x FROM tasks').get().x, a.id);
  // Admin vazifani boshqa xodimga bersa, mijoz ham unga o'tadi
  await api(env, admin, 'POST', `/leads/${ids[0]}/tasks`, { title: 'Y', due_at: now(), assignee_id: b.id });
  assert.equal(leadOf(env, ids[0]).owner_id, b.id);
  assert.equal((await api(env, b.cookie, 'GET', `/leads/${ids[0]}`)).status, 200);
});

test('eslatma: 20 daqiqa oldin chiqadi, izohi bilan; tushundim bosilsa ketadi, vaqt ko‘chsa qaytadi', async () => {
  const { env, admin, a, ids, assign } = await setup(2);
  await assign(ids, a);
  const due = async (c = a.cookie) => (await api(env, c, 'GET', '/due')).data.reminders;
  const at = now() + 21 * 60;
  await api(env, a.cookie, 'POST', `/leads/${ids[0]}/outcome`, { outcome: 'callback', note: 'Narxni so‘radi, egasi kechqurun bo‘ladi', next: { title: 'Qayta qo‘ng‘iroq', due_at: at } });
  assert.equal((await due()).length, 0); // 21 daqiqa bor
  const t = env.DB.raw.prepare('SELECT * FROM tasks').get();
  assert.equal(t.note, 'Narxni so‘radi, egasi kechqurun bo‘ladi');
  assert.equal(t.due_at, at); // daqiqasi yo'qolmaydi
  await api(env, a.cookie, 'PATCH', `/tasks/${t.id}`, { due_at: now() + 19 * 60, note: 'Chegirma ayt' });
  const [r] = await due();
  assert.deepEqual([r.title, r.note, r.lead_id, r.lead_name], ['Qayta qo‘ng‘iroq', 'Chegirma ayt', ids[0], leadOf(env, ids[0]).name]);
  assert.equal((await due(admin)).length, 0); // boshqaga chiqmaydi
  await api(env, admin, 'POST', '/due/ack', { ids: [t.id] });
  assert.equal((await due()).length, 1); // boshqa odam yopa olmaydi
  await api(env, a.cookie, 'POST', '/due/ack', { ids: [t.id] });
  assert.equal((await due()).length, 0);
  await api(env, a.cookie, 'PATCH', `/tasks/${t.id}`, { note: 'Faqat izoh' });
  assert.equal((await due()).length, 0); // izoh o'zgarsa qayta chiqmaydi
  await api(env, a.cookie, 'PATCH', `/tasks/${t.id}`, { due_at: now() + 10 * 60 });
  assert.equal((await due()).length, 1);
  // Sahifa yopiq bo'lgan paytda vaqti o'tgan bo'lsa ham, ochilganda chiqadi
  env.DB.raw.prepare('UPDATE tasks SET due_at = ?').run(now() - 2 * 3600);
  assert.equal((await due()).length, 1);
  await api(env, a.cookie, 'POST', `/tasks/${t.id}/done`, { result: 'Taklif yuborildi' });
  assert.equal((await due()).length, 0);
});

test('yuborilganda muddati o‘tgan robot vazifasi bo‘sh ish vaqtiga ko‘chadi, odam qo‘ygani va kelajakdagisi o‘zgarmaydi', async () => {
  const { env, a, ids, assign } = await setup(4);
  const raw = env.DB.raw;
  const at = now();
  const add = (lead, due, by) => Number(raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at, remind_ack_at) VALUES (?, 'V', ?, ?, ?, ?, ?)").run(lead, due, OWNER, by, at, at).lastInsertRowid);
  const old = [add(ids[0], at - 3 * DAY, null), add(ids[1], at - 2 * DAY, null)];
  const human = add(ids[2], at - DAY, OWNER);
  const later = add(ids[3], at + 9 * DAY, null);
  await assign(ids, a);
  const get = (id) => raw.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  const dues = old.map((id) => Number(get(id).due_at));
  assert.ok(dues[0] > at && dues[1] > dues[0]);
  for (const d of dues) {
    const x = new Date((d + 5 * 3600) * 1000);
    assert.ok(x.getUTCDay() !== 0 && x.getUTCHours() >= 10 && x.getUTCHours() < 16);
  }
  assert.equal(Number(get(human).due_at), at - DAY);
  assert.equal(Number(get(later).due_at), at + 9 * DAY);
  assert.ok([...old, human, later].every((id) => Number(get(id).assignee_id) === a.id && get(id).remind_ack_at === null));
});

test('oxirgi vazifa: xodim natijasiz yopa olmaydi, boshqa ochiq vazifa bo‘lsa yoki admin bo‘lsa mumkin', async () => {
  const { env, admin, a, ids, assign } = await setup(1);
  await assign(ids, a);
  for (const title of ['Bir', 'Ikki']) await api(env, a.cookie, 'POST', `/leads/${ids[0]}/tasks`, { title, due_at: now() + 3600 });
  const [x, y] = env.DB.raw.prepare('SELECT id FROM tasks ORDER BY id').all();
  const done = (cookie, id, body = {}) => api(env, cookie, 'POST', `/tasks/${id}/done`, body);
  assert.equal((await done(a.cookie, x.id)).status, 200);
  for (const result of [undefined, 'ok', '   qisqa      ']) assert.equal((await done(a.cookie, y.id, { result })).status, 400);
  assert.equal((await done(a.cookie, y.id, { result: 'Ertaga o‘zi yozadi' })).status, 200);
  assert.equal((await done(a.cookie, y.id, { undo: true })).status, 200);
  assert.equal((await done(admin, y.id)).status, 200);
});

test('navbat: xodimga yuborilgan telefonsiz mijoz ham chiqadi, adminning sovuq ro‘yxatida yo‘q; chiqarilgan xodimning eslatmasi adminga keladi', async () => {
  const { env, admin, a, assign } = await setup(0);
  await syncSheet(env, [sheetRow({ Sana: '2026-12-10', Nomi: 'Insta', Havola: 'https://www.instagram.com/faqat_insta/', Holat: 'Yangi' })]);
  const id = env.DB.raw.prepare('SELECT id FROM leads').get().id;
  assert.equal((await api(env, admin, 'POST', '/queue/next', { source: 'cold' })).data.card, null);
  await assign([id], a);
  const q = (await api(env, a.cookie, 'POST', '/queue/next', { source: 'write' })).data;
  assert.deepEqual([q.card.lead.id, q.stats.write, q.stats.mine], [id, 1, 0]);
  await api(env, a.cookie, 'POST', `/leads/${id}/tasks`, { title: 'T', due_at: now() + 60 });
  await api(env, a.cookie, 'POST', '/due/ack', { ids: [1] });
  await api(env, admin, 'DELETE', `/users/${a.id}`);
  assert.equal((await api(env, admin, 'GET', '/due')).data.reminders.length, 1);
});

test('0004 eski bazaga qo‘llanadi: vazifa va mas’ul mos keladi, eski vazifa eslatilmaydi', () => {
  const dir = new URL('../migrations/', import.meta.url);
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql') && x < '0004').sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec(`INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (1, 'A', 'admin', 1, 1), (2, 'M', 'manager', 1, 1), (3, 'N', 'manager', 1, 1);
    INSERT INTO leads (id, name, source, search, created_at, updated_at, owner_id) VALUES (1, 'a', 'manual', '', 1, 1, NULL), (2, 'b', 'manual', '', 1, 1, NULL), (3, 'c', 'manual', '', 1, 1, 1),
      (4, 'd', 'manual', '', 1, 1, 1), (5, 'e', 'manual', '', 1, 1, 3);
    INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_at) VALUES (1, 't', 100, 2, 1), (2, 't', 100, 1, 1), (3, 't', 99999999999, 2, 1), (4, 't', 100, 1, 1), (5, 't', 100, 2, 1);`);
  db.exec(readFileSync(new URL('0004_assign.sql', dir), 'utf8'));
  assert.deepEqual(db.prepare('SELECT owner_id FROM leads ORDER BY id').all().map((x) => x.owner_id), [2, null, 2, 1, 3]);
  assert.deepEqual(db.prepare('SELECT assignee_id FROM tasks ORDER BY id').all().map((x) => x.assignee_id), [2, 1, 2, 1, 3]);
  assert.deepEqual(db.prepare('SELECT remind_ack_at FROM tasks ORDER BY id').all().map((x) => x.remind_ack_at), [100, 100, null, 100, 100]);
});

test('muddati o‘tganlarni ko‘chirish: faqat admin; har kimniki o‘ziga, bo‘sh ish vaqtiga; bugungi va yo‘qotilganga tegmaydi', async () => {
  const { env, admin, a, b, ids, assign } = await setup(5);
  const raw = env.DB.raw;
  await assign(ids.slice(0, 2), a);
  await assign(ids.slice(2), b);
  const at = now();
  const add = (lead, who, due) => Number(raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at, remind_ack_at) VALUES (?, 'V', ?, ?, ?, ?, ?)").run(lead, due, who, OWNER, at, at).lastInsertRowid);
  const ofA = [add(ids[0], a.id, at - 3 * DAY), add(ids[1], a.id, at - 2 * DAY)];
  const ofB = add(ids[2], b.id, at - 3 * DAY);
  const lost = add(ids[3], b.id, at - 3 * DAY);
  raw.prepare("UPDATE leads SET stage = 'lost' WHERE id = ?").run(ids[3]);
  const soon = add(ids[4], b.id, at + 60);
  const due = (id) => Number(raw.prepare('SELECT due_at FROM tasks WHERE id = ?').get(id).due_at);
  assert.equal((await api(env, a.cookie, 'POST', '/tasks/overdue', { who: 'me' })).status, 403);
  assert.equal((await api(env, a.cookie, 'GET', '/export.csv?tur=tarix')).status, 403);
  let r = (await api(env, admin, 'POST', '/tasks/overdue', { who: String(a.id) })).data;
  assert.equal(r.today + r.later, 2);
  assert.ok(due(ofA[0]) > at && due(ofA[1]) > due(ofA[0]));
  assert.equal(due(ofB), at - 3 * DAY);
  r = (await api(env, admin, 'POST', '/tasks/overdue', { who: 'all' })).data;
  assert.equal(r.today + r.later, 1);
  assert.equal(due(ofB), due(ofA[0])); // boshqa odamning vaqti band hisoblanmaydi
  assert.equal(due(lost), at - 3 * DAY);
  assert.equal(due(soon), at + 60);
  assert.equal(raw.prepare('SELECT remind_ack_at AS x FROM tasks WHERE id = ?').get(ofB).x, null);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE text LIKE 'Muddati o‘tgan vazifa ko‘chirildi%'").get().n, 3);
});

test('botdan yangi kelgan: faqat adminga ko‘rinadi, yuborilsa vazifa bilan xodimga o‘tadi va ro‘yxatdan chiqadi', async () => {
  const { env, admin, a } = await setup(0);
  const at = now();
  env.DB.raw.exec("INSERT INTO settings (key, value) VALUES ('bot_since', '0') ON CONFLICT(key) DO UPDATE SET value = '0'");
  const fresh = await addBotBusiness(env, { company: 'Yangi salon', registered_at: at - 3600, access_until: at + 7 * DAY });
  await addBotBusiness(env, { company: 'Eski salon', registered_at: at - 9 * DAY, access_until: at + DAY });
  await pullBot(env, at);
  const get = async (cookie) => (await api(env, cookie, 'GET', '/today')).data;
  let d = await get(admin);
  assert.deepEqual(d.bot_new.items.map((l) => l.name), ['Yangi salon']);
  assert.ok(!d.fresh.items.some((l) => l.name === 'Yangi salon'));
  assert.equal((await get(a.cookie)).bot_new.total, 0);
  const id = Number(env.DB.raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(fresh).id);
  const send = () => api(env, admin, 'POST', '/assign', { ids: [id], owner_id: a.id, call: true });
  assert.equal((await send()).data.count, 1);
  await send(); // ikki marta bosilsa, ikkinchi vazifa chiqmaydi
  const tasks = env.DB.raw.prepare('SELECT * FROM tasks WHERE lead_id = ?').all(id);
  assert.equal(tasks.length, 1);
  assert.equal(Number(tasks[0].assignee_id), a.id);
  assert.ok(Number(tasks[0].due_at) >= at + 1800);
  d = await get(admin);
  assert.equal(d.bot_new.total, 0);
});
