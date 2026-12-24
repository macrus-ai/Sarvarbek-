// Push-bildirishnoma: CRM yopiq bo'lganda ham eslatma (soxta push server)

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { armClock, Clock } from '../src/clock.js';
import { deviceName, sendDue } from '../src/push.js';
import { api, createEnv, fakeTelegram, login, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
const tgFetch = globalThis.fetch;
const pushes = [];
let answer = () => 201;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (!init.headers?.authorization?.startsWith('vapid ')) return tgFetch(input, init);
  pushes.push({ url, ...init });
  const s = answer(url);
  if (s === 0) throw new TypeError('network');
  return new Response(null, { status: s });
};
after(() => tg.restore());
beforeEach(() => { pushes.length = 0; answer = () => 201; });

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const VAPID_JWK = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));
const now = () => Math.floor(Date.now() / 1000);
const ep = (n) => `https://fcm.googleapis.com/fcm/send/${n}`;
const from64 = (s) => Buffer.from(s, 'base64url');

async function setup(extra = { VAPID_JWK }) {
  const env = createEnv(extra);
  const admin = await login(env, tg);
  await syncSheet(env, [0, 1].map((i) => sheetRow({ Sana: '2026-12-10', Nomi: `Biznes ${i}`, Aloqa: `+99890111300${i}`, Holat: 'Yangi' })));
  const enter = async (l) => ((await req(env, 'POST', '/auth/password', { body: { login: l, password: `${l}-parol-1` } })).headers.get('set-cookie') || '').split(';')[0];
  const make = async (l) => {
    const r = await api(env, admin, 'POST', '/users', { name: l, login: l, password: `${l}-parol-1` });
    return { id: r.data.tg_id, cookie: await enter(l) };
  };
  const a = await make('dilnoza');
  const b = await make('malika');
  const ids = env.DB.raw.prepare('SELECT id FROM leads ORDER BY id').all().map((l) => Number(l.id));
  await api(env, admin, 'POST', '/assign', { ids, owner_id: a.id });
  const sub = (cookie, n) => api(env, cookie, 'POST', '/push', { endpoint: ep(n) });
  const task = async (due, lead = ids[0]) => {
    assert.equal((await api(env, a.cookie, 'POST', `/leads/${lead}/tasks`, { title: 'Qayta qo‘ng‘iroq', due_at: due })).status, 200);
    return Number(env.DB.raw.prepare('SELECT MAX(id) AS id FROM tasks').get().id);
  };
  const subs = () => env.DB.raw.prepare('SELECT endpoint FROM push_subs ORDER BY endpoint').all().map((x) => x.endpoint);
  return { env, admin, a, b, ids, sub, task, subs, enter };
}

test('20 daqiqa oldin faqat vazifa egasining qurilmalariga, bir marta va bo‘sh xabar ketadi; imzo to‘g‘ri', async () => {
  const { env, a, b, sub, task } = await setup();
  await sub(a.cookie, 'a1');
  await sub(a.cookie, 'a2');
  await sub(b.cookie, 'b1');
  const due = now() + 3600;
  await task(due);
  assert.equal(await sendDue(env, due - 1201), 0);
  assert.equal(await sendDue(env, due - 1200), 1);
  assert.deepEqual(pushes.map((p) => p.url).sort(), [ep('a1'), ep('a2')]);
  assert.equal(await sendDue(env, due - 1140), 0);
  assert.equal(pushes.length, 2);
  const p = pushes[0];
  assert.deepEqual([p.method, p.body, p.headers.urgency], ['POST', undefined, 'high']);
  const [, jwt, k] = p.headers.authorization.match(/^vapid t=(\S+), k=(\S+)$/);
  const [h, c, s] = jwt.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, from64(s), Buffer.from(`${h}.${c}`)));
  const claims = JSON.parse(from64(c));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.ok(claims.exp > due - 1200 && claims.exp <= due - 1200 + 86400);
  assert.deepEqual(from64(k), Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)));
  assert.equal((await api(env, a.cookie, 'GET', '/me')).data.push_key, k);
});

