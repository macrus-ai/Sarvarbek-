// Bizneslarga qoidalar haqida bir martalik xabar (src/rules.js)
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { FREE_OFFER_FROM, freeOfferText, BLOGGER_RULES, BLOGGER_WAIT_MESSAGE, BUSINESS_RULES, CLOSED_ADS_MESSAGE, NOT_SHOP_MESSAGE, TARIFF_MESSAGE, TARIFF_REMINDER_MESSAGE } from '../src/rules.js';
import { createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, say, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const setting = (key) => env.DB.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first('value');
const putSetting = (key, value) =>
  env.DB.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
  )
    .bind(key, value)
    .run();
const rulesSent = (id) => tg.sent(id).filter((c) => c.body.text.startsWith('📋'));

test('qoidalar faqat admin ruxsat bersa, faqat bizneslarga, o‘z tilida va bir marta yuboriladi', async () => {
  await registerBusiness(env, tgUser(501));
  await registerBusiness(env, tgUser(502), { lang: 'ru' });
  await registerBlogger(env, tgUser(503));
  await registerBusiness(env, tgUser(504), { approve: false }); // moderatsiyada — yuboriladi
  await registerBusiness(env, tgUser(505));
  await press(env, tgUser(999), 'mod:r:505', '#Yangi'); // rad etilgan — yuborilmaydi
  await registerBusiness(env, tgUser(506));
  tg.failChat(506, 403); // botni bloklagan

  tg.clear();
  await runCron(env);
  assert.equal(rulesSent(501).length, 0, 'ruxsatsiz yuborilmaydi');

  tg.clear();
  await putSetting('business_rules_notice', 'go');
  await runCron(env);
  assert.equal(rulesSent(501)[0].body.text, BUSINESS_RULES.uz);
  assert.equal(rulesSent(502)[0].body.text, BUSINESS_RULES.ru);
  assert.equal(rulesSent(502)[0].body.parse_mode, 'HTML');
  assert.equal(rulesSent(503).length, 0, 'blogerga yuborilmaydi');
  assert.equal(rulesSent(504).length, 1);
  assert.equal(rulesSent(505).length, 0, 'rad etilgan biznesga yuborilmaydi');
  assert.equal(await setting('business_rules_notice'), 'done');

  await runCron(env);
  assert.equal(rulesSent(501).length, 1, 'qayta yuborilmaydi');
});

test('qoidalar oz-ozdan yuboriladi va Telegram "kuting" desa keyingi daqiqada davom etadi', async () => {
  const ids = Array.from({ length: 15 }, (_, i) => 600 + i);
  for (const id of ids) await registerBusiness(env, tgUser(id));
  tg.failChat(603, 429, 'Too Many Requests: retry after 5');

  tg.clear();
  await putSetting('business_rules_notice', 'go');
  await runCron(env);
  assert.equal(rulesSent(602).length, 1);
  assert.equal(rulesSent(604).length, 0, '429 da to‘xtaydi');
  assert.deepEqual(JSON.parse(await setting('business_rules_notice')), { after: 602 });

  tg.unfailChat(603);
  await runCron(env);
  assert.deepEqual(JSON.parse(await setting('business_rules_notice')), { after: 612 }, 'bir daqiqada 10 tadan');
  assert.equal(rulesSent(613).length, 0);
  await runCron(env);
  assert.equal(await setting('business_rules_notice'), 'done');
  // Soxta Telegram xato qaytargan urinishni ham yozib qoladi: 603 ga bitta xato + bitta yetib borgan xabar
  assert.equal(rulesSent(603).length, 2);
  assert.ok(ids.filter((id) => id !== 603).every((id) => rulesSent(id).length === 1), 'hech kimga ikki marta bormaydi');
});

test('qoidalar matni Telegram chegarasiga sig‘adi', () => {
  for (const text of [...Object.values(BUSINESS_RULES), ...Object.values(BLOGGER_RULES)]) assert.ok(text.length < 4096);
});

