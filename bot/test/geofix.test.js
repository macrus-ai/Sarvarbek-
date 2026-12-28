// Bir martalik ish (src/geofix.js): eski kartalardagi hududlar havola tugmasi yangisiga almashtiriladi

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { fixGeoButtons, GEO_FIX } from '../src/geofix.js';
import { decidedKeyboard } from '../src/services.js';
import { createTelegram, TelegramError } from '../src/telegram.js';
import {
  ORIGIN, TOKEN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, tgUser
} from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const setState = (value) =>
  env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0) ON CONFLICT (key) DO UPDATE SET value = ?2')
    .bind(GEO_FIX, value)
    .run();
const state = async () => (await env.DB.prepare('SELECT value FROM settings WHERE key = ?1').bind(GEO_FIX).first())?.value;
const edits = (chatId) =>
  tg.calls.filter((c) => c.method === 'editMessageReplyMarkup' && String(c.body.chat_id) === String(chatId));
const datas = (markup) => markup.inline_keyboard.flat().map((b) => b.callback_data || b.url);
const ctxOf = () => ({ db: env.DB, env, tg: createTelegram(TOKEN), origin: ORIGIN });

test('migratsiya ishni boshlaydi, cron kartalarni yangilab "done" qo‘yadi', async () => {
  assert.equal(await state(), 'go');
  // Shu cron'dagi boshqa bir martalik ish (UGC tugmasi) hisobni buzmasin: uning testi ugc-only.test.js da
  await env.DB.prepare("UPDATE settings SET value = 'done' WHERE key = 'ugc_buttons_fix'").run();
  const pending = tgUser(510);
  const approved = tgUser(511);
  const noGeo = tgUser(512);
  await registerBlogger(env, pending, { stats: true, approve: false });
  await registerBlogger(env, approved, { stats: true });
  await registerBlogger(env, noGeo, { approve: false });
  const before = tg.calls.length;

  await runCron(env);
  const fixed = tg.calls.slice(before).filter((c) => c.method === 'editMessageReplyMarkup');
  assert.equal(fixed.length, 2); // skrinshotsiz blogerning kartasiga tegilmaydi
  const key = async (id) => (await env.DB.prepare('SELECT stats2_key FROM users WHERE tg_id = ?1').bind(id).first()).stats2_key;
  const [k510, k511] = [await key(510), await key(511)];

  // Kutilayotgan karta: qaror tugmalari + profil + yangi hududlar tugmasi (havola emas)
  const p = datas(fixed.find((c) => datas(c.body.reply_markup).includes('mod:a:510')).body.reply_markup);
  assert.ok(p.includes(`geo:${k510}:510`));
  assert.ok(!p.some((d) => /\/img\/s\//.test(d)));
  // Tasdiqlangan karta: faqat profil va hududlar tugmasi
  const a = datas(fixed.find((c) => datas(c.body.reply_markup).includes(`geo:${k511}:511`)).body.reply_markup);
  assert.ok(!a.some((d) => /^mod:/.test(d)));
  assert.equal(a.length, 2);

  // Keyingi cron'lar: so'rovlar bosqichi (yo'q) va tugash
  await runCron(env);
  assert.equal(await state(), 'done');
  const n = tg.calls.length;
  await runCron(env);
  assert.equal(tg.calls.filter((c, i) => i >= n && c.method === 'editMessageReplyMarkup').length, 0);
});

test('biznesga kelgan so‘rovlar: javobsizida qaror tugmalari, qaror qilinganida faqat hududlar tugmasi', async () => {
  const biz = tgUser(610);
  const b1 = tgUser(611);
  const b2 = tgUser(612);
  await registerBusiness(env, biz);
  await registerBlogger(env, b1, { stats: true });
  await registerBlogger(env, b2, { stats: true });
  const ad = (await createCampaign(env, biz)).data.campaign;
  const apply = async (who) =>
    (await api(env, who, `/api/campaigns/${ad.id}/apply`, { method: 'POST', body: { message: 'Qiziqaman' } })).data.application.id;
  const open = await apply(b1);
  const done = await apply(b2);
  await press(env, biz, `ap:r:${done}`);

  await setState(JSON.stringify({ phase: 'apps', after: 0 }));
  const r = await fixGeoButtons(ctxOf());
  assert.deepEqual(r, { phase: 'apps', fixed: 2, skipped: 0, done: true });
  const [first, second] = edits(610).slice(-2).map((c) => datas(c.body.reply_markup));
  assert.ok(first.includes(`ap:a:${open}`) && first.some((d) => /^geo:[0-9a-f]{16}:611$/.test(d)));
  assert.equal(second.length, 1);
  assert.match(second[0], /^geo:[0-9a-f]{16}:612$/);
});

test('Telegram "kuting" desa, shu joydan keyingi daqiqada davom etadi', async () => {
  await registerBlogger(env, tgUser(520), { stats: true, approve: false });
  await setState('go');
  const ctx = ctxOf();
  ctx.tg.editMarkup = async () => {
    throw new TelegramError('editMessageReplyMarkup', 'Too Many Requests', 429);
  };
  const r = await fixGeoButtons(ctx);
  assert.equal(r.fixed, 0);
  assert.deepEqual(JSON.parse(await state()), { phase: 'cards', after: 0 });
});

test('qaror qilingan kartada profil havolasi va hududlar tugmasi qoladi', () => {
  const markup = {
    inline_keyboard: [
      [{ text: 'ok', callback_data: 'mod:a:1' }, { text: 'no', callback_data: 'mod:r:1' }],
      [{ text: 'profil', url: 'https://instagram.com/x' }],
      [{ text: 'hudud', callback_data: 'geo:0123456789abcdef:1' }]
    ]
  };
  assert.deepEqual(decidedKeyboard(markup).flat().map((b) => b.text), ['profil', 'hudud']);
});
