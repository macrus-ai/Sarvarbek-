// Operator: avto-taqsimlash, robot vazifalari va haq hisobi

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { distribute, pctFor, sweepPay } from '../src/operator.js';
import { runRobots } from '../src/robots.js';
import { pullBot } from '../src/sync.js';
import { now, ymdOf } from '../src/util.js';
import { addBotBusiness, addBotCampaign, api, createEnv, fakeTelegram, login, OWNER, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());
const DAY = 86400;
const H = 3600;
const MON = Date.UTC(2027, 0, 4, 4, 1) / 1000; // dushanba, Toshkentda 09:01
const TERMS = { auto_leads: 10, starts: '2027-01-04', ends: '2027-01-17', bonus: '10 000', pay_until: '2027-02-28' };

async function setup({ terms = {}, cold = 0 } = {}) {
  const env = createEnv();
  const raw = env.DB.raw;
  const admin = await login(env, tg);
  const staff = [];
  for (const n of ['aziza', 'bobur']) {
    const id = Number((await api(env, admin, 'POST', '/users', { name: n, login: n, password: `${n}-parol-1` })).data.tg_id);
    const res = await req(env, 'POST', '/auth/password', { body: { login: n, password: `${n}-parol-1` } });
    staff.push({ id, cookie: (res.headers.get('set-cookie') || '').split(';')[0] });
  }
  const set = (f) => api(env, admin, 'POST', '/settings', { operator: { tg_id: staff[0].id, ...TERMS, ...f } });
  if (terms) assert.equal((await set(terms)).status, 200);
  let seq = 0;
  const biz = async (f = {}) => {
    const bot = await addBotBusiness(env, { phone: `+99893${String(1000000 + Math.floor(Math.random() * 8999999))}`, registered_at: MON - 9 * DAY + (seq += 1), access_until: MON - 3 * DAY, ...f });
    await pullBot(env, MON);
    return { bot, id: Number(raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(bot).id) };
  };
  if (cold) await syncSheet(env, Array.from({ length: cold }, (_, i) => sheetRow({ Sana: '2026-12-10', Nomi: `Sovuq ${i}`, Aloqa: `+99890111${3000 + i}`, Holat: i === 0 ? 'Rad etdi' : 'Yangi' })));
  const owned = (id = staff[0].id) => raw.prepare('SELECT id FROM leads WHERE owner_id = ? ORDER BY id').all(id).map((l) => Number(l.id));
  const talk = (lead, at, outcome = 'interested', by = staff[0].id) => {
    raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (?, ?, 'call', 'x', ?, ?)").run(lead, by, outcome, at);
    raw.prepare('UPDATE leads SET last_contact_at = ? WHERE id = ?').run(at, lead);
  };
  const plan = (bot, p, until = MON + 90 * DAY) => env.BOT_DB.raw.prepare('UPDATE users SET access_plan = ?, access_until = ? WHERE tg_id = ?').run(p, until, bot);
  const pay = async (cookie = admin) => (await api(env, cookie, 'GET', '/report')).data.pay;
  return { env, raw, admin, staff, set, biz, owned, talk, plan, pay };
}

test('standart holatda o‘chiq: hech kimga yuborilmaydi, robotlar adminga qo‘yadi, haq bo‘limi yo‘q', async () => {
  const { env, raw, biz, owned, pay, staff } = await setup({ terms: null, cold: 3 });
  await biz();
  assert.equal(await distribute(env, MON), 0);
  assert.equal(await runRobots(env, MON), 1);
  assert.equal(Number(raw.prepare('SELECT assignee_id FROM tasks').get().assignee_id), OWNER);
  assert.deepEqual(owned(), []);
  assert.deepEqual(await pay(), []);
  assert.deepEqual(await pay(staff[0].cookie), []);
});

