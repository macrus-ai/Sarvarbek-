// Aloqa shaxslari, kutilayotgan summa, kunlik reja, konversiya va dublikatlarni birlashtirish

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pullBot } from '../src/sync.js';
import { CHILD_TABLES } from '../src/merge.js';
import { report } from '../src/work.js';
import { salesReport } from '../src/sales.js';
import { now, ymdOf } from '../src/util.js';
import { addBotBusiness, addBotCampaign, api, createEnv, fakeTelegram, login, OWNER, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());
const DAY = 86400;

async function setup(n = 3) {
  const env = createEnv();
  const raw = env.DB.raw;
  const admin = await login(env, tg);
  const staff = [];
  for (const name of ['dilnoza', 'jasur']) {
    const r = await api(env, admin, 'POST', '/users', { name, login: name, password: `${name}-parol-1` });
    const s = await req(env, 'POST', '/auth/password', { body: { login: name, password: `${name}-parol-1` } });
    staff.push({ id: Number(r.data.tg_id), cookie: s.headers.get('set-cookie').split(';')[0] });
  }
  const rows = Array.from({ length: n }, (_, i) => sheetRow({ Sana: '2026-12-10', Nomi: `Biznes ${i}`, Aloqa: `+99890111${3000 + i}`, Holat: 'Yangi' }));
  await syncSheet(env, rows);
  const ids = raw.prepare('SELECT id FROM leads ORDER BY id').all().map((l) => Number(l.id));
  const lead = (id) => raw.prepare('SELECT * FROM leads WHERE id = ?').get(id);
  const own = (id, u) => raw.prepare('UPDATE leads SET owner_id = ?, in_pipeline = 1 WHERE id = ?').run(u, id);
  const dup = (a, b) => raw.prepare('UPDATE leads SET dup_of = ? WHERE id = ?').run(b, a);
  const count = (sql, ...a) => Number(raw.prepare(sql).get(...a).n);
  return { env, raw, admin, staff, rows, ids, lead, own, dup, count };
}
const at = (ts) => new URL(`https://crm.test/api/report?period=${ts}`);

test('aloqa shaxsi: qo‘shish, qidirish, o‘zgartirish, begona xodimga yopiq', async () => {
  const { env, admin, staff, ids, own, raw } = await setup();
  const [a, b] = staff;
  own(ids[0], a.id);
  own(ids[1], b.id);
  assert.equal((await api(env, a.cookie, 'POST', `/leads/${ids[0]}/people`, { name: '', role: 'egasi' })).status, 400);
  assert.equal((await api(env, a.cookie, 'POST', `/leads/${ids[0]}/people`, { name: 'Aziz', phone: '12' })).status, 400);
  assert.equal((await api(env, a.cookie, 'POST', `/leads/${ids[0]}/people`, { name: 'Aziz', role: 'egasi', phone: '+998 97 555 66 77', decides: true })).status, 200);
  let card = (await api(env, a.cookie, 'GET', `/leads/${ids[0]}`)).data;
  const p = card.people[0];
  assert.deepEqual([p.name, p.role, p.phone, p.decides], ['Aziz', 'egasi', '998975556677', true]);
  assert.ok(card.keys.some((k) => k.value === '998975556677')); // qo'ng'iroq tugmasi va dublikat tekshiruvi uchun
  assert.equal((await api(env, admin, 'GET', '/leads?q=aziz')).data.total, 1);
  for (const [m, path] of [['PATCH', `/people/${p.id}`], ['DELETE', `/people/${p.id}`], ['POST', `/leads/${ids[0]}/people`]]) {
    assert.equal((await api(env, b.cookie, m, path, { name: 'Begona' })).status, 404);
  }
  assert.equal((await api(env, b.cookie, 'GET', '/leads?q=aziz')).data.total, 0);
  // Boshqa mijozdagi raqam: saqlanadi, lekin aloqa ko'chmaydi
  const r = await api(env, a.cookie, 'PATCH', `/people/${p.id}`, { name: 'Aziz aka', phone: '+998901113001' });
  assert.equal(r.status, 200);
  assert.equal(r.data.conflicts.length, 1);
  const marked = (await api(env, a.cookie, 'GET', `/leads/${ids[0]}`)).data.lead.dup;
  assert.ok(marked && !JSON.stringify(marked).includes('Biznes 1')); // belgi bor, begona mijoz nomi xodimga chiqmaydi
  assert.equal((await api(env, admin, 'GET', `/leads/${ids[0]}`)).data.lead.dup.id, ids[1]);
  assert.equal(Number(raw.prepare("SELECT lead_id FROM contact_keys WHERE value = '998901113001'").get().lead_id), ids[1]);
  assert.equal((await api(env, a.cookie, 'DELETE', `/people/${p.id}`)).status, 200);
  card = (await api(env, a.cookie, 'GET', `/leads/${ids[0]}`)).data;
  assert.equal(card.people.length, 0);
});

