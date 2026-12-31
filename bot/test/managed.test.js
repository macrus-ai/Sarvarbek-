// Jamoa admin paneldan kiritgan biznes (src/managed.js): kiritish, vazifa, so'rov, natija va egasiga topshirish

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { isManagedId } from '../src/util.js';
import {
  JPEG, ORIGIN, api, createEnv, fakeTelegram, getImage, press, registerBlogger, registerBusiness, runCron, say, sendUpdate, sendVideo, tgUser
} from './helpers.js';

const ADMIN = 999;
const GROUP = -1005;
const blogger = tgUser(200, { username: 'dilnoza' });
const owner = tgUser(300, { username: 'egasi', first_name: 'Olim' });
let tg;
let env;
let cookie;

beforeEach(async () => {
  tg = fakeTelegram();
  env = createEnv();
  await say(env, tgUser(ADMIN), '/admin');
  const url = tg.sent(ADMIN).at(-1).body.reply_markup.inline_keyboard[0][0].url;
  cookie = (await worker.fetch(new Request(url), env)).headers.get('set-cookie').split(';')[0];
});
afterEach(() => tg.restore());

async function panel(path, { method = 'GET', body, raw } = {}) {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/api/admin${path}`, {
      method,
      headers: { cookie, 'x-ovoza-admin': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: raw || (body ? JSON.stringify(body) : undefined)
    }),
    env
  );
  return { status: res.status, data: await res.json() };
}
const post = (path, body) => panel(path, { method: 'POST', body });

const BIZ = { company: 'Osh Markazi', name: 'Karim', category: 'cafe', phone: '90 123 45 67', lang: 'uz', consent: true };
const AD = {
  title: 'Ikki kishilik osh', category: 'cafe', value: 100000, platforms: ['Instagram'], format: '1 Reels',
  minFollowers: 0, days: 7, slots: 1, region: 'all'
};

async function managedWithAd() {
  const id = (await post('/businesses', BIZ)).data.id;
  const ad = (await post(`/businesses/${id}/campaigns`, AD)).data.id;
  return { id, ad };
}

const apply = async (ad, who = blogger) =>
  (await api(env, who, `/api/campaigns/${ad}/apply`, { method: 'POST', body: { message: 'Qiziqaman' } })).data.application.id;

const pressInGroup = (from, data, chatId = GROUP) =>
  sendUpdate(env, {
    callback_query: {
      id: 'g1', from, data,
      message: { message_id: 77, date: 0, chat: { id: chatId, type: 'supergroup' }, text: 'karta' }
    }
  });
const bindGroup = () => env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('chat_ads', ?1, 0)").bind(String(GROUP)).run();

// Jamoa kiritgan biznesning ichki id'siga hech narsa yuborilmasligi kerak
const noManagedMessages = () => assert.deepEqual(tg.calls.filter((c) => isManagedId(Number(c.body.chat_id))), []);

test('biznes kiritish: tekshiruvlar, rozilik majburiy, bir telefon ikki marta kiritilmaydi', async () => {
  const bad = await post('/businesses', { ...BIZ, company: 'A', phone: '123', category: 'yoq', consent: false });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.fields.sort(), ['category', 'company', 'consent', 'phone']);
  assert.deepEqual((await post('/businesses', { ...BIZ, consent: undefined })).data.fields, ['consent']);

  const created = await post('/businesses', BIZ);
  assert.equal(created.status, 201);
  assert.ok(isManagedId(created.data.id));
  const { user } = (await panel(`/users/${created.data.id}`)).data;
  assert.equal(user.managed, true);
  assert.equal(user.moderation, 'approved');
  assert.equal(user.company, 'Osh Markazi');
  assert.match(user.phone, /90 123 45 67/);

  const twice = await post('/businesses', { ...BIZ, company: 'Boshqa' });
  assert.equal(twice.status, 409);
  assert.equal(twice.data.error, 'duplicate_phone');
  assert.equal(twice.data.company, 'Osh Markazi');

  assert.equal((await panel(`/businesses/${created.data.id}`, { method: 'PATCH', body: { ...BIZ, name: 'Salim' } })).status, 200);
  assert.equal((await panel('/users?role=managed')).data.users[0].name, 'Salim');

  // Kirmagan odam qila olmaydi
  cookie = '';
  assert.equal((await post('/businesses', { ...BIZ, phone: '901112233' })).status, 401);
});

test('oddiy biznesni panel orqali jamoa nomidan boshqarib bo‘lmaydi', async () => {
  const biz = tgUser(100);
  await registerBusiness(env, biz);
  await registerBlogger(env, blogger);
  const c = (await api(env, biz, '/api/campaigns', { method: 'POST', body: AD })).data.campaign;
  await post(`/campaigns/${c.id}/moderation`, { action: 'approve' });
  const appId = await apply(c.id);
  for (const [path, body] of [
    ['/businesses/100/claim', {}],
    [`/applications/${appId}/decision`, { decision: 'accept' }]
  ]) {
    const res = await post(path, body);
    assert.equal(res.status, 409, path);
    assert.equal(res.data.error, 'not_managed');
  }
  assert.equal((await panel('/businesses/100', { method: 'PATCH', body: BIZ })).data.error, 'not_managed');
});

test('o‘zi joylagan biznes vazifasiga admin rasm qo‘yadi va almashtiradi, moderatsiya holati o‘zgarmaydi', async () => {
  const biz = tgUser(100);
  await registerBusiness(env, biz);
  const c = (await api(env, biz, '/api/campaigns', { method: 'POST', body: AD })).data.campaign;
  const put = () => panel(`/campaigns/${c.id}/image`, { method: 'PUT', raw: JPEG });
  const read = async () => (await panel(`/campaigns/${c.id}`)).data.campaign;
  assert.equal((await read()).image, null);
  assert.equal((await put()).status, 200);
  assert.equal(Number(tg.last('sendPhoto').body.chat_id), ADMIN);
  const first = await read();
  assert.ok(first.image.url);
  assert.equal((await put()).status, 200);
  const second = await read();
  assert.ok(second.image.url);
  assert.notEqual(second.image.url, first.image.url);
  assert.equal(second.moderation, 'pending');
});

test('o‘zi ro‘yxatdan o‘tgan biznes nomidan vazifa: darhol chiqadi, biznes va bloger xabar oladi', async () => {
  await registerBlogger(env, blogger);
  await registerBusiness(env, tgUser(100));
  tg.clear();
  const res = await post('/businesses/100/campaigns', AD);
  assert.equal(res.status, 201);
  assert.match(tg.sent(100).at(-1).body.text, /nomingizdan «Ikki kishilik osh»/);
  const { campaign } = (await panel(`/campaigns/${res.data.id}`)).data;
  assert.equal(campaign.moderation, 'approved');
  assert.equal(campaign.managed, false);
  await runCron(env);
  assert.ok(tg.calls.some((c) => Number(c.body.chat_id) === 200 && /Ikki kishilik osh/.test(c.body.caption || c.body.text || '')));
});

test('nomidan vazifa: sinov chegarasi saqlanadi; bloger, noma’lum va bloklangan biznesga joylanmaydi', async () => {
  await registerBlogger(env, blogger);
  await registerBusiness(env, tgUser(100), { paid: false });
  for (let i = 0; i < 2; i++) assert.equal((await post('/businesses/100/campaigns', AD)).status, 201);
  assert.equal((await post('/businesses/100/campaigns', AD)).data.error, 'trial_ads_used');
  for (const id of [200, 12345]) assert.equal((await post(`/businesses/${id}/campaigns`, AD)).status, 404);
  await post('/users/100/moderation', { action: 'block' });
  assert.equal((await post('/businesses/100/campaigns', AD)).data.error, 'forbidden');
});

test('vazifa darhol tasdiqlangan: mos blogerga xabar boradi, rasm adminning chatiga yuklanadi', async () => {
  await registerBlogger(env, blogger);
  const { id, ad } = await managedWithAd();
  assert.match(tg.sent(ADMIN).at(-1).body.text, /#Yangi_elon[\s\S]*Osh Markazi \(Karim\)/);
  const img = await panel(`/campaigns/${ad}/image`, { method: 'PUT', raw: JPEG });
  assert.equal(img.status, 200);
  assert.equal(Number(tg.last('sendPhoto').body.chat_id), ADMIN);
  const { campaign } = (await panel(`/campaigns/${ad}`)).data;
  assert.equal(campaign.moderation, 'approved');
  assert.equal(campaign.managed, true);
  assert.equal((await getImage(env, campaign.image.url)).status, 200);

  tg.clear();
  await runCron(env);
  assert.ok(tg.calls.some((c) => Number(c.body.chat_id) === 200 && /Ikki kishilik osh/.test(c.body.caption || c.body.text || '')));

  // Tahrirlash, yopish, bloklash: biznesga xabar yuborishga urinilmaydi
  assert.equal((await panel(`/campaigns/${ad}`, { method: 'PATCH', body: { ...AD, slots: 3 } })).status, 200);
  assert.equal((await post(`/campaigns/${ad}/close`, {})).status, 200);
  assert.equal((await post(`/users/${id}/moderation`, { action: 'block' })).status, 200);
  assert.equal((await post(`/businesses/${id}/campaigns`, AD)).data.error, 'forbidden');
  noManagedMessages();
});

test('so‘rov guruhga keladi, panelda qabul qilinadi: blogerga biznes telefoni boradi', async () => {
  await bindGroup();
  await registerBlogger(env, blogger);
  const { ad } = await managedWithAd();
  tg.clear();
  const appId = await apply(ad);
  const card = tg.sent(GROUP).at(-1).body;
  assert.match(card.text, /#Jamoa_biznesi[\s\S]*Osh Markazi[\s\S]*Dilnoza/);
  assert.doesNotMatch(card.text, /93 555 66 77/); // bloger telefoni qabul qilingach ko'rinadi
  const buttons = card.reply_markup.inline_keyboard.flat();
  assert.deepEqual(buttons.map((b) => b.callback_data), [`mp:a:${appId}`, `mp:r:${appId}`]);

  const list = (await panel('/applications?status=team')).data;
  assert.equal(list.total, 1);
  assert.equal(list.applications[0].managed, true);
  assert.equal((await panel('/stats')).data.teamApplications, 1);

  assert.equal((await post(`/applications/${appId}/decision`, { decision: 'accept' })).status, 200);
  const msg = tg.sent(200).at(-1).body.text;
  assert.match(msg, /qabul qilindi[\s\S]*Karim[\s\S]*90 123 45 67/);
  assert.doesNotMatch(msg, /tg:\/\/user/); // mavjud bo'lmagan Telegramga havola berilmaydi
  // Guruhdagi karta yangilanadi: bloger kontakti bilan
  assert.match(tg.last('editMessageText').body.text, /Osh Markazi[\s\S]*Qabul qilindi[\s\S]*93 555 66 77/);
  assert.equal((await post(`/applications/${appId}/decision`, { decision: 'reject' })).data.error, 'already_decided');
  assert.equal((await panel('/stats')).data.teamApplications, 0);

  const mine = (await api(env, blogger, '/api/my/applications')).data.applications[0];
  assert.match(mine.contact.phone, /90 123 45 67/);
  noManagedMessages();
});

test('guruhdagi tugmalar: so‘rov va natija; begona odam bosa olmaydi', async () => {
  await bindGroup();
  await registerBlogger(env, blogger);
  const { ad } = await managedWithAd();
  const appId = await apply(ad);
  await pressInGroup(tgUser(555), `mp:a:${appId}`, -777); // boshqa guruh
  assert.equal((await panel('/applications?status=pending')).data.total, 1);
  await press(env, blogger, `mp:a:${appId}`); // bloger o'zini o'zi qabul qila olmaydi
  assert.equal((await panel('/applications?status=pending')).data.total, 1);
  await pressInGroup(tgUser(555), `mp:a:${appId}`);
  assert.equal((await panel('/applications?status=accepted')).data.total, 1);

  await api(env, blogger, `/api/applications/${appId}/result`, { method: 'POST', body: { postUrl: 'https://instagram.com/reel/A1' } });
  const card = tg.sent(GROUP).at(-1).body;
  assert.match(card.text, /#Jamoa_biznesi[\s\S]*instagram\.com\/reel\/A1/);
  assert.equal(card.reply_markup.inline_keyboard[0][0].callback_data, `mr:c:${appId}`);
  assert.equal((await panel('/applications?status=team')).data.applications[0].result.status, 'submitted');

  await press(env, blogger, `mr:c:${appId}`);
  assert.equal((await panel('/applications?status=team')).data.total, 1);
  await pressInGroup(tgUser(555), `mr:c:${appId}`);
  assert.equal((await panel('/applications')).data.applications[0].result.status, 'confirmed');
  noManagedMessages();
});

test('UGC video fayli: jamoa biznesida video va karta guruhga keladi, guruhda qayta olinadi', async () => {
  await bindGroup();
  await registerBlogger(env, blogger);
  const id = (await post('/businesses', BIZ)).data.id;
  const ad = (await post(`/businesses/${id}/campaigns`, { ...AD, contentMode: 'ugc', usageMonths: 3 })).data.id;
  const appId = (await api(env, blogger, `/api/campaigns/${ad}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application.id;
  await pressInGroup(tgUser(555), `mp:a:${appId}`);
  tg.clear();
  await sendVideo(env, blogger, 'TEAMVID', { caption: 'tayyor' });

  const videos = () => tg.calls.filter((c) => c.method === 'sendVideo');
  assert.deepEqual(videos().map((c) => [c.body.chat_id, c.body.video]), [[GROUP, 'TEAMVID']]);
  const card = tg.sent(GROUP).at(-1).body;
  assert.match(card.text, /#Jamoa_biznesi[\s\S]*Video yuqoridagi xabarda/);
  assert.equal(typeof card.reply_parameters.message_id, 'number');
  assert.deepEqual(card.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), [`mr:c:${appId}`, `mr:d:${appId}`, `uv:g:${appId}`]);
  // Panelda: video botda (havola yo'q, file_id chiqmaydi)
  const listed = await panel('/applications?status=team');
  assert.equal(listed.data.applications[0].result.video, true);
  assert.doesNotMatch(JSON.stringify(listed.data), /TEAMVID/);

  // Guruh a'zosi videoni guruhda qayta oladi; bloger shaxsiy chatda ololmaydi
  tg.clear();
  await pressInGroup(tgUser(555), `uv:g:${appId}`);
  assert.deepEqual(videos().map((c) => c.body.chat_id), [GROUP]);
  tg.clear();
  await press(env, blogger, `uv:g:${appId}`);
  await pressInGroup(tgUser(555), `uv:g:${appId}`, -777); // boshqa guruh
  assert.deepEqual(videos(), []);

  await pressInGroup(tgUser(555), `mr:c:${appId}`);
  assert.equal((await panel('/applications')).data.applications[0].result.status, 'confirmed');
  noManagedMessages();
});

