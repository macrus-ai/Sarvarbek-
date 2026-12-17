// Vazifa turi: barter yoki pul (campaigns.deal_type)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, createCampaign, createEnv, fakeTelegram, registerBlogger, registerBusiness, runCron, tgUser } from './helpers.js';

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

test('tur yuborilmasa vazifa barter bo‘ladi', async () => {
  await registerBusiness(env, business);
  const res = await createCampaign(env, business);
  assert.equal(res.data.campaign.dealType, 'barter');
});

test('pullik vazifa: API turi, blogerga xabar va qabul xabari to‘lov bilan', async () => {
  await registerBusiness(env, business);
  await registerBlogger(env, blogger);
  const res = await createCampaign(env, business, { dealType: 'money', value: 200000, minFollowers: 0 });
  assert.equal(res.data.campaign.dealType, 'money');
  await runCron(env);
  assert.match(texts(200), /Pullik reklama: har bir blogerga 200\s000 so‘m/);
  const applied = await api(env, blogger, `/api/campaigns/${res.data.campaign.id}/apply`, { method: 'POST', body: {} });
  assert.ok(applied.status < 300);
  const list = await api(env, business, '/api/requests');
  const id = list.data.requests[0].id;
  const decided = await api(env, business, `/api/applications/${id}/decision`, { method: 'POST', body: { decision: 'accept' } });
  assert.equal(decided.status, 200, JSON.stringify(decided.data));
  assert.match(texts(200), /To‘lov: 200\s000 so‘m/);
  const mine = await api(env, blogger, '/api/my/applications');
  assert.equal(mine.data.applications[0].campaign.dealType, 'money');
});

test('noma’lum tur rad etiladi', async () => {
  await registerBusiness(env, business);
  const res = await createCampaign(env, business, { dealType: 'gift' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.data.fields, ['dealType']);
});
