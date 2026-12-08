// Avtomatik eslatmalar (src/reminders.js)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { runReminders } from '../src/reminders.js';
import { createTelegram } from '../src/telegram.js';
import { isManagedId } from '../src/util.js';
import {
  ORIGIN, TOKEN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say, tgUser
} from './helpers.js';

const DAY = 86400;
// Bugun Toshkent vaqti bilan 12:00 (07:00 UTC)
const NOON = Math.floor(Date.now() / 1000 / DAY) * DAY + 7 * 3600;

const business = tgUser(100);
const blogger = tgUser(200);
const blogger2 = tgUser(201);
const newcomer = tgUser(300);
let tg;
let env;

beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const remind = (ts = NOON, opts = {}) =>
  runReminders({ env, db: env.DB, tg: createTelegram(TOKEN), origin: ORIGIN }, { ts, ...opts });

const sql = (q, ...args) => env.DB.prepare(q).bind(...args).run();
const age = (table, column, days) => sql(`UPDATE ${table} SET ${column} = ?1`, NOON - days * DAY);

const apply = async (campaignId, who = blogger) =>
  (await api(env, who, `/api/campaigns/${campaignId}/apply`, { method: 'POST', body: {} })).data.application.id;

async function setup() {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const campaign = (await createCampaign(env, business)).data.campaign;
  const appId = await apply(campaign.id);
  tg.clear();
  return { campaign, appId };
}

const accept = (appId) =>
  api(env, business, `/api/applications/${appId}/decision`, { method: 'POST', body: { decision: 'accept' } });

const submit = (appId) =>
  api(env, blogger, `/api/applications/${appId}/result`, {
    method: 'POST',
    body: { postUrl: 'https://www.instagram.com/reel/ABC123/' }
  });

test('javobsiz so‘rovlar: biznesga bitta xabar, faqat bir marta', async () => {
  const { campaign } = await setup();
  await registerBlogger(env, blogger2);
  await apply(campaign.id, blogger2);
  tg.clear();

  assert.equal(await remind(), null, 'yangi so‘rovga eslatma yo‘q');
  await age('applications', 'created_at', 3);
  assert.equal((await remind()).pending, 1);
  assert.equal(tg.sent(business.id).length, 1);
  assert.match(tg.sent(business.id)[0].body.text, /2 ta so‘rov/);
  assert.equal(await remind(NOON + 60), null);
  assert.equal(tg.sent(business.id).length, 1);
});

test('tunda yuborilmaydi, juda eski yozuvlarga ham yuborilmaydi', async () => {
  await setup();
  await age('applications', 'created_at', 3);
  assert.equal(await remind(NOON + 11 * 3600), null, '23:00 Toshkent');
  await age('applications', 'created_at', 20);
  assert.equal(await remind(), null);
  assert.equal(tg.sent(business.id).length, 0);
});

test('muddat o‘tdi, natija yo‘q: blogerga eslatma', async () => {
  const { appId } = await setup();
  await accept(appId);
  tg.clear();

  await age('applications', 'accepted_at', 6); // muddat 7 kun
  assert.equal(await remind(), null);
  await age('applications', 'accepted_at', 8);
  assert.equal((await remind()).post, 1);
  assert.match(tg.sent(blogger.id)[0].body.text, /muddati o‘tdi/);
  assert.equal(await remind(NOON + 60), null);
});

test('tekshirilmagan natija: biznesga tugmalar bilan; qayta yuborilsa yana eslatiladi', async () => {
  const { appId } = await setup();
  await accept(appId);
  await submit(appId);
  tg.clear();

  await age('applications', 'result_at', 4);
  assert.equal((await remind()).review, 1);
  const buttons = tg.sent(business.id)[0].body.reply_markup.inline_keyboard[0].map((b) => b.callback_data);
  assert.deepEqual(buttons, [`rs:c:${appId}`, `rs:d:${appId}`]);
  assert.equal(await remind(NOON + 60), null);

  // Natija keyinroq qayta yuborildi va yana 3 kun tekshirilmadi
  await sql('UPDATE applications SET result_at = ?1', NOON + DAY);
  assert.equal((await remind(NOON + 5 * DAY)).review, 1);
});

test('chala ro‘yxat: eslatma va to‘xtagan savoldan davom etish', async () => {
  await say(env, newcomer, '/start');
  await press(env, newcomer, 'lang:uz');
  await press(env, newcomer, 'role:business');
  await say(env, newcomer, 'Aziz');
  tg.clear();

  await age('users', 'updated_at', 2);
  assert.equal((await remind()).reg, 1);
  const message = tg.sent(newcomer.id)[0].body;
  assert.equal(message.reply_markup.inline_keyboard[0][0].callback_data, 'reg:resume');
  assert.equal(await remind(NOON + 60), null);

  tg.clear();
  await press(env, newcomer, 'reg:resume');
  const user = await env.DB.prepare('SELECT reg_step FROM users WHERE tg_id = ?1').bind(newcomer.id).first();
  assert.equal(user.reg_step, 'company');
  assert.equal(tg.sent(newcomer.id).length, 1);
});

test('Telegram "kuting" desa keyin qayta yuboriladi, bloklaganga qayta urinilmaydi', async () => {
  await setup();
  await age('applications', 'created_at', 3);
  tg.failChat(business.id, 429, 'Too Many Requests');
  await remind();
  tg.unfailChat(business.id);
  assert.equal((await remind(NOON + 60)).pending, 1);

  await sql('UPDATE applications SET pending_reminded_at = NULL');
  tg.failChat(business.id, 403);
  assert.equal((await remind(NOON + 120)).skipped, 1);
  assert.equal(await remind(NOON + 180), null);
});

test('bitta ishga tushishda chegara bor', async () => {
  for (const id of [301, 302, 303]) await say(env, tgUser(id), '/start');
  tg.clear();
  await age('users', 'updated_at', 2);
  assert.equal((await remind(NOON, { limit: 2 })).reg, 2);
  assert.equal((await remind(NOON + 60, { limit: 2 })).reg, 1);
});

test('jamoa kiritgan biznes: eslatma jamoaga boradi, ichki id ga emas', async () => {
  await say(env, tgUser(999), '/admin');
  const url = tg.sent(999).at(-1).body.reply_markup.inline_keyboard[0][0].url;
  const cookie = (await worker.fetch(new Request(url), env)).headers.get('set-cookie').split(';')[0];
  const post = async (path, body) =>
    (await worker.fetch(
      new Request(`${ORIGIN}/api/admin${path}`, {
        method: 'POST',
        headers: { cookie, 'x-ovoza-admin': '1', 'content-type': 'application/json' },
        body: JSON.stringify(body)
      }),
      env
    )).json();
  const { id } = await post('/businesses', {
    company: 'Osh Markazi', name: 'Karim', category: 'cafe', phone: '90 123 45 67', lang: 'uz', consent: true
  });
  const ad = await post(`/businesses/${id}/campaigns`, {
    title: 'Ikki kishilik osh', category: 'cafe', value: 100000, platforms: ['Instagram'], format: '1 Reels',
    minFollowers: 0, days: 7, slots: 1, region: 'all'
  });
  await registerBlogger(env, blogger);
  await apply(ad.id);
  tg.clear();

  await age('applications', 'created_at', 3);
  assert.equal((await remind()).pending, 1);
  assert.match(tg.sent(999)[0].body.text, /Osh Markazi/);
  assert.deepEqual(tg.calls.filter((c) => isManagedId(Number(c.body.chat_id))), []);
});
