import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import {
  ORIGIN, api, createCampaign, createEnv, fakeTelegram, registerBlogger, registerBusiness, runCron, say, sendUpdate, tgUser
} from './helpers.js';

// createEnv() da ADMIN_IDS = '999'
const ADMIN = 999;
let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const lastText = (chatId) => tg.sent(chatId).at(-1)?.body.text ?? '';

// Botdan havola olib, panelga kiradi; sessiya cookie'sini qaytaradi
async function loginLink() {
  await say(env, tgUser(ADMIN), '/admin');
  return tg.sent(ADMIN).at(-1).body.reply_markup.inline_keyboard[0][0].url;
}

async function login() {
  const res = await worker.fetch(new Request(await loginLink()), env);
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

async function panel(cookie, path, { method = 'GET', body, csrf = true } = {}) {
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(csrf ? { 'x-ovoza-admin': '1' } : {}),
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    env
  );
  return { status: res.status, data: await res.json(), headers: res.headers };
}

test('kirish: /admin faqat adminga bir martalik havola beradi, sessiya cookie bilan', async () => {
  // Admin bo'lmagan foydalanuvchi havola olmaydi
  const user = tgUser(1500);
  await registerBlogger(env, user);
  await say(env, user, '/admin');
  assert.doesNotMatch(lastText(1500), /Admin panel/);

  const url = await loginLink();
  assert.match(url, new RegExp(`^${ORIGIN}/admin/login\\?t=[0-9a-f]{64}$`));
  assert.doesNotMatch(lastText(ADMIN), /admin\/login/); // havola matnda emas, faqat tugmada

  const res = await worker.fetch(new Request(url), env);
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /^ovoza_admin=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/);
  assert.match(await res.text(), /\/admin\//);
  const cookie = setCookie.split(';')[0];

  // Havola bir martalik
  assert.equal((await worker.fetch(new Request(url), env)).status, 400);
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/admin/login?t=abc`), env)).status, 400);

  // Cookie'siz — 401 (kirish sahifasi uchun bot nomi bilan), cookie bilan — admin
  const anon = await panel(null, '/api/admin/me');
  assert.equal(anon.status, 401);
  assert.equal(anon.data.bot, 'ovoza_test_bot');
  const me = await panel(cookie, '/api/admin/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.admin.id, ADMIN);

  // O'zgartiruvchi so'rov maxsus sarlavhasiz bajarilmaydi (boshqa saytdan yuborib bo'lmaydi)
  assert.equal((await panel(cookie, '/api/admin/logout', { method: 'POST', csrf: false })).status, 403);

  const out = await panel(cookie, '/api/admin/logout', { method: 'POST' });
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await panel(cookie, '/api/admin/me')).status, 401);
});

test('kirish: muddati o‘tgan havola va ADMIN_IDS dan olib tashlangan admin', async () => {
  const url = await loginLink();
  await env.DB.prepare('UPDATE admin_tokens SET expires_at = 1').run();
  assert.equal((await worker.fetch(new Request(url), env)).status, 400);

  const cookie = await login();
  assert.equal((await panel(cookie, '/api/admin/me')).status, 200);
  env.ADMIN_IDS = '12345';
  assert.equal((await panel(cookie, '/api/admin/me')).status, 401);
});

test('panel: statistika, profil va vazifalar moderatsiyasi', async () => {
  const blogger = tgUser(1510);
  const business = tgUser(1511);
  const approved = tgUser(1512);
  await registerBlogger(env, blogger, { approve: false });
  await registerBusiness(env, business, { approve: false });
  await registerBusiness(env, approved, { company: 'Kafe Samarqand' });
  const { data } = await createCampaign(env, approved, { title: 'Kafe kechki ovqat', minFollowers: 0, approve: false });
  const adId = data.campaign.id;
  const cookie = await login();

  const stats = (await panel(cookie, '/api/admin/stats')).data;
  assert.equal(stats.pendingUsers, 2);
  assert.equal(stats.pendingAds, 1);
  assert.equal(stats.businesses, 2);
  assert.equal(stats.bloggers, 1);
  assert.equal(stats.week.users, 3);
  // Grafik: 14 kun, bugungi kunda 3 ta yangi foydalanuvchi
  assert.equal(stats.daily.length, 14);
  assert.equal(stats.daily.at(-1).users, 3);
  assert.equal(stats.daily.reduce((n, d) => n + d.users, 0), 3);

  const pending = (await panel(cookie, '/api/admin/users?status=pending')).data;
  assert.equal(pending.total, 2);
  const card = pending.users.find((u) => u.id === 1510);
  assert.equal(card.role, 'blogger');
  assert.equal(card.profileUrl, 'https://instagram.com/dilnoza.blog');
  assert.equal(card.region, 'Toshkent shahri');
  assert.equal(card.phone, '+998 93 555 66 77');

  // Tasdiqlash — foydalanuvchiga botda xabar boradi
  tg.clear();
  const ok = await panel(cookie, '/api/admin/users/1510/moderation', { method: 'POST', body: { action: 'approve' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.moderation, 'approved');
  assert.ok(tg.sent(1510).some((c) => /Profilingiz tasdiqlandi/.test(c.body.text)));
  const again = await panel(cookie, '/api/admin/users/1510/moderation', { method: 'POST', body: { action: 'approve' } });
  assert.equal(again.status, 409);

  const rejected = await panel(cookie, '/api/admin/users/1511/moderation', { method: 'POST', body: { action: 'reject' } });
  assert.equal(rejected.data.user.moderation, 'rejected');
  assert.match(lastText(1511), /tasdiqlanmadi/);
  assert.equal((await panel(cookie, '/api/admin/users/1511/moderation', { method: 'POST', body: { action: 'x' } })).status, 400);

  // Vazifa: moderatsiyadagilar ro'yxati, tasdiqlash, yopish
  const ads = (await panel(cookie, '/api/admin/campaigns?moderation=pending')).data;
  assert.equal(ads.campaigns.length, 1);
  assert.equal(ads.campaigns[0].business.company, 'Kafe Samarqand');
  const approvedAd = await panel(cookie, `/api/admin/campaigns/${adId}/moderation`, { method: 'POST', body: { action: 'approve' } });
  assert.equal(approvedAd.data.campaign.moderation, 'approved');
  assert.match(lastText(1512), /reklama vazifangiz tasdiqlandi/);
  assert.deepEqual((await api(env, blogger, '/api/campaigns')).data.campaigns.map((c) => c.title), ['Kafe kechki ovqat']);

  const closed = await panel(cookie, `/api/admin/campaigns/${adId}/close`, { method: 'POST' });
  assert.equal(closed.data.campaign.status, 'closed');
  assert.match(lastText(1512), /moderator tomonidan yopildi/);
  assert.equal((await panel(cookie, `/api/admin/campaigns/${adId}/close`, { method: 'POST' })).status, 409);
  assert.equal((await api(env, blogger, '/api/campaigns')).data.campaigns.length, 0);
  assert.equal((await panel(cookie, '/api/admin/campaigns/9999/close', { method: 'POST' })).status, 404);
});

test('panel: qidiruv, foydalanuvchi tafsiloti, so‘rovlar va o‘chirish', async () => {
  const blogger = tgUser(1520, { username: 'madina_blog' });
  const business = tgUser(1521);
  await registerBlogger(env, blogger);
  await registerBusiness(env, business, { company: 'Gul do‘koni' });
  const { data } = await createCampaign(env, business, { minFollowers: 0 });
  await api(env, blogger, `/api/campaigns/${data.campaign.id}/apply`, { method: 'POST', body: { message: 'Salom' } });
  const cookie = await login();

  const find = async (q) => (await panel(cookie, `/api/admin/users?q=${encodeURIComponent(q)}`)).data.users.map((u) => u.id);
  assert.deepEqual(await find('gul'), [1521]);
  assert.deepEqual(await find('madina_'), [1520]);
  assert.deepEqual(await find('93 555'), [1520]); // telefon raqami bo'shliq bilan
  assert.deepEqual(await find('1521'), [1521]); // Telegram ID
  assert.deepEqual(await find('100%'), []);
  assert.equal((await panel(cookie, '/api/admin/users?role=business')).data.total, 1);
  const businessOnly = (await panel(cookie, '/api/admin/users?role=business')).data;
  assert.deepEqual(businessOnly.counts, { bloggers: 0, businesses: 1 });
  // Obunachilar oralig'i bo'yicha filtr (bloger: 10000-50000)
  const byFollowers = async (f) => (await panel(cookie, `/api/admin/users?followers=${encodeURIComponent(f)}`)).data.users.map((u) => u.id);
  assert.deepEqual(await byFollowers('10000-50000'), [1520]);
  assert.deepEqual(await byFollowers('1000-5000'), []);
  assert.equal((await panel(cookie, '/api/admin/users?followers=xato')).data.total, 2); // noma'lum qiymat e'tiborsiz
  // Hudud bo'yicha filtr (ikkalasi ham Toshkent shahri)
  const byRegion = async (r) => (await panel(cookie, `/api/admin/users?region=${encodeURIComponent(r)}`)).data.users.map((u) => u.id).sort();
  assert.deepEqual(await byRegion('tashkent_city'), [1520, 1521]);
  assert.deepEqual(await byRegion('samarkand'), []);
  assert.equal((await panel(cookie, '/api/admin/users?region=xato')).data.total, 2);
  const all = (await panel(cookie, '/api/admin/users')).data;
  assert.equal(all.counts.bloggers + all.counts.businesses, all.total);

  const biz = (await panel(cookie, '/api/admin/users/1521')).data;
  assert.equal(biz.user.company, 'Gul do‘koni');
  assert.equal(biz.campaigns.length, 1);
  assert.equal(biz.campaigns[0].applications, 1);
  const blog = (await panel(cookie, '/api/admin/users/1520')).data;
  assert.equal(blog.applications[0].campaign.id, data.campaign.id);

  const apps = (await panel(cookie, '/api/admin/applications?status=pending')).data;
  assert.equal(apps.total, 1);
  assert.equal(apps.applications[0].blogger.name, 'Dilnoza');
  assert.equal(apps.applications[0].business.company, 'Gul do‘koni');
  assert.equal((await panel(cookie, '/api/admin/applications?status=accepted')).data.total, 0);

  const ad = (await panel(cookie, `/api/admin/campaigns/${data.campaign.id}`)).data;
  assert.equal(ad.campaign.business.company, 'Gul do‘koni');
  assert.equal(ad.campaign.applications, 1);
  assert.deepEqual(ad.applications.map((a) => a.blogger.id), [1520]);
  assert.equal((await panel(cookie, '/api/admin/campaigns/9999')).status, 404);

  // O'chirish: biznes, uning vazifalari va ularga kelgan so'rovlar
  assert.equal((await panel(cookie, '/api/admin/users/1521', { method: 'DELETE' })).status, 200);
  assert.equal((await panel(cookie, '/api/admin/users/1521')).status, 404);
  assert.equal((await panel(cookie, '/api/admin/applications')).data.total, 0);
  assert.equal((await panel(cookie, '/api/admin/users/1521', { method: 'DELETE' })).status, 404);
});

test('panel: guruhlar sozlamasi', async () => {
  const cookie = await login();
  let s = (await panel(cookie, '/api/admin/settings')).data;
  assert.equal(s.groups.blogger, null);
  assert.equal(s.bot, 'ovoza_test_bot');

  await sendUpdate(env, {
    message: { message_id: 5, date: 0, chat: { id: -100700, type: 'supergroup', title: 'Moderatsiya' }, from: tgUser(ADMIN), text: '/ulash' }
  });
  s = (await panel(cookie, '/api/admin/settings')).data;
  assert.equal(s.groups.blogger.id, -100700);
  assert.equal(s.groups.ads.id, -100700);

  s = (await panel(cookie, '/api/admin/settings/groups/ads', { method: 'DELETE' })).data;
  assert.equal(s.groups.ads, null);
  assert.equal(s.groups.business.id, -100700);
});

test('panel: reklama vazifasini tahrirlash, biznesga xabar boradi', async () => {
  const business = tgUser(1530);
  await registerBusiness(env, business, { company: 'Miqyos' });
  const { data } = await createCampaign(env, business, { title: 'Har bir video uchun pul', value: 50000, slots: 2 });
  const id = data.campaign.id;
  const cookie = await login();

  const opts = (await panel(cookie, '/api/admin/campaign-options')).data;
  assert.ok(opts.sectors.length && opts.regions.some((r) => r.id === 'all') && opts.platforms.includes('Instagram'));

  const before = (await panel(cookie, `/api/admin/campaigns/${id}`)).data.campaign;
  assert.equal(before.raw.category, 'beauty');

  const body = {
    title: 'Har bir reklama videosi uchun',
    category: 'cafe',
    value: 75000,
    platforms: ['Instagram', 'Telegram'],
    format: '1 Reels',
    minFollowers: 2000,
    days: 10,
    slots: 3,
    region: ['samarkand', 'andijan'],
    city: 'Samarqand',
    description: 'Yangi tavsif'
  };

  // CSRF sarlavhasisiz o'zgartirib bo'lmaydi
  assert.equal((await panel(cookie, `/api/admin/campaigns/${id}`, { method: 'PATCH', body, csrf: false })).status, 403);

  tg.clear();
  const res = await panel(cookie, `/api/admin/campaigns/${id}`, { method: 'PATCH', body });
  assert.equal(res.status, 200);
  const c = res.data.campaign;
  assert.equal(c.title, 'Har bir reklama videosi uchun');
  assert.equal(c.value, 75000);
  assert.deepEqual(c.platforms, ['Instagram', 'Telegram']);
  assert.equal(c.raw.category, 'cafe');
  assert.equal(c.raw.region, 'andijan,samarkand');
  assert.equal(c.region, 'Andijon, Samarqand');
  assert.equal(c.slots, 3);
  assert.equal(c.description, 'Yangi tavsif');
  assert.equal(c.status, 'active');
  assert.equal(c.moderation, 'approved');
  assert.match(lastText(1530), /tahrirlandi/);

  // Mini ilovada ham yangi ma'lumot
  const mine = await api(env, business, '/api/my/campaigns');
  assert.equal(mine.data.campaigns.find((x) => x.id === id).title, 'Har bir reklama videosi uchun');

  // Noto'g'ri qiymat — qaysi maydon xato ekani qaytadi
  const bad = await panel(cookie, `/api/admin/campaigns/${id}`, { method: 'PATCH', body: { ...body, title: 'ab', value: 1 } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.fields.sort(), ['title', 'value']);

  assert.equal((await panel(cookie, '/api/admin/campaigns/99999', { method: 'PATCH', body })).status, 404);
});

test('panel: UGC vazifani tahrirlash UGC bo‘lib qoladi (post’ga aylanmaydi)', async () => {
  const business = tgUser(1531);
  await registerBusiness(env, business, { company: 'Miqyos' });
  const { data } = await createCampaign(env, business, { contentMode: 'ugc', usageMonths: 3, adsAllowed: true, slots: 2 });
  const id = data.campaign.id;
  const cookie = await login();
  const before = (await panel(cookie, `/api/admin/campaigns/${id}`)).data.campaign;
  assert.equal(before.contentMode, 'ugc');
  // Admin formasi kontent turini yubormasa yoki "post" yuborsa ham tur o'zgarmaydi
  const body = {
    title: 'UGC video tahriri', category: 'beauty', value: 90000, platforms: ['Instagram'], format: '1 video',
    days: 5, slots: 2, region: 'all', city: '', description: '', usageMonths: 6, adsAllowed: false, contentMode: 'post'
  };
  const res = await panel(cookie, `/api/admin/campaigns/${id}`, { method: 'PATCH', body });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.campaign.contentMode, 'ugc');
  assert.equal(res.data.campaign.usageMonths, 6);
  assert.equal(res.data.campaign.adsAllowed, false);
  assert.equal(res.data.campaign.minFollowers, 0);
});

test('panel: UGC vazifani tahrirlash video talablarini o‘chirib yubormaydi', async () => {
  const business = tgUser(1532);
  await registerBusiness(env, business, { company: 'Miqyos' });
  const { data } = await createCampaign(env, business, {
    contentMode: 'ugc', usageMonths: 3, videoSpec: { seconds: 90, face: 'no', revisions: 2 }
  });
  const id = data.campaign.id;
  const cookie = await login();
  const body = {
    title: 'Talablar saqlanadi', category: 'beauty', value: 90000, platforms: ['Instagram'], format: '1 video',
    days: 5, slots: 2, region: 'all', city: '', description: '', usageMonths: 3
  };
  const res = await panel(cookie, `/api/admin/campaigns/${id}`, { method: 'PATCH', body });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.campaign.videoSpec.seconds, 90);
  assert.equal(res.data.campaign.videoSpec.face, 'no');
  assert.equal(res.data.campaign.videoSpec.revisions, 2);
});

test('javobsiz so‘rovlarni yopish: blogerga bitta xabar, takrorida xabar bormaydi', async () => {
  const business = tgUser(1900);
  await registerBusiness(env, business);
  const blogger = tgUser(1901);
  await registerBlogger(env, blogger);
  const first = (await createCampaign(env, business, { title: 'Birinchi vazifa', minFollowers: 0 })).data.campaign.id;
  const second = (await createCampaign(env, business, { title: 'Ikkinchi vazifa', minFollowers: 0 })).data.campaign.id;
  for (const id of [first, second]) await api(env, blogger, `/api/campaigns/${id}/apply`, { method: 'POST', body: {} });
  const cookie = await login();
  const { applications } = (await panel(cookie, '/api/admin/applications?status=pending')).data;
  assert.equal(applications.length, 2);
  const body = { bloggerId: blogger.id, ids: applications.map((a) => a.id) };
  const before = tg.sent(blogger.id).length;
  const res = await panel(cookie, '/api/admin/applications/close-unanswered', { method: 'POST', body });
  assert.deepEqual(res.data, { closed: 2, notified: true });
  assert.equal(tg.sent(blogger.id).length, before + 1);
  assert.match(lastText(blogger.id), /Birinchi vazifa[\s\S]*Ikkinchi vazifa/);
  const again = await panel(cookie, '/api/admin/applications/close-unanswered', { method: 'POST', body });
  assert.deepEqual(again.data, { closed: 0, notified: false });
  assert.equal(tg.sent(blogger.id).length, before + 1);
  assert.equal((await panel(cookie, '/api/admin/applications?status=rejected')).data.total, 2);
});

test('cron: yopilgan vazifadagi javobsiz so‘rov 3 kundan keyin yopiladi, blogerga bitta xabar boradi', async () => {
  const business = tgUser(1910);
  await registerBusiness(env, business);
  const blogger = tgUser(1911);
  await registerBlogger(env, blogger);
  const id = (await createCampaign(env, business, { title: 'Eski vazifa', minFollowers: 0 })).data.campaign.id;
  await api(env, blogger, `/api/campaigns/${id}/apply`, { method: 'POST', body: {} });
  const status = async () => (await env.DB.prepare('SELECT status FROM applications WHERE campaign_id = ?1').bind(id).first()).status;
  await env.DB.prepare("UPDATE campaigns SET status = 'closed' WHERE id = ?1").bind(id).run();
  await runCron(env);
  assert.equal(await status(), 'pending');
  await env.DB.prepare('UPDATE campaigns SET updated_at = 1 WHERE id = ?1').bind(id).run();
  await runCron(env);
  await runCron(env);
  assert.equal(await status(), 'rejected');
  assert.equal(tg.sent(blogger.id).filter((m) => m.body.text?.includes('javob bo‘lmadi')).length, 1);
});

test('cron: o‘rni to‘lib ochiq qolgan vazifa yopiladi va javobsiz so‘rovi darrov yopiladi', async () => {
  const business = tgUser(1920);
  await registerBusiness(env, business);
  const first = tgUser(1921);
  const second = tgUser(1922);
  await registerBlogger(env, first);
  await registerBlogger(env, second);
  const id = (await createCampaign(env, business, { minFollowers: 0, slots: 1 })).data.campaign.id;
  for (const user of [first, second]) await api(env, user, `/api/campaigns/${id}/apply`, { method: 'POST', body: {} });
  await env.DB.prepare("UPDATE applications SET status = 'accepted' WHERE blogger_id = ?1").bind(first.id).run();
  await runCron(env);
  assert.equal((await env.DB.prepare('SELECT status FROM campaigns WHERE id = ?1').bind(id).first()).status, 'closed');
  assert.equal((await env.DB.prepare('SELECT status FROM applications WHERE blogger_id = ?1').bind(second.id).first()).status, 'rejected');
});

test('/crm: adminga CRM havolasi tugmada, boshqalarga yo\'q', async () => {
  const user = tgUser(1501);
  await registerBlogger(env, user);
  await say(env, user, '/crm');
  assert.doesNotMatch(lastText(1501), /CRM/);

  await say(env, tgUser(ADMIN), '/crm');
  const msg = tg.sent(ADMIN).at(-1).body;
  assert.match(msg.text, /CRM/);
  assert.equal(msg.reply_markup.inline_keyboard[0][0].url, 'https://miqyos-crm.axborotmarkazi-uz.workers.dev/');
});