test('ikki cron ustma-ust ishlasa ham hech kimga ikki marta bormaydi', async () => {
  const ids = Array.from({ length: 13 }, (_, i) => 700 + i);
  for (const id of ids) await registerBusiness(env, tgUser(id));
  tg.clear();
  await putSetting('business_rules_notice', 'go');

  await Promise.all([runCron(env), runCron(env)]);
  await Promise.all([runCron(env), runCron(env)]);
  await runCron(env);
  assert.equal(await setting('business_rules_notice'), 'done');
  assert.ok(ids.every((id) => rulesSent(id).length === 1), 'har biriga aynan bitta xabar');
});


test('biznes bosh menyudagi "📋 Qoidalar" tugmasi va /qoidalar bilan qoidalarni o‘qiydi', async () => {
  const biz = tgUser(801);
  await registerBusiness(env, biz, { lang: 'ru' });
  const home = tg.sent(801).findLast((c) => c.body.reply_markup?.inline_keyboard).body.reply_markup.inline_keyboard.flat();
  const button = home.find((b) => b.callback_data === 'rules:show');
  assert.equal(button.text, '📋 Правила');

  await press(env, biz, 'rules:show');
  assert.equal(tg.sent(801).at(-1).body.text, BUSINESS_RULES.ru);
  await say(env, biz, '/qoidalar');
  assert.equal(tg.sent(801).at(-1).body.text, BUSINESS_RULES.ru);

  const blogger = tgUser(802);
  await registerBlogger(env, blogger);
  const bloggerHome = tg.sent(802).findLast((c) => c.body.reply_markup?.inline_keyboard).body.reply_markup.inline_keyboard.flat();
  assert.ok(bloggerHome.some((b) => b.callback_data === 'rules:show'), 'blogerda ham tugma bor');
  await say(env, blogger, '/qoidalar');
  assert.equal(tg.sent(802).at(-1).body.text, BLOGGER_RULES.uz);
  await press(env, blogger, 'rules:show');
  assert.equal(tg.sent(802).at(-1).body.text, BLOGGER_RULES.uz);
});

test('blogerlar qoidasi faqat blogerlarga, o‘z tilida va bir marta yuboriladi', async () => {
  await registerBlogger(env, tgUser(901));
  await registerBlogger(env, tgUser(902), { lang: 'ru' });
  await registerBusiness(env, tgUser(903));

  tg.clear();
  await putSetting('blogger_rules_notice', 'go');
  await runCron(env);
  await runCron(env);
  assert.equal(rulesSent(901).length, 1);
  assert.equal(rulesSent(901)[0].body.text, BLOGGER_RULES.uz);
  assert.equal(rulesSent(902)[0].body.text, BLOGGER_RULES.ru);
  assert.equal(rulesSent(903).length, 0, 'biznesga yuborilmaydi');
  assert.equal(await setting('blogger_rules_notice'), 'done');
});

test('tasdiqlangan zahoti tasdiq xabaridan keyin rolga mos qoidalar keladi', async () => {
  await registerBusiness(env, tgUser(951), { approve: false });
  await registerBlogger(env, tgUser(952), { approve: false, lang: 'ru' });
  assert.equal(rulesSent(951).length + rulesSent(952).length, 0, 'tasdiqsiz yuborilmaydi');
  tg.clear();

  await press(env, tgUser(999), 'mod:a:951', '#Yangi');
  await press(env, tgUser(999), 'mod:a:952', '#Yangi');
  for (const [id, text] of [[951, BUSINESS_RULES.uz], [952, BLOGGER_RULES.ru]]) {
    const messages = tg.sent(id);
    assert.ok(messages[0].body.reply_markup, 'avval tasdiq xabari (bosh menyu bilan)');
    assert.equal(messages[1].body.text, text);
    assert.equal(rulesSent(id).length, 1);
  }
});

