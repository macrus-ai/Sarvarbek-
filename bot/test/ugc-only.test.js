// "Faqat UGC" blogeri (users.ugc_only): post vazifalari yopiq, UGC ochiq, jamoa tugmasi to'liq ochadi
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, createCampaign, createEnv, fakeTelegram, press, registerBlogger, registerBusiness, runCron, tgUser } from './helpers.js';

const ADMIN = 999;
let tg;
let env;
beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const NOTICE = /Sizga mos yangi reklama vazifasi/;
const notices = (id) => tg.sent(id).filter((c) => NOTICE.test(c.body.text || c.body.caption || ''));
const ugcOnly = (id) => env.DB.prepare('SELECT ugc_only FROM users WHERE tg_id = ?1').bind(id).first('ugc_only');
const restrict = (id) => env.DB.prepare('UPDATE users SET ugc_only = 1 WHERE tg_id = ?1').bind(id).run();

test('post vazifasi haqida xabar bormaydi va so‘rov yuborib bo‘lmaydi; UGC ochiq', async () => {
  await registerBusiness(env, tgUser(100));
  await registerBlogger(env, tgUser(301));
  await restrict(301);

  const post = (await createCampaign(env, tgUser(100))).data.campaign.id;
  await runCron(env);
  assert.equal(notices(301).length, 0);
  const refused = await api(env, tgUser(301), `/api/campaigns/${post}/apply`, { method: 'POST', body: { message: '' } });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.error, 'ugc_only');

  const ugc = (await createCampaign(env, tgUser(100), { contentMode: 'ugc', usageMonths: 3 })).data.campaign.id;
  await runCron(env);
  assert.equal(notices(301).length, 1);
  const ok = await api(env, tgUser(301), `/api/campaigns/${ugc}/apply`, { method: 'POST', body: { message: '', ugcAck: true } });
  assert.ok(ok.status < 300, JSON.stringify(ok.data));
});

test('jamoa tugmasi to‘liq kirishni ochadi, ikkinchi bosishda hech narsa o‘zgarmaydi', async () => {
  await registerBlogger(env, tgUser(302));
  await restrict(302);
  await press(env, tgUser(ADMIN), 'mod:f:302');
  assert.equal(await ugcOnly(302), 0);
  const opened = () => tg.sent(302).filter((c) => /barter reklama ochildi/.test(c.body.text || ''));
  assert.equal(opened().length, 1);
  await press(env, tgUser(ADMIN), 'mod:f:302');
  assert.equal(opened().length, 1);
});
