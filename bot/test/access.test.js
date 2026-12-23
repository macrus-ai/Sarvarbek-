// Biznes ta'rifi (access.js): bepul davr (2 vazifa), bitta vazifa, 1 oylik, muddat tugaganda cron dostupni yopadi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { FREE_UNTIL, PROMO_END, dayStart, fmtDate, promoOpen, ymdOf } from '../src/access.js';
import { api, createCampaign, createEnv, fakeTelegram, registerBusiness, runCron, say, tgUser } from './helpers.js';

let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const ADMIN = 999;
const business = tgUser(100);
const texts = (chatId) => tg.sent(chatId).map((c) => c.body.text || c.body.caption || '');
const row = (id) => env.DB.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();
const setUntil = (id, until) => env.DB.prepare('UPDATE users SET access_until = ?1 WHERE tg_id = ?2').bind(until, id).run();
const nowS = () => Math.floor(Date.now() / 1000);

async function panel(path, { method = 'GET', body } = {}) {
  await say(env, tgUser(ADMIN), '/admin');
  const link = tg.sent(ADMIN).at(-1).body.reply_markup.inline_keyboard[0][0].url;
  const cookie = (await worker.fetch(new Request(link), env)).headers.get('set-cookie').split(';')[0];
  const res = await worker.fetch(
    new Request(`https://ovoza.test${path}`, {
      method,
      headers: { cookie, 'x-ovoza-admin': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    env
  );
  return { status: res.status, data: await res.json() };
}

test('sanalar Toshkent vaqtida', () => {
  const ts = dayStart('2026-12-31');
  assert.equal(new Date(ts * 1000).toISOString(), '2026-12-30T19:00:00.000Z');
  assert.equal(ymdOf(ts), '2026-12-31');
  assert.equal(fmtDate(ts), '31.12.2026');
  assert.equal(dayStart('2026-02-30'), null);
  assert.equal(dayStart('31.12.2026'), null);
});

test('tasdiqlangan biznesga bepul davr: 2 ta vazifa, kamida 14 kun, 5 tagacha bloger', async () => {
  await registerBusiness(env, business, { paid: false });
  const u = await row(100);
  assert.equal(u.access_plan, 'trial');
  assert.equal(u.access_until, Math.max(u.access_from + 14 * 86400, dayStart(FREE_UNTIL)));

  const me = await api(env, business, '/api/me');
  assert.equal(me.data.user.access.plan, 'trial');
  assert.ok(me.data.user.access.daysLeft >= 14);
  assert.equal(me.data.user.access.slotsMax, 5);
  const many = await createCampaign(env, business, { slots: 6 });
  assert.equal(many.status, 400);
  assert.equal(many.data.error, 'slots_limit');
  assert.equal(me.data.user.access.adsLimit, 2);
  assert.equal(me.data.user.access.adsUsed, 0);

  assert.equal((await createCampaign(env, business)).status, 201);
  assert.equal((await createCampaign(env, business, { title: 'Ikkinchi vazifa' })).status, 201);
  const third = await createCampaign(env, business, { title: 'Uchinchi vazifa' });
  assert.equal(third.status, 403);
  assert.equal(third.data.error, 'trial_ads_used');
  assert.equal((await api(env, business, '/api/me')).data.user.access.adsUsed, 2);
});

test('muddat tugaganda cron vazifalarni yopadi, biznes va jamoaga xabar; yangi vazifa joylab bo‘lmaydi', async () => {
  await registerBusiness(env, business, { paid: false });
  const { data } = await createCampaign(env, business);
  const id = data.campaign.id;

  // Ertaga tugaydi: bir martalik eslatma
  await setUntil(100, nowS() + 3600);
  await runCron(env);
  await runCron(env);
  assert.equal(texts(100).filter((t) => /Bepul sinov muddati .* kuni tugaydi/.test(t)).length, 1);

  // Tugadi
  await setUntil(100, nowS() - 1);
  await runCron(env);
  const c = await env.DB.prepare('SELECT status FROM campaigns WHERE id = ?1').bind(id).first();
  assert.equal(c.status, 'closed');
  assert.ok(texts(100).some((t) => /Bepul sinov muddati tugadi/.test(t) && /@Miqyos_menejer/.test(t)));
  assert.ok(texts(100).some((t) => /49 000/.test(t) && /199 000/.test(t)));
  // Aksiya faqat 15-dekabrgacha
  const open = Date.now() < dayStart(PROMO_END) * 1000;
  assert.equal(texts(100).some((t) => /99 000 so‘m \(3 oygacha\)/.test(t)), open);
  assert.equal((await api(env, business, '/api/me')).data.user.access.promo, open);
  assert.equal(await promoOpen(env.DB, dayStart(PROMO_END)), false);
  assert.equal(await promoOpen(env.DB, dayStart(PROMO_END) - 1), true);
  assert.ok(texts(ADMIN).some((t) => /Dostup yopildi/.test(t)));
  assert.ok((await row(100)).access_closed_at);

  // Qayta ishga tushsa, takror xabar yo'q
  const before = tg.sent(100).length;
  await runCron(env);
  assert.equal(tg.sent(100).length, before);

  const again = await createCampaign(env, business, { title: 'Yangi' });
  assert.equal(again.status, 403);
  assert.equal(again.data.error, 'access_expired');
  const reopen = await api(env, business, `/api/campaigns/${id}`, { method: 'PATCH', body: { status: 'active' } });
  assert.equal(reopen.data.error, 'campaign_reopen_blocked');
});

test('admin pullik ta’rif ochadi: sanalar saqlanadi, biznesga xabar, vazifa soni cheklanmaydi', async () => {
  await registerBusiness(env, business, { paid: false });
  await setUntil(100, nowS() - 1);
  await runCron(env); // dostup yopildi

  const today = ymdOf(nowS());
  const until = ymdOf(nowS() + 30 * 86400);
  const bad = await panel('/api/admin/users/100/access', { method: 'POST', body: { plan: 'paid', from: until, until: today } });
  assert.equal(bad.status, 400);

  const res = await panel('/api/admin/users/100/access', {
    method: 'POST',
    body: { plan: 'paid', from: today, until, note: '1 oy, 300 000 so‘m' }
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.access.plan, 'paid');
  assert.equal(res.data.access.until, until);
  assert.equal(res.data.access.active, true);
  const u = await row(100);
  assert.equal(u.access_until, dayStart(until));
  assert.equal(u.access_closed_at, null);
  assert.equal(u.access_set_by, ADMIN);
  assert.ok(texts(100).some((t) => /Pullik ta’rif ochildi/.test(t)));

  for (let i = 0; i < 3; i++) assert.equal((await createCampaign(env, business, { title: `Vazifa ${i + 1}` })).status, 201);

  // Biznes kartasida ta'rif ko'rinadi
  const card = await panel('/api/admin/users/100');
  assert.equal(card.data.user.access.note, '1 oy, 300 000 so‘m');

  // Tugash kuni kelganda yana o'zi yopiladi
  await setUntil(100, nowS() - 1);
  await runCron(env);
  assert.ok(texts(100).some((t) => /Ta’rifingiz muddati tugadi/.test(t)));
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM campaigns WHERE business_id = 100 AND status = 'active'").first('n');
  assert.equal(open, 0);
});

test('bitta vazifa: 1 ta joylanadi, keyin to‘xtaydi; oldingi vazifa hisoblanmaydi; tahrir hisobni saqlaydi', async () => {
  await registerBusiness(env, business, { paid: false });
  assert.equal((await createCampaign(env, business)).status, 201);
  await env.DB.prepare('UPDATE campaigns SET created_at = created_at - 60').run(); // shu kuni, to'lovdan oldin
  const today = ymdOf(nowS());
  const until = ymdOf(nowS() + 30 * 86400);
  const open = (body) => panel('/api/admin/users/100/access', { method: 'POST', body: { plan: 'single', from: today, until, ...body } });

  assert.equal((await open({ ads: '0' })).status, 400);
  const res = await open({ ads: '1' });
  assert.equal(res.status, 200);
  assert.deepEqual([res.data.access.adsUsed, res.data.access.adsLimit], [0, 1]);
  assert.ok(texts(100).some((t) => /Vazifalar: 1 ta, har birida 5 tagacha bloger/.test(t)));

  assert.equal((await createCampaign(env, business, { slots: 6 })).data.error, 'slots_limit');
  assert.equal((await createCampaign(env, business, { slots: 5 })).status, 201);
  assert.equal((await createCampaign(env, business)).data.error, 'trial_ads_used');

  // Shu davr tahrirlansa (2 ta vazifa), ishlatilgani saqlanadi
  const edit = await open({ ads: '2' });
  assert.deepEqual([edit.data.access.adsUsed, edit.data.access.adsLimit], [1, 2]);
});

test('1 oylik: bir vaqtda 5 ta faol vazifa, har birida 10 tagacha bloger', async () => {
  await registerBusiness(env, business);
  assert.equal((await createCampaign(env, business, { slots: 11 })).data.error, 'slots_limit');
  for (let i = 0; i < 5; i++) assert.equal((await createCampaign(env, business, { slots: 10 })).status, 201);
  const sixth = await createCampaign(env, business);
  assert.equal(sixth.data.error, 'too_many_campaigns');
  assert.equal(sixth.data.limit, 5);
});

test('bloger uchun ta’rif ochib bo‘lmaydi', async () => {
  await say(env, tgUser(300), '/start');
  const res = await panel('/api/admin/users/300/access', { method: 'POST', body: { plan: 'paid', from: '2026-12-01', until: '2027-01-01' } });
  assert.equal(res.status, 404);
});
