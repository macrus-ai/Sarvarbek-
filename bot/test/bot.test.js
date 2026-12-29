import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import {
  ORIGIN, api, approve, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say,
  sendUpdate, shareContact, tgUser
} from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const lastText = (chatId) => tg.sent(chatId).at(-1)?.body.text ?? '';

test('webhook noto‘g‘ri maxfiy kalit bilan rad etiladi', async () => {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/telegram/webhook`, {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong' },
      body: '{}'
    }),
    env
  );
  assert.equal(res.status, 403);
  assert.equal(tg.calls.length, 0);
});

test('biznes bot orqali ro‘yxatdan o‘tadi', async () => {
  const user = tgUser(10);
  await say(env, user, '/start');
  assert.match(lastText(10), /Tilni tanlang/);

  await press(env, user, 'lang:uz');
  assert.match(lastText(10), /Siz kimsiz\?/);

  await press(env, user, 'role:business');
  assert.match(lastText(10), /Ismingizni yozing/);

  await say(env, user, 'A');
  assert.match(lastText(10), /Ism 2–60/);

  await say(env, user, 'Aziz');
  assert.match(lastText(10), /kompaniyangiz nomini/);

  await say(env, user, 'Tabiiy kosmetika');
  assert.match(lastText(10), /qaysi sohaga/);

  await say(env, user, 'kosmetika');
  assert.match(lastText(10), /tugmalardan birini/);

  await press(env, user, 'cat:beauty');
  assert.match(lastText(10), /Biznesingiz qaysi hududda/);
  await press(env, user, 'rgn:samarkand');
  const phoneQuestion = tg.sent(10).at(-1);
  assert.match(phoneQuestion.body.text, /telefon raqamingizni/);
  assert.equal(phoneQuestion.body.reply_markup.keyboard[0][0].request_contact, true);

  // Boshqa odamning kontakti qabul qilinmaydi
  await say(env, user, undefined, { contact: { phone_number: '998900000000', user_id: 77 } });
  assert.match(lastText(10), /o‘zingizning raqamingizni/);

  await shareContact(env, user, '998901112233');
  const done = tg.sent(10).at(-1);
  assert.match(done.body.text, /Ro‘yxatdan o‘tdingiz/);
  assert.match(done.body.text, /\+998 90 111 22 33/);
  assert.match(done.body.text, /moderatsiyada/);
  assert.equal(done.body.reply_markup.inline_keyboard[0][0].callback_data, 'reg:restart'); // ilova tugmasi hali yo'q

  // Admin tasdiqlagach ilova ochiladi
  await approve(env, user);
  const approved = tg.sent(10).findLast((c) => /Profilingiz tasdiqlandi/.test(c.body.text));
  assert.equal(approved.body.reply_markup.inline_keyboard[0][0].web_app.url, `${ORIGIN}/`);

  const me = await api(env, user, '/api/me');
  assert.equal(me.data.registered, true);
  assert.equal(me.data.user.role, 'business');
  assert.equal(me.data.user.company, 'Tabiiy kosmetika');
  assert.equal(me.data.user.category, 'beauty');
  assert.equal(me.data.user.region, 'samarkand');
  assert.match(done.body.text, /📍 Samarqand/);
  assert.ok(tg.sent(999).some((c) => /#Yangi_biznes[\s\S]*📍 Samarqand/.test(c.body.text)));
});

test('bloger ruscha ro‘yxatdan o‘tadi, telefonni qo‘lda yozadi', async () => {
  const user = tgUser(20, { language_code: 'ru' });
  await say(env, user, '/start');
  await press(env, user, 'lang:ru');
  assert.match(lastText(20), /Кто вы\?/);
  await press(env, user, 'role:blogger');
  await say(env, user, 'Мадина');
  await press(env, user, 'plat:YouTube');
  assert.match(lastText(20), /ссылку на ваш канал в YouTube/);
  await say(env, user, 'madina blog');
  assert.match(lastText(20), /Это не похоже на ссылку YouTube/);
  await say(env, user, 'https://instagram.com/madina'); // boshqa platforma
  assert.match(lastText(20), /Это не похоже на ссылку YouTube/);
  await say(env, user, '@madina');
  await press(env, user, 'fol:5000-10000');
  assert.match(lastText(20), /просмотров набирают ваши видео/);
  await press(env, user, 'rch:3000-10000');
  assert.match(lastText(20), /скриншот статистики/);
  await say(env, user, 'нет скриншота');
  assert.match(lastText(20), /отправьте скриншот как фото/);
  await press(env, user, 'stats:skip');
  await press(env, user, 'cat:food');
  assert.match(lastText(20), /Как вы создаёте видео/);
  await press(env, user, 'vst:self');
  assert.match(lastText(20), /В каком регионе ваша аудитория/);
  await say(env, user, 'Самарканд'); // matn emas, tugma kerak
  assert.match(lastText(20), /выберите один из вариантов/);
  await press(env, user, 'rgn:samarkand');
  await say(env, user, '12345');
  assert.match(lastText(20), /\+998 90 123 45 67/);
  await say(env, user, '+998 93 555 66 77');
  assert.match(lastText(20), /Регистрация завершена/);
  assert.match(lastText(20), /5\s000 – 10\s000/);

  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.role, 'blogger');
  assert.equal(me.data.user.lang, 'ru');
  assert.equal(me.data.user.platform, 'YouTube');
  assert.equal(me.data.user.niche, 'food'); // eski "cat:" tugmasi ham ishlaydi
  assert.equal(me.data.user.region, 'samarkand');
});

test('bloger yo‘nalishi: 20 ta yo‘nalish va "Boshqa", biznes toifalari alohida', async () => {
  const user = tgUser(21);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Jasur');
  await press(env, user, 'plat:YouTube');
  assert.match(lastText(21), /YouTube kanalingiz havolasini yuboring/);
  await say(env, user, 'https://www.youtube.com/@jasur_travel?si=abc');
  await press(env, user, 'fol:10000-50000');
  const reach = tg.last('sendMessage').body;
  assert.match(reach.text, /Videolaringiz o‘rtacha nechta ko‘rish/);
  assert.deepEqual(reach.reply_markup.inline_keyboard.flat().map((b) => b.text)[0], '500 gacha');
  await press(env, user, 'rch:1000-3000');
  await press(env, user, 'stats:skip');

  const buttons = tg.last('sendMessage').body.reply_markup.inline_keyboard.flat().filter((b) => !b.callback_data.startsWith('back:'));
  assert.equal(buttons.length, 21);
  assert.deepEqual(buttons.at(-1), { text: 'Boshqa', callback_data: 'niche:other' });
  assert.ok(buttons.every((b) => b.callback_data.startsWith('niche:')));
  assert.ok(buttons.some((b) => b.text === 'Sayohat'));
  assert.equal(new Set(buttons.map((b) => b.callback_data)).size, 21);

  await press(env, user, 'niche:travel');
  await press(env, user, 'vst:self');
  const regions = tg.last('sendMessage').body.reply_markup.inline_keyboard.flat().filter((b) => !b.callback_data.startsWith('back:'));
  assert.equal(regions.length, 14);
  assert.deepEqual(regions[0], { text: 'Toshkent shahri', callback_data: 'rgn:tashkent_city' });
  await press(env, user, 'rgn:all'); // vazifa uchun bor, bloger uchun yo'q
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan/);
  await press(env, user, 'rgn:bukhara');
  await shareContact(env, user, '998901234567');
  assert.match(lastText(21), /🏷 Sayohat/);
  assert.match(lastText(21), /📍 Auditoriya: Buxoro/);
  assert.equal((await api(env, user, '/api/me')).data.user.niche, 'travel');

  // Ruscha nomlar va mini ilova uchun ro'yxat
  const ru = tgUser(22, { language_code: 'ru' });
  await registerBlogger(env, ru, { lang: 'ru', niche: 'other', approve: false });
  assert.match(lastText(22), /🏷 Другое/);
  assert.match(lastText(22), /на модерации/);
  const meta = (await api(env, ru, '/api/me')).data.meta;
  assert.equal(meta.niches.length, 21);
  assert.equal(meta.niches.at(-1).ru, 'Другое');
  assert.equal(meta.sectors.length, 17);
  assert.equal(meta.categories.length, meta.sectors.reduce((n, s) => n + s.items.length, 0));
  assert.equal(new Set(meta.categories.map((c) => c.id)).size, meta.categories.length); // id'lar takrorlanmaydi

  // Biznes sohasi: avval katta soha tugmalari, yo'nalish tugmasi u yerda ishlamaydi
  const business = tgUser(23);
  await say(env, business, '/start');
  await press(env, business, 'lang:uz');
  await press(env, business, 'role:business');
  await say(env, business, 'Aziz');
  await say(env, business, 'Aziz market');
  const cats = tg.last('sendMessage').body.reply_markup.inline_keyboard.flat().filter((b) => !b.callback_data.startsWith('back:'));
  assert.equal(cats.length, 17);
  assert.ok(cats.every((b) => b.callback_data.startsWith('sec:')));
  tg.clear();
  await press(env, business, 'niche:travel');
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan|eski/i);
  await press(env, business, 'cat:lifestyle'); // faqat bloger yo'nalishi, biznes turi emas
  assert.equal((await api(env, business, '/api/me')).data.user.category, null);
});

test('biznes sohasi: soha tanlanganda turlar chiqadi, orqaga sohalarga qaytaradi', async () => {
  const user = tgUser(24);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:business');
  await say(env, user, 'Aziz');
  await say(env, user, 'Dental Plus');

  // Soha tanlandi: xabar o'sha sohaning turlariga almashadi
  await press(env, user, 'sec:g_health');
  const edit = tg.last('editMessageText').body;
  assert.match(edit.text, /Tibbiyot va salomatlik/);
  const buttons = edit.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((b) => b.callback_data === 'cat:dental'));
  assert.equal(buttons.at(-1).callback_data, 'sec:list');
  assert.ok(buttons.slice(0, -1).every((b) => b.callback_data.startsWith('cat:')));

  // Orqaga: yana sohalar
  await press(env, user, 'sec:list');
  const back = tg.last('editMessageText').body.reply_markup.inline_keyboard.flat();
  assert.equal(back.filter((b) => b.callback_data.startsWith('sec:')).length, 17);

  // Tur tanlandi: keyingi savol (hudud, keyin telefon) va tur saqlanadi
  await press(env, user, 'cat:dental');
  await press(env, user, 'rgn:andijan');
  assert.match(lastText(24), /telefon raqamingizni/);
  await shareContact(env, user, '998901112299');
  assert.equal((await api(env, user, '/api/me')).data.user.category, 'dental');

  // Noma'lum soha tugmasi eskirgan hisoblanadi
  const other = tgUser(25);
  await say(env, other, '/start');
  await press(env, other, 'lang:uz');
  await press(env, other, 'role:business');
  await say(env, other, 'Aziz');
  await say(env, other, 'Market');
  tg.clear();
  await press(env, other, 'sec:g_yoq');
  assert.match(tg.last('answerCallbackQuery').body.text, /eskirgan|eski/i);
});

test('eskirgan tugma bosilsa ogohlantiradi', async () => {
  const user = tgUser(30);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  tg.clear();
  await press(env, user, 'role:business');
  const answer = tg.last('answerCallbackQuery');
  assert.match(answer.body.text, /eskirgan/);
  assert.equal(tg.sent(30).length, 0);
});

test('ro‘yxatdan o‘tgan foydalanuvchi /start bosganda bosh menyu chiqadi', async () => {
  const user = tgUser(40);
  await registerBusiness(env, user);
  await say(env, user, '/start');
  const home = tg.sent(40).at(-1);
  assert.match(home.body.text, /Assalomu alaykum, Aziz/);
  const buttons = home.body.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((b) => b.web_app?.url === `${ORIGIN}/`));
  // Biznesda tasodifan bosib yuborilmasligi uchun na yangilash, na o'chirish tugmasi bor (o'chirish faqat ilova ichida)
  assert.ok(!buttons.some((b) => b.callback_data === 'biz:delete'));
  assert.ok(!buttons.some((b) => b.callback_data === 'reg:restart'));

  // Blogerda esa "Ma'lumotlarni yangilash"
  const blogger = tgUser(41);
  await registerBlogger(env, blogger);
  await say(env, blogger, '/start');
  const bloggerButtons = tg.sent(41).at(-1).body.reply_markup.inline_keyboard.flat();
  assert.ok(bloggerButtons.some((b) => b.callback_data === 'reg:restart'));
});

test('/lang tilni o‘zgartiradi', async () => {
  const user = tgUser(50);
  await registerBusiness(env, user);
  await say(env, user, '/lang');
  await press(env, user, 'setlang:ru');
  assert.match(lastText(50), /Здравствуйте, Aziz/);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.lang, 'ru');
});

test('/stats faqat admin uchun', async () => {
  const admin = tgUser(999);
  const other = tgUser(60);
  await registerBusiness(env, other);
  tg.clear();
  await say(env, other, '/stats');
  assert.doesNotMatch(lastText(60), /Statistika/);
  await say(env, admin, '/stats');
  assert.match(lastText(999), /Statistika/);
  assert.match(lastText(999), /Bizneslar: 1/);
});

test('biznes o‘chirib, bloger bo‘lib qayta ro‘yxatdan o‘tsa, vazifalari qolmaydi', async () => {
  const user = tgUser(70);
  await registerBusiness(env, user);
  assert.equal((await createCampaign(env, user)).status, 201);
  await press(env, user, 'biz:delete');
  await press(env, user, 'biz:yes');
  await press(env, user, 'role:blogger');
  // Qayta ro'yxatdan o'tish tugamaguncha ilova "ro'yxatdan o'ting" deydi
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.registered, false);
  await registerBlogger(env, tgUser(72));
  const campaigns = await api(env, tgUser(72), '/api/campaigns');
  assert.equal(campaigns.data.campaigns.length, 0);
});

test('guruhdagi xabarlarga javob berilmaydi', async () => {
  const user = tgUser(80);
  await sendUpdate(env, { message: { message_id: 1, date: 0, chat: { id: -100, type: 'group' }, from: user, text: '/start' } });
  assert.equal(tg.calls.length, 0);
});

test('/setup webhook, menyu tugmasi va buyruqlarni sozlaydi', async () => {
  const { webhookSecret } = await import('../src/telegram.js');
  const bad = await worker.fetch(new Request(`${ORIGIN}/setup`, { method: 'POST', headers: { 'x-setup-key': 'x' } }), env);
  assert.equal(bad.status, 403);

  const res = await worker.fetch(
    new Request(`${ORIGIN}/setup`, { method: 'POST', headers: { 'x-setup-key': await webhookSecret(env.BOT_TOKEN) } }),
    env
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.bot, 'ovoza_test_bot');
  const hook = tg.last('setWebhook');
  assert.equal(hook.body.url, `${ORIGIN}/telegram/webhook`);
  assert.equal(hook.body.secret_token, await webhookSecret(env.BOT_TOKEN));
  assert.equal(tg.last('setChatMenuButton').body.menu_button.web_app.url, `${ORIGIN}/`);
  const commands = tg.calls.filter((c) => c.method === 'setMyCommands');
  assert.equal(commands.length, 4); // shaxsiy chat va guruhlar uchun, ikki tilda
  const group = commands.find((c) => c.body.scope?.type === 'all_group_chats' && !c.body.language_code);
  assert.deepEqual(group.body.commands.map((c) => c.command), ['ulash', 'moderatsiya', 'stats', 'korishlar']);
  assert.equal(tg.last('setChatMenuButton').body.menu_button.text, 'Miqyos');
  assert.equal(tg.last('setMyName').body.name, 'Miqyos');
});

test('/setup bot ismini faqat farq qilsa o‘zgartiradi, xato bo‘lsa ham ishlaydi', async () => {
  const { webhookSecret } = await import('../src/telegram.js');
  const key = await webhookSecret(env.BOT_TOKEN);
  const run = () => worker.fetch(new Request(`${ORIGIN}/setup`, { method: 'POST', headers: { 'x-setup-key': key } }), env);
  const renames = () => tg.calls.filter((c) => c.method === 'setMyName').length;

  // Birinchi marta: eski ism "Ovoza" -> "Miqyos"
  assert.equal((await run()).status, 200);
  assert.equal(renames(), 1);

  // Ism allaqachon "Miqyos": qayta yozilmaydi (Telegram tez-tez o'zgartirishni cheklaydi)
  tg.clear();
  assert.equal((await run()).status, 200);
  assert.equal(renames(), 0);

  // Telegram ismni bermasa ham /setup muvaffaqiyatli tugaydi
  tg.fail('getMyName');
  tg.clear();
  assert.equal((await run()).status, 200);
  assert.ok(tg.last('setWebhook'));
  assert.ok(tg.last('setMyDescription'));
});

test('Telegram tugma signaliga xato qaytarsa ham javob saqlanadi', async () => {
  tg.fail('answerCallbackQuery');
  const user = tgUser(90);
  await registerBusiness(env, user);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.registered, true);
  assert.equal(me.data.user.category, 'beauty');
});

test('saytdagi havola: rol va til tayyor bo‘lsa, darhol ism so‘raladi', async () => {
  const user = tgUser(110, { language_code: 'en' });
  await say(env, user, '/start business-ru');
  const sent = tg.sent(110);
  assert.match(sent.at(-2).body.text, /Регистрация для бизнеса/);
  assert.match(sent.at(-1).body.text, /Напишите ваше имя/);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.role, 'business');
  assert.equal(me.data.user.lang, 'ru');
  assert.equal(me.data.registered, false);
  await say(env, user, 'Азиз');
  assert.match(lastText(110), /названи[ея] магазина/);
});

test('saytdagi havola: faqat rol bo‘lsa, til so‘raladi va rol savoli o‘tkazib yuboriladi', async () => {
  const user = tgUser(111);
  await say(env, user, '/start blogger');
  const question = tg.sent(111).at(-1);
  assert.match(question.body.text, /Tilni tanlang/);
  assert.equal(question.body.reply_markup.inline_keyboard[0][0].callback_data, 'lang:uz:blogger');
  await press(env, user, 'lang:uz:blogger');
  assert.match(lastText(111), /Ismingizni yozing/);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.role, 'blogger');
});

test('saytdagi havola: noma’lum parametr oddiy boshlanishga olib keladi', async () => {
  const user = tgUser(112);
  await say(env, user, '/start hello');
  const question = tg.sent(112).at(-1);
  assert.equal(question.body.reply_markup.inline_keyboard[0][0].callback_data, 'lang:uz');
});

const refOf = (id) => env.DB.prepare('SELECT ref FROM users WHERE tg_id = ?1').bind(id).first('ref');

test('referal havola: rol va til tayyor, kod saqlanadi va /ref hisobotda ko‘rinadi', async () => {
  const user = tgUser(114);
  await say(env, user, '/start blogger-uz-ref-Dildora');
  assert.match(lastText(114), /Ismingizni yozing/);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.role, 'blogger');
  assert.equal(await refOf(114), 'dildora');

  // Ikkinchi marta boshqa kod bilan kirsa, birinchisi o‘zgarmaydi
  await say(env, user, '/start ref-boshqa');
  assert.equal(await refOf(114), 'dildora');

  const admin = tgUser(999);
  await say(env, admin, '/ref');
  assert.match(lastText(999), /dildora.*jami 1, ro‘yxatdan o‘tgan 0/);
  await say(env, admin, '/ref nomalum');
  assert.match(lastText(999), /hech kim kelmagan/);
  await say(env, user, '/ref');
  assert.doesNotMatch(lastText(114), /Referal hisobot/);
});

test('/ref <kod>: shu kod bilan kelgan blogerlar ro‘yxati (ism, holat, obunachi), telefonsiz', async () => {
  const done = tgUser(117, { username: 'dilnoza_b' });
  await registerBlogger(env, done);
  await env.DB.prepare("UPDATE users SET ref = 'dildora' WHERE tg_id = 117").run();
  await say(env, tgUser(118), '/start blogger-uz-ref-dildora');

  const admin = tgUser(999);
  await say(env, admin, '/ref dildora');
  const text = lastText(999);
  assert.match(text, /jami 2, ro‘yxatdan o‘tgan 1, tasdiqlangan bloger 1/);
  assert.match(text, /Dilnoza \(@dilnoza_b\)\s+bloger, tasdiqlangan ✅, Instagram/);
  assert.match(text, /ro‘yxatdan o‘tishni tugatmagan/);
  assert.doesNotMatch(text, /\+998/);
});

test('referal havola: faqat kod bo‘lsa ham ishlaydi, ro‘yxatdan o‘tgan foydalanuvchiga yozilmaydi', async () => {
  const user = tgUser(115);
  await say(env, user, '/start ref-dildora');
  assert.equal(await refOf(115), 'dildora');
  assert.equal(tg.sent(115).at(-1).body.reply_markup.inline_keyboard[0][0].callback_data, 'lang:uz');

  const old = tgUser(116);
  await registerBusiness(env, old);
  await say(env, old, '/start blogger-uz-ref-dildora');
  assert.equal(await refOf(116), null);
});

test('saytdagi havola: ro‘yxatdan o‘tgan foydalanuvchiga bosh menyu chiqadi', async () => {
  const user = tgUser(113);
  await registerBusiness(env, user);
  await say(env, user, '/start blogger-uz');
  assert.match(lastText(113), /Assalomu alaykum/);
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.role, 'business');
});

test('TikTok tanlanmaydi (O‘zbekistonda bloklangan): ro‘yxatda yo‘q, eski tugma va vazifa rad etiladi', async () => {
  const user = tgUser(140);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Dilnoza');
  const keyboard = tg.sent(140).at(-1).body.reply_markup.inline_keyboard.flat().filter((b) => !b.callback_data.startsWith('back:')).map((b) => b.text);
  assert.deepEqual(keyboard, ['Instagram', 'Telegram', 'YouTube']);

  await press(env, user, 'plat:TikTok');
  const me = await api(env, user, '/api/me');
  assert.equal(me.data.user.platform ?? null, null);

  const business = tgUser(141);
  await registerBusiness(env, business);
  const res = await createCampaign(env, business, { platforms: ['TikTok'] });
  assert.equal(res.status, 400);
});

test('/help Instagram va menejer havolasini ko‘rsatadi', async () => {
  const user = tgUser(4242);
  await say(env, user, '/help');
  const text = lastText(user.id);
  assert.match(text, /instagram\.com\/miqyos\.uz/);
  assert.match(text, /t\.me\/Miqyos_menejer/);
});

test('"Orqaga" tugmasi: oldingi savolga qaytadi, javobni to‘g‘rilash mumkin', async () => {
  const user = tgUser(150);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Xato Ism');
  const back = () => tg.last('sendMessage').body.reply_markup.inline_keyboard.flat().find((b) => b.callback_data?.startsWith('back:'));
  assert.equal(back().callback_data, 'back:platform');
  await press(env, user, 'back:platform');
  assert.match(lastText(150), /Ismingiz/i);
  await say(env, user, 'To‘g‘ri Ism');
  await press(env, user, 'plat:Instagram');
  await say(env, user, 'https://instagram.com/togri');
  await press(env, user, 'fol:1000-5000');
  assert.equal(back().callback_data, 'back:reels');
  await press(env, user, 'back:reels');
  assert.match(lastText(150), /Obunachilaringiz soni/);
  await press(env, user, 'back:reels'); // eskirgan tugma: hech narsa o‘zgarmaydi
  await press(env, user, 'back:followers');
  assert.match(lastText(150), /profilingiz havolasini/);
  await press(env, user, 'back:profile');
  assert.match(lastText(150), /ijtimoiy tarmog/);
});
