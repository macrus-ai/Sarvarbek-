// Vazifa talablari: kamida obunachi va kamida o'rtacha ko'rish (services.js dagi followersOk / viewsOk)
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
const NOTICE = /Sizga mos yangi reklama vazifasi/;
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

test('"1 000 gacha" bloger "kamida 1 000 obunachi" vazifasiga so‘rov yubora olmaydi, talabsiziga yuboradi', async () => {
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

test('ko‘rishlari kiritilmagan bloger ko‘rish talabli vazifaga so‘rov yubora olmaydi', async () => {
  await registerBusiness(env, business);
  const old = tgUser(213);
  await registerBlogger(env, old);
  await env.DB.prepare('UPDATE users SET reels_views = NULL, reels_reach = NULL WHERE tg_id = 213').run();
  const { data } = await createCampaign(env, business, { minFollowers: 0, minViews: 1000 });
  const res = await apply(old, data.campaign.id);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'views_unknown');
});

test('mini ilova: mos kelmagan vazifada sababi (unmet) ko‘rinadi, "menga moslari" filtri uni yashiradi', async () => {
  await registerBusiness(env, business);
  const low = tgUser(211);
  await registerBlogger(env, low, { reels: '0-1000' });
  const strict = (await createCampaign(env, business, { minFollowers: 0, minViews: 3000 })).data.campaign.id;
  const open = (await createCampaign(env, business, { title: 'Hammaga', minFollowers: 0 })).data.campaign.id;

  const detail = await api(env, low, `/api/campaigns/${strict}`);
  assert.equal(detail.data.campaign.unmet.length, 1);
  assert.equal(detail.data.campaign.unmet[0].type, 'views');
  assert.equal(detail.data.campaign.unmet[0].min, 3000);
  assert.match(detail.data.campaign.unmet[0].have, /1\s000 gacha/);
  const fine = await api(env, low, `/api/campaigns/${open}`);
  assert.deepEqual(fine.data.campaign.unmet, []);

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

test('yangi vazifa xabari ko‘rish talabiga mos blogerlarga boradi, matnda talab yoziladi', async () => {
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

test('ko‘rish talabi chegaradan tashqari bo‘lsa vazifa qabul qilinmaydi', async () => {
  await registerBusiness(env, business);
  const res = await api(env, business, '/api/campaigns', {
    method: 'POST',
    body: { title: 'Krem', category: 'beauty', value: 100000, platforms: ['Instagram'], format: '1 Reels', days: 7, slots: 1, minViews: -5 }
  });
  assert.equal(res.status, 400);
  assert.ok(res.data.fields.includes('minViews'));
});


test('hudud talabi: boshqa hudud blogeri so‘rov yubora olmaydi, vazifa esa unga ko‘rinadi va sababi yoziladi', async () => {
  await registerBusiness(env, business);
  const tashkent = tgUser(231);
  const samarkand = tgUser(232);
  await registerBlogger(env, tashkent, { region: 'tashkent_city' });
  await registerBlogger(env, samarkand, { region: 'samarkand' });
  const local = (await createCampaign(env, business, { minFollowers: 0, region: 'tashkent_city' })).data.campaign.id;
  const national = (await createCampaign(env, business, { title: 'Hammaga', minFollowers: 0, region: 'all' })).data.campaign.id;

  // Vazifa ro'yxatda ko'rinadi (filtrsiz), lekin "mos emas" sababi bilan
  const list = await api(env, samarkand, '/api/campaigns');
  const card = list.data.campaigns.find((c) => c.id === local);
  assert.ok(card, 'boshqa hududdagi vazifa ham ko‘rinadi');
  assert.deepEqual(card.unmet, [{ type: 'region', need: 'Toshkent shahri', have: 'Samarqand' }]);

  const res = await apply(samarkand, local);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'region_mismatch');
  assert.equal((await apply(samarkand, national)).status, 201);
  assert.equal((await apply(tashkent, local)).status, 201);
});

test('bir nechta talab bajarilmasa — hammasi ro‘yxatda, har biri bilan', async () => {
  await registerBusiness(env, business);
  const small = tgUser(241);
  await registerBlogger(env, small, { followers: '0-1000', reels: '0-1000', region: 'samarkand' });
  const id = (await createCampaign(env, business, { minFollowers: 5000, minViews: 3000, region: 'tashkent_city' })).data.campaign.id;
  const { data } = await api(env, small, `/api/campaigns/${id}`);
  assert.deepEqual(data.campaign.unmet.map((u) => u.type), ['followers', 'views', 'region']);
  assert.match(data.campaign.unmet[0].have, /1\s000 gacha/);
});

test('talab qo‘yilmagan vazifaga har qanday bloger so‘rov yubora oladi', async () => {
  await registerBusiness(env, business);
  const small = tgUser(251);
  await registerBlogger(env, small, { followers: '0-1000', reels: '0-1000', region: 'khorezm' });
  const id = (await createCampaign(env, business, { minFollowers: '', minViews: '', region: 'all' })).data.campaign.id;
  const { data } = await api(env, small, `/api/campaigns/${id}`);
  assert.equal(data.campaign.minFollowers, 0);
  assert.equal(data.campaign.minViews, 0);
  assert.deepEqual(data.campaign.unmet, []);
  assert.equal((await apply(small, id)).status, 201);
});

test('bir nechta hududli vazifa: shu hududlar blogerlari mos, boshqalar yo‘q (xabar, filtr, so‘rov)', async () => {
  await registerBusiness(env, business);
  const andijan = tgUser(251);
  const namangan = tgUser(252);
  const city = tgUser(253);
  const samarkand = tgUser(254);
  await registerBlogger(env, andijan, { region: 'andijan' });
  await registerBlogger(env, namangan, { region: 'namangan' });
  await registerBlogger(env, city, { region: 'tashkent_city' });
  await registerBlogger(env, samarkand, { region: 'samarkand' });
  // Toshkent viloyati tanlangan: Toshkent shahri blogeri bilan adashmasin
  const id = (await createCampaign(env, business, { minFollowers: 0, region: ['tashkent', 'andijan', 'namangan'] })).data.campaign.id;

  await runCron(env);
  assert.deepEqual([251, 252, 253, 254].map(noticed), [true, true, false, false]);
  const notice = tg.calls.find((c) => Number(c.body.chat_id) === 251 && NOTICE.test(c.body.text || c.body.caption || ''));
  assert.match(notice.body.text || notice.body.caption, /📍 Toshkent viloyati, Andijon, Namangan/);

  const found = async (region) => (await api(env, samarkand, `/api/campaigns?region=${region}`)).data.campaigns.some((c) => c.id === id);
  assert.deepEqual(await Promise.all(['tashkent', 'andijan', 'namangan', 'tashkent_city', 'samarkand'].map(found)), [true, true, true, false, false]);
  const fit = async (u) => (await api(env, u, '/api/campaigns?fit=1')).data.campaigns.some((c) => c.id === id);
  assert.equal(await fit(namangan), true);
  assert.equal(await fit(city), false);

  const { data } = await api(env, samarkand, `/api/campaigns/${id}`);
  assert.deepEqual(data.campaign.unmet, [{ type: 'region', need: 'Toshkent viloyati, Andijon, Namangan', have: 'Samarqand' }]);
  assert.equal((await apply(city, id)).data.error, 'region_mismatch');
  assert.equal((await apply(andijan, id)).status, 201);
  assert.equal((await apply(namangan, id)).status, 201);

  // Keyin tasdiqlangan blogerga "ochiq vazifalar" xabari ham shu qoida bilan
  const open = (chatId) => tg.calls.some((c) => Number(c.body.chat_id) === chatId && /Sizga mos ochiq reklama/.test(c.body.text || ''));
  await registerBlogger(env, tgUser(255), { region: 'namangan' });
  await registerBlogger(env, tgUser(256), { region: 'tashkent_city' });
  assert.deepEqual([255, 256].map(open), [true, false]);
});