test('natija panelda: muammo, keyin tasdiqlash biznes fikri bilan', async () => {
  await registerBlogger(env, blogger);
  const { ad } = await managedWithAd();
  const appId = await apply(ad);
  await post(`/applications/${appId}/decision`, { decision: 'accept' });
  assert.equal((await post(`/applications/${appId}/result`, { decision: 'confirm' })).data.error, 'result_missing');
  const submit = () => api(env, blogger, `/api/applications/${appId}/result`, { method: 'POST', body: { postUrl: 'https://instagram.com/reel/A1' } });
  await submit();
  assert.equal((await post(`/applications/${appId}/result`, { decision: 'dispute', note: 'Manzil yo‘q' })).status, 200);
  assert.match(tg.sent(200).at(-1).body.text, /Manzil yo‘q/);
  await submit();
  assert.equal((await post(`/applications/${appId}/result`, { decision: 'confirm', review: 'Zo‘r', rating: '5' })).status, 200);
  const r = (await panel('/applications')).data.applications[0].result;
  assert.deepEqual([r.status, r.review, r.rating], ['confirmed', 'Zo‘r', 5]);
  noManagedMessages();
});

async function claimToken(id) {
  const { link } = (await post(`/businesses/${id}/claim`, {})).data;
  const m = link.match(/^https:\/\/t\.me\/ovoza_test_bot\?start=(claim-([0-9a-f]{32}))$/);
  assert.ok(m, link);
  return { payload: m[1], token: m[2] };
}