test('tartib: vazifasi tasdiqlanmagan va sinovi ochiq oldin, keyin tugagani, keyin tasdiqlangani, oxirida sovuq baza', async () => {
  const { env, biz, set, owned, raw } = await setup({ cold: 4, terms: { auto_leads: 1 } });
  const done = await biz({ access_until: MON + 5 * DAY });
  addBotCampaign(env, done.bot, { moderated_at: MON - 5 * DAY });
  const old = await biz({ access_until: MON - 9 * DAY });
  const recent = await biz({ access_until: MON - 3 * DAY });
  const open = await biz({ access_until: MON + 20 * DAY });
  // Bular yuborilmaydi: kutilayotgan, pullik, bitta vazifa olgan, aloqasiz
  const skip = [await biz({ moderation: 'pending', access_plan: null, access_until: null }), await biz({ access_plan: 'paid', access_until: MON + 9 * DAY }), await biz({ access_plan: 'single', access_until: MON + 9 * DAY }), await biz({ phone: null })];
  await syncSheet(env, [sheetRow({ Sana: '2026-12-30', Nomi: 'Telefonsiz', Aloqa: '@telefonsiz_biznes', Holat: 'Yangi' })]);
  const order = [];
  for (let i = 0; i < 4; i += 1) {
    await set({ auto_leads: i + 1 });
    assert.equal(await distribute(env, MON + i * DAY), 1);
    order.push(owned().find((id) => !order.includes(id)));
  }
  assert.deepEqual(order, [open.id, recent.id, old.id, done.id]);
  await set({ auto_leads: 50 });
  assert.equal(await distribute(env, MON + 4 * DAY), 3); // sovuq baza, rad etgani kirmaydi
  assert.ok(skip.every((s) => !owned().includes(s.id)));
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM leads WHERE owner_id IS NOT NULL AND sheet_status = 'Rad etdi'").get().n, 0);
});

test('kuniga bir marta, 10 tagacha to‘ldiradi, kun o‘rtasida yoqilsa ham ishlaydi, dam olish kuni va muddatdan tashqari ishlamaydi', async () => {
  const { env, raw, set, owned, talk, staff } = await setup({ cold: 40, terms: { auto_leads: 0 } });
  assert.equal(await distribute(env, MON), 0);
  await set({});
  assert.equal(await distribute(env, MON + 3 * H), 10);
  assert.equal(await distribute(env, MON + 3 * H + 600), 0);
  owned().slice(0, 4).forEach((id) => talk(id, MON + 4 * H, 'no_answer'));
  assert.equal(await distribute(env, MON + DAY), 4); // 6 tasi tegilmagan
  assert.equal(await distribute(env, MON + 6 * DAY), 0); // yakshanba
  assert.equal(await distribute(env, MON + DAY + 7 * H), 0); // 16:01
  owned().forEach((id) => talk(id, MON + DAY));
  assert.equal(await distribute(env, MON - 2 * DAY), 0); // hali boshlanmagan
  assert.equal(await distribute(env, MON + 14 * DAY), 0); // muddat tugagan
  assert.equal(await distribute(env, MON + 12 * DAY), 10); // oxirgi ish kuni
  const due = (await api(env, staff[0].cookie, 'GET', '/due')).data;
  assert.equal(due.new_leads, 24);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE text LIKE '%(avtomatik)' AND user_id IS NULL").get().n, 24);
});

test('xato bo‘lsa, kun bo‘shaydi va keyingi urinishda yuboriladi', async () => {
  const { env, owned } = await setup({ cold: 5 });
  const batch = env.DB.batch;
  env.DB.batch = async () => { throw new Error('d1'); };
  await assert.rejects(distribute(env, MON));
  env.DB.batch = batch;
  assert.deepEqual(owned(), []);
  assert.equal(await distribute(env, MON + 600), 4);
});

test('adminning vazifasi bor, navbatda band yoki dublikat belgisi bor mijoz olinmaydi', async () => {
  const { env, raw, owned } = await setup({ cold: 6 });
  const ids = raw.prepare("SELECT id FROM leads WHERE sheet_status = 'Yangi' ORDER BY id").all().map((l) => Number(l.id));
  raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at) VALUES (?, 'Meniki', ?, ?, ?, ?)").run(ids[0], MON, OWNER, OWNER, MON);
  raw.prepare('UPDATE leads SET queue_by = ?, queue_at = ? WHERE id = ?').run(OWNER, MON - 60, ids[1]);
  raw.prepare('UPDATE leads SET dup_of = ? WHERE id = ?').run(ids[4], ids[2]);
  assert.equal(await distribute(env, MON), 2);
  assert.deepEqual(owned(), [ids[3], ids[4]]);
});

