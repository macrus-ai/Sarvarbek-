import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { unmetRequirements } from '../src/services.js';
import { createEnv, fakeTelegram, press, registerBlogger, runCron, say, sendPhoto, tgUser } from './helpers.js';

const GOOD = { screenshot: 'match', screenshot_note: 'Raqamlar mos.', banned: 'none', banned_evidence: '' };
const DAY = 86400 * 1000;

let tg;
let original;
let claude; // Claude'ga yuborilgan so'rovlar
let answer; // Claude javobi (obyekt yoki Response qaytaradigan funksiya)
let instagram; // Meta javobi

const posts = (count, { likes = 600, daysAgo = 1 } = {}) =>
  Array.from({ length: count }, (_, i) => ({
    caption: 'Yangi krem',
    like_count: likes,
    comments_count: 20,
    timestamp: new Date(Date.now() - (daysAgo + i) * DAY).toISOString()
  }));

const profile = (extra = {}) => ({
  business_discovery: {
    username: 'dilnoza.blog',
    biography: 'Go‘zallik',
    followers_count: 20000,
    media_count: 40,
    media: { data: posts(12) },
    ...extra
  }
});

beforeEach(() => {
  tg = fakeTelegram();
  original = globalThis.fetch;
  claude = [];
  answer = GOOD;
  instagram = () => Response.json(profile());
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith('https://graph.facebook.com/')) return instagram();
    if (!url.startsWith('https://api.anthropic.com/')) return original(input, init);
    // Skrinshot turini tekshirish (statscheck.js) — bu testlarda ishlamaydi, rasm qabul qilinadi
    if (String(init.body).includes('skrinshot turini aniqlaysiz')) return new Response('{}', { status: 500 });
    claude.push(JSON.parse(init.body));
    if (typeof answer === 'function') return answer();
    return Response.json({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 }
    });
  };
});
afterEach(() => {
  globalThis.fetch = original;
  tg.restore();
});

const full = (extra = {}) =>
  createEnv({ ANTHROPIC_API_KEY: 'test-key', META_IG_USER_ID: '1', META_ACCESS_TOKEN: 't', ...extra });
const reviews = () => tg.sent(999).filter((c) => c.body.text.includes('Tekshiruvchi'));
const moderation = (env, id) => env.DB.prepare('SELECT moderation FROM users WHERE tg_id = ?1').bind(id).first('moderation');

async function check(env, id, options = {}) {
  await registerBlogger(env, tgUser(id), { approve: false, stats: true, ...options });
  await runCron(env);
  return reviews().at(-1)?.body.text ?? '';
}

test('mos bloger: o‘zi tasdiqlanadi, xulosa kartaga javob bo‘lib boradi', async () => {
  const env = full();
  const text = await check(env, 701);
  assert.match(text, /Tekshiruvchi: ✅ Mos<\/b>/);
  assert.ok(reviews()[0].body.reply_parameters.message_id);
  assert.equal(await moderation(env, 701), 'approved');
  assert.match(text, /bot blogerni o‘zi tasdiqladi/);
  // Blogerga tasdiq xabari boradi, kartada kim tasdiqlagani yoziladi
  assert.ok(tg.sent(701).length > 1);
  assert.ok(tg.calls.some((c) => /Tasdiqlandi<\/b> · 🤖 Tekshiruvchi/.test(c.body?.text || '')));
  // Claude'ga skrinshot boradi, telefon va ism bormaydi
  const sent = JSON.stringify(claude[0]);
  assert.match(sent, /\/img\/s\/701-/);
  assert.doesNotMatch(sent, /935556677|Dilnoza/);
  // Bir bloger bir marta tekshiriladi
  await runCron(env);
  assert.equal(reviews().length, 1);
});

test('obunachi 500 dan kam: faqat UGC uchun qabul qilinadi, 500 dan oshganda to‘liq ochiladi', async () => {
  const env = full();
  instagram = () => Response.json(profile({ followers_count: 300 }));
  const text = await check(env, 702, { followers: '0-1000' });
  assert.match(text, /kamida 500 kerak/);
  assert.match(text, /faqat UGC video uchun qabul qildi/);
  assert.match(text, /Tekshiruvchi: 🎬 Faqat UGC/);
  const row = () => env.DB.prepare('SELECT * FROM users WHERE tg_id = 702').first();
  assert.equal((await row()).moderation, 'approved');
  assert.equal((await row()).ugc_only, 1);
  assert.ok(tg.sent(702).some((c) => /UGC video uchun/.test(c.body.text || '')));

  const post = { content_mode: 'post' };
  assert.ok(unmetRequirements(await row(), post).some((u) => u.type === 'ugc_only'));
  assert.ok(!unmetRequirements(await row(), { content_mode: 'ugc' }).some((u) => u.type === 'ugc_only'));

  const again = () => env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = NULL, attempts = 0, locked_until = 0').run();
  // Hali ham 500 dan kam: hech narsa ochilmaydi
  await again();
  await runCron(env);
  assert.equal((await row()).ugc_only, 1);
  // Botda katta oraliq tanlash yetmaydi: son Instagramdan olinadi
  await env.DB.prepare("UPDATE users SET followers = '10000-50000' WHERE tg_id = 702").run();
  await again();
  await runCron(env);
  assert.equal((await row()).ugc_only, 1);

  instagram = () => Response.json(profile());
  await env.DB.prepare("UPDATE users SET followers = '10000-50000' WHERE tg_id = 702").run();
  await again();
  await runCron(env);
  assert.equal((await row()).ugc_only, 0);
  assert.ok(tg.sent(702).some((c) => /barter reklama ochildi/.test(c.body.text || '')));
});

