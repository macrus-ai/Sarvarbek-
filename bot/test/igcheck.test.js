import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { fetchInstagram, instagramUsername } from '../src/igcheck.js';
import { createEnv, fakeTelegram, press, say, tgUser } from './helpers.js';

let tg;
let restoreGraph;
let graphCalls;

// Meta Graph API'ni soxtalashtirish: fakeTelegram'dan keyin o'rnatiladi, boshqa so'rovlarni unga uzatadi
function fakeGraph(respond) {
  const previous = globalThis.fetch;
  graphCalls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith('https://graph.facebook.com/')) return previous(input, init);
    graphCalls.push(url);
    return respond(url);
  };
  restoreGraph = () => {
    globalThis.fetch = previous;
  };
}

const found = () => new Response(JSON.stringify({ business_discovery: { username: 'x', id: '1' } }), { status: 200 });
const notFound = () =>
  new Response(JSON.stringify({ error: { message: 'Invalid user id', code: 110, error_subcode: 2207013 } }), { status: 400 });
const tokenExpired = () => new Response(JSON.stringify({ error: { message: 'Token expired', code: 190 } }), { status: 400 });

beforeEach(() => {
  tg = fakeTelegram();
});
afterEach(() => {
  restoreGraph?.();
  restoreGraph = null;
  tg.restore();
});

const lastText = (chatId) => tg.sent(chatId).at(-1)?.body.text ?? '';
const withMeta = () => createEnv({ META_IG_USER_ID: '17841000000000000', META_ACCESS_TOKEN: 'test-meta-token' });

async function toProfileStep(env, user) {
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Madina');
  await press(env, user, 'plat:Instagram');
}

test('instagramUsername: oddiy profil havolasidan username oladi', () => {
  assert.equal(instagramUsername('https://instagram.com/madina.uz'), 'madina.uz');
  assert.equal(instagramUsername('https://www.instagram.com/madina/'), 'madina');
  assert.equal(instagramUsername('https://instagram.com/p/ABC123'), null);
  assert.equal(instagramUsername('nohavola'), null);
});

test('topilmagan akkaunt ro‘yxatdan o‘tishni to‘xtatmaydi (shaxsiy akkaunt ham shunday ko‘rinadi)', async () => {
  const env = withMeta();
  fakeGraph(() => notFound());
  const user = tgUser(601);
  await toProfileStep(env, user);
  await say(env, user, 'https://instagram.com/shaxsiy_akkaunt');
  assert.equal(graphCalls.length, 0);
  assert.match(lastText(user.id), /Obunachilaringiz soni/);
});

test('fetchInstagram: holatlar', async () => {
  const env = { META_IG_USER_ID: '1', META_ACCESS_TOKEN: 't' };
  const url = 'https://instagram.com/madina';
  assert.equal((await fetchInstagram({}, url)).state, 'off');
  for (const [respond, state] of [[notFound, 'missing'], [tokenExpired, 'unknown'], [found, 'ok']]) {
    restoreGraph?.();
    fakeGraph(respond);
    assert.equal((await fetchInstagram(env, url)).state, state);
  }
  restoreGraph();
  fakeGraph(() => {
    throw new Error('network down');
  });
  assert.equal((await fetchInstagram(env, url)).state, 'unknown');
});

test('Meta ishlamasa (token xatosi, tarmoq) bloger to‘xtatilmaydi', async () => {
  const env = withMeta();
  fakeGraph(() => tokenExpired());
  const user = tgUser(602);
  await toProfileStep(env, user);
  await say(env, user, '@madina');
  assert.match(lastText(user.id), /Obunachilaringiz soni/);

  restoreGraph();
  fakeGraph(() => {
    throw new Error('network down');
  });
  const user2 = tgUser(603);
  await toProfileStep(env, user2);
  await say(env, user2, '@madina2');
  assert.match(lastText(user2.id), /Obunachilaringiz soni/);
});

test('Meta kalitlari sozlanmagan bo‘lsa, tekshiruv umuman chaqirilmaydi', async () => {
  const env = createEnv();
  fakeGraph(() => notFound());
  const user = tgUser(604);
  await toProfileStep(env, user);
  await say(env, user, '@madina');
  assert.equal(graphCalls.length, 0);
  assert.match(lastText(user.id), /Obunachilaringiz soni/);
});

test('Instagram bo‘lmagan platformalar uchun Meta chaqirilmaydi', async () => {
  const env = withMeta();
  fakeGraph(() => notFound());
  const user = tgUser(605);
  await say(env, user, '/start');
  await press(env, user, 'lang:uz');
  await press(env, user, 'role:blogger');
  await say(env, user, 'Madina');
  await press(env, user, 'plat:Telegram');
  await say(env, user, '@madina_kanal');
  assert.equal(graphCalls.length, 0);
});

test('fetchInstagram: katta harfli nom Meta’ga kichik harfda yuboriladi', async () => {
  const original = globalThis.fetch;
  let asked = '';
  globalThis.fetch = async (u) => {
    asked = new URL(String(u)).searchParams.get('fields');
    return Response.json({ business_discovery: { username: 'nazokat_blog', followers_count: 1 } });
  };
  try {
    const r = await fetchInstagram({ META_IG_USER_ID: '1', META_ACCESS_TOKEN: 't' }, 'https://www.instagram.com/Nazokat_Blog');
    assert.equal(r.state, 'ok');
    assert.ok(asked.startsWith('business_discovery.username(nazokat_blog)'), asked);
  } finally {
    globalThis.fetch = original;
  }
});
