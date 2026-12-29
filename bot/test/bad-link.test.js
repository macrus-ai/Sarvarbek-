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

test('Meta topmagan blogerga bitta xabar; "Tayyor" navbatga qaytaradi, nom tuzatilsa skrinshot qoladi', async () => {
  const MISSING = JSON.stringify([{ state: 'doubt', text: 'Instagramdan topilmadi: havola xato' }]);
  const ids = [911, 912, 913, 914, 915];
  for (const id of ids) await registerBlogger(env, tgUser(id), { approve: id === 914, stats: true });
  await set(912, "lang = 'ru'");
  await set(915, `profile = '${REEL}'`); // unga badLink xabari borgan
  await env.DB.prepare("INSERT OR IGNORE INTO blogger_reviews (user_id, queued_at) VALUES (914, 1)").run();
  await env.DB.prepare("UPDATE blogger_reviews SET queued_at = 1, reviewed_at = 1, verdict = 'doubt', reasons = ?1").bind(MISSING).run();
  await env.DB.prepare(`UPDATE blogger_reviews SET reasons = '[{"state":"doubt","text":"Qiziqish juda past"}]' WHERE user_id = 913`).run();
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('not_found_notice', 'go', 0) ON CONFLICT (key) DO UPDATE SET value = 'go'").run();
  const review = (id) => env.DB.prepare('SELECT reviewed_at, queued_at FROM blogger_reviews WHERE user_id = ?1').bind(id).first();
  const got = (id) => tg.sent(id).filter((c) => /akkaunti topilmadi|не найден в Instagram/.test(c.body.text));
  await runCron(env);
  await runCron(env);
  assert.deepEqual(ids.map((id) => got(id).length), [1, 1, 0, 0, 0]);
  assert.ok(got(911)[0].body.text.includes(`<b>@${instagramUsername((await row(911)).profile)}</b>`));
  assert.match(got(912)[0].body.text, /профессиональный/);
  assert.deepEqual(got(911)[0].body.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ['edit:fixlink', 'edit:recheck']);

  await press(env, tgUser(911), 'edit:recheck');
  assert.match(tg.sent(911).at(-1).body.text, /Qabul qildik/);
  const first = await review(911);
  assert.equal(first.reviewed_at, null);
  await press(env, tgUser(911), 'edit:recheck');
  assert.match(tg.sent(911).at(-1).body.text, /navbatda/);
  await env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = queued_at WHERE user_id = 911').run();
  await press(env, tgUser(911), 'edit:recheck');
  assert.ok((await review(911)).reviewed_at, 'hozirgina tekshirilgan: qayta navbatga qo‘yilmaydi');
  await press(env, tgUser(914), 'edit:recheck');
  assert.ok((await review(914)).reviewed_at, 'tasdiqlangan bloger navbatga qo‘yilmaydi');

  const before = await row(912);
  await press(env, tgUser(912), 'edit:fixlink');
  await say(env, tgUser(912), '@togri_nom');
  const after = await row(912);
  assert.deepEqual([after.profile, after.stats_file_id], ['https://instagram.com/togri_nom', before.stats_file_id]);
  assert.equal((await review(912)).reviewed_at, null);
  // Navbatda turganda yana tuzatsa ham skrinshot o'chmaydi: nom qayta xato yozilgan yoki avval "Tayyor" bosilgan
  await press(env, tgUser(912), 'edit:fixlink');
  await say(env, tgUser(912), '@togri_nom2');
  assert.equal((await row(912)).stats_file_id, before.stats_file_id);
  await env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = NULL WHERE user_id = 911').run();
  const shot = (await row(911)).stats_file_id;
  await press(env, tgUser(911), 'edit:recheck');
  await press(env, tgUser(911), 'edit:fixlink');
  await say(env, tgUser(911), '@boshqa_nom');
  assert.ok(shot);
  assert.equal((await row(911)).stats_file_id, shot);
});