test('eski robot vazifasi operatorga, bugungi vaqtga o‘tadi; yangisi adminga tushmaydi; navbatda hammasi ko‘rinadi', async () => {
  const { env, raw, biz, set, staff } = await setup({ terms: { auto_leads: 0 } });
  for (let i = 0; i < 12; i += 1) await biz({ access_until: MON - (5 + i) * DAY });
  assert.equal(await runRobots(env, MON - 4 * DAY), 10); // payshanba (1 va 2 yanvar bayram): hammasi adminga
  await set({});
  assert.equal(await distribute(env, MON), 10);
  assert.equal(await runRobots(env, MON), 0); // qolgan ikkitasi navbat kutadi, adminga vazifa yo'q
  const mine = raw.prepare('SELECT * FROM tasks WHERE assignee_id = ? ORDER BY due_at').all(staff[0].id);
  assert.equal(mine.length, 10);
  assert.equal(Number(mine[0].due_at), MON - 60 + H); // 10:00
  assert.equal(Number(mine[9].due_at), MON - 60 + H + 9 * 900);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ?').get(OWNER).n, 0);
  const q = (await api(env, staff[0].cookie, 'POST', '/queue/next', {})).data;
  assert.equal(q.stats.mine, 10);
  assert.ok(q.card.lead.id);
});

test('yangi yuborilgan biznesga robot vazifani operatorga qo‘yadi', async () => {
  const { env, raw, biz, staff } = await setup();
  await biz();
  assert.equal(await distribute(env, MON), 1);
  assert.equal(await runRobots(env, MON), 1);
  assert.equal(Number(raw.prepare('SELECT assignee_id FROM tasks').get().assignee_id), staff[0].id);
});

test('faol biznes: tasdiqdan oldin gaplashilgan bo‘lsa; “ko‘tarmadi”, keyin qilingan aloqa va muddatdan keyingisi hisobga kirmaydi', async () => {
  const { env, biz, talk, pay, raw, staff } = await setup();
  const T = MON + 2 * DAY;
  const mk = async (when, contact, outcome) => { const b = await biz(); if (contact) talk(b.id, contact, outcome); addBotCampaign(env, b.bot, { moderated_at: when }); return b; };
  const good = await mk(T, T - H);
  const wrote = await mk(T, T - DAY, 'wrote');
  await mk(T, T - H, 'no_answer');
  await mk(T, T + H); // egasi emas, keyin gaplashgan
  await mk(null, T); // eski vazifa: tasdiq vaqti yo'q, yaratilgan vaqti olinadi
  env.BOT_DB.raw.prepare('UPDATE campaigns SET created_at = ? WHERE moderated_at IS NULL').run(MON - 20 * DAY);
  const late = await mk(MON + 14 * DAY, T);
  const lastDay = await mk(MON + 13 * DAY + 14 * H, T); // oxirgi kun ham kiradi
  // Qo'ng'iroq paytida joylangan, natija keyin yozilgan
  const live = await biz();
  raw.prepare('UPDATE leads SET owner_id = ?, assigned_at = ? WHERE id = ?').run(staff[0].id, MON, live.id);
  addBotCampaign(env, live.bot, { moderated_at: T });
  talk(live.id, T + H);
  addBotCampaign(env, (await biz()).bot, { moderation: 'pending' });
  await sweepPay(env, T);
  await sweepPay(env, T + 600);
  const [p] = await pay();
  assert.deepEqual(p.items.filter((x) => x.counted).map((x) => x.lead_id).sort((a, b) => a - b), [good.id, wrote.id, lastDay.id, live.id]);
  assert.deepEqual([p.active, p.late, p.total], [4, 1, 40000]);
  assert.equal(p.items.find((x) => !x.counted).lead_id, late.id);
});

