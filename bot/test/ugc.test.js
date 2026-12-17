// UGC video: bloger video tayyorlab beradi, o'z sahifasiga joylamaydi, biznes o'z sahifasida ishlatadi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { ORIGIN, api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const business = tgUser(100);
const blogger = tgUser(200);
const texts = (id) => tg.calls.filter((c) => Number(c.body?.chat_id) === id).map((c) => c.body.text || c.body.caption || '').join('\n');
const ugc = { contentMode: 'ugc', usageMonths: 3, adsAllowed: true, dealType: 'money', value: 150000 };

const getPublic = async (path) => {
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`), env);
  return { status: res.status, data: await res.json() };
};

test('kontent turi yuborilmasa vazifa oddiy post bo‘ladi', async () => {
  await registerBusiness(env, business);
  const res = await createCampaign(env, business);
  assert.equal(res.data.campaign.contentMode, 'post');
  assert.equal(res.data.campaign.usageMonths, 0);
  assert.equal(res.data.campaign.adsAllowed, false);
});

test('UGC: obunachi va ko‘rish talabi serverda 0 bo‘ladi, muddat va reklama ruxsati saqlanadi', async () => {
  await registerBusiness(env, business);
  const res = await createCampaign(env, business, { ...ugc, minFollowers: 5000, minViews: 10000 });
  const c = res.data.campaign;
  assert.equal(c.contentMode, 'ugc');
  assert.equal(c.minFollowers, 0);
  assert.equal(c.minViews, 0);
  assert.equal(c.usageMonths, 3);
  assert.equal(c.adsAllowed, true);
  assert.equal(c.dealType, 'money');
});

test('UGC: muddat noto‘g‘ri yoki yo‘q bo‘lsa rad etiladi, noma’lum tur ham', async () => {
  await registerBusiness(env, business);
  const bad = await createCampaign(env, business, { ...ugc, usageMonths: 2 });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.fields, ['usageMonths']);
  const none = await createCampaign(env, business, { contentMode: 'ugc' });
  assert.equal(none.status, 400);
  const weird = await createCampaign(env, business, { contentMode: 'video' });
  assert.deepEqual(weird.data.fields, ['contentMode']);
});

test('UGC vazifada platforma filtri yo‘q: boshqa platformadagi blogerga ham xabar boradi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  await createCampaign(env, business, { ...ugc, platforms: ['YouTube'] });
  await runCron(env);
  assert.match(texts(200), /UGC video: bloger videoni biznesga topshiradi/);
  assert.match(texts(200), /ishlatish muddati 3 oy/);
});

test('UGC: eski mini ilova (ugcAck yubormaydi) so‘rov yubora olmaydi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const c = (await createCampaign(env, business, ugc)).data.campaign;
  const old = await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: {} });
  assert.equal(old.status, 409);
  assert.equal(old.data.error, 'ugc_ack');
  const ok = await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { ugcAck: true } });
  assert.equal(ok.status, 201);
});

test('UGC to‘liq oqim: qabul, video havolasi, tuzatish tugmasi, tasdiq; ochiq saytda chiqmaydi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const c = (await createCampaign(env, business, ugc)).data.campaign;
  const app = (await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application;
  tg.clear();
  await api(env, business, `/api/applications/${app.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  assert.match(texts(200), /UGC video:/);
  assert.match(texts(200), /o‘z sahifangizga joylamang/);
  assert.doesNotMatch(texts(200), /Miqyos saytidagi keyslarda chiqadi/);

  tg.clear();
  const sent = await api(env, blogger, `/api/applications/${app.id}/result`, {
    method: 'POST',
    body: { postUrl: 'https://drive.google.com/file/d/ABC/view' }
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const msg = tg.sent(business.id).at(-1);
  assert.match(msg.body.text, /Bloger videoni topshirdi/);
  const buttons = msg.body.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((b) => b.text === '✏️ Tuzatish kerak' && b.callback_data === `rs:d:${app.id}`));
  assert.ok(buttons.some((b) => b.text === '🎬 Videoni ochish'));

  tg.clear();
  await press(env, business, `rs:c:${app.id}`, 'Bloger videoni topshirdi');
  // Jamoaga "Yangi keys" kartasi va video havolasi chiqmaydi
  assert.doesNotMatch(texts(999), /#Keys/);
  assert.doesNotMatch(texts(999), /drive\.google\.com/);
  // Blogerga saytdagi keys havolasi yo'q
  assert.doesNotMatch(texts(200), /keyslar\.html/);
  // Ochiq API'da UGC natija ham, vazifa ham, biznes ham yo'q
  const list = await getPublic('/public/cases');
  assert.deepEqual(list.data.businesses, []);
});

test('UGC bilan birga post natijasi saytda chiqadi (aralash): UGC faqat UGC’ni yashiradi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const ugcC = (await createCampaign(env, business, ugc)).data.campaign;
  const postC = (await createCampaign(env, business, { minFollowers: 0 })).data.campaign;
  for (const [c, url, body] of [[ugcC, 'https://drive.google.com/file/d/ZZZ/view', { ugcAck: true }], [postC, 'https://www.instagram.com/reel/POST1/', {}]]) {
    const app = (await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body })).data.application;
    await api(env, business, `/api/applications/${app.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
    await api(env, blogger, `/api/applications/${app.id}/result`, { method: 'POST', body: { postUrl: url } });
    await press(env, business, `rs:c:${app.id}`, 'Bloger');
  }
  const list = await getPublic('/public/cases');
  assert.equal(list.data.businesses.length, 1);
  assert.equal(list.data.businesses[0].cases, 1);
  const detail = await getPublic(`/public/cases/${list.data.businesses[0].id}`);
  const all = JSON.stringify(detail.data);
  assert.match(all, /instagram\.com\/reel\/POST1/);
  assert.doesNotMatch(all, /drive\.google\.com/);
  assert.equal(detail.data.campaigns.length, 1);
});

test('UGC: "Tuzatish kerak" jamoa guruhiga nizo kartasini yubormaydi, bloger xabar oladi va qayta yubora oladi', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const c = (await createCampaign(env, business, ugc)).data.campaign;
  const app = (await api(env, blogger, `/api/campaigns/${c.id}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application;
  await api(env, business, `/api/applications/${app.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  const send = (url) => api(env, blogger, `/api/applications/${app.id}/result`, { method: 'POST', body: { postUrl: url } });
  await send('https://drive.google.com/file/d/V1/view');
  tg.clear();
  await press(env, business, `rs:d:${app.id}`, 'Bloger videoni topshirdi');
  assert.doesNotMatch(texts(999), /#Muammo|Kelishmovchilik|kelishmovchilik/);
  assert.match(texts(200), /muammo borligini aytdi/i);
  const again = await send('https://drive.google.com/file/d/V2/view');
  assert.equal(again.status, 200);
  assert.match(texts(100), /Bloger natijani qayta yubordi/);
});

test('UGC video talablari: standart, o‘zgartirilgan, noto‘g‘ri qiymat; post vazifada yo‘q', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const def = (await createCampaign(env, business, ugc)).data.campaign;
  assert.deepEqual(def.videoSpec, { seconds: 30, orientation: 'vertical', face: 'any', lang: 'any', subtitles: false, revisions: 1 });

  const custom = await createCampaign(env, business, {
    ...ugc, videoSpec: { seconds: 60, orientation: 'horizontal', face: 'yes', lang: 'uz', subtitles: true, revisions: 2 }
  });
  assert.equal(custom.data.campaign.videoSpec.seconds, 60);
  assert.equal(custom.data.campaign.videoSpec.face, 'yes');
  assert.equal(custom.data.campaign.videoSpec.subtitles, true);

  for (const bad of [{ seconds: 45 }, { orientation: 'square' }, { revisions: 5 }, { subtitles: 'ha' }, 'salom']) {
    const res = await createCampaign(env, business, { ...ugc, videoSpec: bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.deepEqual(res.data.fields, ['videoSpec']);
  }
  const post = (await createCampaign(env, business, { videoSpec: { seconds: 60 } })).data.campaign;
  assert.equal(post.videoSpec, null);

  // Blogerga xabar va qabul xabarida talablar chiqadi
  await createCampaign(env, business, { ...ugc, videoSpec: { seconds: 60, face: 'yes', subtitles: true, revisions: 0 } });
  await runCron(env);
  await runCron(env);
  assert.match(texts(200), /60 soniya · vertikal 9:16 · yuz ko‘rinadi · subtitr bilan · tuzatishsiz/);
  const mine = (await api(env, blogger, `/api/campaigns/${custom.data.campaign.id}/apply`, { method: 'POST', body: { ugcAck: true } })).data.application;
  tg.clear();
  await api(env, business, `/api/applications/${mine.id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  assert.match(texts(200), /Video talablari: 60 soniya · gorizontal 16:9 · yuz ko‘rinadi · o‘zbek tilida · subtitr bilan · 2 ta tuzatish/);
  const list = await api(env, blogger, '/api/my/applications');
  assert.equal(list.data.applications[0].campaign.videoSpec.seconds, 60);
});
