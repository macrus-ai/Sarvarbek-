// Robotlar: vazifani CRM o'zi qo'yadi

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { DAILY_CAP, runRobots, URGENT_EXTRA } from '../src/robots.js';
import { isWorkday } from '../src/calendar.js';
import { freeSlots as slots } from '../src/util.js';
import { pullBot } from '../src/sync.js';
import { addBotBusiness, addBotCampaign, api, createEnv, fakeTelegram, login, OWNER, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());

const DAY = 86400;
const H = 3600;
const MON = Date.UTC(2027, 0, 4, 4, 5) / 1000; // dushanba, Toshkentda 09:05

async function setup() {
  const env = createEnv();
  const admin = await login(env, tg);
  const { data } = await api(env, admin, 'POST', '/users', { name: 'Dilnoza', login: 'dilnoza', password: 'dilnoza-parol-1' });
  const raw = env.DB.raw;
  const biz = async (f) => {
    const id = await addBotBusiness(env, { registered_at: MON - 3 * DAY, access_until: MON + 4 * DAY, ...f });
    await pullBot(env, MON);
    return Number(raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(id).id);
  };
  const cold = async (n, f = {}) => {
    await syncSheet(env, Array.from({ length: n }, (_, i) => sheetRow({ Sana: '2026-12-10', Nomi: `Biznes ${i}`, Aloqa: `+99890111${3000 + i}`, Holat: 'Yangi' })));
    raw.prepare("UPDATE leads SET in_pipeline = 1, last_contact_at = ?, owner_id = ? WHERE source = 'sheet'").run(f.last ?? null, f.owner ?? null);
    return raw.prepare("SELECT id FROM leads WHERE source = 'sheet' ORDER BY id").all().map((l) => Number(l.id));
  };
  const tasks = () => raw.prepare('SELECT * FROM tasks ORDER BY id').all();
  const task = (lead, due) => raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_at) VALUES (?, 'Mavjud', ?, ?, ?)").run(lead, due, OWNER, MON);
  return { env, admin, raw, biz, cold, tasks, task, staff: Number(data.tg_id) };
}

test('vazifa joylamagan biznes: bir marta, adminga, ish vaqtiga; bajarilsa yoki o‘chirilsa ham qaytmaydi', async () => {
  const { env, admin, raw, biz, tasks } = await setup();
  const lead = await biz();
  assert.equal(await runRobots(env, MON), 1);
  assert.equal(await runRobots(env, MON + 600), 0); // shu kuni ikkinchi marta ishlamaydi
  const [t] = tasks();
  assert.equal(Number(t.lead_id), lead);
  assert.match(t.title, /Birinchi vazifani/);
  assert.match(t.note, /01\.01\.2027/);
  assert.equal(Number(t.assignee_id), OWNER);
  assert.equal(Number(t.due_at), MON - 300 + H); // 10:00
  const a = raw.prepare("SELECT * FROM activities WHERE text LIKE 'Robot%'").get();
  assert.equal(a.user_id, null);
  assert.equal(raw.prepare('SELECT owner_id FROM leads WHERE id = ?').get(lead).owner_id, null);
  assert.equal((await api(env, admin, 'DELETE', `/tasks/${t.id}`)).status, 200);
  raw.exec("UPDATE settings SET value = 'x' WHERE key = 'robots_day'");
  assert.equal(await runRobots(env, MON + 1200), 0);
  assert.equal(tasks().length, 0);
});