test('birinchi to‘lov: bitta vazifa ta’rifi ham, admin tasdiqlagach; muddatdan keyingi va qayta to‘lov kirmaydi', async () => {
  const { env, biz, talk, plan, pay, admin, staff } = await setup();
  const T = MON + 2 * DAY;
  const mk = async () => { const b = await biz(); talk(b.id, T - H); addBotCampaign(env, b.bot, { moderated_at: T }); return b; };
  const [a, b, c, free] = [await mk(), await mk(), await mk(), await mk()];
  const before = await biz({ access_plan: 'paid', access_until: MON + 30 * DAY }); // operatordan oldin to'lagan
  await sweepPay(env, MON);
  talk(before.id, T - H);
  addBotCampaign(env, before.bot, { moderated_at: T });
  await sweepPay(env, T);
  plan(a.bot, 'single');
  plan(b.bot, 'paid');
  plan(free.bot, 'paid');
  await sweepPay(env, T + DAY);
  plan(a.bot, 'paid'); // ikkinchi to'lov
  plan(c.bot, 'paid');
  await sweepPay(env, Date.UTC(2027, 2, 1) / 1000); // 1-mart: muddatdan keyin
  let [p] = await pay();
  assert.deepEqual([p.active, p.paid, p.waiting, p.total, p.pay_by], [5, 0, 3, 50000, '2027-01-22']);
  assert.equal(p.items.find((x) => x.lead_id === a.id).pay.hint, 49000);
  const ok = (bot, amount, who = admin) => api(env, who, 'POST', `/pay/${bot}`, { amount });
  assert.equal((await ok(a.bot, '49 000', staff[0].cookie)).status, 403);
  assert.equal((await ok(a.bot, 'abc')).status, 400);
  assert.equal((await ok(1, '5')).status, 404);
  assert.equal((await ok(a.bot, '49 000')).status, 200);
  assert.equal((await ok(b.bot, 199000)).status, 200);
  assert.equal((await ok(free.bot, 0)).status, 200);
  [p] = await pay();
  assert.deepEqual([p.paid, p.waiting, p.base, p.pct, p.share, p.total], [2, 0, 248000, 10, 24800, 74800]);
});

test('oldin tasdiqlangan biznes qayta tasdiqlansa yoki o‘chib qayta kelsa, faol hisoblanmaydi; keyin birlashtirilgan karta hisoblanadi', async () => {
  const { env, raw, biz, talk, pay } = await setup();
  const T = MON + 2 * DAY;
  const [again, back, merged] = [await biz(), await biz(), await biz()];
  for (const b of [again, back]) addBotCampaign(env, b.bot, { moderated_at: MON - DAY });
  addBotCampaign(env, merged.bot, { moderated_at: T });
  await sweepPay(env, T);
  for (const b of [again, back]) talk(b.id, T);
  env.BOT_DB.raw.prepare('UPDATE campaigns SET moderated_at = ? WHERE business_id = ?').run(T + DAY, again.bot);
  env.BOT_DB.raw.prepare('DELETE FROM campaigns WHERE business_id = ?').run(back.bot);
  addBotCampaign(env, back.bot, { moderated_at: T + DAY, created_at: T + DAY });
  await sweepPay(env, T + DAY);
  assert.equal((await pay())[0].items.length, 0);
  talk(merged.id, T - H); // birlashtirishda jadval kartasidagi aloqa shu kartaga o'tadi
  await sweepPay(env, T + DAY);
  assert.deepEqual((await pay())[0].items.map((x) => x.lead_id), [merged.id]);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM pay_log WHERE kind = 'active' AND user_id IS NULL").get().n, 2);
});

