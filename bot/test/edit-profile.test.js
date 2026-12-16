// Ro'yxatdan o'tgan bloger ma'lumotini maydon bo'yicha yangilaydi (bot.js, "edit:" tugmalari)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, createEnv, fakeTelegram, press, registerBlogger, say, sendPhoto, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const row = async (id) => ({ ...(await env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first()) });
const buttons = (id) => (tg.sent(id).at(-1).body.reply_markup?.inline_keyboard || []).flat().map((b) => b.callback_data);

test('yangilash tugmasi ro‘yxatni boshidan boshlamaydi: menyu chiqadi, faqat tanlangani o‘zgaradi', async () => {
  const user = tgUser(801);
  await registerBlogger(env, user);
  const before = await row(801);
  await press(env, user, 'reg:restart');
  assert.ok(['edit:stats', 'edit:photo', 'edit:link', 'edit:name', 'edit:phone'].every((b) => buttons(801).includes(b)));
  assert.equal((await row(801)).reg_step, 'done');

  await press(env, user, 'edit:name');
  // Tahrir paytida ham ro'yxatdan o'tgan hisoblanadi
  assert.equal((await api(env, user, '/api/me')).data.registered, true);
  await say(env, user, 'Yangi Ism');
  const after = await row(801);
  assert.deepEqual(
    [after.name, after.reg_step, after.edit_step, after.moderation, after.phone, after.followers],
    ['Yangi Ism', 'done', null, 'approved', before.phone, before.followers]
  );
});

test('statistika: faqat statistika savollari, keyin rasm; holat o‘zgarmaydi', async () => {
  const user = tgUser(802);
  await registerBlogger(env, user);
  await press(env, user, 'edit:stats');
  for (const data of ['fol:50000-100000', 'rls:1000-5000', 'pst:3000-10000', 'rch:1000-3000', 'acc:20000-100000']) {
    await press(env, user, data);
  }
  assert.equal((await row(802)).edit_step, 'stats:stats');
  await sendPhoto(env, user, 'new-stats');
  assert.equal((await row(802)).edit_step, 'stats:stats_geo');
  await sendPhoto(env, user, 'new-geo');
  const after = await row(802);
  assert.deepEqual(
    [after.followers, after.stats_file_id, after.stats2_file_id, after.edit_step, after.reg_step, after.moderation],
    ['50000-100000', 'new-stats', 'new-geo', null, 'done', 'approved']
  );
});

test('havola o‘zgarsa qayta ko‘rikka tushadi; buyruq tahrirni bekor qiladi; rasmsizda tugma bor', async () => {
  const user = tgUser(803);
  await registerBlogger(env, user);
  await press(env, user, 'edit:name');
  await say(env, user, '/help');
  assert.equal((await row(803)).edit_step, null);

  await press(env, user, 'edit:link');
  await press(env, user, 'plat:Instagram');
  await say(env, user, '@boshqa_akkaunt');
  const after = await row(803);
  assert.match(after.profile, /boshqa_akkaunt/);
  assert.equal(after.moderation, 'pending');
  assert.equal(after.reg_step, 'done');

  const plain = tgUser(804);
  await registerBlogger(env, plain);
  await say(env, plain, '/app');
  assert.ok(buttons(804).includes('edit:photo'));
  await press(env, plain, 'edit:photo');
  await sendPhoto(env, plain, 'stats-804');
  await say(env, plain, '/app');
  assert.ok(!buttons(804).includes('edit:photo'));
});

test('rol almashsa tasdiq o‘tmaydi; akkaunt almashsa eski skrinshot o‘chadi', async () => {
  const user = tgUser(805);
  await registerBlogger(env, user, { stats: true });
  await press(env, user, 'edit:link');
  await press(env, user, 'plat:Instagram');
  await say(env, user, '@yana_boshqa');
  assert.equal((await row(805)).stats_file_id, null);

  const other = tgUser(806);
  await registerBlogger(env, other);
  await env.DB.prepare("UPDATE users SET reg_step = 'role' WHERE tg_id = 806").run();
  await press(env, other, 'role:business');
  const switched = await row(806);
  assert.deepEqual([switched.role, switched.moderation], ['business', null]);
});
