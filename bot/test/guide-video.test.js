import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuKeyboard } from '../src/services.js';
import { tr } from '../src/i18n.js';
import { ORIGIN, approve, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say, tgUser } from './helpers.js';

const videos = (tg, id) => tg.calls.filter((c) => c.method === 'sendVideo' && String(c.body.chat_id) === String(id));

test('pastki menyuda video tugmasi faqat biznesda', () => {
  const labels = (role) => menuKeyboard(tr('uz'), role).keyboard.flat().map((b) => b.text);
  assert.ok(labels('business').includes(tr('uz').menu.video));
  assert.ok(!labels('blogger').includes(tr('uz').menu.video));
});

test('tasdiqlangan biznes "🎬 Vazifa qanday joylanadi?" tugmasi bilan video qo‘llanmani oladi', async (t) => {
  const tg = fakeTelegram();
  t.after(() => tg.restore());
  const env = createEnv();
  const biz = tgUser(31);
  await registerBusiness(env, biz, { approve: false });
  await approve(env, biz);

  // Tasdiq xabarining tugmalari qatorida video tugmasi bor
  const home = tg.sent(31).findLast((c) => c.body.reply_markup?.inline_keyboard).body.reply_markup.inline_keyboard.flat();
  const button = home.find((b) => b.callback_data === 'guide:elon');
  assert.equal(button.text, '🎬 Vazifa qanday joylanadi?');

  // Birinchi marta havola bo'yicha yuboriladi
  await press(env, biz, 'guide:elon');
  const first = videos(tg, 31).at(-1).body;
  assert.equal(first.video, `${ORIGIN}/elon-joylash-qollanma.mp4`);
  assert.equal(first.supports_streaming, true);
  assert.match(first.caption, /Vazifa/);

  // Telegram bergan file_id saqlanadi, keyingi safar shu bilan yuboriladi (qayta yuklanmaydi)
  const saved = () => env.DB.prepare('SELECT value FROM settings WHERE key = ?1').bind('guide_video_file_id_v2').first('value');
  assert.equal(await saved(), first.video);
  await env.DB.prepare('UPDATE settings SET value = ?1 WHERE key = ?2').bind('FILE_ID_1', 'guide_video_file_id_v2').run();
  await say(env, biz, tr('uz').menu.video);
  assert.equal(videos(tg, 31).at(-1).body.video, 'FILE_ID_1');
  await say(env, biz, '/video');
  assert.equal(videos(tg, 31).length, 3);
});

test('blogerning bosh menyusida video tugmasi yo‘q', async (t) => {
  const tg = fakeTelegram();
  t.after(() => tg.restore());
  const env = createEnv();
  await registerBlogger(env, tgUser(32));
  const home = tg.sent(32).findLast((c) => c.body.reply_markup?.inline_keyboard).body.reply_markup.inline_keyboard.flat();
  assert.ok(!home.some((b) => b.callback_data === 'guide:elon'));
});