test('rad etilganda qoidalar yuborilmaydi', async () => {
  await registerBlogger(env, tgUser(953), { approve: false });
  await press(env, tgUser(999), 'mod:r:953', '#Yangi');
  assert.equal(rulesSent(953).length, 0);
});

test('ommaviy xabarda qoidani olgan, tasdiq kutayotgan odamga tasdiqda ikkinchi marta bormaydi', async () => {
  await registerBlogger(env, tgUser(961), { approve: false });
  await registerBlogger(env, tgUser(962), { approve: false });
  await press(env, tgUser(999), 'mod:r:962', '#Yangi'); // rad etilgan: ommaviy xabarni olmaydi
  tg.clear();
  await putSetting('blogger_rules_notice', 'go');
  await runCron(env);
  assert.equal(rulesSent(961).length, 1);
  await say(env, tgUser(962), '/start');
  await env.DB.prepare("UPDATE users SET moderation = 'pending' WHERE tg_id = 962").run(); // qayta yuborgan

  await press(env, tgUser(999), 'mod:a:961', '#Yangi');
  await press(env, tgUser(999), 'mod:a:962', '#Yangi');
  assert.equal(rulesSent(961).length, 1, 'ikkinchi marta bormaydi');
  assert.equal(rulesSent(962).length, 1, 'olmagan odamga tasdiqda boradi');
});


test('“do‘kon emas” xabari faqat bizneslarga, o‘z tilida va bir marta boradi', async () => {
  await registerBusiness(env, tgUser(701));
  await registerBusiness(env, tgUser(702), { lang: 'ru' });
  await registerBlogger(env, tgUser(703));
  const got = (id) => tg.sent(id).filter((c) => /не магазин для|sotiladigan do‘kon emas\.<\/b>/.test(c.body.text));

  tg.clear();
  await putSetting('not_shop_notice', 'go');
  await runCron(env);
  await runCron(env);
  assert.equal(got(701).length, 1);
  assert.equal(got(701)[0].body.text, NOT_SHOP_MESSAGE.uz);
  assert.equal(got(702)[0].body.text, NOT_SHOP_MESSAGE.ru);
  assert.equal(got(703).length, 0, 'blogerga yuborilmaydi');
  assert.equal(await setting('not_shop_notice'), 'done');
});

test('tarif xabari faqat sinovi 16-dekabrgacha tugaydigan bizneslarga, o‘z tilida va bir marta boradi', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T12:00:00+05:00') });
  await registerBusiness(env, tgUser(801), { paid: false });
  await registerBusiness(env, tgUser(802), { paid: false, lang: 'ru' });
  await registerBusiness(env, tgUser(803)); // pullik ta'rif
  await registerBusiness(env, tgUser(804), { paid: false, approve: false });
  await registerBusiness(env, tgUser(805), { paid: false }); // sinovi keyinroq tugaydi
  await registerBusiness(env, tgUser(806), { paid: false }); // sinovi tugagan
  await registerBlogger(env, tgUser(807));
  const until = (id, iso) =>
    env.DB.prepare('UPDATE users SET access_until = ?1 WHERE tg_id = ?2').bind(Date.parse(iso) / 1000, id).run();
  await until(801, '2026-12-16T18:00:00+05:00');
  await until(802, '2026-12-16T23:59:00+05:00');
  await until(805, '2026-12-17T00:00:00+05:00');
  await until(806, '2026-12-08T11:00:00+05:00');
  const got = (id) => tg.sent(id).filter((c) => Object.values(TARIFF_MESSAGE).includes(c.body.text));

  tg.clear();
  await putSetting('tariff_notice', 'go');
  await runCron(env);
  await runCron(env);
  assert.equal(got(801).length, 1);
  assert.equal(got(801)[0].body.text, TARIFF_MESSAGE.uz);
  assert.equal(got(802)[0].body.text, TARIFF_MESSAGE.ru);
  for (const id of [803, 804, 805, 806, 807]) assert.equal(got(id).length, 0, String(id));
  assert.equal(await setting('tariff_notice'), 'done');

  // Eslatma: shu auditoriyaga bir marta
  tg.clear();
  await putSetting('tariff_reminder_notice', 'go');
  await runCron(env);
  await runCron(env);
  const reminded = (id) => tg.sent(id).filter((c) => Object.values(TARIFF_REMINDER_MESSAGE).includes(c.body.text));
  assert.equal(reminded(801).length, 1);
  assert.equal(reminded(802)[0].body.text, TARIFF_REMINDER_MESSAGE.ru);
  for (const id of [803, 804, 805, 806, 807]) assert.equal(reminded(id).length, 0, String(id));
  assert.equal(await setting('tariff_reminder_notice'), 'done');
});

