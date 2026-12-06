import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuKeyboard } from '../src/services.js';
import { approve, createEnv, fakeTelegram, registerBlogger, say, tgUser } from './helpers.js';
import { tr } from '../src/i18n.js';

test('pastki tugmalar: blogerda "Xabarlar" bor, biznesda yo‘q', () => {
  const labels = (role) => menuKeyboard(tr('uz'), role).keyboard.flat().map((b) => b.text);
  assert.ok(labels('blogger').includes(tr('uz').menu.xabarlar));
  assert.ok(!labels('business').includes(tr('uz').menu.xabarlar));
  assert.ok(labels('business').includes(tr('uz').menu.taklif));
  assert.ok(!labels('blogger').includes(tr('uz').menu.taklif));
  // web_app tugma bo‘lmasligi kerak: pastki klaviaturadan ochilgan ilovada initData yo‘q
  assert.ok(menuKeyboard(tr('ru'), 'business').keyboard.flat().every((b) => !b.web_app));
});

test('tasdiqlangan blogerga pastki tugmalar keladi va bosilganda buyruq kabi ishlaydi', async (t) => {
  const tg = fakeTelegram();
  t.after(() => tg.restore());
  const env = createEnv();
  const user = tgUser(20);
  await registerBlogger(env, user, { approve: false });
  await approve(env, user);
  const keyboards = () => tg.sent(20).filter((c) => c.body.reply_markup?.keyboard?.flat().some((b) => b.text === tr('uz').menu.help));
  assert.ok(keyboards().length > 0);

  const last = () => tg.sent(20).at(-1).body.text;
  await say(env, user, tr('uz').menu.qoidalar);
  assert.match(last(), /qoidalar/i);
  await say(env, user, tr('uz').menu.help);
  assert.equal(last(), tr('uz').help);
  await say(env, user, tr('ru').menu.lang);
  assert.equal(last(), tr('uz').chooseLang);

  const before = keyboards().length;
  await say(env, user, tr('uz').menu.app);
  assert.equal(keyboards().length, before + 1);
  assert.ok(tg.sent(20).at(-1).body.reply_markup.inline_keyboard[0][0].web_app);
});
