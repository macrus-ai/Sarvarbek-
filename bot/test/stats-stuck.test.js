// Statistika rasmida to'xtagan blogerga bir martalik xabar va "Rasmsiz davom etish" tugmasi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createEnv, fakeTelegram, press, registerBlogger, runCron, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const row = (id) => env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();
const set = (id, sql) => env.DB.prepare(`UPDATE users SET ${sql} WHERE tg_id = ?1`).bind(id).run();
const now = () => Math.floor(Date.now() / 1000);

test('faqat rasmda to‘xtaganlarga bitta xabar; tugma rasm savolini o‘tkazib yuboradi', async () => {
  const ids = [921, 922, 923, 924, 925, 926, 927];
  for (const id of ids) await registerBlogger(env, tgUser(id), { approve: false });
  const stuck = "reg_step = 'stats', registered_at = NULL, moderation = NULL, niche = NULL";
  const reminded = `reg_reminded_at = ${now() - 5 * 86400}, reg_reminded2_at = ${now() - 86400}`;
  await set(921, `${stuck}, ${reminded}`);
  await set(922, `${stuck}, ${reminded}, lang = 'ru', platform = 'Telegram'`);
  await set(923, `${stuck}, updated_at = ${now() - 30 * 86400}`); // eslatmalardan oldingi eski yozuv
  await set(924, `${stuck}, updated_at = ${now()}`); // eslatmasi hali oldinda
  await set(925, `${stuck}, ${reminded}, reg_step = 'profile'`);
  await set(926, `${stuck}, ${reminded}, moderation = 'rejected'`);
  // 927 ro'yxatdan o'tgan
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('stats_stuck_notice', 'go', 0) ON CONFLICT (key) DO UPDATE SET value = 'go'").run();
  const got = (id) => tg.sent(id).filter((c) => /statistika rasmida to‘xtab|остановилась на скриншоте/.test(c.body.text || ''));
  await runCron(env);
  await runCron(env);
  assert.deepEqual(ids.map((id) => got(id).length), [1, 1, 1, 0, 0, 0, 0]);
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key = 'stats_stuck_notice'").first('value'), 'done');
  assert.match(got(921)[0].body.text, /yana bitta rasm so‘rasa/);
  assert.doesNotMatch(got(922)[0].body.text, /ещё один скриншот/);
  assert.equal(got(921)[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'stats:skip');

  await press(env, tgUser(921), 'stats:skip');
  assert.equal((await row(921)).reg_step, 'stats_geo');
  await press(env, tgUser(921), 'stats:skip');
  assert.equal((await row(921)).reg_step, 'niche');
  await press(env, tgUser(922), 'stats:skip');
  assert.equal((await row(922)).reg_step, 'niche');
});