test('topshirish: biznes, vazifa, so‘rov va keys manzili egasiga o‘tadi, havola bir martalik', async () => {
  await bindGroup();
  await registerBlogger(env, blogger);
  const { id, ad } = await managedWithAd();
  const appId = await apply(ad);
  await env.DB.prepare("UPDATE users SET public_id = 'abcdefghij' WHERE tg_id = ?1").bind(id).run();
  const old = await claimToken(id);
  const { payload, token } = await claimToken(id);

  // Yangi havola eskisini bekor qiladi; ko'rishning o'zi hech narsani o'tkazmaydi
  await say(env, owner, `/start ${old.payload}`);
  assert.match(tg.sent(300).at(-1).body.text, /eskirgan/);
  await say(env, owner, `/start ${payload}`);
  const preview = tg.sent(300).at(-1).body;
  assert.match(preview.text, /Osh Markazi/);
  assert.equal(preview.reply_markup.inline_keyboard[0][0].callback_data, `clm:y:${token}`);
  assert.equal((await panel(`/users/${id}`)).status, 200);

  await press(env, owner, `clm:y:${token}`);
  assert.match(tg.sent(300).at(-1).body.text, /Osh Markazi<\/b> endi sizniki[\s\S]*Vazifalar: 1 ta[\s\S]*kutayotganlar: 1 ta/);
  assert.ok(tg.calls.some((c) => c.method === 'sendMessage' && /egasiga topshirildi/.test(c.body.text)));
  assert.equal((await panel(`/users/${id}`)).status, 404);
  const { user, campaigns } = (await panel('/users/300')).data;
  assert.deepEqual([user.role, user.company, user.moderation, user.managed], ['business', 'Osh Markazi', 'approved', false]);
  assert.deepEqual(campaigns.map((c) => c.id), [ad]);
  assert.equal((await env.DB.prepare('SELECT public_id FROM users WHERE tg_id = 300').first()).public_id, 'abcdefghij');

  // Endi jamoa emas, egasi javob beradi; bloger kontakti guruhga yozilmaydi
  assert.equal((await post(`/applications/${appId}/decision`, { decision: 'accept' })).data.error, 'not_managed');
  tg.clear();
  await pressInGroup(tgUser(555), `mp:a:${appId}`);
  assert.match(tg.last('answerCallbackQuery').body.text, /egasi o‘zi/);
  const res = await api(env, owner, `/api/applications/${appId}/decision`, { method: 'POST', body: { decision: 'accept' } });
  assert.equal(res.status, 200);
  assert.deepEqual(tg.calls.filter((c) => Number(c.body.chat_id) === GROUP), []);

  // Ikkinchi odam ishlata olmaydi
  await press(env, tgUser(301), `clm:y:${token}`);
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan/);
});