test('summa: tekshiruv, voronkaga chiqishi, oylik tushum va sinxrondan omon qolishi', async () => {
  const { env, admin, staff, rows, ids, own, lead, raw } = await setup(5);
  const t = now();
  const today = ymdOf(t);
  const deal = (id, amount, pay_date, who = admin) => api(env, who, 'POST', `/leads/${id}/deal`, { amount, pay_date });
  for (const [s, d] of [['abc', ''], ['-5', ''], ['1.5', ''], ['99999999999999', ''], ['1000', '2026-02-31'], ['1000', '25.12.2026']]) assert.equal((await deal(ids[0], s, d)).status, 400, `${s} ${d}`);
  assert.equal((await deal(ids[0], '199 000 so‘m', today)).status, 200);
  assert.equal(Number(lead(ids[0]).in_pipeline), 1);
  await deal(ids[1], '300000', ymdOf(t - 40 * DAY));
  await deal(ids[2], '400000', ymdOf(t + 40 * DAY));
  await deal(ids[3], '500000', '');
  own(ids[0], staff[0].id);
  assert.equal((await deal(ids[0], '1', '', staff[1].cookie)).status, 404);
  const money = async (who = admin) => (await api(env, who, 'GET', '/report')).data.money;
  const m = await money();
  assert.deepEqual([m.month.sum, m.late.sum, m.later.sum, m.no_date.sum], [199000, 300000, 400000, 500000]);
  const mine = await money(staff[0].cookie);
  assert.deepEqual([mine.month.sum, mine.late.n, mine.items.length], [199000, 0, 1]);
  await syncSheet(env, rows.map((r) => ({ ...r, hash: `${r.hash}x`, data: { ...r.data, Izoh: 'yangi izoh' } })));
  assert.equal(Number(lead(ids[0]).amount), 199000);
  // Yo'qotilgan mijoz hisobdan chiqadi
  raw.prepare("UPDATE leads SET stage = 'lost', lost_reason = 'x' WHERE id = ?").run(ids[1]);
  assert.equal((await money()).late.n, 0);
  await deal(ids[0], '', '');
  assert.equal(lead(ids[0]).amount, null);
});

