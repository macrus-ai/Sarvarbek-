import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { derivedStage } from '../src/botdb.js';
import { addBotBusiness, addBotCampaign, api, createEnv, fakeTelegram, login, OWNER, req, sheetRow, syncSheet } from './helpers.js';

let tg;
before(() => (tg = fakeTelegram()));
after(() => tg.restore());

/* ---------- Kirish ---------- */

test('kirish: ADMIN_IDS dagi egasi havolani Telegram\'da oladi va sessiya bilan kiradi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  assert.match(cookie, /^miqyos_crm=[a-f0-9]{48}$/);
  const msg = tg.calls.at(-1);
  assert.equal(msg.method, 'sendMessage');
  assert.equal(msg.body.chat_id, OWNER);
  // Havola faqat tugmada, matnda emas
  assert.doesNotMatch(msg.body.text, /https?:/);
  const me = await api(env, cookie, 'GET', '/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, 'admin');
});

test('kirish: begona odamga xabar ketmaydi, javob bir xil', async () => {
  const env = createEnv();
  const before = tg.calls.length;
  const res = await req(env, 'POST', '/auth/request', { body: { who: '123456789' } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(tg.calls.length, before);
});

test('kirish: havola bir marta ishlaydi, GET uni sarflamaydi, bir daqiqada bitta xabar', async () => {
  const env = createEnv();
  const before = tg.calls.length;
  await req(env, 'POST', '/auth/request', { body: { who: String(OWNER) } });
  await req(env, 'POST', '/auth/request', { body: { who: String(OWNER) } });
  assert.equal(tg.calls.length, before + 1);
  const t = new URL(tg.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url).searchParams.get('t');
  const page = await req(env, 'GET', `/auth?t=${t}`);
  assert.match(await page.text(), /<form method="post" action="\/auth">/);
  const ok = await req(env, 'POST', '/auth', { form: { t } });
  assert.equal(ok.status, 303);
  const again = await req(env, 'POST', '/auth', { form: { t } });
  assert.equal(again.status, 200);
  assert.match(await again.text(), /eskirgan/);
});

test('API: sessiyasiz 401, boshqa sahifadan o‘zgartirish 403', async () => {
  const env = createEnv();
  assert.equal((await api(env, null, 'GET', '/today')).status, 401);
  const cookie = await login(env, tg);
  const res = await req(env, 'POST', '/api/leads', { cookie, body: { name: 'X' }, origin: 'https://evil.test' });
  assert.equal(res.status, 403);
});

test('foydalanuvchilar: admin menejer qo‘shadi (5 tagacha), menejer admin ishini qila olmaydi, o‘chirilgan chiqib ketadi', async () => {
  const env = createEnv();
  const admin = await login(env, tg);
  assert.equal((await api(env, admin, 'POST', '/users', { tg_id: 6001, name: 'Malika', role: 'manager' })).data.ok, true);
  const manager = await login(env, tg, '6001');
  assert.ok(manager);
  assert.equal((await api(env, manager, 'POST', '/users', { tg_id: 6002, name: 'X' })).status, 403);
  for (const id of [6002, 6003, 6004]) await api(env, admin, 'POST', '/users', { tg_id: id, name: `U${id}` });
  const sixth = await api(env, admin, 'POST', '/users', { tg_id: 6005, name: 'Oltinchi' });
  assert.equal(sixth.status, 400);
  await api(env, admin, 'DELETE', '/users/6001');
  assert.equal((await api(env, manager, 'GET', '/me')).status, 401);
});

/* ---------- Lidlar ---------- */

test('qo‘lda lid: dublikat haqida ogohlantiradi, force bilan baribir qo‘shadi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  await syncSheet(env, [sheetRow({ Sana: '2026-12-01', Nomi: 'Kafe Bahor', Aloqa: '+998901112233', Holat: 'Yozildi' })]);
  const check = await api(env, cookie, 'GET', '/check?phone=90%20111%2022%2033');
  assert.equal(check.data.duplicates[0].name, 'Kafe Bahor');
  const first = await api(env, cookie, 'POST', '/leads', { name: 'Bahor kafe', phone: '90 111 22 33', source: 'instagram' });
  assert.equal(first.data.ok, false);
  assert.equal(first.data.duplicates.length, 1);
  const forced = await api(env, cookie, 'POST', '/leads', { name: 'Bahor kafe', phone: '90 111 22 33', source: 'instagram', force: true, note: 'Direct orqali yozdi' });
  assert.equal(forced.data.ok, true);
  const c = await api(env, cookie, 'GET', `/leads/${forced.data.id}`);
  assert.equal(c.data.lead.source, 'instagram');
  assert.equal(c.data.lead.in_pipeline, true);
  assert.equal(c.data.lead.owner_id, OWNER);
  assert.ok(c.data.lead.dup);
  assert.ok(c.data.activities.some((a) => a.text === 'Direct orqali yozdi'));
});

test('bosqich: qo‘lda faqat qo‘lda suriladiganlar, "Yo‘qotildi" sababsiz bo‘lmaydi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const { data } = await api(env, cookie, 'POST', '/leads', { name: 'Gul do‘koni', phone: '901234567' });
  const id = data.id;
  assert.equal((await api(env, cookie, 'POST', `/leads/${id}/stage`, { stage: 'paid' })).status, 400);
  assert.equal((await api(env, cookie, 'POST', `/leads/${id}/stage`, { stage: 'lost' })).status, 400);
  assert.equal((await api(env, cookie, 'POST', `/leads/${id}/stage`, { stage: 'talks' })).data.ok, true);
  assert.equal((await api(env, cookie, 'POST', `/leads/${id}/stage`, { stage: 'lost', reason: 'Qimmat' })).data.ok, true);
  const c = await api(env, cookie, 'GET', `/leads/${id}`);
  assert.equal(c.data.lead.effective_stage, 'lost');
  assert.ok(c.data.activities.some((a) => a.text === 'Bosqich: Muzokara → Yo‘qotildi. Sabab: Qimmat'));
});