test('vaqt yoki mas’ul o‘zgarsa qayta ketadi; ko‘rilgan, bajarilgan va eski vazifaga ketmaydi', async () => {
  const { env, admin, a, b, ids, sub, task } = await setup();
  await sub(a.cookie, 'a1');
  await sub(b.cookie, 'b1');
  const t = now();
  const id = await task(t + 600);
  assert.equal(await sendDue(env, t), 1);
  const due = (await api(env, a.cookie, 'GET', '/due')).data;
  assert.equal(due.reminders[0].pushed_at, t);
  assert.equal((await api(env, a.cookie, 'PATCH', `/tasks/${id}`, { due_at: t + 900 })).status, 200);
  assert.equal(await sendDue(env, t), 1);
  pushes.length = 0;
  await api(env, admin, 'POST', '/assign', { ids: [ids[0]], owner_id: b.id, force: true });
  assert.deepEqual(pushes.map((p) => p.url), [ep('b1')]); // "sizga mijoz yuborildi"
  assert.equal(await sendDue(env, t), 1);
  assert.deepEqual(pushes.map((p) => p.url), [ep('b1'), ep('b1')]);
  // Ko'rildi
  const seen = await task(t + 600, ids[1]);
  await api(env, a.cookie, 'POST', '/due/ack', { ids: [seen] });
  assert.equal(await sendDue(env, t), 0);
  // Bajarildi
  const done = await task(t + 700, ids[1]);
  await api(env, a.cookie, 'POST', `/tasks/${done}/done`, {});
  assert.equal(await sendDue(env, t), 0);
  // Bir soatdan ko'p kechikkan
  const old = await task(t + 800, ids[1]);
  env.DB.raw.prepare('UPDATE tasks SET due_at = ? WHERE id = ?').run(t - 3700, old);
  assert.equal(await sendDue(env, t), 0);
});

test('20 tadan ko‘p kechikkan vazifa bo‘lsa ham yangi eslatma ro‘yxatda chiqadi', async () => {
  const { env, a, ids, task } = await setup();
  const t = now();
  const id = await task(t + 600);
  const ins = env.DB.raw.prepare("INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_at) VALUES (?, 'eski', ?, ?, ?)");
  for (let i = 1; i <= 21; i += 1) ins.run(ids[1], t - i * 86400, a.id, t);
  const { reminders } = (await api(env, a.cookie, 'GET', '/due')).data;
  assert.equal(reminders.length, 20);
  assert.equal(reminders.at(-1).id, id);
  assert.ok(reminders[0].due_at < reminders[1].due_at);
});

test('xato: 410 obunani o‘chiradi, vaqtinchalik xatoda keyingi daqiqada qayta uriniladi', async () => {
  const { env, a, sub, task, subs } = await setup();
  await sub(a.cookie, 'a1');
  await sub(a.cookie, 'a2');
  const t = now();
  await task(t + 600);
  answer = () => 503;
  assert.equal(await sendDue(env, t), 0);
  answer = () => 0;
  assert.equal(await sendDue(env, t + 60), 0);
  answer = (u) => (u === ep('a1') ? 410 : 201);
  env.DB.raw.prepare('UPDATE push_subs SET created_at = created_at - 7200 WHERE endpoint = ?').run(ep('a1'));
  assert.equal(await sendDue(env, t + 120), 1);
  assert.deepEqual(subs(), [ep('a2')]);
  assert.equal(await sendDue(env, t + 180), 0);
});

test('endi yoqilgan obunaga adashib kelgan 410 uni o‘chirmaydi: keyingi urinishda ketadi', async () => {
  const { env, a, sub, task, subs } = await setup();
  await sub(a.cookie, 'a1');
  const t = now();
  await task(t + 600);
  answer = () => 410;
  assert.equal(await sendDue(env, t), 0);
  assert.deepEqual(subs(), [ep('a1')]);
  answer = () => 201;
  assert.equal(await sendDue(env, t + 60), 1);
  let n = 0;
  answer = () => ((n += 1) === 1 ? 410 : 201);
  assert.equal((await api(env, a.cookie, 'POST', '/push/test', { endpoint: ep('a1') })).status, 200);
});

test('chiqqan, paroli almashgan va chiqarilgan xodimga ketmaydi; umumiy qurilma oxirgi kirganniki', async () => {
  const { env, admin, a, b, sub, task, enter } = await setup();
  await sub(a.cookie, 'umumiy');
  const t = now();
  const id = await task(t + 600);
  const again = () => env.DB.raw.prepare('UPDATE tasks SET pushed_for = NULL WHERE id = ?').run(id);
  await sub(b.cookie, 'umumiy');
  assert.equal(await sendDue(env, t), 0);
  await sub(a.cookie, 'umumiy');
  assert.equal(await sendDue(env, t), 1);
  again();
  await api(env, a.cookie, 'POST', '/logout');
  assert.equal(await sendDue(env, t), 0);
  a.cookie = await enter('dilnoza');
  await sub(a.cookie, 'umumiy');
  assert.equal(await sendDue(env, t), 1);
  again();
  await api(env, admin, 'POST', `/users/${a.id}/password`, { login: 'dilnoza', password: 'yangi-parol-2' });
  assert.equal(await sendDue(env, t), 0);
});

