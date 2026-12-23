// UGC video fayli (src/ugcvideo.js): bloger tayyor videoni havola o'rniga to'g'ridan-to'g'ri botga yuboradi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { runReminders } from '../src/reminders.js';
import { createTelegram } from '../src/telegram.js';
import {
  OLD_TOKEN, ORIGIN, TOKEN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, say, sendFile,
  sendPhoto, sendVideo, tgUser
} from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const business = tgUser(100);
const blogger = tgUser(200);
const ugc = { contentMode: 'ugc', usageMonths: 3, adsAllowed: true, dealType: 'money', value: 150000 };
const MEDIA = ['sendVideo', 'sendDocument', 'sendAnimation'];
// Shu chatga yuborilgan faylli xabarlar (video, fayl, ovozsiz video)
const media = (chatId) => tg.calls.filter((c) => MEDIA.includes(c.method) && Number(c.body.chat_id) === chatId);
const lastText = (chatId) => tg.sent(chatId).at(-1)?.body.text || '';
const buttonsOf = (call) => (call?.body.reply_markup?.inline_keyboard || []).flat();
const row = (appId) => env.DB.prepare('SELECT * FROM applications WHERE id = ?1').bind(appId).first();
const waitApp = async (id = blogger.id) => (await env.DB.prepare('SELECT ugc_wait_app FROM users WHERE tg_id = ?1').bind(id).first()).ugc_wait_app;