test('summa: botda ta’rif ochilsa to‘langan hisoblanadi', async () => {
  const { env, admin, raw } = await setup(1);
  const t = now();
  const biz = await addBotBusiness(env, { registered_at: t - 5 * DAY, access_until: t + 2 * DAY });
  await pullBot(env, t);
  const id = Number(raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(biz).id);
  await api(env, admin, 'POST', `/leads/${id}/deal`, { amount: '199000', pay_date: ymdOf(t) });
  assert.equal((await api(env, admin, 'GET', '/report')).data.money.month.n, 1);
  env.BOT_DB.raw.prepare("UPDATE users SET access_plan = 'paid', access_from = ?, access_until = ? WHERE tg_id = ?").run(t, t + 30 * DAY, biz);
  const d = (await api(env, admin, 'GET', '/report')).data;
  assert.equal(d.money.month.n, 0);
  assert.equal((await api(env, admin, 'GET', `/leads/${id}`)).data.lead.amount_settled, true);
  // Shu kunning o'zida keyingi to'lov yozildi: to'langan emas. Ta'rif faqat uzaytirilsa: to'langan
  await api(env, admin, 'POST', `/leads/${id}/deal`, { amount: '250000', pay_date: ymdOf(t) });
  assert.equal((await api(env, admin, 'GET', '/report')).data.money.month.sum, 250000);
  env.BOT_DB.raw.prepare('UPDATE users SET access_until = ? WHERE tg_id = ?').run(t + 60 * DAY, biz);
  assert.equal((await api(env, admin, 'GET', '/report')).data.money.month.n, 0);
});

test('kunlik reja: faqat admin belgilaydi, hisobotda faqat bir kunlik davrda', async () => {
  const { env, admin, staff } = await setup();
  const [a] = staff;
  const plan = (who, calls) => api(env, who, 'POST', '/settings', { plan: { tg_id: a.id, calls } });
  assert.equal((await plan(a.cookie, 1)).status, 403);
  for (const bad of [-1, 1.5, 501, 'x']) assert.equal((await plan(admin, bad)).status, 400);
  assert.equal((await plan(admin, 40)).status, 200);
  const user = { role: 'manager', tg_id: a.id };
  const mon = Date.UTC(2027, 0, 4, 6) / 1000;
  const planOf = async (period, ts) => (await report(env, user, at(period), ts)).rows[0].plan;
  assert.equal(await planOf('today', mon), 40);
  assert.equal(await planOf('week', mon), null);
  assert.equal(await planOf('yesterday', mon), null); // yakshanba
  assert.equal(await planOf('yesterday', mon + DAY), 40);
  await plan(admin, 0);
  assert.equal(await planOf('today', mon), null);
});

test('konversiya: foiz hech qachon 100 dan oshmaydi, xodim faqat o‘zinikini ko‘radi', async () => {
  const { env, raw, staff, ids } = await setup(4);
  const t = now();
  const act = (id, outcome, u, ts = t - 100) => raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (?, ?, 'call', '', ?, ?)").run(id, u, outcome, ts);
  act(ids[0], 'no_answer', staff[0].id);
  act(ids[1], 'interested', staff[0].id);
  act(ids[2], 'refused', staff[1].id);
  act(ids[3], 'interested', staff[1].id, t - 60 * DAY); // davrdan oldin boshlangan, bugungi qo'ng'iroq uni yangi qilmaydi
  act(ids[3], 'interested', staff[1].id);
  const b1 = await addBotBusiness(env, { registered_at: t - 50, access_plan: 'paid', access_until: t + 30 * DAY }); // vazifasiz to'lagan
  const b2 = await addBotBusiness(env, { registered_at: t - 60, access_until: t + DAY });
  addBotCampaign(env, b2);
  await addBotBusiness(env, { registered_at: t - 70, moderation: 'pending', access_plan: null, access_until: null });
  await pullBot(env, t);
  // Qo'ng'iroqda "ko'tarmadi", keyin o'zi ro'yxatdan o'tib to'lagan
  raw.prepare('DELETE FROM activities WHERE lead_id = (SELECT id FROM leads WHERE bot_tg_id = ?)').run(b1);
  act(Number(raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(b1).id), 'no_answer', staff[0].id);
  const f = (await salesReport(env, { role: 'admin', tg_id: OWNER }, at('month'), t)).funnels;
  assert.deepEqual(f.sales.map((s) => s.n), [4, 3, 2, 1, 1]);
  assert.deepEqual(f.bot.map((s) => s.n), [3, 2, 2, 1]);
  for (const s of [...f.sales, ...f.bot]) assert.ok(s.pct == null || s.pct <= 100);
  const mine = (await salesReport(env, { role: 'manager', tg_id: staff[1].id }, at('month'), t)).funnels;
  assert.deepEqual([mine.sales[0].n, mine.bot[0].n], [1, 0]);
});