test('obuna: begona manzil rad etiladi, 5 tagacha qurilma, o‘chirish va sinov xabari faqat o‘ziniki', async () => {
  const { env, a, b, sub, subs } = await setup();
  for (const endpoint of ['', 'http://fcm.googleapis.com/x', 'https://evil.test/x', 'https://fcm.googleapis.com.evil.test/x', 'https://127.0.0.1/x']) {
    assert.equal((await api(env, a.cookie, 'POST', '/push', { endpoint })).status, 400, endpoint);
  }
  for (const endpoint of ['https://web.push.apple.com/Q1', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
    assert.equal((await api(env, a.cookie, 'POST', '/push', { endpoint })).status, 200, endpoint);
  }
  for (let i = 0; i < 6; i += 1) await sub(a.cookie, `q${i}`);
  assert.equal(subs().length, 5);
  assert.equal((await api(env, b.cookie, 'POST', '/push/test', { endpoint: ep('q5') })).status, 400);
  assert.equal((await api(env, a.cookie, 'POST', '/push/test', { endpoint: ep('q5') })).status, 200);
  assert.deepEqual(pushes.map((p) => p.url), [ep('q5')]);
  assert.equal((await api(env, a.cookie, 'GET', '/due')).data.test_at > 0, true);
  assert.equal((await api(env, b.cookie, 'GET', '/due')).data.test_at, null);
  await api(env, b.cookie, 'POST', '/push/off', { endpoint: ep('q5') });
  assert.ok(subs().includes(ep('q5')));
  await api(env, a.cookie, 'POST', '/push/off', { endpoint: ep('q5') });
  assert.ok(!subs().includes(ep('q5')));
});

test('budilnik: bir marta yoqiladi, xatodan keyin ham davom etadi; kalit bo‘lmasa hammasi o‘chiq', async () => {
  let alarm = null;
  const ctx = { storage: { getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; } } };
  const clock = new Clock(ctx, { VAPID_JWK, DB: { prepare() { throw new Error('baza yiqildi'); } } });
  const CLOCK = { idFromName: (n) => n, get: () => ({ fetch: () => clock.fetch() }) };
  await armClock({ CLOCK });
  assert.equal(alarm, null);
  await armClock({ CLOCK, VAPID_JWK });
  const first = alarm;
  assert.ok(first);
  await armClock({ CLOCK, VAPID_JWK });
  assert.equal(alarm, first);
  alarm = null;
  await clock.alarm();
  assert.ok(alarm > Date.now() + 50000);
  const { env, a, sub } = await setup({});
  assert.equal((await sub(a.cookie, 'a1')).status, 400);
  assert.equal((await api(env, a.cookie, 'GET', '/me')).data.push_key, null);
  assert.equal(await sendDue(env), 0);
});

test('ulangan qurilmalar: nomi saqlanadi, xodim faqat o‘zinikini, admin hammanikini ko‘radi', async () => {
  const { env, admin, a, b, sub } = await setup();
  const UA = {
    'Android telefon, Chrome': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    'Android telefon, Samsung Internet': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
    'iPhone, Safari': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    'Windows kompyuter, Edge': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0'
  };
  for (const [name, ua] of Object.entries(UA)) assert.equal(deviceName(ua), name);
  assert.equal(deviceName(null), null);

  await sub(a.cookie, 'a1');
  await sub(b.cookie, 'b1');
  env.DB.raw.prepare('UPDATE push_subs SET device = ? WHERE endpoint = ?').run('Android telefon, Chrome', ep('a1'));
  const list = async (cookie) => (await api(env, cookie, 'GET', '/push/devices')).data.devices;
  const mine = await list(a.cookie);
  assert.deepEqual(mine.map((d) => [d.tg_id, d.name, d.here]), [[a.id, 'Android telefon, Chrome', true]]);
  assert.ok(!JSON.stringify(mine).includes('fcm.googleapis'));
  assert.deepEqual((await list(admin)).map((d) => [d.tg_id, d.here]).sort(), [[a.id, false], [b.id, false]].sort());

  // Hisobdan chiqqan qurilma ro'yxatda qolmaydi
  await api(env, a.cookie, 'POST', '/logout');
  assert.deepEqual((await list(admin)).map((d) => d.tg_id), [b.id]);
});
