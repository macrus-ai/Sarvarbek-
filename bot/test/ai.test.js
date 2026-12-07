import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, fakeTelegram, say, tgUser } from './helpers.js';

const admin = tgUser(999);

// Soxta Telegram ustidan soxta Claude API
function setup(env, respond = () => message('Sinov <10 kun> davom etadi.')) {
  const tg = fakeTelegram();
  const requests = [];
  const telegramFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    if (!String(input).startsWith('https://api.anthropic.com/')) return telegramFetch(input, init);
    requests.push(JSON.parse(init.body));
    return respond();
  };
  const sent = () => tg.calls.filter((c) => c.method === 'sendMessage').map((c) => c.body.text);
  return { tg, requests, sent };
}

const message = (text, stop = 'end_turn') =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [{ type: 'text', text }],
    stop_reason: stop,
    usage: { input_tokens: 1, output_tokens: 1 }
  });

test('/ai: admin savoliga Claude javobi yuboriladi', async (t) => {
  const env = createEnv({ ANTHROPIC_API_KEY: 'test-key' });
  const { tg, requests, sent } = setup(env);
  t.after(() => tg.restore());

  await say(env, admin, '/ai Bepul sinov necha kun?');

  assert.equal(requests.length, 1);
  assert.equal(requests[0].messages[0].content, 'Bepul sinov necha kun?');
  assert.match(requests[0].system[0].text, /199 000/);
  assert.equal(sent().at(-1), 'Sinov &lt;10 kun&gt; davom etadi.');
});

test('/ai: admin bo‘lmagan foydalanuvchining savoli Claude’ga bormaydi', async (t) => {
  const env = createEnv({ ANTHROPIC_API_KEY: 'test-key' });
  const { tg, requests } = setup(env);
  t.after(() => tg.restore());

  await say(env, tgUser(5), '/ai Salom');

  assert.equal(requests.length, 0);
});

test('/ai: kalit yoki savol bo‘lmasa so‘rov yuborilmaydi', async (t) => {
  const env = createEnv();
  const { tg, requests, sent } = setup(env);
  t.after(() => tg.restore());

  await say(env, admin, '/ai Salom');
  assert.match(sent().at(-1), /ulanmagan/);

  env.ANTHROPIC_API_KEY = 'test-key';
  await say(env, admin, '/ai');
  assert.match(sent().at(-1), /Savolni/);
  assert.equal(requests.length, 0);
});

test('/ai: rad javobi va API xatosi', async (t) => {
  const env = createEnv({ ANTHROPIC_API_KEY: 'test-key' });
  let next = () => message('', 'refusal');
  const { tg, sent } = setup(env, () => next());
  t.after(() => tg.restore());

  await say(env, admin, '/ai savol');
  assert.match(sent().at(-1), /Miqyos_menejer/);

  next = () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }, { status: 401 });
  await say(env, admin, '/ai savol');
  assert.match(sent().at(-1), /xato 401/);
});
