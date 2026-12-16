import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { TOKEN, createEnv, fakeTelegram, press, registerBlogger, say, sendPhoto, tgUser } from './helpers.js';

// Skrinshot turi fayl nomidan aniqlanadi: soxta Telegram fayl ichiga yo'lini yozadi (photos/<file_id>.jpg)
const KIND_BY_PREFIX = { ov: 'overview', geo: 'geo', tt: 'other_stats', selfie: 'not_stats', namuna: 'sample' };

let tg;
let original;
let claude; // Claude'ga yuborilgan so'rovlar

beforeEach(() => {
  tg = fakeTelegram();
  original = globalThis.fetch;
  claude = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith('https://api.anthropic.com/')) return original(input, init);
    const body = JSON.parse(init.body);
    claude.push(body);
    const image = body.messages[0].content.find((c) => c.type === 'image');
    const name = atob(image.source.data).match(/photos\/([a-z]+)-/)?.[1];
    if (name === 'err') return Response.json({ type: 'error', error: { type: 'api_error', message: 'x' } }, { status: 500 });
    return Response.json({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      content: [{ type: 'text', text: JSON.stringify({ kind: KIND_BY_PREFIX[name] || 'not_stats', note: 'rasm' }) }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 }
    });
  };
});
afterEach(() => {
  globalThis.fetch = original;
  tg.restore();
});

const env0 = () => createEnv({ ANTHROPIC_API_KEY: 'test-key' });
const row = (env, id) => env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();
const lastText = (id) => tg.sent(id).at(-1)?.body.text ?? '';

async function untilStats(env, user, platform = 'Instagram') {
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Dilnoza');
  await press(env, user, `plat:${platform}`);
  await say(env, user, platform === 'Instagram' ? '@dilnoza.blog' : '@dilnoza');
  await press(env, user, 'fol:10000-50000');
  if (platform === 'Instagram') {
    await press(env, user, 'rls:5000-20000');
    await press(env, user, 'pst:3000-10000');
  }
  await press(env, user, 'rch:1000-3000');
  if (platform === 'Instagram') await press(env, user, 'acc:20000-100000');
}

test('Instagram: noto‘g‘ri rasm qabul qilinmaydi, to‘g‘ri ikki rasm navbat bilan saqlanadi', async () => {
  const env = env0();
  const user = tgUser(901);
  await untilStats(env, user);
  assert.equal((await row(env, 901)).reg_step, 'stats');

  await sendPhoto(env, user, 'selfie-1');
  assert.match(lastText(901), /qabul qilinmadi/);
  assert.match(lastText(901), /«Главная»/);
  assert.equal((await row(env, 901)).reg_step, 'stats');

  await sendPhoto(env, user, 'namuna-1'); // botning o'z namunasi
  assert.match(lastText(901), /namuna rasmimiz/);

  await sendPhoto(env, user, 'geo-1'); // 1-qadamda hududlar rasmi — kerakli ekran emas
  assert.equal((await row(env, 901)).reg_step, 'stats');

  await sendPhoto(env, user, 'ov-1');
  let r = await row(env, 901);
  assert.equal(r.reg_step, 'stats_geo');
  assert.equal(r.stats_file_id, 'ov-1');
  assert.match(lastText(901), /qaysi shahardan/);

  await sendPhoto(env, user, 'ov-2'); // 2-qadamda yana umumiy panel
  assert.match(lastText(901), /shaharlar bo‘yicha foizlar/);
  await sendPhoto(env, user, 'geo-2');
  r = await row(env, 901);
  assert.equal(r.reg_step, 'niche');
  assert.equal(r.stats2_file_id, 'geo-2');
  assert.ok(r.stats2_key);

  // Rasm Claude'ga base64 bo'lib boradi: bot tokeni (fayl havolasi) yuborilmaydi
  assert.ok(claude.length >= 6);
  assert.ok(claude.every((c) => !JSON.stringify(c).includes(TOKEN)));
});

test('boshqa platforma: bitta rasm, istalgan statistika ekrani bo‘lsa bo‘ldi', async () => {
  const env = env0();
  const user = tgUser(902);
  await untilStats(env, user, 'YouTube');
  await sendPhoto(env, user, 'selfie-1');
  assert.equal((await row(env, 902)).reg_step, 'stats');
  await sendPhoto(env, user, 'tt-1');
  const r = await row(env, 902);
  assert.equal(r.stats_file_id, 'tt-1');
  assert.equal(r.reg_step, 'niche');
});

test('AI ishlamasa rasm qabul qilinadi (ro‘yxatdan o‘tish to‘xtamaydi)', async () => {
  const env = env0();
  const user = tgUser(903);
  await untilStats(env, user);
  await sendPhoto(env, user, 'err-1');
  assert.equal((await row(env, 903)).reg_step, 'stats_geo');
  await sendPhoto(env, user, 'err-2');
  const r = await row(env, 903);
  assert.deepEqual([r.stats_file_id, r.stats2_file_id, r.reg_step], ['err-1', 'err-2', 'niche']);
});

test('keyin yuborilgan rasm: turi bo‘yicha o‘z joyiga tushadi, boshqa rasm saqlanmaydi', async () => {
  const env = env0();
  const user = tgUser(904);
  await registerBlogger(env, user); // skrinshotsiz
  await sendPhoto(env, user, 'selfie-9');
  assert.match(lastText(904), /qabul qilinmadi/);
  let r = await row(env, 904);
  assert.equal(r.stats_file_id, null);

  await sendPhoto(env, user, 'geo-9');
  r = await row(env, 904);
  assert.deepEqual([r.stats_file_id, r.stats2_file_id], [null, 'geo-9']);
  await sendPhoto(env, user, 'ov-9');
  r = await row(env, 904);
  assert.deepEqual([r.stats_file_id, r.stats2_file_id], ['ov-9', 'geo-9']);

  // Moderatsiya kartasida hududlar rasmi tugma bo'lib keladi va o'sha rasmni ochadi
  const card = tg.calls.filter((c) => c.method === 'sendPhoto' && String(c.body.chat_id) === '999').at(-1);
  const geo = card.body.reply_markup.inline_keyboard.flat().find((b) => /Hududlar/.test(b.text));
  assert.match(geo.url, new RegExp(`/img/s/904-${r.stats2_key}\\.jpg$`));
});