test('vazifalar va "Bugun" sahifasi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const { data } = await api(env, cookie, 'POST', '/leads', { name: 'Avtosalon', phone: '901234500' });
  const at = Math.floor(Date.now() / 1000);
  await api(env, cookie, 'POST', `/leads/${data.id}/tasks`, { title: 'Qo‘ng‘iroq qilish', due_at: at - 3600 });
  await api(env, cookie, 'POST', `/leads/${data.id}/tasks`, { title: 'Taklif yuborish', due_at: at + 3 * 86400 });
  let t = await api(env, cookie, 'GET', '/today');
  assert.equal(t.data.overdue.length, 1);
  assert.equal(t.data.upcoming[0].title, 'Taklif yuborish');
  assert.equal(t.data.sync.sheet_stale, true);
  await api(env, cookie, 'POST', `/tasks/${t.data.overdue[0].id}/done`, { result: 'Ertaga uchrashuv' });
  t = await api(env, cookie, 'GET', '/today');
  assert.equal(t.data.overdue.length, 0);
  const c = await api(env, cookie, 'GET', `/leads/${data.id}`);
  assert.ok(c.data.activities.some((a) => a.text === 'Vazifa bajarildi: Qo‘ng‘iroq qilish. Natija: Ertaga uchrashuv'));
});

