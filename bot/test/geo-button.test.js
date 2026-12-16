// Hududlar skrinshoti tugmasi: bosilganda bot rasmni Telegramning o'zida, kartaga javob qilib yuboradi
// (brauzerda ochiladigan havola emas). Moderatsiya kartasi, biznesga kelgan so'rov va jamoa biznesi.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import {
  ORIGIN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say, sendPhoto, sendUpdate, tgUser
} from './helpers.js';

const ADMIN = 999; // createEnv() dagi ADMIN_IDS
let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const photosTo = (chatId) => tg.calls.filter((c) => c.method === 'sendPhoto' && String(c.body.chat_id) === String(chatId));
const geoOf = (markup) => (markup?.inline_keyboard || []).flat().find((b) => /Hududlar|городов/.test(b.text));
const row = (id) => env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();

test('moderatsiya kartasi: tugma rasmni chatning o‘zida, kartaga javob qilib yuboradi', async () => {
  const blogger = tgUser(500);
  await registerBlogger(env, blogger, { stats: true, approve: false });
  const card = photosTo(ADMIN).at(-1);
  assert.equal(card.body.photo, 'stats-500');
  const geo = geoOf(card.body.reply_markup);
  assert.equal(geo.url, undefined); // brauzer ochilmaydi
  const { stats2_key: key } = await row(500);
  assert.equal(geo.callback_data, `geo:${key}:500`);

  await press(env, tgUser(ADMIN), geo.callback_data, 'karta', { message_id: 4242 });
  const shot = photosTo(ADMIN).at(-1);
  assert.equal(shot.body.photo, 'geo-500');
  assert.equal(shot.body.reply_parameters.message_id, 4242);
  assert.match(shot.body.caption, /Hududlar skrinshoti/);

  // Tasdiqlangandan keyin ham tugma kartada qoladi
  await press(env, tgUser(ADMIN), 'mod:a:500', '#Yangi_bloger', {
    reply_markup: card.body.reply_markup, caption: 'karta'
  });
  const edited = tg.calls.filter((c) => /^edit/.test(c.method)).at(-1);
  assert.ok(geoOf(edited.body.reply_markup), 'tasdiqdan keyin hududlar tugmasi qolishi kerak');
});

test('eski yoki soxta kalit: rasm yuborilmaydi, ogohlantirish chiqadi', async () => {
  const blogger = tgUser(501);
  await registerBlogger(env, blogger, { stats: true });
  const before = photosTo(ADMIN).length;
  await press(env, tgUser(ADMIN), 'geo:0123456789abcdef:501');
  assert.equal(photosTo(ADMIN).length, before);
  assert.match(tg.last('answerCallbackQuery').body.text, /rasm endi yo‘q/);
  await press(env, tgUser(ADMIN), 'geo:yomon:501');
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan/);
});

test('biznesga kelgan so‘rov: hududlar tugmasi rasmni bot chatida yuboradi va qarordan keyin qoladi', async () => {
  const biz = tgUser(600);
  const blogger = tgUser(601);
  await registerBusiness(env, biz);
  await registerBlogger(env, blogger, { stats: true });
  const ad = (await createCampaign(env, biz)).data.campaign;
  const res = await api(env, blogger, `/api/campaigns/${ad.id}/apply`, { method: 'POST', body: { message: 'Qiziqaman' } });
  const appId = res.data.application.id;

  const msg = photosTo(600).at(-1);
  assert.equal(msg.body.photo, 'stats-601');
  const geo = geoOf(msg.body.reply_markup);
  assert.equal(geo.url, undefined);
  assert.match(geo.callback_data, /^geo:[0-9a-f]{16}:601$/);

  await press(env, biz, geo.callback_data, 'so‘rov', { message_id: 5151 });
  const shot = photosTo(600).at(-1);
  assert.equal(shot.body.photo, 'geo-601');
  assert.equal(shot.body.reply_parameters.message_id, 5151);

  await press(env, biz, `ap:a:${appId}`);
  const edited = tg.calls.filter((c) => /^edit/.test(c.method) && String(c.body.chat_id) === '600').at(-1);
  assert.equal(geoOf(edited.body.reply_markup)?.callback_data, geo.callback_data);
});

test('jamoa kiritgan biznes: guruhdagi so‘rov kartasida ham hududlar tugmasi bor va ishlaydi', async () => {
  await say(env, tgUser(ADMIN), '/admin');
  const url = tg.sent(ADMIN).at(-1).body.reply_markup.inline_keyboard[0][0].url;
  const cookie = (await worker.fetch(new Request(url), env)).headers.get('set-cookie').split(';')[0];
  const post = async (path, body) =>
    (
      await worker.fetch(
        new Request(`${ORIGIN}/api/admin${path}`, {
          method: 'POST',
          headers: { cookie, 'x-ovoza-admin': '1', 'content-type': 'application/json' },
          body: JSON.stringify(body)
        }),
        env
      )
    ).json();
  const id = (await post('/businesses', { company: 'Osh Markazi', name: 'Karim', category: 'cafe', phone: '90 123 45 67', lang: 'uz', consent: true })).id;
  const ad = (
    await post(`/businesses/${id}/campaigns`, {
      title: 'Osh', category: 'cafe', value: 100000, platforms: ['Instagram'], format: '1 Reels', minFollowers: 0, days: 7, slots: 1, region: 'all'
    })
  ).id;
  const blogger = tgUser(701);
  await registerBlogger(env, blogger, { stats: true });
  await api(env, blogger, `/api/campaigns/${ad}/apply`, { method: 'POST', body: { message: 'Qiziqaman' } });

  const card = photosTo(ADMIN).at(-1);
  assert.equal(card.body.photo, 'stats-701');
  const geo = geoOf(card.body.reply_markup);
  assert.match(geo.callback_data, /^geo:[0-9a-f]{16}:701$/);

  await sendUpdate(env, {
    callback_query: {
      id: 'g1', from: tgUser(ADMIN), data: geo.callback_data,
      message: { message_id: 88, date: 0, chat: { id: -1009, type: 'supergroup' }, text: 'karta' }
    }
  });
  const shot = photosTo(-1009).at(-1);
  assert.equal(shot.body.photo, 'geo-701');
  assert.equal(shot.body.reply_parameters.message_id, 88);
});