test('to‘lov: vazifasi oldin tasdiqlangan biznesdan ham foiz bor; sinovdan keyin ham, ishdan ketguncha; yangi davr noldan', async () => {
  const { env, raw, staff, biz, talk, plan, pay, admin, set } = await setup({ terms: { pay_until: '' } });
  const T = MON + 2 * DAY;
  const [old, late, cold, noAnswer] = [await biz(), await biz(), await biz(), await biz()];
  for (const b of [old, late, cold, noAnswer]) addBotCampaign(env, b.bot, { moderated_at: MON - 5 * DAY });
  await sweepPay(env, MON);
  for (const b of [old, late]) talk(b.id, T);
  talk(noAnswer.id, T, 'no_answer');
  for (const b of [old, cold, noAnswer]) plan(b.bot, 'paid');
  await sweepPay(env, T + H);
  talk(cold.id, T + 9 * H); // to'lagandan keyin gaplashgan
  plan(late.bot, 'paid');
  await sweepPay(env, MON + 14 * DAY); // oxirgi kundan keyin
  await api(env, admin, 'POST', `/pay/${old.bot}`, { amount: 199000 });
  let [p] = await pay();
  assert.deepEqual(p.items.map((x) => [x.lead_id, x.at]), [[late.id, null], [old.id, null]]);
  assert.deepEqual([p.active, p.late, p.paid, p.waiting, p.total], [0, 0, 1, 1, 19900]);
  await set({ starts: '2027-01-18', ends: '2027-01-31', pay_until: '' });
  [p] = await pay();
  assert.deepEqual([p.items.map((x) => x.lead_id), p.total], [[late.id], 0]); // yangi davrdagi to'lov, summasi tasdiqlanmagan
  // Ishdan chiqarilgan kundan keyingi to'lov kirmaydi
  await set({ pay_until: '' });
  await api(env, admin, 'DELETE', `/users/${staff[0].id}`);
  const until = raw.prepare('SELECT pay_until FROM operators').get().pay_until;
  assert.equal(until, ymdOf(now()));
});

test('foiz bosqichlari', () => {
  assert.deepEqual([0, 1, 9, 10, 19, 20, 50].map(pctFor), [0, 10, 10, 15, 15, 20, 20]);
});

test('haq yo‘qolmaydi: biznes botdan o‘chsa, mijoz boshqaga o‘tsa, xodim chiqarilsa; boshqa xodim ko‘rmaydi', async () => {
  const { env, raw, biz, talk, pay, admin, staff } = await setup();
  const T = MON + DAY;
  const b = await biz();
  raw.prepare('UPDATE leads SET owner_id = ? WHERE id = ?').run(staff[0].id, b.id);
  talk(b.id, T - H);
  addBotCampaign(env, b.bot, { moderated_at: T });
  await sweepPay(env, T);
  assert.equal((await pay(staff[0].cookie))[0].items[0].lead_id, b.id);
  assert.deepEqual(await pay(staff[1].cookie), []);
  env.BOT_DB.raw.exec('DELETE FROM campaigns; DELETE FROM users');
  raw.prepare('UPDATE leads SET owner_id = ? WHERE id = ?').run(staff[1].id, b.id);
  await sweepPay(env, T + 600);
  const [own] = await pay(staff[0].cookie);
  assert.deepEqual([own.total, own.items[0].lead_id], [10000, null]); // karta endi uniki emas
  assert.equal((await api(env, admin, 'DELETE', `/users/${staff[0].id}`)).status, 200);
  assert.equal((await pay())[0].total, 10000);
  assert.equal(raw.prepare('SELECT auto_leads FROM operators').get().auto_leads, 0);
});

test('shartlarni faqat admin o‘zgartiradi, noto‘g‘ri qiymat saqlanmaydi', async () => {
  const { env, admin, staff, set } = await setup();
  assert.equal((await api(env, staff[0].cookie, 'POST', '/settings', { operator: { tg_id: staff[0].id, ...TERMS } })).status, 403);
  assert.equal((await api(env, staff[0].cookie, 'GET', '/settings')).data.operators, null);
  for (const f of [{ auto_leads: 51 }, { auto_leads: 1.5 }, { starts: '' }, { starts: '2027-02-30' }, { ends: '2027-01-01' }, { pay_until: '2026-01-01' }, { bonus: '-5' }, { tg_id: OWNER }, { tg_id: 1 }]) assert.equal((await set(f)).status, 400, JSON.stringify(f));
  assert.equal((await set({ remove: true })).status, 200);
  assert.deepEqual((await api(env, admin, 'GET', '/settings')).data.operators, []);
});