test('“vazifalar yopildi” xabari faqat vazifasi yopilgan biznesga va bir marta boradi', async () => {
  await registerBusiness(env, tgUser(901));
  await registerBusiness(env, tgUser(902));
  await env.DB.prepare(
    `INSERT INTO campaigns (id, business_id, title, category, value, platforms, format, days, slots, status, created_at, updated_at)
     VALUES (6, 901, 'Eski', 'food', 1, 'instagram', 'reels', 7, 1, 'closed', 0, 0)`
  ).run();
  const got = (id) => tg.sent(id).filter((c) => Object.values(CLOSED_ADS_MESSAGE).includes(c.body.text));

  tg.clear();
  await runCron(env); // ruxsatsiz ketmaydi
  assert.equal(got(901).length, 0);
  await putSetting('closed_ads_notice', 'go');
  await runCron(env);
  await runCron(env);
  assert.equal(got(901).length, 1);
  assert.equal(got(902).length, 0);
  assert.equal(await setting('closed_ads_notice'), 'done');
});

test('“yangi vazifalarni kuting” xabari faqat tasdiqlangan blogerlarga va bir marta boradi', async () => {
  await registerBlogger(env, tgUser(951));
  await registerBlogger(env, tgUser(952), { approve: false });
  await registerBusiness(env, tgUser(953));
  const got = (id) => tg.sent(id).filter((c) => Object.values(BLOGGER_WAIT_MESSAGE).includes(c.body.text));

  tg.clear();
  await runCron(env); // ruxsatsiz ketmaydi
  assert.equal(got(951).length, 0);
  await putSetting('blogger_wait_notice', 'go');
  await runCron(env);
  await runCron(env);
  assert.equal(got(951).length, 1);
  assert.equal(got(952).length, 0);
  assert.equal(got(953).length, 0);
  assert.equal(await setting('blogger_wait_notice'), 'done');
});

test('bepul vazifa taklifi faqat sinovi tugagan bizneslarga, 10:00 dan keyin va bir marta boradi', async (t) => {
  for (const id of [801, 802, 803, 804]) await registerBusiness(env, tgUser(id));
  await registerBlogger(env, tgUser(805));
  await registerBusiness(env, tgUser(806), { approve: false });
  const setAccess = (id, plan, until) =>
    env.DB.prepare('UPDATE users SET access_plan = ?1, access_until = ?2, access_closed_at = ?2 WHERE tg_id = ?3').bind(plan, until, id).run();
  await setAccess(801, 'trial', FREE_OFFER_FROM - 86400);
  await setAccess(802, 'trial', FREE_OFFER_FROM + 30 * 86400); // sinovi ochiq
  await setAccess(803, 'paid', FREE_OFFER_FROM - 86400);
  await setAccess(804, 'trial', FREE_OFFER_FROM - 86400);
  await putSetting('free_offer_notice', 'go');
  const got = (id) => tg.sent(id).filter((c) => c.body.text.includes('2 ta reklama vazifasini bepul'));

  t.mock.timers.enable({ apis: ['Date'], now: (FREE_OFFER_FROM - 60) * 1000 });
  await runCron(env);
  assert.equal(got(801).length, 0);
  assert.equal(await setting('free_offer_notice'), 'go');

  t.mock.timers.setTime(FREE_OFFER_FROM * 1000);
  await runCron(env);
  await runCron(env);
  assert.deepEqual([801, 802, 803, 804, 805, 806].map((id) => got(id).length), [1, 0, 0, 1, 0, 0]);
  assert.equal(await setting('free_offer_notice'), 'done');
});