// Biznes va bloger ro'yxatdan o'tadi, UGC vazifa ochiladi, bloger so'rov yuboradi; accept — biznes qabul qiladi
async function ugcApp({ accept = true, campaign = {}, who = blogger, owner = business } = {}) {
  const c = (await createCampaign(env, owner, { ...ugc, ...campaign })).data.campaign;
  const app = (await api(env, who, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application;
  if (accept) await api(env, owner, `/api/applications/${app.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  return app.id;
}
async function setup(opts) {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  return ugcApp(opts);
}

test('qabul xabarida "Videoni yuborish" tugmasi; bloger videoni chatga tashlaydi, biznesga video va karta boradi', async () => {
  const appId = await setup();
  const accepted = tg.sent(blogger.id).at(-1);
  assert.match(accepted.body.text, /videoni shu botga yuboring/);
  assert.deepEqual(buttonsOf(accepted)[0], { text: '🎬 Videoni yuborish', callback_data: `uv:s:${appId}` });

  tg.clear();
  await sendVideo(env, blogger, 'VID1', { caption: 'Birinchi variant' });

  // Biznesga avval video (file_id bilan, yuklab olinmaydi), keyin karta unga javob sifatida
  const [video] = media(business.id);
  assert.equal(video.method, 'sendVideo');
  assert.equal(video.body.video, 'VID1');
  assert.match(video.body.caption, /Sport kiyimlari|«/);
  assert.equal(tg.calls.some((c) => c.method === 'getFile'), false);
  const card = tg.sent(business.id).at(-1);
  assert.match(card.body.text, /Bloger videoni topshirdi/);
  assert.match(card.body.text, /Video yuqoridagi xabarda\. Ko‘rinmasa, «Videoni qayta yuborish» ni bosing/);
  assert.match(card.body.text, /Birinchi variant/);
  assert.doesNotMatch(card.body.text, /null|undefined|yuklab oling/);
  assert.equal(typeof card.body.reply_parameters.message_id, 'number');
  assert.equal(card.body.reply_parameters.allow_sending_without_reply, true);
  assert.ok(tg.calls.indexOf(video) < tg.calls.indexOf(card));
  assert.deepEqual(
    buttonsOf(card).map((b) => b.callback_data),
    [`rs:c:${appId}`, `rs:d:${appId}`, `uv:g:${appId}`]
  );
  assert.equal(buttonsOf(card)[2].text, '🎬 Videoni qayta yuborish');

  // Blogerga tasdiq, "Boshqa video yuborish" tugmasi bilan
  const done = tg.sent(blogger.id).at(-1);
  assert.match(done.body.text, /Video biznesga yuborildi/);
  assert.equal(buttonsOf(done)[0].callback_data, `uv:s:${appId}`);

  // Bazada: fayl bor, havola yo'q. Ilovada "video: true", file_id tashqariga chiqmaydi
  const saved = await row(appId);
  assert.equal(saved.result_status, 'submitted');
  assert.equal(saved.result_file_id, 'VID1');
  assert.equal(saved.result_file_kind, 'video');
  assert.equal(saved.post_url, null);
  for (const [who, path, key] of [[blogger, '/api/my/applications', 'applications'], [business, '/api/requests', 'requests']]) {
    const res = await api(env, who, path);
    const result = res.data[key][0].result;
    assert.equal(result.video, true, path);
    assert.equal(result.postUrl, null);
    assert.equal(result.note, 'Birinchi variant');
    assert.doesNotMatch(JSON.stringify(res.data), /VID1/);
  }
});

test('biznes tasdiqlaydi: kartada "Videoni qayta yuborish" tugmasi qoladi va tasdiqdan keyin ham ishlaydi', async () => {
  const appId = await setup();
  await sendVideo(env, blogger, 'VID1');
  const card = tg.sent(business.id).at(-1);
  tg.clear();
  await press(env, business, `rs:c:${appId}`, 'Bloger videoni topshirdi', { reply_markup: card.body.reply_markup });
  assert.equal((await row(appId)).result_status, 'confirmed');
  const edited = tg.calls.find((c) => c.method === 'editMessageText');
  assert.deepEqual(buttonsOf(edited).map((b) => b.callback_data), [`uv:g:${appId}`]);
  // UGC video ochiq saytda chiqmaydi
  const cases = await (await worker.fetch(new Request(`${ORIGIN}/public/cases`), env)).json();
  assert.deepEqual(cases.businesses, []);

  tg.clear();
  await press(env, business, `uv:g:${appId}`);
  assert.equal(media(business.id)[0].body.video, 'VID1');
  // Begona odam (boshqa biznes, bloger) videoni ololmaydi
  const other = tgUser(101);
  await registerBusiness(env, other, { phone: '+998901110101' });
  tg.clear();
  await press(env, other, `uv:g:${appId}`);
  await press(env, blogger, `uv:g:${appId}`);
  assert.deepEqual(media(other.id).concat(media(blogger.id)), []);

  // Tasdiqlangan so'rovga yangi video qabul qilinmaydi
  await sendVideo(env, blogger, 'VID2');
  assert.match(lastText(blogger.id), /video kutayotgan UGC so‘rovingiz yo‘q/);
  assert.equal((await row(appId)).result_file_id, 'VID1');
});

test('video fayl sifatida va ovozsiz video ham qabul qilinadi; video bo‘lmagan fayl rad etiladi', async () => {
  const appId = await setup();
  tg.clear();
  await sendFile(env, blogger, 'DOC-PDF', { mime: 'application/pdf', name: 'shartnoma.pdf' });
  assert.match(lastText(blogger.id), /Bu video emas/);
  assert.equal((await row(appId)).result_status, null);
  assert.deepEqual(media(business.id), []);

  // Fayl sifatida: sifat buzilmaydi. Biznesga ham fayl sifatida boradi
  await sendFile(env, blogger, 'DOC-MOV', { mime: 'video/quicktime', name: 'IMG_0001.MOV' });
  assert.equal(media(business.id).at(-1).method, 'sendDocument');
  assert.equal(media(business.id).at(-1).body.document, 'DOC-MOV');
  assert.equal((await row(appId)).result_file_kind, 'document');
  assert.match(lastText(business.id), /Bloger videoni topshirdi/);

  // MIME turi noma'lum, lekin nomi video: qabul qilinadi (qayta yuborish — "qayta yubordi")
  await sendFile(env, blogger, 'DOC-MP4', { mime: 'application/octet-stream', name: 'final.mp4' });
  assert.equal((await row(appId)).result_file_id, 'DOC-MP4');
  assert.match(lastText(business.id), /Bloger natijani qayta yubordi/);

  // Ovozsiz video Telegram'da "animation" bo'lib keladi; qisqa GIF video emas
  await say(env, blogger, undefined, { animation: { file_id: 'GIF', duration: 3 }, document: { file_id: 'GIF', mime_type: 'video/mp4' } });
  assert.match(lastText(blogger.id), /Bu video emas/);
  assert.equal((await row(appId)).result_file_id, 'DOC-MP4');
  await say(env, blogger, undefined, { animation: { file_id: 'MUTE', duration: 28 }, document: { file_id: 'MUTE', mime_type: 'video/mp4' } });
  assert.equal(media(business.id).at(-1).method, 'sendAnimation');
  assert.equal((await row(appId)).result_file_kind, 'animation');
});

test('UGC so‘rovi yo‘q bloger: videoga tushuntirish, boshqa fayl va rasm odatdagidek', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  // Oddiy (post) vazifadagi qabul qilingan so'rov video kutmaydi
  const c = (await createCampaign(env, business, { minFollowers: 0 })).data.campaign;
  const app = (await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: {} })).data.application;
  await api(env, business, `/api/applications/${app.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  tg.clear();
  await sendVideo(env, blogger, 'VID1');
  assert.match(lastText(blogger.id), /video kutayotgan UGC so‘rovingiz yo‘q/);
  assert.equal((await row(app.id)).result_status, null);
  assert.deepEqual(media(business.id), []);

  // Video bo'lmagan fayl: UGC haqida xabar yo'q (bosh menyu)
  tg.clear();
  await sendFile(env, blogger, 'DOC', { mime: 'application/pdf', name: 'a.pdf' });
  assert.doesNotMatch(lastText(blogger.id), /video/i);
  // Rasm avvalgidek statistika skrinshoti
  await sendPhoto(env, blogger, 'STATS9');
  assert.equal((await env.DB.prepare('SELECT stats_file_id FROM users WHERE tg_id = 200').first()).stats_file_id, 'STATS9');
  // Biznes video yuborsa, UGC oqimi ishlamaydi
  tg.clear();
  await sendVideo(env, business, 'BIZVID');
  assert.doesNotMatch(lastText(business.id), /UGC/);
});

test('bir nechta UGC so‘rov: bot video qaysi vazifa uchunligini so‘raydi, video qayta yuborilmaydi', async () => {
  const first = await setup({ campaign: { title: 'Kofe haqida video' } });
  const second = await ugcApp({ campaign: { title: 'Non haqida video' } });
  tg.clear();
  await sendVideo(env, blogger, 'VID-A', { message_id: 5001, caption: 'non uchun' });
  const ask = tg.sent(blogger.id).at(-1);
  assert.match(ask.body.text, /qaysi vazifa uchun/);
  assert.equal(ask.body.reply_parameters.message_id, 5001);
  assert.deepEqual(buttonsOf(ask).map((b) => b.callback_data).sort(), [`uv:p:${first}`, `uv:p:${second}`].sort());
  assert.ok(buttonsOf(ask).some((b) => /Non haqida video/.test(b.text)));
  assert.equal((await row(first)).result_status, null);
  assert.equal((await row(second)).result_status, null);
  assert.deepEqual(media(business.id), []);

  // Tanlov: video tugma javob bergan xabardan olinadi
  await press(env, blogger, `uv:p:${second}`, 'Bu video qaysi vazifa uchun?', {
    reply_to_message: { message_id: 5001, video: { file_id: 'VID-A' }, caption: 'non uchun' }
  });
  assert.equal((await row(second)).result_file_id, 'VID-A');
  assert.equal((await row(second)).result_note, 'non uchun');
  assert.equal((await row(first)).result_status, null);
  assert.equal(media(business.id).at(-1).body.video, 'VID-A');
  // Tanlov tugmalari olib tashlanadi
  assert.deepEqual(tg.calls.find((c) => c.method === 'editMessageReplyMarkup').body.reply_markup, { inline_keyboard: [] });

  // Tugma ikki marta bosilsa, biznesga ikkinchi marta yuborilmaydi
  tg.clear();
  await press(env, blogger, `uv:p:${second}`, 'Bu video qaysi vazifa uchun?', {
    reply_to_message: { message_id: 5001, video: { file_id: 'VID-A' }, caption: 'non uchun' }
  });
  assert.deepEqual(media(business.id), []);
  assert.deepEqual(tg.sent(business.id), []);

  // Video kutayotgan bitta so'rov qolgan bo'lsa ham bot taxmin qilmaydi: bu ikkinchisining tuzatilgan varianti bo'lishi mumkin
  tg.clear();
  await sendVideo(env, blogger, 'VID-B', { message_id: 5002 });
  const again = tg.sent(blogger.id).at(-1);
  assert.match(again.body.text, /qaysi vazifa uchun/);
  // Video kutayotgani birinchi, tekshiruvdagisi keyin
  assert.deepEqual(buttonsOf(again).map((b) => b.callback_data), [`uv:p:${first}`, `uv:p:${second}`]);
  assert.equal((await row(first)).result_status, null);
  assert.equal((await row(second)).result_file_id, 'VID-A');
  assert.deepEqual(media(business.id), []);
  await press(env, blogger, `uv:p:${first}`, 'Bu video qaysi vazifa uchun?', { reply_to_message: { message_id: 5002, video: { file_id: 'VID-B' } } });
  assert.equal((await row(first)).result_file_id, 'VID-B');
  assert.match(lastText(business.id), /Bloger videoni topshirdi[\s\S]*Kofe haqida video|Kofe haqida video[\s\S]*Bloger videoni topshirdi/);

  // Ikkalasi ham tekshiruvda: yangi variant qaysi biri uchunligi yana so'raladi
  tg.clear();
  await sendVideo(env, blogger, 'VID-C');
  assert.match(lastText(blogger.id), /qaysi vazifa uchun/);
  // Asl xabar topilmasa (o'chirilgan): so'rov eslab qolinadi, bloger videoni qayta yuboradi
  await press(env, blogger, `uv:p:${first}`, 'Bu video qaysi vazifa uchun?');
  assert.equal(await waitApp(), first);
  assert.match(lastText(blogger.id), /Kofe haqida video[\s\S]*shu chatga yuboring/);
  await sendVideo(env, blogger, 'VID-C');
  assert.equal((await row(first)).result_file_id, 'VID-C');
  assert.equal((await row(second)).result_file_id, 'VID-A');
  assert.equal(await waitApp(), null);
  assert.match(lastText(business.id), /Bloger natijani qayta yubordi/);
});

test('ikki biznes: bir biznes uchun video so‘ralmasdan boshqasiga ketmaydi', async () => {
  const other = tgUser(101);
  await registerBusiness(env, other, { phone: '+998901110101' });
  const a = await setup({ campaign: { title: 'Kofe haqida video' } });
  const c2 = (await createCampaign(env, other, { ...ugc, title: 'Krem haqida video' })).data.campaign;
  const b = (await api(env, blogger, `/api/campaigns/${c2.id}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application.id;
  await api(env, other, `/api/applications/${b}/decision`, { method: 'POST', body: { decision: 'accept' } });

  // Bloger "Videoni yuborish" ni birinchi biznes uchun bosib, ikki variant yuboradi: ikkinchisi so'ralmasdan hech kimga ketmaydi
  await press(env, blogger, `uv:s:${a}`);
  await sendVideo(env, blogger, 'KOFE-1');
  assert.equal((await row(a)).result_file_id, 'KOFE-1');
  tg.clear();
  await sendVideo(env, blogger, 'KOFE-2');
  assert.match(lastText(blogger.id), /qaysi vazifa uchun/);
  assert.equal((await row(a)).result_file_id, 'KOFE-1');
  assert.equal((await row(b)).result_status, null);
  assert.deepEqual(media(other.id).concat(media(business.id)), []);
  assert.deepEqual(tg.sent(other.id), []);
});

test('ko‘p UGC so‘rov: tugmasi bosilgan so‘rov ro‘yxat chegarasidan chiqib qolmaydi', async () => {
  const oldest = await setup({ campaign: { title: 'Eng eski vazifa' } });
  await env.DB.prepare('UPDATE applications SET accepted_at = accepted_at - 1000 WHERE id = ?1').bind(oldest).run();
  const second = tgUser(101); // bitta biznesda bir vaqtda 5 tagacha faol vazifa
  await registerBusiness(env, second, { company: 'Ikkinchi' });
  for (let i = 1; i <= 7; i += 1) await ugcApp({ campaign: { title: `Video ${i}` }, owner: i <= 4 ? business : second });
  await press(env, blogger, `uv:s:${oldest}`);
  tg.clear();
  await sendVideo(env, blogger, 'OLDEST');
  assert.equal((await row(oldest)).result_file_id, 'OLDEST');
  // Tugmasiz: tanlov ro'yxati 6 tadan oshmaydi
  await sendVideo(env, blogger, 'NEXT');
  assert.equal(buttonsOf(tg.sent(blogger.id).at(-1)).length, 6);
});

test('"Videoni yuborish" tugmasi va mini ilova: keyingi video aynan shu so‘rovga biriktiriladi', async () => {
  const first = await setup({ campaign: { title: 'Kofe haqida video' } });
  const second = await ugcApp({ campaign: { title: 'Non haqida video' } });
  tg.clear();
  await press(env, blogger, `uv:s:${second}`);
  assert.equal(await waitApp(), second);
  assert.match(lastText(blogger.id), /«Non haqida video»<\/b> uchun tayyor videoni shu chatga yuboring/);
  await sendVideo(env, blogger, 'VID-N');
  assert.equal((await row(second)).result_file_id, 'VID-N');
  assert.equal((await row(first)).result_status, null);
  assert.equal(await waitApp(), null);

  // Eskirgan bosish (bir kundan oldin) hisobga olinmaydi: ikkita so'rov tekshiruvda/kutmoqda bo'lsa, bot so'raydi
  const third = await ugcApp({ campaign: { title: 'Choy haqida video' } });
  await press(env, blogger, `uv:s:${third}`);
  await env.DB.prepare('UPDATE users SET ugc_wait_at = ugc_wait_at - 90000 WHERE tg_id = 200').run();
  tg.clear();
  await sendVideo(env, blogger, 'VID-OLD');
  assert.match(lastText(blogger.id), /qaysi vazifa uchun/);
  assert.equal((await row(third)).result_status, null);
  assert.equal((await row(first)).result_status, null);
  // Yangi bosish ishlaydi
  await press(env, blogger, `uv:s:${third}`);
  await sendVideo(env, blogger, 'VID-T');
  assert.equal((await row(third)).result_file_id, 'VID-T');

  // Mini ilovadagi "Videoni botga yuborish": bot chatga yozadi
  tg.clear();
  const asked = await api(env, blogger, `/api/applications/${first}/video/request`, { method: 'POST', body: {} });
  assert.equal(asked.status, 200);
  assert.equal(await waitApp(), first);
  assert.match(lastText(blogger.id), /Kofe haqida video/);

  // Begona bloger, biznes, UGC bo'lmagan va qabul qilinmagan so'rov
  const stranger = tgUser(201);
  await registerBlogger(env, stranger, { phone: '+998901110201' });
  assert.equal((await api(env, stranger, `/api/applications/${first}/video/request`, { method: 'POST', body: {} })).status, 404);
  assert.equal((await api(env, business, `/api/applications/${first}/video/request`, { method: 'POST', body: {} })).status, 403);
  const pending = await ugcApp({ accept: false, campaign: { title: 'Kutilayotgan' } });
  const notAccepted = await api(env, blogger, `/api/applications/${pending}/video/request`, { method: 'POST', body: {} });
  assert.deepEqual([notAccepted.status, notAccepted.data.error], [409, 'not_accepted']);
  const postC = (await createCampaign(env, business, { minFollowers: 0 })).data.campaign;
  const postApp = (await api(env, blogger, `/api/campaigns/${postC.id}/apply`, { method: 'POST', body: {} })).data.application;
  await api(env, business, `/api/applications/${postApp.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  const notUgc = await api(env, blogger, `/api/applications/${postApp.id}/video/request`, { method: 'POST', body: {} });
  assert.deepEqual([notUgc.status, notUgc.data.error], [409, 'not_ugc']);
  assert.equal(await waitApp(), first);

  // Bloger botni bloklagan: ilovaga tushunarli xato
  tg.failChat(blogger.id);
  const blocked = await api(env, blogger, `/api/applications/${first}/video/request`, { method: 'POST', body: {} });
  assert.deepEqual([blocked.status, blocked.data.error], [502, 'bot_chat']);
});

test('mini ilova: biznes videoni bot chatida qayta oladi; begona va faylsiz so‘rovda yo‘q', async () => {
  const appId = await setup();
  const send = (who, id = appId) => api(env, who, `/api/applications/${id}/video/send`, { method: 'POST', body: {} });
  assert.equal((await send(business)).status, 404); // hali video yo'q
  await sendVideo(env, blogger, 'VID1');
  tg.clear();
  assert.equal((await send(business)).status, 200);
  assert.equal(media(business.id)[0].body.video, 'VID1');
  assert.equal((await send(blogger)).status, 403);
  const other = tgUser(101);
  await registerBusiness(env, other, { phone: '+998901110101' });
  assert.equal((await send(other)).status, 404);
  assert.deepEqual(media(other.id), []);
  tg.failChat(business.id);
  assert.deepEqual([(await send(business)).status, (await send(business)).data.error], [502, 'bot_chat']);
});

test('tuzatish: bloger tugma bilan qayta yuboradi; havola va fayl bir-birini almashtiradi', async () => {
  const appId = await setup();
  await sendVideo(env, blogger, 'VID1');
  tg.clear();
  await press(env, business, `rs:d:${appId}`, 'Bloger videoni topshirdi');
  const fix = tg.sent(blogger.id).at(-1);
  assert.match(fix.body.text, /videoni shu botga qayta yuboring/);
  assert.equal(buttonsOf(fix)[0].callback_data, `uv:s:${appId}`);
  await sendVideo(env, blogger, 'VID2');
  assert.equal((await row(appId)).result_status, 'submitted');
  assert.equal((await row(appId)).result_file_id, 'VID2');
  assert.equal((await row(appId)).dispute_note, null);
  assert.match(lastText(business.id), /Bloger natijani qayta yubordi/);

  // Havola (zaxira yo'l) faylni almashtiradi: kartada "Videoni ochish" havolasi, qayta yuborish tugmasi yo'q
  tg.clear();
  const link = await api(env, blogger, `/api/applications/${appId}/result`, { method: 'POST', body: { postUrl: 'https://drive.google.com/file/d/L1/view' } });
  assert.equal(link.data.result.video, false);
  assert.equal((await row(appId)).result_file_id, null);
  assert.equal((await row(appId)).result_file_kind, null);
  assert.deepEqual(media(business.id), []);
  const card = tg.sent(business.id).at(-1);
  assert.match(card.body.text, /drive\.google\.com/);
  assert.equal(card.body.reply_parameters, undefined);
  assert.ok(buttonsOf(card).some((b) => b.url && b.text === '🎬 Videoni ochish'));
  assert.equal(buttonsOf(card).some((b) => String(b.callback_data).startsWith('uv:g')), false);

  // Va aksincha: fayl havolani almashtiradi
  await sendVideo(env, blogger, 'VID3');
  assert.equal((await row(appId)).post_url, null);
  assert.equal((await row(appId)).result_file_id, 'VID3');
});

test('videoni yetkazib bo‘lmasa ham natija saqlanadi: fayl topilmadi yoki biznes botni bloklagan', async () => {
  const appId = await setup();
  tg.clear();
  // Telegram faylni topa olmadi (400): karta baribir boradi, tugma bilan keyinroq qayta olish mumkin
  tg.ownFile('VID-LOST', OLD_TOKEN);
  await sendVideo(env, blogger, 'VID-LOST');
  assert.equal((await row(appId)).result_file_id, 'VID-LOST');
  const card = tg.sent(business.id).at(-1);
  assert.match(card.body.text, /Bloger videoni topshirdi/);
  assert.equal(card.body.reply_parameters, undefined);
  assert.match(lastText(blogger.id), /Video biznesga yuborildi/);
  // "Videoni qayta yuborish" bosilganda ham fayl topilmasa — ogohlantirish, bot yiqilmaydi
  tg.clear();
  const res = await press(env, business, `uv:g:${appId}`);
  assert.equal(res.status, 200);
  assert.match(tg.calls.find((c) => c.method === 'answerCallbackQuery').body.text, /yuborib bo‘lmadi/);

  // Biznes botni bloklagan: natija baribir saqlanadi, bloger tasdiq oladi
  tg.failChat(business.id);
  tg.clear();
  await sendVideo(env, blogger, 'VID-OK');
  assert.equal((await row(appId)).result_file_id, 'VID-OK');
  assert.match(lastText(blogger.id), /Video biznesga yuborildi/);
});

test('eski tugma: begona yoki tasdiqlangan so‘rovga video biriktirilmaydi', async () => {
  const appId = await setup();
  const stranger = tgUser(201);
  await registerBlogger(env, stranger, { phone: '+998901110201' });
  tg.clear();
  await press(env, stranger, `uv:s:${appId}`);
  assert.equal(await waitApp(stranger.id), null);
  assert.match(tg.calls.find((c) => c.method === 'answerCallbackQuery').body.text, /video yuborib bo‘lmaydi/);
  // Begona bloger videoni boshqaning so'roviga "tanlab" biriktira olmaydi
  await press(env, stranger, `uv:p:${appId}`, 'Bu video qaysi vazifa uchun?', { reply_to_message: { message_id: 1, video: { file_id: 'EVIL' } } });
  assert.equal((await row(appId)).result_status, null);
  assert.deepEqual(media(business.id), []);
  // Noto'g'ri tugma ma'lumoti
  assert.equal((await press(env, blogger, 'uv:x:1')).status, 200);
  assert.equal((await press(env, blogger, 'uv:s:abc')).status, 200);

  // Tasdiqlangandan keyin eski "Videoni yuborish" tugmasi ishlamaydi
  await sendVideo(env, blogger, 'VID1');
  await press(env, business, `rs:c:${appId}`, 'Bloger videoni topshirdi');
  tg.clear();
  await press(env, blogger, `uv:s:${appId}`);
  assert.equal(await waitApp(), null);
  assert.match(tg.calls.find((c) => c.method === 'answerCallbackQuery').body.text, /video yuborib bo‘lmaydi/);
});

test('ruscha: tugmalar va matnlar', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  await env.DB.prepare("UPDATE users SET lang = 'ru'").run();
  const appId = await ugcApp();
  const accepted = tg.sent(blogger.id).at(-1);
  assert.match(accepted.body.text, /отправьте его в этот бот/);
  assert.equal(buttonsOf(accepted)[0].text, '🎬 Отправить видео');
  tg.clear();
  await sendVideo(env, blogger, 'VID1');
  assert.match(lastText(blogger.id), /Видео отправлено бизнесу/);
  const card = tg.sent(business.id).at(-1);
  assert.match(card.body.text, /Видео в сообщении выше/);
  assert.equal(buttonsOf(card).at(-1).text, '🎬 Прислать видео ещё раз');
  assert.equal(buttonsOf(card).at(-1).callback_data, `uv:g:${appId}`);
});

test('eslatmalar: UGC’da "Videoni yuborish" tugmasi, tekshirilmagan videoda "qayta yuborish" tugmasi', async () => {
  const DAY = 86400;
  const NOON = Math.floor(Date.now() / 1000 / DAY) * DAY + 7 * 3600;
  const remind = (ts = NOON) => runReminders({ env, db: env.DB, tg: createTelegram(TOKEN), origin: ORIGIN }, { ts });
  const appId = await setup();
  await env.DB.prepare('UPDATE applications SET accepted_at = ?1').bind(NOON - 8 * DAY).run();
  tg.clear();
  assert.equal((await remind()).post, 1);
  const late = tg.sent(blogger.id).at(-1);
  assert.match(late.body.text, /uni shu botga yuboring/);
  assert.equal(buttonsOf(late)[0].callback_data, `uv:s:${appId}`);

  await sendVideo(env, blogger, 'VID1');
  await env.DB.prepare('UPDATE applications SET result_at = ?1').bind(NOON - 4 * DAY).run();
  tg.clear();
  assert.equal((await remind(NOON + 60)).review, 1);
  assert.deepEqual(
    buttonsOf(tg.sent(business.id).at(-1)).map((b) => b.callback_data),
    [`rs:c:${appId}`, `rs:d:${appId}`, `uv:g:${appId}`]
  );
});