test('topshirish: o‘zi ro‘yxatdan o‘tgan biznesga vazifalar qo‘shiladi, ma’lumotlari saqlanadi', async () => {
  await registerBusiness(env, owner, { company: 'Asl nomi', approve: false });
  const { id, ad } = await managedWithAd();
  const { token } = await claimToken(id);
  await press(env, owner, `clm:y:${token}`);
  const { user, campaigns } = (await panel('/users/300')).data;
  assert.equal(user.company, 'Asl nomi');
  assert.equal(user.moderation, 'approved');
  assert.deepEqual(campaigns.map((c) => c.id), [ad]);
});

test('topshirish rad etiladi: bloger, bloklangan akkaunt, bloklangan biznes, eskirgan havola', async () => {
  const { id } = await managedWithAd();
  const { token, payload } = await claimToken(id);
  const still = async () => assert.equal((await panel(`/users/${id}`)).status, 200);

  await registerBlogger(env, blogger);
  await press(env, blogger, `clm:y:${token}`);
  await say(env, blogger, `/start ${payload}`);
  assert.match(tg.sent(200).at(-1).body.text, /bloger sifatida/);
  await still();

  await registerBusiness(env, owner);
  await post('/users/300/moderation', { action: 'block' });
  await press(env, owner, `clm:y:${token}`);
  await still();

  await post(`/users/${id}/moderation`, { action: 'block' });
  await press(env, tgUser(302), `clm:y:${token}`);
  await still();
  await post(`/users/${id}/moderation`, { action: 'approve' });

  await env.DB.prepare('UPDATE business_claims SET expires_at = 1').run();
  await press(env, tgUser(302), `clm:y:${token}`);
  await still();
});

test('o‘chirish: biznes, vazifa va topshirish havolasi o‘chadi; Excel’da jamoa belgisi bor', async () => {
  const { id, ad } = await managedWithAd();
  const { token } = await claimToken(id);
  assert.equal((await panel('/export/users')).data.rows.find((r) => r.id === id).managed, true);
  assert.equal((await panel(`/users/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await panel(`/campaigns/${ad}`)).status, 404);
  await press(env, owner, `clm:y:${token}`);
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan/);
  noManagedMessages();
});