test('500 dan kam, lekin taqiqlangan reklama yoki AI ishlamadi: qabul qilinmaydi', async () => {
  const env = full();
  instagram = () => Response.json(profile({ followers_count: 300 }));
  answer = { ...GOOD, banned: 'gambling', banned_evidence: 'kazino' };
  await check(env, 712, { followers: '0-1000' });
  assert.equal(await moderation(env, 712), 'pending');

  const env2 = full();
  answer = () => Response.json({ type: 'error', error: { type: 'api_error', message: 'x' } }, { status: 500 });
  await registerBlogger(env2, tgUser(713), { approve: false, stats: true });
  await env2.DB.prepare('UPDATE blogger_reviews SET attempts = 3').run();
  await runCron(env2);
  assert.equal(await moderation(env2, 713), 'pending');
});

test('taqiqlangan reklama: mos emas', async () => {
  const env = full();
  answer = { ...GOOD, banned: 'gambling', banned_evidence: 'Bio’da bukmeker havolasi' };
  const text = await check(env, 703);
  assert.match(text, /❌ Mos emas/);
  assert.match(text, /qimor yoki bukmekerlik/);
});

test('shubhali holatlar sababi bilan yoziladi', async () => {
  const env = full();
  instagram = () => Response.json(profile({ followers_count: 90000, media_count: 5, media: { data: posts(5, { likes: 10, daysAgo: 45 }) } }));
  answer = { ...GOOD, screenshot: 'mismatch', screenshot_note: 'Qamrov ancha kam.' };
  const text = await check(env, 704);
  assert.match(text, /⚠️ Shubhali/);
  assert.match(text, /Bu faqat tavsiya/);
  assert.equal(await moderation(env, 704), 'pending');
  for (const re of [/aslida 90\s000/, /atigi 5 ta/, /45 kun oldin/, /Qiziqish juda past/, /Qamrov ancha kam/]) assert.match(text, re);
});

test('Meta ulanmagan, skrinshot yo‘q, layk yashirin: shubhali', async () => {
  const env = full({ META_ACCESS_TOKEN: '' });
  let text = await check(env, 705, { stats: false });
  assert.match(text, /⚠️ Shubhali/);
  assert.match(text, /Meta kaliti hali ulanmagan/);
  assert.match(text, /skrinshoti yo‘q/);

  const env2 = full();
  instagram = () => Response.json(profile({ media: { data: posts(12).map(({ like_count, ...p }) => p) } }));
  text = await check(env2, 706);
  assert.match(text, /Layklarni tekshirib bo‘lmadi/);
});

test('AI xato bersa qayta urinadi, uchinchisida AI’siz xulosa yozadi', async () => {
  const env = full();
  answer = () => Response.json({ type: 'error', error: { type: 'api_error', message: 'x' } }, { status: 500 });
  await registerBlogger(env, tgUser(707), { approve: false, stats: true });
  const retryNow = () => env.DB.prepare('UPDATE blogger_reviews SET locked_until = 0').run();
  for (let i = 0; i < 2; i += 1) {
    await runCron(env);
    assert.equal(reviews().length, 0);
    await retryNow();
  }
  await runCron(env);
  assert.match(reviews().at(-1).body.text, /AI tekshiruvi ishlamadi/);
  assert.equal(claude.length, 3);
  assert.equal(await moderation(env, 707), 'pending');
});

test('qaror qilib bo‘lingan, kalitsiz va Instagram bo‘lmagan holatlarda tekshirilmaydi', async () => {
  const env = full();
  await registerBlogger(env, tgUser(708)); // admin darhol tasdiqlaydi
  await runCron(env);

  const off = createEnv();
  await registerBlogger(off, tgUser(709), { approve: false });
  await runCron(off);

  const other = full();
  const user = tgUser(710);
  await say(other, user, '/start');
  await press(other, user, 'lang:uz');
  await press(other, user, 'role:blogger');
  await say(other, user, 'Ali');
  await press(other, user, 'plat:Telegram');
  const queued = await other.DB.prepare('SELECT COUNT(*) AS n FROM blogger_reviews').first('n');

  assert.equal(queued, 0);
  assert.equal(claude.length, 0);
  assert.equal(reviews().length, 0);
});