test('kutilayotgan, pullik, sinovi endi tugagan, yangi yoki vazifa joylagan biznesga tegmaydi', async () => {
  const { env, biz, tasks } = await setup();
  await biz({ moderation: 'pending' });
  await biz({ registered_at: MON - 3 * DAY + 1, access_plan: 'paid', access_until: MON + 2 * DAY });
  await biz({ registered_at: MON - 3 * DAY + 2, access_until: MON - DAY + 60 });
  await biz({ registered_at: MON - DAY, access_until: MON + 6 * DAY });
  const id = await addBotBusiness(env, { registered_at: MON - 2.5 * DAY, access_until: MON + 4.5 * DAY });
  addBotCampaign(env, id);
  env.DB.raw.exec("UPDATE settings SET value = '0' WHERE key = 'bot_since'");
  await pullBot(env, MON);
  assert.equal(Number(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM leads').get().n), 5);
  assert.equal(await runRobots(env, MON), 0);
  assert.equal(tasks().length, 0);
});

test('sinov tugayapti: ochiq vazifa sinovdan oldin bo‘lsa tegmaydi, keyin bo‘lsa qo‘yadi', async () => {
  const { env, biz, task, raw } = await setup();
  const until = MON + 2 * DAY;
  const a = await biz({ registered_at: MON - 5 * DAY, access_until: until });
  const b = await biz({ registered_at: MON - 5 * DAY + 1, access_until: until });
  const c = await biz({ registered_at: MON - 5 * DAY + 2, access_until: until });
  task(b, until - H);
  task(c, until + H);
  assert.equal(await runRobots(env, MON), 2);
  const got = raw.prepare("SELECT lead_id, title FROM tasks WHERE created_by IS NULL AND title != 'Mavjud' ORDER BY lead_id").all();
  assert.deepEqual(got.map((t) => Number(t.lead_id)), [a, c]);
  assert.ok(got.every((t) => /Sinov tugayapti/.test(t.title)));
});

test('sinovi tugagan, gaplashilmagan: yaqinda tugagani oldin, bir marta; gaplashilgan yoki vazifasi borga tegmaydi', async () => {
  const { env, raw, biz, task } = await setup();
  const add = (i, f) => biz({ registered_at: MON - 20 * DAY + i, access_until: MON - 5 * DAY, ...f });
  const old = await add(1, { access_until: MON - 9 * DAY });
  const fresh = await add(2, { access_until: MON - 2 * DAY });
  const talked = await add(3);
  const busy = await add(4);
  await add(5, { moderation: 'rejected' });
  await add(6, { access_plan: 'paid' });
  raw.prepare('UPDATE leads SET last_contact_at = ? WHERE id = ?').run(MON - DAY, talked);
  task(busy, MON + H);
  assert.equal(await runRobots(env, MON), 2);
  const got = raw.prepare("SELECT * FROM tasks WHERE title != 'Mavjud' ORDER BY due_at").all();
  assert.deepEqual(got.map((t) => Number(t.lead_id)), [fresh, old]);
  assert.ok(got.every((t) => /Sinovi tugagan/.test(t.title) && /Bitta ham vazifa joylamagan/.test(t.note)));
  raw.exec("DELETE FROM tasks WHERE title != 'Mavjud'");
  assert.equal(await runRobots(env, MON + DAY), 0);
});

test('kunlik chegarada shoshilinch vazifa eski sinovlardan oldin turadi', async () => {
  const { env, raw, biz } = await setup();
  for (let i = 0; i < DAILY_CAP + 2; i++) await biz({ registered_at: MON - 20 * DAY + i, access_until: MON - 5 * DAY });
  const urgent = await biz({ registered_at: MON - 3 * DAY });
  assert.equal(await runRobots(env, MON), DAILY_CAP);
  assert.equal(Number(raw.prepare('SELECT lead_id FROM tasks ORDER BY due_at LIMIT 1').get().lead_id), urgent);
  raw.exec(`UPDATE tasks SET done_at = ${MON + H} WHERE lead_id != ${urgent}`);
  assert.equal(await runRobots(env, MON + DAY), 3);
});

test('eski vazifalar turganda ustiga yig‘ilmaydi; joy bo‘shasa farqi qo‘yiladi; sinovi tugayotgani kuniga 3 tagacha o‘tadi', async () => {
  const { env, raw, biz, tasks } = await setup();
  for (let i = 0; i < DAILY_CAP + 6; i++) await biz({ registered_at: MON - 20 * DAY + i, access_until: MON - 5 * DAY });
  assert.equal(await runRobots(env, MON), DAILY_CAP);
  assert.equal(await runRobots(env, MON + DAY), 0); // hammasi hali ochiq
  raw.exec('UPDATE tasks SET done_at = 1 WHERE id IN (SELECT id FROM tasks ORDER BY id LIMIT 2)');
  assert.equal(await runRobots(env, MON + 2 * DAY), 2);
  for (let i = 0; i < URGENT_EXTRA + 2; i++) await biz({ registered_at: MON - 4 * DAY + i, access_until: MON + 5 * DAY });
  assert.equal(await runRobots(env, MON + 3 * DAY), URGENT_EXTRA);
  assert.ok(tasks().slice(-URGENT_EXTRA).every((t) => /Sinov tugayapti/.test(t.title)));
});

test('bo‘sh vaqtlar: band vaqt, 15:45 dan keyin va yakshanba o‘tkaziladi', () => {
  const ten = MON - 300 + H;
  const freeSlots = (at, n, busy = new Set()) => slots(at, n, busy, (t) => isWorkday(t));
  assert.deepEqual(freeSlots(MON, 3, new Set([ten + 900])), [ten, ten + 1800, ten + 2700]);
  assert.deepEqual(freeSlots(MON + 8 * H, 1), [ten + DAY]); // 17:05
  assert.deepEqual(freeSlots(MON + 5 * DAY + 8 * H, 1), [ten + 7 * DAY]); // shanba kechqurun
  assert.deepEqual(freeSlots(MON - 3 * DAY, 1), [ten]); // 1 yanvar: 2 va 3 yanvar ham dam
  assert.equal(freeSlots(MON, 25)[24], ten + DAY);
});

test('7 kun jimlik: mas‘ulga, kuniga chegara bilan, qolgani ertaga; hech gaplashilmagan navbatda qoladi', async () => {
  const { env, cold, tasks, raw, staff } = await setup();
  const ids = await cold(DAILY_CAP + 3, { last: MON - 7 * DAY, owner: staff });
  raw.prepare('UPDATE leads SET last_contact_at = NULL WHERE id = ?').run(ids[0]);
  raw.prepare('UPDATE leads SET last_contact_at = ? WHERE id = ?').run(MON - 6 * DAY, ids[1]);
  raw.prepare("UPDATE leads SET stage = 'lost' WHERE id = ?").run(ids[2]);
  raw.prepare('UPDATE leads SET last_contact_at = ? WHERE id = ?').run(MON - 9 * DAY, ids[3]);
  assert.equal(await runRobots(env, MON), DAILY_CAP);
  const list = tasks();
  assert.ok(list.every((t) => Number(t.assignee_id) === staff));
  assert.equal(Number(list[0].lead_id), ids[3]);
  assert.equal(new Set(list.map((t) => Number(t.due_at))).size, DAILY_CAP);
  assert.ok(!list.some((t) => ids.slice(0, 3).includes(Number(t.lead_id))));
  // Ertasiga faqat endi 7 kun to'lgani
  raw.exec(`UPDATE tasks SET done_at = ${MON + H}`);
  assert.equal(await runRobots(env, MON + DAY), 1);
});

test('chegaradan oshgani ertasi kuni qo‘yiladi; natijasiz yopilgan vazifadan 7 kun keyin yana eslatadi', async () => {
  const { env, cold, raw } = await setup();
  await cold(DAILY_CAP + 2, { last: MON - 8 * DAY });
  assert.equal(await runRobots(env, MON), DAILY_CAP);
  raw.prepare('UPDATE tasks SET done_at = ? WHERE id != (SELECT MIN(id) FROM tasks)').run(MON + 6 * DAY);
  assert.equal(await runRobots(env, MON + DAY), 2);
  raw.prepare('UPDATE tasks SET done_at = ? WHERE id = (SELECT MIN(id) FROM tasks)').run(MON + DAY);
  assert.equal(await runRobots(env, MON + 4 * DAY), 0);
  assert.equal(await runRobots(env, MON + 8 * DAY), 1);
});

test('yakshanba, ertalab va kechqurun ishlamaydi; kech ishga tushsa muddat hozirdan keyin', async () => {
  const { env, biz, tasks } = await setup();
  await biz();
  assert.equal(await runRobots(env, MON - DAY), 0);
  assert.equal(await runRobots(env, MON - H), 0);
  assert.equal(await runRobots(env, MON + 6 * H), 0);
  assert.equal(await runRobots(env, MON + 5 * H), 1);
  assert.ok(Number(tasks()[0].due_at) >= MON + 5 * H + 1800);
});

test('xato bo‘lsa hech narsa yarim yozilmaydi va qayta uriniladi', async () => {
  const { env, biz, tasks } = await setup();
  await biz();
  const bot = env.BOT_DB;
  env.BOT_DB = { prepare() { throw new Error('baza'); } };
  await assert.rejects(runRobots(env, MON));
  assert.equal(tasks().length, 0);
  env.BOT_DB = bot;
  assert.equal(await runRobots(env, MON + 600), 1);
});

test('sozlama: faqat admin, o‘chirilgan qoida ishlamaydi, kun soni tekshiriladi', async () => {
  const { env, admin, biz, raw } = await setup();
  await biz();
  const set = (robot, who = admin) => api(env, who, 'POST', '/settings', { robot });
  assert.equal((await set({ id: 'no_ads', on: false })).status, 200);
  assert.equal(await runRobots(env, MON), 0);
  for (const bad of [{ id: 'yoq', on: true }, { id: 'no_ads', days: 0 }, { id: 'no_ads', days: 31 }, { id: 'no_ads', days: 1.5 }]) assert.equal((await set(bad)).status, 400);
  await set({ id: 'no_ads', on: true, days: 4 });
  assert.equal(await runRobots(env, MON + DAY - 60), 0); // 4 kun hali to'lmagan
  const s = (await api(env, admin, 'GET', '/settings')).data.robots;
  assert.deepEqual(s.rules.find((r) => r.id === 'no_ads').days, 4);
  assert.equal(s.last.count, 0);
  raw.prepare("UPDATE crm_users SET role = 'manager' WHERE login = 'dilnoza'").run();
  const cookie = ((await req(env, 'POST', '/auth/password', { body: { login: 'dilnoza', password: 'dilnoza-parol-1' } })).headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await set({ id: 'silent', on: false }, cookie)).status, 403);
  assert.equal((await api(env, cookie, 'GET', '/settings')).data.robots, null);
});

test('eskirgan robot vazifasi: sinov tugagach matni yangilanadi, sababi yo‘qolsa yopiladi, odam tahrirlaganiga tegilmaydi', async () => {
  const { env, admin, raw, biz, tasks } = await setup();
  const bot = (lead) => raw.prepare('SELECT bot_tg_id AS b FROM leads WHERE id = ?').get(lead).b;
  let n = 0;
  const f = () => ({ registered_at: MON - 5 * DAY + (n += 1), access_until: MON + 2 * DAY });
  const [ended, paid, longer, edited, same] = [await biz(f()), await biz(f()), await biz(f()), await biz(f()), await biz({ ...f(), access_until: MON + 3 * DAY })];
  const ads = await biz({ access_until: MON + 20 * DAY }); // "Birinchi vazifani birga joylash"
  assert.equal(await runRobots(env, MON), 6);
  const of = (lead) => tasks().find((t) => Number(t.lead_id) === lead);
  assert.equal((await api(env, admin, 'PATCH', `/tasks/${of(edited).id}`, { note: 'Seshanba kuni egasi keladi' })).status, 200);
  const before = of(ended);
  env.BOT_DB.raw.prepare("UPDATE users SET access_plan = 'paid', access_until = ? WHERE tg_id = ?").run(MON + 30 * DAY, bot(paid));
  env.BOT_DB.raw.prepare('UPDATE users SET access_until = ? WHERE tg_id = ?').run(MON + 20 * DAY, bot(longer));
  addBotCampaign(env, bot(ads));
  await runRobots(env, MON + 2 * DAY + 600); // chorshanba: sinov endi tugagan
  const t = of(ended);
  assert.equal(Number(t.id), Number(before.id));
  assert.equal(t.title, 'Sinovi tugagan: bog‘lanish');
  assert.match(t.note, /06\.01\.2027 kuni tugagan\. Bitta ham/);
  assert.equal(Number(t.due_at), Number(before.due_at));
  for (const id of [paid, longer, ads]) assert.ok(of(id).done_at, String(id));
  assert.equal(of(edited).note, 'Seshanba kuni egasi keladi');
  assert.match(of(edited).title, /tugayapti/);
  assert.match(of(same).title, /tugayapti/);
  assert.equal(of(same).done_at, null);
  // Ertasi kuni takror yozilmaydi va ikkinchi vazifa chiqmaydi
  await runRobots(env, MON + 3 * DAY - 600);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE lead_id = ? AND text LIKE 'Robot vazifani yangiladi%'").get(ended).n, 1);
  assert.equal(tasks().filter((x) => Number(x.lead_id) === ended).length, 1);
});
