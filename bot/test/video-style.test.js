// Bloger video uslubi: ro'yxatdan o'tishdagi savol, tahrir, biznesga "AI video" belgisi, moderator tuzatishi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ORIGIN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, say, tgUser } from './helpers.js';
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
    const res = await api(env, tgUser(id), `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { message: 'Salom' } });
    assert.ok(res.data.application, JSON.stringify(res.data));
    const text = lastText(910);
    assert.match(text, /Yangi so‘rov/);
    if (badge) assert.ok(text.includes(badge), text);
    else assert.doesNotMatch(text, /✨|AI/);
    // Savol qo'shilishidan oldin yuborilgan so'rov
    if (!style) await env.DB.prepare('UPDATE users SET video_style = NULL WHERE tg_id = ?1').bind(id).run();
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

const clearStyle = (id) => env.DB.prepare('UPDATE users SET video_style = NULL WHERE tg_id = ?1').bind(id).run();
const go = () => env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('video_style_notice', 'go', 0)").run();
const asked = (id) => tg.sent(id).filter((c) => /Videolaringizni qanday|Как вы создаёте/.test(c.body.text || '')).length;

test('/videosavol: namuna faqat adminga, soni bilan; tugmasi saqlamaydi va cron hech kimga yubormaydi', async () => {
  await registerBlogger(env, tgUser(930));
  await registerBlogger(env, tgUser(931), { lang: 'ru' });
  await clearStyle(930);
  await clearStyle(931);
  tg.clear();
  await say(env, tgUser(930), '/videosavol'); // admin emas
  assert.equal(asked(930), 0);
  await say(env, tgUser(999), '/videosavol');
  assert.equal(asked(999), 2);
  assert.match(lastText(999), /blogerlar: <b>2<\/b> \(o‘zbekcha 1, ruscha 1\)[\s\S]*boshlanmagan/);
  await press(env, tgUser(930), 'vsq:ai:t');
  assert.equal((await row(930)).video_style, null);
  await runCron(env);
  assert.deepEqual([asked(930), asked(931)], [0, 0]);
});

test('savol yoqilsa: faqat javobsiz tasdiqlangan blogerga, o‘z tilida, bir marta; javob kartasiz saqlanadi', async () => {
  await registerBlogger(env, tgUser(940));
  await registerBlogger(env, tgUser(941), { lang: 'ru' });
  await registerBlogger(env, tgUser(942)); // javob bergan
  await registerBlogger(env, tgUser(943), { approve: false });
  for (const id of [940, 941, 943]) await clearStyle(id);
  tg.clear();
  await go();
  await runCron(env);
  await runCron(env);
  assert.deepEqual([940, 941, 942, 943].map(asked), [1, 1, 0, 0]);
  assert.match(tg.sent(941).at(-1).body.text, /Как вы создаёте/);

  tg.clear();
  await press(env, tgUser(940), 'vsq:ai');
  assert.equal((await row(940)).video_style, 'ai');
  assert.match(lastText(940), /saqlandi/);
  assert.equal(tg.sent(999).length, 0); // jamoaga karta yo'q
  await press(env, tgUser(940), 'vsq:self'); // eski xabar belgilangan uslubni o'zgartirmaydi
  assert.equal((await row(940)).video_style, 'ai');
});

test('uslubi so‘ralmagan bloger so‘rovda javob beradi: saqlanadi, biznes belgini ko‘radi, keyin so‘ralmaydi', async () => {
  const biz = tgUser(950);
  const blogger = tgUser(951);
  await registerBusiness(env, biz);
  await registerBlogger(env, blogger);
  const c1 = (await createCampaign(env, biz)).data.campaign;
  const c2 = (await createCampaign(env, biz)).data.campaign;
  await clearStyle(951);
  const apply = (c, body = {}) => api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body });
  const me = async () => (await api(env, blogger, '/api/me')).data;
  assert.equal((await me()).user.videoStyle, null);
  assert.deepEqual((await me()).meta.videoStyles.map((v) => v.id), ['self', 'ai', 'both']);

  tg.clear();
  for (const body of [{}, { videoStyle: 'robot' }]) {
    const r = await apply(c1, body);
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'video_style');
  }
  assert.equal(tg.sent(950).length, 0);
  assert.equal((await row(951)).video_style, null);

  assert.equal((await apply(c1, { videoStyle: 'both' })).status, 201);
  assert.equal((await row(951)).video_style, 'both');
  assert.match(lastText(950), /Jonli va AI video/);
  assert.equal(tg.sent(999).length, 0);
  assert.equal((await me()).user.videoStyle, 'both');

  // Javob bor: qayta so'ralmaydi va so'rov uni o'zgartirmaydi
  assert.equal((await apply(c2, { videoStyle: 'self' })).status, 201);
  assert.equal((await row(951)).video_style, 'both');
});