test('urinishlar tugagan (ish uzilib qolgan): Claude’ga qayta so‘rov yuborilmaydi', async () => {
  const env = full();
  await registerBlogger(env, tgUser(711), { approve: false, stats: true });
  await env.DB.prepare('UPDATE blogger_reviews SET attempts = 3').run();
  await runCron(env);
  assert.equal(claude.length, 0);
  assert.match(reviews().at(-1).body.text, /AI tekshiruvi ishlamadi/);
});

test('skrinshot Instagram bilan solishtiriladi: boshqa akkaunt, obunachi va qamrov', async () => {
  const env = full();
  answer = { ...GOOD, screenshot_username: '@boshqa.blog', screenshot_followers: 90000, screenshot_reach: 5000000 };
  const text = await check(env, 714);
  assert.match(text, /⚠️ Shubhali/);
  for (const re of [/boshqa akkauntniki/, /Skrinshotda obunachi 90\s000/, /juda katta/]) assert.match(text, re);
  assert.equal(await moderation(env, 714), 'pending');

  const env2 = full();
  answer = { ...GOOD, screenshot_username: '@Dilnoza.blog', screenshot_followers: 21000, screenshot_reach: 60000 };
  assert.match(await check(env2, 715), /✅ Mos<\/b>/);
});

test('skrinshotsiz mos bloger tasdiqlanadi, rasm so‘raladi; keyin yuborsa qo‘shiladi va tekshiriladi', async () => {
  const env = full();
  const text = await check(env, 716, { stats: false });
  assert.match(text, /✅ Mos<\/b>/);
  assert.equal(await moderation(env, 716), 'approved');
  const got = (re) => tg.sent(716).filter((c) => re.test(c.body.text || ''));
  assert.equal(got(/Hech qanday tugma bosish shart emas/).length, 1);

  await sendPhoto(env, tgUser(716), 'late-stats');
  const row = await env.DB.prepare('SELECT reg_step, stats_file_id, moderation FROM users WHERE tg_id = 716').first();
  assert.deepEqual({ ...row }, { reg_step: 'done', stats_file_id: 'late-stats', moderation: 'approved' });
  assert.equal(got(/anketangizga qo‘shildi/).length, 1);
  await runCron(env);
  assert.ok(tg.calls.some((c) => /Bloger allaqachon tasdiqlangan/.test(c.body?.text || '')));
  assert.equal(await moderation(env, 716), 'approved');
});

const shown = (env, id) => env.DB.prepare('SELECT stats_hidden FROM users WHERE tg_id = ?1').bind(id).first('stats_hidden');
const asked = (id) => tg.sent(id).filter((c) => /bizneslarga ko‘rsatilmaydi/.test(c.body.text || ''));

test('mos skrinshot biznesga ko‘rsatiladi', async () => {
  const env = full();
  await check(env, 730);
  assert.equal(await shown(env, 730), 0);
  assert.equal(asked(730).length, 0);
});