test('bepul vazifa taklifida ism va biznes nomi: xato yozilganlari ishlatilmaydi, belgilar zararsizlanadi', () => {
  const head = (name, company, lang = 'uz') => freeOfferText({ name, company, lang }).split('\n').filter(Boolean).slice(0, 2).join(' ');
  assert.match(head('shoxsanam', 'Happy gips'), /^Assalomu alaykum, Shoxsanam! .* Happy gips uchun/);
  assert.match(head('Kampanoyam yoq', 'Market'), /^Assalomu alaykum! .* Biznesingiz uchun/);
  assert.match(head('Mol qoy', 'Mol qo'), /^Assalomu alaykum! .* Biznesingiz uchun/);
  assert.match(head('Nazira', 'https://t.me/abc'), /Nazira! .* Biznesingiz uchun/);
  assert.match(head('A<b>', 'X & Y'), /A&lt;b&gt;! .* X &amp; Y uchun/);
  assert.match(head('Анна', 'Dom', 'ru'), /^Здравствуйте, Анна! .*для «Dom»/);
});

test('bepul davr sanasi 1-fevraldan qoidalardan va /taklif PDF’idan o‘zi tushib qoladi', async (t) => {
  await registerBusiness(env, tgUser(961));
  const at = async (iso) => {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
    await say(env, tgUser(961), '/taklif');
    return { ...BUSINESS_RULES, pdf: String(tg.last('sendDocument').body.document) };
  };
  const before = await at('2027-01-31T23:59:00+05:00');
  assert.match(before.uz, /18\. .*tasdiqlangandan keyin 14 kun, kamida 2027-yil 31-yanvar oxirigacha\. Ikkinchi/);
  assert.match(before.ru, /18\. .*14 дней после одобрения, минимум до конца 31 января 2027 года\. Второе/);
  assert.match(before.pdf, /\/Miqyos-tijorat-taklifi\.pdf\?v=/);
  const after = await at('2027-02-01T00:00:00+05:00');
  assert.match(after.uz, /18\. .*tasdiqlangandan keyin 14 kun\. Ikkinchi/);
  assert.match(after.ru, /18\. .*14 дней после одобрения\. Второе/);
  assert.doesNotMatch(after.uz + after.ru, /31-yanvar|31 января/);
  assert.match(after.pdf, /\/Miqyos-tijorat-taklifi-2027-02\.pdf\?v=/);
  assert.ok(existsSync(new URL('../public/Miqyos-tijorat-taklifi-2027-02.pdf', import.meta.url)));
});

test('/taklif: rus tilidagi biznesga ruscha PDF boradi, fayllar joyida', async (t) => {
  await registerBusiness(env, tgUser(962));
  await env.DB.prepare("UPDATE users SET lang = 'ru' WHERE tg_id = 962").run();
  const at = async (iso) => {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
    await say(env, tgUser(962), '📄 Коммерческое предложение');
    const sent = tg.last('sendDocument').body;
    assert.match(sent.caption, /Коммерческое предложение/);
    const file = new URL(sent.document).pathname;
    assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)));
    return file;
  };
  assert.equal(await at('2027-01-31T23:59:00+05:00'), '/Miqyos-tijorat-taklifi-ru.pdf');
  assert.equal(await at('2027-02-01T00:00:00+05:00'), '/Miqyos-tijorat-taklifi-ru-2027-02.pdf');
});
