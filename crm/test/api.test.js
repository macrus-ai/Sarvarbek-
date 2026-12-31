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

/* ---------- Login va parol ---------- */

const passLogin = (env, login, password) => req(env, 'POST', '/auth/password', { body: { login, password } });
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('parol: Telegram orqali kirgan admin login va parol o‘rnatadi, keyin parol bilan kiradi', async () => {
  const env = createEnv();
  const tgCookie = await login(env, tg);
  let me = (await api(env, tgCookie, 'GET', '/me')).data.user;
  assert.equal(me.has_password, false);
  assert.equal((await api(env, tgCookie, 'POST', '/password', { login: 'Sarvar', password: 'qisqa' })).status, 400);
  assert.equal((await api(env, tgCookie, 'POST', '/password', { login: 'a b', password: 'uzun-parol-123' })).status, 400);
  const set = await api(env, tgCookie, 'POST', '/password', { login: 'Sarvar', password: 'uzun-parol-123' });
  assert.equal(set.data.login, 'sarvar');
  // Parol o'rnatgan sessiya ochiq qoladi
  me = (await api(env, tgCookie, 'GET', '/me')).data.user;
  assert.equal(me.has_password, true);
  assert.equal(me.login, 'sarvar');
  // Bazada parolning o'zi yo'q
  const row = env.DB.raw.prepare('SELECT pass_hash FROM crm_users WHERE tg_id = ?').get(OWNER);
  assert.match(row.pass_hash, /^pbkdf2\$100000\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.doesNotMatch(row.pass_hash, /uzun-parol/);

  const ok = await passLogin(env, ' SARVAR ', 'uzun-parol-123');
  assert.equal(ok.status, 200);
  const cookie = cookieOf(ok);
  assert.match(cookie, /^miqyos_crm=[a-f0-9]{48}$/);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await api(env, cookie, 'GET', '/me')).data.user.tg_id, OWNER);
});

test('parol: xato parol va yo‘q login bir xil javob, boshqa sahifadan 403', async () => {
  const env = createEnv();
  const c = await login(env, tg);
  await api(env, c, 'POST', '/password', { login: 'sarvar', password: 'uzun-parol-123' });
  const wrong = await passLogin(env, 'sarvar', 'boshqa-parol');
  const nobody = await passLogin(env, 'begona', 'uzun-parol-123');
  assert.equal(wrong.status, 401);
  assert.equal(nobody.status, 401);
  assert.deepEqual(await wrong.json(), await nobody.json());
  assert.equal(wrong.headers.get('set-cookie'), null);
  const evil = await req(env, 'POST', '/auth/password', { body: { login: 'sarvar', password: 'uzun-parol-123' }, origin: 'https://evil.test' });
  assert.equal(evil.status, 403);
});

test('parol: 5 ta xatodan keyin 15 daqiqa qulf, to‘g‘ri parol ham o‘tmaydi', async () => {
  const env = createEnv();
  const c = await login(env, tg);
  await api(env, c, 'POST', '/password', { login: 'sarvar', password: 'uzun-parol-123' });
  for (let i = 0; i < 5; i += 1) assert.equal((await passLogin(env, 'sarvar', `xato-${i}-parol`)).status, 401);
  const locked = await passLogin(env, 'sarvar', 'uzun-parol-123');
  assert.equal(locked.status, 429);
  assert.match((await locked.json()).error, /daqiqadan keyin/);
  // Qulf muddati o'tgach yana kirsa bo'ladi
  env.DB.raw.prepare('UPDATE login_fails SET locked_until = 1').run();
  assert.equal((await passLogin(env, 'sarvar', 'uzun-parol-123')).status, 200);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM login_fails').get().n, 0);
});

test('parol: o‘zgartirilsa boshqa sessiyalar yopiladi, joriysi qoladi; eski parol ishlamaydi', async () => {
  const env = createEnv();
  const a = await login(env, tg);
  await api(env, a, 'POST', '/password', { login: 'sarvar', password: 'birinchi-parol' });
  const b = cookieOf(await passLogin(env, 'sarvar', 'birinchi-parol'));
  assert.equal((await api(env, b, 'GET', '/me')).status, 200);
  await api(env, a, 'POST', '/password', { login: 'sarvar', password: 'ikkinchi-parol' });
  assert.equal((await api(env, a, 'GET', '/me')).status, 200);
  assert.equal((await api(env, b, 'GET', '/me')).status, 401);
  assert.equal((await passLogin(env, 'sarvar', 'birinchi-parol')).status, 401);
  assert.equal((await passLogin(env, 'sarvar', 'ikkinchi-parol')).status, 200);
});

