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

// Bloger "profile" savolida to'xtadi va 1-eslatmani oldi
async function stuckOnProfile(user = newcomer) {
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Dilnoza');
  await press(env, user, 'plat:Instagram');
  tg.clear();
  await age('users', 'updated_at', 2);
  assert.equal((await remind()).reg, 1);
  tg.clear();
}

test('chala ro‘yxat, 2-eslatma: 3 kundan keyin, bir marta, to‘xtagan savolga mos', async () => {
  await stuckOnProfile();
  // 1-eslatmadan 2 kun o'tdi — hali erta
  assert.equal(await remind(NOON + 2 * DAY), null);
  // 3 kun o'tdi
  const r = await remind(NOON + 3 * DAY);
  assert.equal(r.reg2, 1);
  assert.equal(r.reg, 0);
  const message = tg.sent(newcomer.id)[0].body;
  assert.match(message.text, /Instagram havolangizni/);
  assert.match(message.text, /@username/);
  assert.equal(message.reply_markup.inline_keyboard[0][0].callback_data, 'reg:resume');
  // Qayta yuborilmaydi
  assert.equal(await remind(NOON + 4 * DAY), null);

  tg.clear();
  await press(env, newcomer, 'reg:resume');
  const user = await env.DB.prepare('SELECT reg_step FROM users WHERE tg_id = ?1').bind(newcomer.id).first();
  assert.equal(user.reg_step, 'profile');
  assert.equal(tg.sent(newcomer.id).length, 1);
});

test('2-eslatma: yaqinda yozgan, tugatgan, rad etilgan, 1-eslatmani olmaganga yuborilmaydi', async () => {
  await stuckOnProfile();
  // Oxirgi 3 kunda botga yozgan
  await sql('UPDATE users SET updated_at = ?1', NOON + 2 * DAY);
  assert.equal(await remind(NOON + 3 * DAY), null);
  await sql('UPDATE users SET updated_at = ?1', NOON - 2 * DAY);
  // Rad etilgan
  await sql("UPDATE users SET moderation = 'rejected'");
  assert.equal(await remind(NOON + 3 * DAY), null);
  await sql('UPDATE users SET moderation = NULL');
  // Juda eski 1-eslatma (60 kundan oldin)
  await sql('UPDATE users SET reg_reminded_at = ?1', NOON - 61 * DAY);
  assert.equal(await remind(NOON), null);
  // 1-eslatma umuman bo'lmagan
  await sql('UPDATE users SET reg_reminded_at = NULL, updated_at = ?1', NOON - 30 * DAY);
  assert.equal(await remind(NOON), null);
  // Ro'yxatni tugatgan
  await sql("UPDATE users SET reg_reminded_at = ?1, reg_step = 'done'", NOON - 5 * DAY);
  assert.equal(await remind(NOON), null);
  // Hammasi joyida bo'lsa — yuboriladi (tekshiruvning o'zi to'g'riligi)
  await sql("UPDATE users SET reg_step = 'profile'");
  assert.equal((await remind(NOON)).reg2, 1);
});

test('2-eslatma: matn har savolga mos, ruscha ham', async () => {
  await stuckOnProfile();
  const cases = [
    ['stats', 'uz', /Keyinroq yuboraman/],
    ['phone', 'uz', /Raqamni yuborish/],
    ['role', 'uz', /bloger yoki biznes/],
    ['niche', 'uz', /Bir necha savol qoldi/],
    ['stats', 'ru', /Отправлю позже/]
  ];
  let ts = NOON + 3 * DAY;
  for (const [step, lang, re] of cases) {
    tg.clear();
    await sql('UPDATE users SET reg_step = ?1, lang = ?2, reg_reminded2_at = NULL, updated_at = ?3', step, lang, NOON - 2 * DAY);
    assert.equal((await remind(ts)).reg2, 1, step);
    assert.match(tg.sent(newcomer.id)[0].body.text, re, step);
    ts += 60;
  }
});

test('2-eslatma: bloklagan bo‘lsa qayta urinilmaydi, "kuting" bo‘lsa keyin yuboriladi', async () => {
  await stuckOnProfile();
  tg.failChat(newcomer.id, 429, 'Too Many Requests');
  await remind(NOON + 3 * DAY);
  tg.unfailChat(newcomer.id);
  assert.equal((await remind(NOON + 3 * DAY + 60)).reg2, 1);

  await sql('UPDATE users SET reg_reminded2_at = NULL');
  tg.failChat(newcomer.id, 403);
  assert.equal((await remind(NOON + 3 * DAY + 120)).skipped, 1);
  assert.equal(await remind(NOON + 3 * DAY + 180), null);
});

test('2-eslatma navbatda oxirgi: chegara avval boshqa eslatmalarga ketadi', async () => {
  await stuckOnProfile();
  await sql('UPDATE users SET reg_reminded_at = ?1, updated_at = ?1', NOON - 3 * DAY);
  // Yangi chala ro'yxat: 1-eslatma kutmoqda
  await say(env, tgUser(301), '/start');
  await sql('UPDATE users SET updated_at = ?1 WHERE tg_id = 301', NOON - 2 * DAY);
  tg.clear();
  const first = await remind(NOON, { limit: 1 });
  assert.deepEqual([first.reg, first.reg2], [1, 0]);
  const second = await remind(NOON + 60, { limit: 1 });
  assert.deepEqual([second.reg, second.reg2], [0, 1]);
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
