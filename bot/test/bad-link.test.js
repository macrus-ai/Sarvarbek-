// Instagram havolasi: faqat profil qabul qilinadi, xatosi bir marta so'raladi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { BAD_LINK_MESSAGE } from '../src/rules.js';
import { instagramUsername, normalizeProfile } from '../src/util.js';
import { createEnv, fakeTelegram, press, registerBlogger, runCron, say, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv({ ANTHROPIC_API_KEY: 'test' });
});
afterEach(() => tg.restore());

const row = (id) => env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();
const set = (id, sql) => env.DB.prepare(`UPDATE users SET ${sql} WHERE tg_id = ?1`).bind(id).run();
const REEL = 'https://www.instagram.com/reel/DghReNZtj-W';

test('Instagram: profil havolasi olinadi, reel, ulashish va boshqa havolalar rad etiladi', () => {
  const n = (s) => normalizeProfile('Instagram', s);
  for (const bad of [REEL, 'https://www.instagram.com/share/BCRZiKgee1', 'https://www.instagram.com/p/DZQfFvvCFD4/', 'https://www.instagram.com/reels/audio/296341',
    'https://instagram.com/https://instagram.com/_mushtariy_', 'instagram.com', '@instagram', 'com', '233', 'https://t.me/kanal']) {
    assert.equal(n(bad), null, bad);
  }
  assert.equal(n('https://www.instagram.com/dilnoza.blog/reels/?hl=ru'), 'https://www.instagram.com/dilnoza.blog');
  assert.equal(n('https://www.instagram.com/ismaylova_yulduz/\u2060'), 'https://www.instagram.com/ismaylova_yulduz');
  assert.equal(n('@___1_maryam'), 'https://instagram.com/___1_maryam');
  assert.equal(n('https://www.instagram.com/2000_khasimova'), 'https://www.instagram.com/2000_khasimova');
  assert.equal(instagramUsername('https://t.me/Mojizaviy_duolar'), null);
  assert.equal(instagramUsername('https://instagram.com/Instagram'), null);
});

test('xato havolali kutayotgan blogerga bitta xabar; tugma bilan tuzatsa skrinshot qoladi va qayta tekshiriladi', async () => {
  for (const id of [901, 902, 903, 904, 905]) await registerBlogger(env, tgUser(id), { approve: id === 904, stats: true });
  for (const id of [901, 902, 904]) await set(id, `profile = '${REEL}'`);
  await set(902, "lang = 'ru'");
  await set(905, "platform = 'Telegram', profile = 'https://t.me/kanal'");
  await env.DB.prepare("UPDATE blogger_reviews SET reviewed_at = 1, verdict = 'doubt'").run();
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('bad_link_notice', 'go', 0) ON CONFLICT (key) DO UPDATE SET value = 'go'").run();
  const got = (id) => tg.sent(id).filter((c) => Object.values(BAD_LINK_MESSAGE).includes(c.body.text));
  await runCron(env);
  await runCron(env);
  assert.deepEqual([901, 902, 903, 904, 905].map((id) => got(id).length), [1, 1, 0, 0, 0]);
  assert.equal(got(902)[0].body.text, BAD_LINK_MESSAGE.ru);
  assert.equal(got(901)[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'edit:fixlink');
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key = 'bad_link_notice'").first('value'), 'done');

  const before = await row(901);
  assert.ok(before.stats_file_id);
  await press(env, tgUser(901), 'edit:fixlink');
  await say(env, tgUser(901), REEL);
  assert.match(tg.sent(901).at(-1).body.text, /profil havolasi emas/);
  assert.equal((await row(901)).profile, REEL);
  await say(env, tgUser(901), '@dilnoza.blog');
  const after = await row(901);
  assert.deepEqual(
    [after.profile, after.edit_step, after.moderation, after.stats_file_id, after.followers],
    ['https://instagram.com/dilnoza.blog', null, 'pending', before.stats_file_id, before.followers]
  );
  const review = await env.DB.prepare('SELECT reviewed_at, verdict FROM blogger_reviews WHERE user_id = 901').first();
  assert.deepEqual({ ...review }, { reviewed_at: null, verdict: null });
});

test('fixlink bilan boshqa akkauntga o‘tsa eski skrinshot o‘chadi', async () => {
  await registerBlogger(env, tgUser(906), { approve: false, stats: true });
  await press(env, tgUser(906), 'edit:fixlink');
  await say(env, tgUser(906), '@boshqa_akkaunt');
  assert.equal((await row(906)).stats_file_id, null);
});
