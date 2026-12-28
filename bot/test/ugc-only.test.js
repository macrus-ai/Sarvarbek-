// "Faqat UGC" blogeri (users.ugc_only): post vazifalari yopiq, UGC ochiq, jamoa tugmasi to'liq ochadi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { addUgcButtons, UGC_FIX } from '../src/geofix.js';
import { createTelegram, TelegramError } from '../src/telegram.js';
import { ORIGIN, TOKEN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, tgUser } from './helpers.js';

const ADMIN = 999;
let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const NOTICE = /Sizga mos yangi reklama vazifasi/;
const notices = (id) => tg.sent(id).filter((c) => NOTICE.test(c.body.text || c.body.caption || ''));
const ugcOnly = (id) => env.DB.prepare('SELECT ugc_only FROM users WHERE tg_id = ?1').bind(id).first('ugc_only');
const restrict = (id) => env.DB.prepare('UPDATE users SET ugc_only = 1 WHERE tg_id = ?1').bind(id).run();

test('post vazifasi haqida xabar bormaydi va so‘rov yuborib bo‘lmaydi; UGC ochiq', async () => {
  await registerBusiness(env, tgUser(100));
  await registerBlogger(env, tgUser(301));
  await restrict(301);

  const post = (await createCampaign(env, tgUser(100))).data.campaign.id;
  await runCron(env);
  assert.equal(notices(301).length, 0);
  const refused = await api(env, tgUser(301), `/api/campaigns/${post}/apply`, { method: 'POST', body: { message: '' } });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.error, 'ugc_only');

  const ugc = (await createCampaign(env, tgUser(100), { contentMode: 'ugc', usageMonths: 3 })).data.campaign.id;
  await runCron(env);
  assert.equal(notices(301).length, 1);
  const ok = await api(env, tgUser(301), `/api/campaigns/${ugc}/apply`, { method: 'POST', body: { message: '', ugcAck: true } });
  assert.ok(ok.status < 300, JSON.stringify(ok.data));
});

test('jamoa tugmasi to‘liq kirishni ochadi, ikkinchi bosishda hech narsa o‘zgarmaydi', async () => {
  await registerBlogger(env, tgUser(302));
  await restrict(302);
  await press(env, tgUser(ADMIN), 'mod:f:302');
  assert.equal(await ugcOnly(302), 0);
  const opened = () => tg.sent(302).filter((c) => /barter reklama ochildi/.test(c.body.text || ''));
  assert.equal(opened().length, 1);
  await press(env, tgUser(ADMIN), 'mod:f:302');
  assert.equal(opened().length, 1);
});

test('“UGC uchun” tugmasi: bloger faqat UGC uchun tasdiqlanadi', async () => {
  await registerBlogger(env, tgUser(303), { approve: false });
  await press(env, tgUser(ADMIN), 'mod:u:303', '#Yangi_bloger');
  const row = await env.DB.prepare('SELECT moderation, ugc_only, moderated_by FROM users WHERE tg_id = 303').first();
  assert.deepEqual({ ...row }, { moderation: 'approved', ugc_only: 1, moderated_by: ADMIN });
  assert.ok(tg.sent(303).some((c) => /tasdiqlandi: UGC video uchun/.test(c.body.text || '')));
  assert.match(tg.last('editMessageText').body.text, /Tasdiqlandi.*faqat UGC/);
  // Eski kartada qayta bosilsa, cheklov o'zgarmaydi va kartada haqiqiy qaror yoziladi
  await press(env, tgUser(ADMIN), 'mod:a:303', '#Yangi_bloger');
  assert.equal(await ugcOnly(303), 1);
  assert.match(tg.last('editMessageText').body.text, /faqat UGC/);
});

test('“UGC uchun”: begona bosolmaydi, biznesga qo‘llanmaydi', async () => {
  await registerBlogger(env, tgUser(304), { approve: false });
  await press(env, tgUser(305), 'mod:u:304');
  await registerBusiness(env, tgUser(101), { approve: false });
  await press(env, tgUser(ADMIN), 'mod:u:101');
  const mod = (id) => env.DB.prepare('SELECT moderation FROM users WHERE tg_id = ?1').bind(id).first('moderation');
  assert.equal(await mod(304), 'pending');
  assert.equal(await mod(101), 'pending');
});

test('kutayotgan eski kartalarga tugma bir marta qo‘shiladi, qaror qilinganlariga tegilmaydi', async () => {
  const setting = () => env.DB.prepare('SELECT value FROM settings WHERE key = ?1').bind(UGC_FIX).first('value');
  assert.equal(await setting(), 'go');
  for (const id of [311, 312, 313]) await registerBlogger(env, tgUser(id), { approve: false });
  await registerBlogger(env, tgUser(314));
  const ctx = { db: env.DB, env, tg: createTelegram(TOKEN), origin: ORIGIN };

  // Telegram "kuting" desa, o'sha joydan davom etadi
  const busy = { ...ctx, tg: { ...ctx.tg, editMarkup: async () => { throw new TelegramError('editMessageReplyMarkup', 'Too Many Requests', 429); } } };
  assert.deepEqual(await addUgcButtons(busy, { limit: 2 }), { fixed: 0, skipped: 0, done: false });

  const from = tg.calls.length;
  assert.deepEqual(await addUgcButtons(ctx, { limit: 2 }), { fixed: 2, skipped: 0, done: false });
  assert.deepEqual(await addUgcButtons(ctx, { limit: 2 }), { fixed: 1, skipped: 0, done: true });
  assert.equal(await addUgcButtons(ctx), null);
  const edits = tg.calls.slice(from).filter((c) => c.method === 'editMessageReplyMarkup');
  const added = edits.map((c) => c.body.reply_markup.inline_keyboard[0][1].callback_data);
  assert.deepEqual(added.sort(), ['mod:u:311', 'mod:u:312', 'mod:u:313']);
});