test('parol: admin menejerga login beradi, band login rad etiladi, menejer boshqaga parol bera olmaydi', async () => {
  const env = createEnv();
  const admin = await login(env, tg);
  await api(env, admin, 'POST', '/password', { login: 'sarvar', password: 'uzun-parol-123' });
  await api(env, admin, 'POST', '/users', { tg_id: 6001, name: 'Malika', role: 'manager' });
  assert.equal((await api(env, admin, 'POST', '/users/6001/password', { login: 'sarvar', password: 'malika-parol-1' })).status, 400);
  assert.equal((await api(env, admin, 'POST', '/users/6001/password', { login: 'malika', password: 'malika-parol-1' })).data.ok, true);
  assert.equal((await api(env, admin, 'POST', '/users/7777/password', { login: 'yoq', password: 'malika-parol-1' })).status, 404);
  const manager = cookieOf(await passLogin(env, 'malika', 'malika-parol-1'));
  const me = (await api(env, manager, 'GET', '/me')).data.user;
  assert.equal(me.role, 'manager');
  assert.equal((await api(env, manager, 'POST', `/users/${OWNER}/password`, { login: 'buzgunchi', password: 'buzgunchi-123' })).status, 403);
  // Ro'yxatda parol xeshi chiqmaydi
  const users = (await api(env, admin, 'GET', '/settings')).data.users;
  assert.ok(users.every((u) => !('pass_hash' in u)));
  assert.equal(users.find((u) => u.tg_id === 6001).login, 'malika');
  // CRM'dan chiqarilgan menejer parol bilan ham kira olmaydi
  await api(env, admin, 'DELETE', '/users/6001');
  assert.equal((await passLogin(env, 'malika', 'malika-parol-1')).status, 401);
  // Qayta qo'shilsa eski parol ishlamaydi, login esa bo'sh
  await api(env, admin, 'POST', '/users', { tg_id: 6001, name: 'Malika', role: 'manager' });
  assert.equal((await passLogin(env, 'malika', 'malika-parol-1')).status, 401);
  assert.equal((await api(env, admin, 'POST', '/users/6002/password', { login: 'malika', password: 'boshqa-parol-1' })).status, 404);
  assert.equal((await api(env, admin, 'POST', '/users/6001/password', { login: 'malika', password: 'yangi-parol-12' })).data.ok, true);
});

test('parol: iteratsiya xeshdan olinadi (kamroq iteratsiyali eski xesh ham ishlaydi)', async () => {
  const { hashPassword, verifyPassword } = await import('../src/util.js');
  const old = await hashPassword('eski-parol-1', 1000);
  assert.equal(await verifyPassword('eski-parol-1', old), true);
  assert.equal(await verifyPassword('boshqa', old), false);
  assert.equal(await verifyPassword('x', null), false);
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
  await api(env, cookie, 'POST', `/leads/${data.id}/tasks`, { title: 'Qo‘ng‘iroq qilish', due_at: at - 86400 });
  await api(env, cookie, 'POST', `/leads/${data.id}/tasks`, { title: 'Taklif yuborish', due_at: at + 3 * 86400 });
  let t = await api(env, cookie, 'GET', '/today');
  assert.equal(t.data.overdue.total, 1);
  assert.equal(t.data.upcoming.items[0].title, 'Taklif yuborish');
  assert.equal(t.data.sync.sheet_stale, true);
  await api(env, cookie, 'POST', `/tasks/${t.data.overdue.items[0].id}/done`, { result: 'Ertaga uchrashuv' });
  t = await api(env, cookie, 'GET', '/today');
  assert.equal(t.data.overdue.total, 0);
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
  assert.deepEqual(t.data.ending.items.map((l) => l.name), ['C']);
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
  const id = env.DB.raw.prepare('SELECT id FROM leads').get().id;
  await api(env, cookie, 'POST', `/leads/${id}/notes`, { text: '=1+1 dedi' });
  await api(env, cookie, 'POST', `/leads/${id}/tasks`, { title: 'Taklif, narx', due_at: 1798700400 });
  const get = async (tur) => (await req(env, 'GET', `/api/export.csv?tur=${tur}`, { cookie })).text();
  const tarix = await get('tarix');
  assert.match(tarix, /"Izoh","[^"]+","'=1\+1 dedi"/);
  assert.match(tarix, /'=HYPERLINK/);
  assert.match(await get('vazifalar'), /"2026-12-31 12:00",.*"Taklif, narx".*"Ochiq"/);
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