test('raqami yo‘q skrinshot: bloger qabul qilinadi, rasm yashiriladi va boshqasi so‘raladi', async () => {
  const env = full();
  answer = { ...GOOD, screenshot: 'unreadable', screenshot_note: 'Faqat yosh foizlari.' };
  const text = await check(env, 731);
  assert.match(text, /✅ Mos<\/b>/);
  assert.match(text, /biznesga ko‘rsatilmaydi/);
  assert.equal(await moderation(env, 731), 'approved');
  assert.equal(await shown(env, 731), 1);
  assert.equal(asked(731).length, 1);
  assert.equal(asked(731)[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'edit:photo');

  // Yangi rasm tekshirilguncha yashirin, mos chiqqach ko'rsatiladi
  answer = GOOD;
  await sendPhoto(env, tgUser(731), 'better-stats');
  assert.equal(await shown(env, 731), 1);
  await runCron(env);
  assert.equal(await shown(env, 731), 0);
});

test('tanlangan oraliqqa zid skrinshot: qarorni jamoa qiladi, rasm yashiriladi', async () => {
  const env = full();
  answer = { ...GOOD, screenshot: 'mismatch', screenshot_note: 'Qamrov kam.' };
  assert.match(await check(env, 732), /⚠️ Shubhali/);
  assert.equal(await moderation(env, 732), 'pending');
  assert.equal(await shown(env, 732), 1);
  assert.equal(asked(732).length, 1);
  assert.equal(asked(732)[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'edit:photo');
});

test('tekshiruvdan oldin jamoa tasdiqlasa ham skrinshot tekshiriladi', async () => {
  const env = full();
  await registerBlogger(env, tgUser(733), { approve: true, stats: true });
  assert.equal(await shown(env, 733), 1);
  await runCron(env);
  assert.equal(await shown(env, 733), 0);
});

test('eski rasmlarni ommaviy qayta tekshirish: guruhga faqat muammoli rasm boradi', async () => {
  const env = full();
  await registerBlogger(env, tgUser(734), { approve: true, stats: true });
  await runCron(env);
  const requeue = () =>
    env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = NULL, verdict = NULL, attempts = 0, locked_until = 0, after_approval = 2 WHERE user_id = 734').run();
  await env.DB.prepare('INSERT OR IGNORE INTO blogger_reviews (user_id, queued_at) VALUES (734, 1)').run();
  await requeue();
  tg.clear();
  await runCron(env);
  assert.equal(reviews().length, 0);

  answer = { ...GOOD, screenshot: 'mismatch', screenshot_note: 'Qamrov kam.' };
  await requeue();
  await runCron(env);
  assert.equal(reviews().length, 1);
  assert.equal(await shown(env, 734), 1);
});

test('UGC blogeridan ham yaroqsiz skrinshotni almashtirish so‘raladi', async () => {
  const env = full();
  instagram = () => Response.json(profile({ followers_count: 200 }));
  answer = { ...GOOD, screenshot: 'mismatch', screenshot_note: 'Qamrov kam.' };
  await check(env, 735, { followers: '0-1000' });
  assert.equal(await moderation(env, 735), 'approved');
  assert.equal(asked(735).length, 1);
});

test('sabablar bazaga yoziladi; "jim" qayta tekshirishda takroriy xabar bormaydi, mos bo‘lsa tasdiqlanadi', async () => {
  const env = full();
  answer = { ...GOOD, screenshot: 'mismatch', screenshot_note: 'Qamrov kam.' };
  instagram = () => Response.json(profile({ media_count: 3 }));
  await check(env, 736);
  const review = () => env.DB.prepare('SELECT * FROM blogger_reviews WHERE user_id = 736').first();
  assert.deepEqual(JSON.parse((await review()).reasons), [
    { state: 'doubt', text: 'Postlar atigi 3 ta' },
    { state: 'doubt', text: 'Skrinshot: Qamrov kam.' }
  ]);
  assert.equal(asked(736).length, 1);

  const quiet = () =>
    env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = NULL, verdict = NULL, reasons = NULL, attempts = 0, locked_until = 0, quiet = 1 WHERE user_id = 736').run();
  await quiet();
  tg.clear();
  await runCron(env);
  assert.equal((await review()).verdict, 'doubt');
  assert.equal(JSON.parse((await review()).reasons).length, 2);
  assert.equal(reviews().length, 0);
  assert.equal(tg.sent(736).length, 0);

  answer = { ...GOOD, banned: 'gambling', banned_evidence: 'Kazino.' };
  await quiet();
  await runCron(env);
  assert.match(reviews().at(-1).body.text, /Mos emas[\s\S]*qimor/);
  assert.equal(reviews().length, 1);
  tg.clear();

  answer = GOOD;
  instagram = () => Response.json(profile());
  await quiet();
  await runCron(env);
  assert.equal(await moderation(env, 736), 'approved');
  assert.equal((await review()).reasons, '[]');
  assert.equal(reviews().length, 1);
});

test('Meta topmagan bloger: darhol xabar boradi, qayta tekshiruvda ham topilmasa yana javob boradi', async () => {
  const env = full();
  instagram = () => Response.json({ error: { code: 110, message: 'Invalid user id' } }, { status: 400 });
  await check(env, 738);
  const told = () => tg.sent(738).filter((c) => /hali ham topilmadi/.test(c.body.text));
  assert.equal(told().length, 0);
  const first = tg.sent(738).filter((c) => /Arizangizni tekshira olmadik/.test(c.body.text));
  assert.equal(first.length, 1);
  assert.equal(first[0].body.reply_markup.inline_keyboard.length, 2);

  const again = (quiet) =>
    env.DB.prepare('UPDATE blogger_reviews SET reviewed_at = NULL, verdict = NULL, attempts = 0, locked_until = 0, quiet = ?1 WHERE user_id = 738').bind(quiet).run();
  await again(0);
  await runCron(env);
  assert.equal(told().length, 1);
  assert.deepEqual(told()[0].body.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ['edit:fixlink', 'edit:recheck']);
  await again(1); // ommaviy jim tekshiruv
  await runCron(env);
  assert.equal(told().length, 1);

  instagram = () => Response.json(profile());
  await again(0);
  await runCron(env);
  assert.equal(told().length, 1);
  assert.equal(await moderation(env, 738), 'approved');
});
