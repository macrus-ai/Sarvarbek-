// E'lon talablari: kamida obunachi va kamida o'rtacha ko'rish (services.js dagi followersOk / viewsOk)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, createCampaign, createEnv, fakeTelegram, registerBlogger, registerBusiness, runCron, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const business = tgUser(100);
const apply = (user, id) => api(env, user, `/api/campaigns/${id}/apply`, { method: 'POST', body: {} });
const NOTICE = /Sizga mos yangi reklama e’loni/;
const noticed = (chatId) =>
  tg.calls.some(
    (c) =>
      (c.method === 'sendMessage' || c.method === 'sendPhoto') &&
      Number(c.body.chat_id) === chatId &&
      NOTICE.test(c.body.text || c.body.caption || '')
  );

test('ro‘yxatdan o‘tishda "1 000 gacha" obunachi tanlovi bor', async () => {
  await registerBusiness(env, business);
  const small = tgUser(210);
  await registerBlogger(env, small, { followers: '0-1000' });
  const row = await env.DB.prepare('SELECT followers FROM users WHERE tg_id = 210').first();
  assert.equal(row.followers, '0-1000');
  const keyboard = tg.calls.find((c) => (c.body.reply_markup?.inline_keyboard || []).flat().some((b) => b.callback_data === 'fol:0-1000'));
  const button = keyboard.body.reply_markup.inline_keyboard.flat().find((b) => b.callback_data === 'fol:0-1000');
  assert.match(button.text, /^1\s000 gacha$/);
});

test('"1 000 gacha" bloger "kamida 1 000 obunachi" e’loniga so‘rov yubora olmaydi, talabsiziga yuboradi', async () => {
  await registerBusiness(env, business);
  const small = tgUser(210);
  await registerBlogger(env, small, { followers: '0-1000' });
  const strict = (await createCampaign(env, business, { minFollowers: 1000 })).data.campaign.id;
  const open = (await createCampaign(env, business, { title: 'Hammaga', minFollowers: 0 })).data.campaign.id;

  const res = await apply(small, strict);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'followers_low');
  assert.equal((await apply(small, open)).status, 201);
});

test('ko‘rish talabi: yetmasa so‘rov qabul qilinmaydi, yetsa qabul qilinadi', async () => {
  await registerBusiness(env, business);
  const low = tgUser(211);
  const high = tgUser(212);
  await registerBlogger(env, low, { reels: '0-1000' });
  await registerBlogger(env, high, { reels: '5000-20000' });
  const { data } = await createCampaign(env, business, { minFollowers: 0, minViews: 3000 });
  assert.equal(data.campaign.minViews, 3000);

  const res = await apply(low, data.campaign.id);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'views_low');
  assert.equal(res.data.min, 3000);
  assert.equal((await apply(high, data.campaign.id)).status, 201);
});

test('ko‘rishlari kiritilmagan bloger ko‘rish talabli e’longa so‘rov yubora olmaydi', async () => {
  await registerBusiness(env, business);
  const old = tgUser(213);
  await registerBlogger(env, old);
  await env.DB.prepare('UPDATE users SET reels_views = NULL, reels_reach = NULL WHERE tg_id = 213').run();
  const { data } = await createCampaign(env, business, { minFollowers: 0, minViews: 1000 });
  const res = await apply(old, data.campaign.id);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'views_unknown');
});

test('mini ilova: mos kelmagan e’londa sababi (unmet) ko‘rinadi, "menga moslari" filtri uni yashiradi', async () => {
  await registerBusiness(env, business);
  const low = tgUser(211);
  await registerBlogger(env, low, { reels: '0-1000' });
  const strict = (await createCampaign(env, business, { minFollowers: 0, minViews: 3000 })).data.campaign.id;
  const open = (await createCampaign(env, business, { title: 'Hammaga', minFollowers: 0 })).data.campaign.id;

  const detail = await api(env, low, `/api/campaigns/${strict}`);
  assert.deepEqual(detail.data.campaign.unmet, { type: 'views', min: 3000 });
  const fine = await api(env, low, `/api/campaigns/${open}`);
  assert.equal(fine.data.campaign.unmet, null);

  const fit = await api(env, low, '/api/campaigns?fit=1');
  assert.deepEqual(fit.data.campaigns.map((c) => c.id), [open]);
  const all = await api(env, low, '/api/campaigns');
  assert.equal(all.data.campaigns.length, 2);

  // Biznes uchun unmet maydoni yo'q
  const own = await api(env, business, `/api/campaigns/${strict}`);
  assert.equal(own.data.campaign.unmet, undefined);
});

test('Telegram blogeri: talab post ko‘rishlari bo‘yicha tekshiriladi', async () => {
  await registerBusiness(env, business);
  const tgBlogger = tgUser(214);
  await registerBlogger(env, tgBlogger);
  await env.DB.prepare("UPDATE users SET platform = 'Telegram', reach = '3000-10000' WHERE tg_id = 214").run();
  const ok = (await createCampaign(env, business, { minFollowers: 0, minViews: 5000, platforms: ['Telegram'] })).data.campaign.id;
  const tooHigh = (await createCampaign(env, business, { title: 'Katta', minFollowers: 0, minViews: 10000, platforms: ['Telegram'] })).data
    .campaign.id;
  assert.equal((await apply(tgBlogger, ok)).status, 201);
  assert.equal((await apply(tgBlogger, tooHigh)).data.error, 'views_low');
});

test('yangi e’lon xabari ko‘rish talabiga mos blogerlarga boradi, matnda talab yoziladi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, tgUser(221), { reels: '5000-20000' });
  await registerBlogger(env, tgUser(222), { reels: '0-1000' });
  await registerBlogger(env, tgUser(223));
  await env.DB.prepare('UPDATE users SET reels_views = NULL, reels_reach = NULL WHERE tg_id = 223').run();
  await createCampaign(env, business, { minFollowers: 0, minViews: 3000 });
  await runCron(env);

  assert.ok(noticed(221), 'mos blogerga bordi');
  assert.ok(!noticed(222), 'ko‘rishi kamiga bormadi');
  assert.ok(!noticed(223), 'ko‘rishi kiritilmaganga bormadi');
  const msg = tg.calls.find((c) => Number(c.body.chat_id) === 221 && NOTICE.test(c.body.text || c.body.caption || ''));
  assert.match(msg.body.text || msg.body.caption, /Kamida 3\s000 o‘rtacha ko‘rish/);
});

test('ko‘rish talabi chegaradan tashqari bo‘lsa e’lon qabul qilinmaydi', async () => {
  await registerBusiness(env, business);
  const res = await api(env, business, '/api/campaigns', {
    method: 'POST',
    body: { title: 'Krem', category: 'beauty', value: 100000, platforms: ['Instagram'], format: '1 Reels', days: 7, slots: 1, minViews: -5 }
  });
  assert.equal(res.status, 400);
  assert.ok(res.data.fields.includes('minViews'));
});

