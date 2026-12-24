// Monitoring guruhiga soatbay va kunlik hisobot (soxta ma'lumot)

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { api, createEnv, fakeTelegram, login, OWNER, syncSheet } from './helpers.js';
import { Clock } from '../src/clock.js';
import { sendDigest, slotOf } from '../src/digest.js';

const tg = fakeTelegram();
after(() => tg.restore());
const T = (s) => Date.parse(`${s}+05:00`) / 1000; // Toshkent vaqti
const FRI = '2026-12-25T';
const SUN = '2026-12-27T';
const MON = { MONITOR_BOT_TOKEN: '999:MONITOR', MONITOR_CHAT_ID: '-1001' };
const sent = () => tg.calls.filter((c) => String(c.body.chat_id) === '-1001').map((c) => c.body.text);

async function at(ts, fn) {
  const real = Date.now;
  Date.now = () => ts * 1000;
  try {
    return await fn();
  } finally {
    Date.now = real;
  }
}
async function setup() {
  const env = createEnv(MON);
  const admin = await login(env, tg);
  await api(env, admin, 'POST', '/users', { tg_id: 6001, name: 'Dilnoza', role: 'manager' });
  env.DB.raw.prepare("INSERT INTO leads (id, name, source, search, created_at, updated_at) VALUES (1, 'Maxfiy mijoz', 'manual', '', 1, 1)").run();
  const act = (ts, outcome) => env.DB.raw.prepare("INSERT INTO activities (lead_id, user_id, kind, text, outcome, created_at) VALUES (1, 6001, 'call', 'x', ?, ?)").run(outcome, ts);
  return { env, act };
}

test('hisobot vaqtlari: du–sha 10–16 har soat, har kuni 19:00', () => {
  const h = (s) => slotOf(T(s))?.hour ?? null;
  assert.deepEqual(['09:59', '10:00', '16:59', '17:00', '18:59', '19:00', '23:59'].map((x) => h(`${FRI}${x}:00`)), [null, 10, 16, null, null, 19, 19]);
  assert.deepEqual(['10:00', '19:00'].map((x) => h(`${SUN}${x}:00`)), [null, 19]);
});

test('soatbay hisobot: oxirgi soat va bugun jami, bir marta, xato bo‘lsa qayta uriniladi', async () => {
  const { env, act } = await setup();
  act(T(`${FRI}09:30:00`), 'interested');
  act(T(`${FRI}10:30:00`), 'no_answer');
  act(T(`${FRI}11:02:00`), 'callback'); // soat boshidan keyin: keyingi hisobotga kiradi
  const n = sent().length;
  const ok = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  assert.equal(await sendDigest(env, T(`${FRI}11:00:00`)), false);
  globalThis.fetch = ok;
  assert.equal(await sendDigest(env, T(`${FRI}11:08:00`)), true);
  assert.equal(await sendDigest(env, T(`${FRI}11:18:00`)), false);
  assert.equal(sent().length, n + 1);
  const text = sent().at(-1);
  assert.match(text, /25\.12\.2026, soat 11:00\n\nDilnoza\nOxirgi soat: qo‘ng‘iroq 1, suhbat 0, qiziqdi 0, rad etdi 0\nBugun jami: qo‘ng‘iroq 2, suhbat 1, qiziqdi 1, rad etdi 0$/);
  assert.doesNotMatch(text, new RegExp(`Maxfiy|${OWNER}`)); // mijoz ma'lumoti guruhga chiqmaydi
  assert.equal(await sendDigest(env, T(`${FRI}13:00:00`)), true);
  assert.match(sent().at(-1), /Oxirgi soat: CRM’da natija belgilanmagan\nBugun jami: qo‘ng‘iroq 3/);
});

test('kunlik umumiy hisobot 19:00 da; yakshanba ish bo‘lmasa jim', async () => {
  const { env, act } = await setup();
  act(T(`${FRI}15:30:00`), 'lost:expensive');
  assert.equal(await sendDigest(env, T(`${FRI}16:00:00`)), true);
  assert.equal(await sendDigest(env, T(`${FRI}18:00:00`)), false);
  assert.equal(await sendDigest(env, T(`${FRI}19:00:00`)), true);
  assert.equal(await sendDigest(env, T(`${FRI}20:00:00`)), false);
  assert.match(sent().at(-1), /kunlik umumiy hisobot\n\nDilnoza\nBugun jami: .*rad etdi 1\n\nRad etish sabablari: /);
  assert.equal(await sendDigest(env, T(`${SUN}19:00:00`)), false);
  act(T(`${SUN}12:00:00`), 'interested');
  env.DB.raw.prepare("DELETE FROM settings WHERE key = 'digest_slot'").run();
  assert.equal(await sendDigest(env, T(`${SUN}19:10:00`)), true);
});

test('ulanmagan bo‘lsa yoki xodim yo‘q bo‘lsa jim; budilnik va sinxron bitta xabar yuboradi, xato sinxronni to‘xtatmaydi', async () => {
  assert.equal(await sendDigest(createEnv(), T(`${FRI}11:00:00`)), false);
  const empty = createEnv(MON);
  await login(empty, tg);
  assert.equal(await sendDigest(empty, T(`${FRI}11:00:00`)), false);
  const { env } = await setup();
  const n = sent().length;
  const clock = new Clock({ storage: { setAlarm: async () => {} } }, env);
  const RealDate = globalThis.Date;
  const fixed = T(`${FRI}11:01:00`) * 1000;
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [fixed])); }
    static now() { return fixed; }
  };
  try {
    await clock.alarm();
  } finally {
    globalThis.Date = RealDate;
  }
  assert.equal(sent().length, n + 1);
  assert.equal((await at(T(`${FRI}11:05:00`), () => syncSheet(env, []))).done.ok, true);
  assert.equal(sent().length, n + 1);
  const ok = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network'); };
  assert.equal((await at(T(`${FRI}12:05:00`), () => syncSheet(env, []))).done.ok, true);
  globalThis.fetch = ok;
});
