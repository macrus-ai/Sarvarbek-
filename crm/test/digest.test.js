// Monitoring guruhiga kunlik hisobot (soxta ma'lumot)

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { api, createEnv, fakeTelegram, login, ORIGIN, OWNER, syncSheet } from './helpers.js';
import { sendDigest } from '../src/digest.js';
import { startOfDay } from '../src/util.js';

const tg = fakeTelegram();
after(() => tg.restore());
const now = () => Math.floor(Date.now() / 1000);
const sent = () => tg.calls.filter((c) => String(c.body.chat_id) === '-1001');

test('kunlik hisobot: 19:00 dan keyin, kuniga bir marta, xato bo‘lsa qayta uriniladi', async () => {
  const env = createEnv({ MONITOR_BOT_TOKEN: '999:MONITOR', MONITOR_CHAT_ID: '-1001' });
  const admin = await login(env, tg);
  await api(env, admin, 'POST', '/users', { tg_id: 6001, name: 'Dilnoza', role: 'manager' });
  const manager = await login(env, tg, '6001');
  const evening = startOfDay(now()) + 19 * 3600;
  const { id } = (await api(env, manager, 'POST', '/leads', { name: 'Maxfiy mijoz', phone: '901110004' })).data;
  await api(env, manager, 'POST', `/leads/${id}/outcome`, { outcome: 'interested', next: { title: 'Qayta', due_at: now() + 86400 } });
  env.DB.raw.prepare('UPDATE activities SET created_at = ?').run(evening - 60);

  assert.equal(await sendDigest(env, ORIGIN, evening - 1), false);
  const ok = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  assert.equal(await sendDigest(env, ORIGIN, evening), false);
  globalThis.fetch = ok;
  assert.equal(await sendDigest(env, ORIGIN, evening + 600), true);
  assert.equal(await sendDigest(env, ORIGIN, evening + 1200), false);
  assert.equal(sent().length, 1);
  const { text } = sent()[0].body;
  assert.match(text, /Dilnoza\nQo‘ng‘iroq: 1, suhbat: 1, qiziqdi: 1, rad etdi: 0/);
  assert.doesNotMatch(text, /Maxfiy|901|90 111/); // mijoz ma'lumoti guruhga chiqmaydi
  assert.doesNotMatch(text, new RegExp(String(OWNER)));
  assert.equal(await sendDigest(env, ORIGIN, evening + 86400), true);
  assert.match(sent()[1].body.text, /Dilnoza\nBugun CRM’da natija belgilanmagan/);
});

test('kunlik hisobot: bot ulanmagan bo‘lsa o‘chiq, xatosi sinxronni to‘xtatmaydi', async () => {
  const evening = startOfDay(now()) + 20 * 3600;
  assert.equal(await sendDigest(createEnv(), ORIGIN, evening), false);
  const env = createEnv({ MONITOR_BOT_TOKEN: '999:MONITOR', MONITOR_CHAT_ID: '-1001' });
  const real = Date.now;
  Date.now = () => evening * 1000;
  try {
    const before = sent().length;
    assert.equal((await syncSheet(env, [])).done.ok, true);
    assert.equal(sent().length, before + 1);
    env.DB.raw.prepare("DELETE FROM settings WHERE key = 'digest_day'").run();
    const ok = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('network'); };
    assert.equal((await syncSheet(env, [])).done.ok, true);
    globalThis.fetch = ok;
  } finally {
    Date.now = real;
  }
});
