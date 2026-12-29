// Bloger video uslubi: ro'yxatdan o'tishdagi savol, tahrir, biznesga "AI video" belgisi, moderator tuzatishi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ORIGIN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say, tgUser } from './helpers.js';
import worker from '../src/index.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const row = async (id) => ({ ...(await env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first()) });
const lastText = (id) => {
  const b = tg.sent(id).at(-1).body;
  return b.text ?? b.caption;
};

test('javob saqlanadi, xulosa va moderatsiya kartasida ko‘rinadi', async () => {
  await registerBlogger(env, tgUser(900), { video: 'ai', approve: false });
  assert.equal((await row(900)).video_style, 'ai');
  assert.match(lastText(900), /🎬 Video: AI yordamida/);
  const all = tg.calls.map((c) => c.body?.text || c.body?.caption || '');
  assert.ok(all.some((x) => x.includes('#Yangi_bloger') && x.includes('🎬 Video: AI yordamida')));
});

test('noto‘g‘ri yoki eskirgan tugma javobni o‘zgartirmaydi', async () => {
  const user = tgUser(901);
  await registerBlogger(env, user);
  await press(env, user, 'vst:ai'); // savol berilmagan
  assert.equal((await row(901)).video_style, 'self');
  await press(env, user, 'edit:video');
  await press(env, user, 'vst:robot');
  assert.deepEqual([(await row(901)).video_style, (await row(901)).edit_step], ['self', 'video:video_style']);
});

test('tasdiqlangan bloger uslubini menyudan o‘zgartiradi, tasdig‘i qoladi', async () => {
  const user = tgUser(902);
  await registerBlogger(env, user);
  await press(env, user, 'edit:video');
  assert.match(lastText(902), /qanday tayyorlaysiz/);
  await press(env, user, 'vst:both');
  const u = await row(902);
  assert.deepEqual([u.video_style, u.edit_step, u.moderation], ['both', null, 'approved']);
});

test('biznes belgini xabarda va ilovada ko‘radi; jonli va javobsiz blogerda belgi yo‘q', async () => {
  const biz = tgUser(910);
  await registerBusiness(env, biz);
  const c = (await createCampaign(env, biz, { minFollowers: 0, region: 'all', slots: 5 })).data.campaign;
  const cases = [
    [911, 'self', null],
    [912, 'ai', '✨ AI video'],
    [913, 'both', '✨ Jonli va AI video'],
    [914, null, null]
  ];
  for (const [id, style, badge] of cases) {
    await registerBlogger(env, tgUser(id), { video: style || 'self' });
    if (!style) await env.DB.prepare('UPDATE users SET video_style = NULL WHERE tg_id = ?1').bind(id).run();
    const res = await api(env, tgUser(id), `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { message: 'Salom' } });
    assert.ok(res.data.application, JSON.stringify(res.data));
    const text = lastText(910);
    assert.match(text, /Yangi so‘rov/);
    if (badge) assert.ok(text.includes(badge), text);
    else assert.doesNotMatch(text, /✨|AI/);
  }
  const { requests } = (await api(env, biz, '/api/requests')).data;
  assert.deepEqual(
    Object.fromEntries(requests.map((r) => [r.blogger.id, r.blogger.videoStyle])),
    { 911: 'self', 912: 'ai', 913: 'both', 914: null }
  );
});

test('moderator admin panelda uslubni tuzatadi: faqat bloger va to‘g‘ri qiymat', async () => {
  await registerBlogger(env, tgUser(920));
  await registerBusiness(env, tgUser(921));
  await say(env, tgUser(999), '/admin');
  const url = tg.sent(999).at(-1).body.reply_markup.inline_keyboard[0][0].url;
  const cookie = (await worker.fetch(new Request(url), env)).headers.get('set-cookie').split(';')[0];
  const set = (id, style, headers = { cookie }) =>
    worker.fetch(
      new Request(`${ORIGIN}/api/admin/users/${id}/video-style`, {
        method: 'POST',
        headers: { ...headers, 'x-ovoza-admin': '1', 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ style })
      }),
      env
    );
  assert.equal((await set(920, 'ai')).status, 200);
  assert.equal((await row(920)).video_style, 'ai');
  assert.equal((await set(920, 'robot')).status, 400);
  assert.equal((await set(921, 'ai')).status, 404);
  assert.equal((await set(920, 'self', {})).status, 401);
  assert.equal((await row(920)).video_style, 'ai');
  assert.equal((await set(920, null)).status, 200);
  assert.equal((await row(920)).video_style, null);
});
