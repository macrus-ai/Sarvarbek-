// Saytdagi reklama arizasi: POST /public/lead (src/lead.js)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { tgUsername } from '../src/lead.js';
import { ORIGIN, createEnv, fakeTelegram, press, tgUser } from './helpers.js';

let tg;
let env;
const admin = tgUser(999, { username: 'menejer' });

beforeEach(() => {
  tg = fakeTelegram();
  env = createEnv();
});
afterEach(() => tg.restore());

const form = (extra = {}) => ({
  name: 'Aziz',
  phone: '90 123 45 67',
  business: 'Aziz Shop',
  product: 'Yangi yuz kremi, 120 000 so‘mlik',
  deal: 'barter',
  telegram: '@aziz_shop',
  city: 'Toshkent',
  comment: '',
  website: '',
  t: 8000,
  lang: 'uz',
  ...extra
});

async function post(body, { ip = '1.2.3.4', method = 'POST', raw } = {}) {
  const init = { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip } };
  if (method === 'POST') init.body = raw ?? JSON.stringify(body);
  const res = await worker.fetch(new Request(`${ORIGIN}/public/lead`, init), env);
  return { status: res.status, headers: res.headers, data: res.status === 204 ? null : await res.json() };
}

const leads = () => env.DB.prepare('SELECT * FROM site_leads ORDER BY id').all().then((r) => r.results);
const sent = () => tg.calls.filter((c) => c.method === 'sendMessage');

test('ariza bazaga yoziladi va jamoaga karta keladi', async () => {
  const res = await post(form());
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');

  const [lead] = await leads();
  assert.equal(lead.name, 'Aziz');
  assert.equal(lead.phone, '+998901234567');
  assert.equal(lead.telegram, 'aziz_shop');
  assert.equal(lead.status, 'new');
  assert.ok(lead.ip_hash && !lead.ip_hash.includes('1.2.3.4'));

  const [msg] = sent();
  assert.equal(Number(msg.body.chat_id), 999);
  assert.match(msg.body.text, /Saytdan reklama arizasi/);
  assert.match(msg.body.text, /Aziz Shop/);
  assert.match(msg.body.text, /\+998901234567/);
  assert.match(msg.body.text, /barter/);
  const buttons = msg.body.reply_markup.inline_keyboard.flat();
  assert.equal(buttons[0].url, 'https://t.me/aziz_shop');
  assert.equal(buttons[1].callback_data, `lead:done:${lead.id}`);
  assert.ok(lead.message_id || (await leads())[0].message_id);
});

test('matndagi HTML belgilar xavfsiz yuboriladi', async () => {
  await post(form({ business: '<b>Shop</b> & Co', telegram: '' }));
  const [msg] = sent();
  assert.match(msg.body.text, /&lt;b&gt;Shop&lt;\/b&gt; &amp; Co/);
  assert.equal(msg.body.reply_markup.inline_keyboard.flat().length, 1); // Telegram tugmasi yo'q
});

test('"Bog‘landim" tugmasi arizani belgilaydi, faqat moderator bosa oladi', async () => {
  await post(form());
  const [lead] = await leads();

  await press(env, tgUser(5), `lead:done:${lead.id}`);
  assert.equal((await leads())[0].status, 'new');

  await press(env, admin, `lead:done:${lead.id}`);
  const after = (await leads())[0];
  assert.equal(after.status, 'contacted');
  assert.equal(after.contacted_by, '@menejer');
  const edit = tg.calls.filter((c) => c.method === 'editMessageText').pop();
  assert.match(edit.body.text, /Bog‘landi: @menejer/);
  const buttons = edit.body.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.every((b) => !b.callback_data));
});

test('tuzoq maydon yoki juda tez yuborish: jim qabul qilinadi, saqlanmaydi', async () => {
  assert.equal((await post(form({ website: 'http://spam.example' }))).data.ok, true);
  assert.equal((await post(form({ t: 500 }))).data.ok, true);
  assert.equal((await post(form({ t: undefined }))).data.ok, true);
  assert.equal((await leads()).length, 0);
  assert.equal(sent().length, 0);
});

test('noto‘g‘ri ma’lumot rad etiladi', async () => {
  assert.deepEqual((await post(form({ phone: '12345' }))).data, { error: 'phone', field: 'phone' });
  assert.deepEqual((await post(form({ name: '' }))).data, { error: 'required', field: 'name' });
  assert.deepEqual((await post(form({ product: 'x'.repeat(601) }))).data, { error: 'too_long', field: 'product' });
  assert.deepEqual((await post(form({ telegram: 'a b' }))).data, { error: 'telegram', field: 'telegram' });
  assert.equal((await post(null, { raw: '{oops' })).status, 400);
  assert.equal((await post(null, { raw: 'x'.repeat(9000) })).status, 413);
  assert.equal((await leads()).length, 0);
});

test('bir manzildan 10 daqiqada 3 tadan ko‘p ariza qabul qilinmaydi', async () => {
  for (let i = 0; i < 3; i++) {
    assert.equal((await post(form({ phone: `90 123 45 6${i}` }))).status, 200);
  }
  const over = await post(form({ phone: '90 123 45 69' }));
  assert.equal(over.status, 429);
  assert.equal((await post(form({ phone: '90 123 45 69' }), { ip: '5.6.7.8' })).status, 200);
  assert.equal((await leads()).length, 4);
});

test('shu raqam bilan qayta yuborilsa, jamoaga ikkinchi xabar bormaydi', async () => {
  await post(form());
  await post(form({ comment: 'yana' }), { ip: '9.9.9.9' });
  assert.equal((await leads()).length, 1);
  assert.equal(sent().length, 1);
});

test('OPTIONS va GET', async () => {
  const pre = await post(null, { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
  assert.match(pre.headers.get('access-control-allow-headers'), /content-type/);
  assert.equal((await post(null, { method: 'GET' })).status, 405);
});

test('Telegram username ko‘rinishlari', () => {
  assert.equal(tgUsername('@aziz_shop'), 'aziz_shop');
  assert.equal(tgUsername('https://t.me/aziz_shop'), 'aziz_shop');
  assert.equal(tgUsername('t.me/aziz'), null);
  assert.equal(tgUsername('aziz shop'), null);
});