test('birlashtirish: hamma bog‘langan jadval ko‘chadi, sinxron nusxani qaytarmaydi', async () => {
  const { env, raw, admin, staff, rows, ids, own, dup, lead, count } = await setup();
  const [keep, gone, third] = ids;
  // Yangi jadval qo'shilsa-yu, CHILD_TABLES ga yozilmasa, shu yerda bilinadi
  const linked = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name)
    .filter((t) => raw.prepare(`PRAGMA foreign_key_list(${t})`).all().some((f) => f.table === 'leads' && f.from === 'lead_id'));
  assert.deepEqual([...linked].sort(), [...CHILD_TABLES].sort());

  own(keep, staff[0].id);
  own(gone, staff[1].id);
  dup(gone, keep);
  dup(third, gone);
  await api(env, admin, 'POST', `/leads/${gone}/people`, { name: 'Aziz', phone: '+998975556677' });
  await api(env, admin, 'POST', `/leads/${gone}/notes`, { text: 'Muhim izoh', kind: 'note' });
  await api(env, admin, 'POST', `/leads/${gone}/deal`, { amount: '199000', pay_date: '2026-12-30' });
  raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_at) VALUES (?, 'Qo‘ng‘iroq', ?, ?, ?)").run(gone, now() + DAY, staff[1].id, now());
  for (const id of [keep, gone]) raw.prepare("INSERT INTO robot_runs (rule, lead_id, event_key, created_at) VALUES ('silent', ?, 'bir', 1)").run(id);
  raw.prepare("INSERT INTO robot_runs (rule, lead_id, event_key, created_at) VALUES ('silent', ?, 'ikki', 1)").run(gone);
  const before = Object.fromEntries(CHILD_TABLES.map((t) => [t, count(`SELECT COUNT(*) AS n FROM ${t} WHERE lead_id IN (?, ?)`, keep, gone)]));

  const merge = (who, body) => api(env, who, 'POST', `/leads/${gone}/merge`, body);
  assert.equal((await merge(staff[1].cookie, { other: keep, confirm: true })).status, 403);
  const pre = (await merge(admin, { other: keep })).data;
  assert.deepEqual([pre.keep.id, pre.drop.id, pre.owner_id, pre.blocked], [keep, gone, staff[0].id, false]);
  assert.ok(lead(gone)); // ko'rib chiqish hech narsani o'zgartirmaydi
  const r = await merge(admin, { other: keep, confirm: true });
  assert.deepEqual([r.status, r.data.id], [200, keep]);

  assert.equal(lead(gone), undefined);
  for (const t of CHILD_TABLES) {
    assert.equal(count(`SELECT COUNT(*) AS n FROM ${t} WHERE lead_id = ?`, gone), 0, t);
    const extra = t === 'activities' ? 1 : t === 'robot_runs' ? -1 : 0; // birlashtirish yozuvi; bir xil robot yozuvi
    assert.equal(count(`SELECT COUNT(*) AS n FROM ${t} WHERE lead_id = ?`, keep), before[t] + extra, t);
  }
  const k = lead(keep);
  assert.match(k.phones, /111 30 00/);
  assert.match(k.phones, /111 30 01/);
  assert.equal(Number(k.amount), 199000);
  assert.equal(k.dup_of, null);
  assert.equal(Number(lead(third).dup_of), keep);
  assert.equal(Number(raw.prepare("SELECT assignee_id FROM tasks WHERE title = 'Qo‘ng‘iroq'").get().assignee_id), staff[0].id);
  assert.equal(JSON.parse(raw.prepare('SELECT snapshot FROM lead_merges').get().snapshot).dropped.name, 'Biznes 1');

  const n = count('SELECT COUNT(*) AS n FROM leads');
  await syncSheet(env, rows);
  await syncSheet(env, rows.map((x) => ({ ...x, hash: `${x.hash}x`, data: { ...x.data, Izoh: 'yangi' } })));
  assert.equal(count('SELECT COUNT(*) AS n FROM leads'), n);
  assert.equal(lead(keep).dup_of, null);
});