test('bot holatidan bosqich: ro‘yxatdan o‘tdi -> vazifa joyladi -> sinov tugayapti -> to‘ladi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const at = Math.floor(Date.now() / 1000);
  const a = await addBotBusiness(env, { company: 'A', access_until: at + 6 * 86400 });
  const b = await addBotBusiness(env, { company: 'B', access_until: at + 6 * 86400 });
  addBotCampaign(env, b);
  const c = await addBotBusiness(env, { company: 'C', access_until: at + 2 * 86400 });
  const d = await addBotBusiness(env, { company: 'D', access_plan: 'paid', access_until: at + 30 * 86400 });
  await syncSheet(env, []);
  const p = await api(env, cookie, 'GET', '/pipeline');
  const byName = Object.fromEntries(p.data.leads.map((l) => [l.name, l]));
  assert.equal(byName.A.stage, 'registered');
  assert.equal(byName.B.stage, 'active');
  assert.equal(byName.C.stage, 'ending');
  assert.equal(byName.D.stage, 'paid');
  assert.equal(byName.C.bot.days_left, 2);
  const t = await api(env, cookie, 'GET', '/today');
  assert.deepEqual(t.data.ending.map((l) => l.name), ['C']);
  assert.ok([a, b, c, d].every(Boolean));
});

test('derivedStage: muddati o‘tgan pullik ta’rif "tugayapti" ga tushadi', () => {
  const at = 1_000_000;
  assert.equal(derivedStage({ access_plan: 'paid', access_until: at - 1 }, at), 'ending');
  assert.equal(derivedStage({ access_plan: null }, at), 'registered');
});

test('baza: qidiruv (nom, telefon), filtrlar va sahifalash', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const rows = [];
  for (let i = 0; i < 60; i += 1) rows.push(sheetRow({ Sana: '2026-12-01', Nomi: `Do‘kon ${i}`, Aloqa: `+9989011100${String(i).padStart(2, '0')}`, Holat: i % 2 ? 'Yozildi' : 'Yangi', Viloyat: 'Samarqand' }));
  rows.push(sheetRow({ Sana: '2026-12-02', Nomi: 'Gulnoza Beauty', Aloqa: '+998935550000', Holat: 'Yangi', Viloyat: 'Toshkent' }));
  await syncSheet(env, rows);
  let r = await api(env, cookie, 'GET', '/leads');
  assert.equal(r.data.total, 61);
  assert.equal(r.data.leads.length, 50);
  r = await api(env, cookie, 'GET', '/leads?page=1');
  assert.equal(r.data.leads.length, 11);
  r = await api(env, cookie, 'GET', `/leads?q=${encodeURIComponent('gulnoza')}`);
  assert.deepEqual(r.data.leads.map((l) => l.name), ['Gulnoza Beauty']);
  r = await api(env, cookie, 'GET', '/leads?q=93%20555%2000%2000');
  assert.deepEqual(r.data.leads.map((l) => l.name), ['Gulnoza Beauty']);
  r = await api(env, cookie, 'GET', '/leads?status=Yozildi&region=Samarqand');
  assert.equal(r.data.total, 30);
  const f = await api(env, cookie, 'GET', '/facets');
  assert.equal(f.data.regions[0].v, 'Samarqand');
});

test('eksport: faqat admin, formula himoyasi bilan', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  await syncSheet(env, [sheetRow({ Sana: '2026-12-01', Nomi: '=HYPERLINK("x")', Aloqa: '+998901112233' })]);
  const res = await req(env, 'GET', '/api/export.csv', { cookie });
  const text = await res.text();
  assert.match(text, /"'=HYPERLINK\(""x""\)"/);
});

test('bot bazasiga faqat SELECT so‘rovlar boradi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg, String(OWNER));
  await addBotBusiness(env, { company: 'Z', username: 'z_shop' });
  await syncSheet(env, []);
  await api(env, cookie, 'GET', '/pipeline');
  await api(env, cookie, 'GET', '/today');
  const { data } = await api(env, cookie, 'GET', '/leads');
  await api(env, cookie, 'GET', `/leads/${data.leads[0].id}`);
  await login(env, tg, '@z_shop');
  assert.ok(env.botLog.length > 0);
  for (const sql of env.botLog) assert.match(sql.trim(), /^SELECT\b/i, sql);
});
