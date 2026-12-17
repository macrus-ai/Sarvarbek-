import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ORIGIN, TOKEN, createEnv, fakeTelegram, getImage, press, registerBlogger, say, sendPhoto, tgUser } from './helpers.js';

// Skrinshot turi fayl nomidan aniqlanadi: Claude rasmni /img/t/<file_id>/<imzo>.jpg manzilidan oladi
const KIND_BY_PREFIX = { ov: 'overview', geo: 'geo', tt: 'other_stats', selfie: 'not_stats', namuna: 'sample', country: 'geo_countries' };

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
    const name = image.source.url.match(/\/img\/t\/([a-z]+)-/)?.[1];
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

  await sendPhoto(env, user, 'ov-1');
  let r = await row(env, 901);
  assert.equal(r.reg_step, 'stats_geo');
  assert.equal(r.stats_file_id, 'ov-1');
  assert.match(lastText(901), /qaysi shahardan/);

  await sendPhoto(env, user, 'selfie-2'); // 2-qadamda boshqa rasm
  assert.match(lastText(901), /shaharlar bo‘yicha foizlar/);
  assert.equal((await row(env, 901)).reg_step, 'stats_geo');
  await sendPhoto(env, user, 'geo-2');
  r = await row(env, 901);
  assert.equal(r.reg_step, 'niche');
  assert.equal(r.stats2_file_id, 'geo-2');
  assert.ok(r.stats2_key);

  // Claude rasmni botning imzoli manzilidan oladi: bot tokeni (Telegram fayl havolasi) yuborilmaydi
  assert.ok(claude.length >= 5);
  assert.ok(claude.every((c) => !JSON.stringify(c).includes(TOKEN)));
  const url = claude[0].messages[0].content[0].source.url;
  assert.ok(url.startsWith(`${ORIGIN}/img/t/selfie-1/`));
  const ok = await getImage(env, url.slice(ORIGIN.length));
  assert.equal(ok.status, 200);
  const forged = await getImage(env, '/img/t/selfie-1/0123456789abcdef0123456789abcdef.jpg');
  assert.equal(forged.status, 404);
});

test('hududlar o‘rniga davlatlar rasmi qabul qilinmaydi: «Города» so‘raladi', async () => {
  const env = env0();
  const user = tgUser(907);
  await untilStats(env, user);
  await sendPhoto(env, user, 'ov-8');
  assert.equal((await row(env, 907)).reg_step, 'stats_geo');

  await sendPhoto(env, user, 'country-1'); // «Страны»: O'zbekiston 92%
  let r = await row(env, 907);
  assert.equal(r.reg_step, 'stats_geo');
  assert.equal(r.stats2_file_id, null);
  assert.match(lastText(907), /davlatlar ko‘rinyapti/);
  assert.match(lastText(907), /«Города»/);

  // 1-qadamda ham davlatlar rasmi hududlar sifatida saqlanmaydi
  const other = tgUser(908);
  await untilStats(env, other);
  await sendPhoto(env, other, 'country-2');
  r = await row(env, 908);
  assert.deepEqual([r.reg_step, r.stats_file_id, r.stats2_file_id], ['stats', null, null]);
  assert.match(lastText(908), /davlatlar ko‘rinyapti/);
  assert.doesNotMatch(lastText(908), /2-namunaga/); // 1-qadamda 2-namuna hali ko‘rsatilmagan

  await sendPhoto(env, user, 'geo-8');
  r = await row(env, 907);
  assert.deepEqual([r.reg_step, r.stats2_file_id], ['niche', 'geo-8']);
});

test('rasmlar teskari tartibda kelsa: ikkalasi ham o‘z joyiga saqlanadi', async () => {
  const env = env0();
  const user = tgUser(905);
  await untilStats(env, user);
  await sendPhoto(env, user, 'geo-5'); // 1-qadamda hududlar rasmi
  let r = await row(env, 905);
  assert.deepEqual([r.reg_step, r.stats_file_id, r.stats2_file_id], ['stats', null, 'geo-5']);
  assert.match(lastText(905), /Hududlar rasmi saqlandi/);
  await sendPhoto(env, user, 'ov-5');
  r = await row(env, 905);
  // Hududlar rasmi bor: 2-savol qayta berilmaydi
  assert.deepEqual([r.reg_step, r.stats_file_id, r.stats2_file_id], ['niche', 'ov-5', 'geo-5']);

  // 2-qadamda umumiy panel kelsa ham saqlanadi va hududlar so'raladi
  const other = tgUser(906);
  await untilStats(env, other);
  await sendPhoto(env, other, 'ov-6');
  await sendPhoto(env, other, 'ov-7');
  r = await row(env, 906);
  assert.deepEqual([r.reg_step, r.stats_file_id], ['stats_geo', 'ov-7']);
  assert.match(lastText(906), /hududlar rasmini yuboring/);
});

test('Instagramning boshqa statistika ekrani rad etilmaydi (aniq noto‘g‘ri rasmgina rad etiladi)', async () => {
  const env = env0();
  const user = tgUser(910);
  await untilStats(env, user);
  await sendPhoto(env, user, 'tt-10'); // other_stats: masalan «Обзор» sahifasi
  let r = await row(env, 910);
  assert.deepEqual([r.reg_step, r.stats_file_id], ['stats_geo', 'tt-10']);
  await sendPhoto(env, user, 'tt-11');
  r = await row(env, 910);
  assert.deepEqual([r.reg_step, r.stats2_file_id], ['niche', 'tt-11']);
});

test('rasm fayl (hujjat) bo‘lib kelsa: aniq tushuntiriladi, qadam o‘zgarmaydi', async () => {
  const env = env0();
  const user = tgUser(911);
  await untilStats(env, user);
  await say(env, user, undefined, { document: { file_id: 'ov-doc', mime_type: 'image/png', file_name: 'IMG_1.png' } });
  assert.match(lastText(911), /fayl \(hujjat\)/);
  assert.equal((await row(env, 911)).reg_step, 'stats');
});

test('ikki rasm albom bo‘lib bir vaqtda kelsa: ikkalasi saqlanadi, ortiqcha savol yo‘q', async () => {
  const env = env0();
  const user = tgUser(912);
  await untilStats(env, user);
  await Promise.all([sendPhoto(env, user, 'ov-12'), sendPhoto(env, user, 'geo-12')]);
  const r = await row(env, 912);
  assert.deepEqual([r.stats_file_id, r.stats2_file_id, r.reg_step], ['ov-12', 'geo-12', 'niche']);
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
  assert.match(lastText(904), /umumiy panel rasmini ham yuboring/);
  await sendPhoto(env, user, 'ov-9');
  r = await row(env, 904);
  assert.deepEqual([r.stats_file_id, r.stats2_file_id], ['ov-9', 'geo-9']);

  // Moderatsiya kartasida hududlar rasmi tugma bo'lib keladi: bosilganda bot o'sha rasmni yuboradi
  const card = tg.calls.filter((c) => c.method === 'sendPhoto' && String(c.body.chat_id) === '999').at(-1);
  const geo = card.body.reply_markup.inline_keyboard.flat().find((b) => /Hududlar/.test(b.text));
  assert.equal(geo.callback_data, `geo:${r.stats2_key}:904`);
});