test('birlashtirish: o‘chgan raqam qayta berilmaydi, belgisiz va ikki botli juftlik rad etiladi', async () => {
  const { env, raw, admin, rows, ids, dup, lead } = await setup();
  const merge = (a, b) => api(env, admin, 'POST', `/leads/${a}/merge`, { other: b, confirm: true });
  assert.equal((await merge(ids[1], ids[0])).status, 400);
  dup(ids[2], ids[1]);
  assert.equal((await merge(ids[2], ids[1])).status, 200);
  await syncSheet(env, [...rows, sheetRow({ Sana: '2026-12-11', Nomi: 'Yangi biznes', Aloqa: '+998935557788', Holat: 'Yangi' })]);
  assert.ok(Number(raw.prepare("SELECT id FROM leads WHERE name = 'Yangi biznes'").get().id) > ids[2]);

  // Eng oxirgi karta birlashtirilib o'chsa, "Yangi mijoz" uning raqamini olmaydi
  const last = Number(raw.prepare('SELECT MAX(id) AS m FROM leads').get().m);
  dup(last, ids[1]);
  assert.equal((await merge(last, ids[1])).status, 200);
  const made = await api(env, admin, 'POST', '/leads', { name: 'Qo‘lda', phone: '+998936667788', source: 'manual' });
  assert.ok(made.data.id > last);

  const t = now();
  const b1 = await addBotBusiness(env, { registered_at: t - DAY, access_until: t + DAY });
  const b2 = await addBotBusiness(env, { registered_at: t - DAY + 5, access_until: t + DAY });
  await pullBot(env, t);
  const [x, y] = [b1, b2].map((b) => Number(raw.prepare('SELECT id FROM leads WHERE bot_tg_id = ?').get(b).id));
  dup(y, x);
  assert.equal((await merge(y, x)).status, 400);
  assert.ok(lead(x) && lead(y));
  // Botdagisi qoladi, eskiroq bo'lmasa ham
  dup(x, ids[0]);
  raw.prepare('UPDATE leads SET dup_of = NULL WHERE id = ?').run(y);
  assert.equal((await merge(ids[0], x)).data.id, x);
  assert.equal(Number(lead(x).bot_tg_id), b1);
  const n = raw.prepare('SELECT COUNT(*) AS n FROM leads').get().n;
  await pullBot(env, t + 60);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM leads').get().n, n);
});

test('birlashtirish: rad etgan mijoz ishlanmagan nusxa tufayli qaytmaydi, jonli ish bo‘lsa qaytadi', async () => {
  const { env, raw, admin, ids, dup, lead } = await setup(4);
  const lose = (id) => raw.prepare("UPDATE leads SET stage = 'lost', lost_reason = 'Qimmat', lost_code = 'price', in_pipeline = 1 WHERE id = ?").run(id);
  lose(ids[1]);
  dup(ids[1], ids[0]);
  await api(env, admin, 'POST', `/leads/${ids[1]}/merge`, { other: ids[0], confirm: true });
  assert.deepEqual([lead(ids[0]).stage, lead(ids[0]).lost_reason], ['lost', 'Qimmat']);
  lose(ids[2]);
  dup(ids[3], ids[2]);
  raw.prepare("UPDATE leads SET stage = 'talks', in_pipeline = 1 WHERE id = ?").run(ids[3]);
  await api(env, admin, 'POST', `/leads/${ids[3]}/merge`, { other: ids[2], confirm: true });
  assert.deepEqual([lead(ids[2]).stage, lead(ids[2]).lost_reason], ['talks', null]);
});
