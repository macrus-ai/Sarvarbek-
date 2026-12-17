// CRM'ga kirish: parol yo'q. Kirish oynasida Telegram ID yoki @username yoziladi, CRM foydalanuvchisi bo'lsa,
// @miqyosbot unga bir martalik havolani (10 daqiqa) inline tugmada yuboradi. Havola ochilib "Kirish" bosilgach,
// brauzerga 30 kunlik sessiya beriladi. Javob har doim bir xil (kim CRM foydalanuvchisi ekanini bilib bo'lmaydi).
//
// CRM bot tokenini faqat sendMessage uchun ishlatadi. setWebhook / deleteWebhook / getUpdates HECH QACHON chaqirilmaydi:
// botning webhook'i bot Worker'iga (ovoza-bot) qaraydi.

import { tgIdByUsername } from './botdb.js';
import { adminIds, esc, json, now, randomToken, sha256Hex } from './util.js';

export const COOKIE = 'miqyos_crm';
export const LOGIN_TTL = 600;
export const SESSION_TTL = 30 * 86400;
const RESEND_GAP = 60;

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function readCookie(request) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

// ADMIN_IDS dagilar CRM'da doim admin (birinchi kirishda o'zi qo'shiladi)
export async function ensureAdmins(env, at = now()) {
  for (const id of adminIds(env)) {
    await env.DB
      .prepare("INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (?1, 'Admin', 'admin', 1, ?2) ON CONFLICT(tg_id) DO NOTHING")
      .bind(id, at)
      .run();
  }
}

async function findUser(env, who) {
  const s = String(who ?? '').trim();
  let id = null;
  if (/^\d{4,20}$/.test(s)) id = Number(s);
  else if (/^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s) && env.BOT_DB) {
    const { results } = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE active = 1').all();
    id = await tgIdByUsername(env.BOT_DB, s.replace(/^@/, ''), results.map((r) => r.tg_id));
  }
  if (!id) return null;
  return env.DB.prepare('SELECT * FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(id).first();
}

async function sendLoginLink(env, tgId, url) {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: tgId,
      text: 'Miqyos CRM’ga kirish uchun tugmani bosing. Havola 10 daqiqa amal qiladi va bir marta ishlaydi.\n\nSiz so‘ramagan bo‘lsangiz, bu xabarga e’tibor bermang.',
      reply_markup: { inline_keyboard: [[{ text: 'CRM’ga kirish', url }]] }
    })
  });
  if (!res.ok) console.warn('login link: telegram HTTP', res.status);
  return res.ok;
}

// POST /auth/request { who }
export async function requestLogin(request, env) {
  const body = await request.json().catch(() => ({}));
  await ensureAdmins(env);
  const user = await findUser(env, body?.who);
  if (user) {
    const at = now();
    await env.DB.prepare('DELETE FROM auth_tokens WHERE expires_at < ?1').bind(at).run();
    const recent = await env.DB
      .prepare("SELECT COUNT(*) AS n FROM auth_tokens WHERE tg_id = ?1 AND kind = 'login' AND created_at > ?2")
      .bind(user.tg_id, at - RESEND_GAP)
      .first('n');
    if (!Number(recent)) {
      const token = randomToken();
      await env.DB
        .prepare("INSERT INTO auth_tokens (token_hash, tg_id, kind, expires_at, created_at) VALUES (?1, ?2, 'login', ?3, ?4)")
        .bind(await sha256Hex(token), user.tg_id, at + LOGIN_TTL, at)
        .run();
      const origin = new URL(request.url).origin;
      await sendLoginLink(env, user.tg_id, `${origin}/auth?t=${token}`);
    }
  }
  return json({ ok: true });
}

const page = (title, body) =>
  new Response(
    `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/app.css"></head>
<body class="auth-page"><main class="auth-box"><p class="brand">Miqyos <span>CRM</span></p>${body}</main></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }
  );

// GET /auth?t=... — havola oldindan ochib ko'rilsa ham (Telegram, antivirus) token sarflanmasin: faqat tasdiq sahifasi
export function authPage(request) {
  const t = new URL(request.url).searchParams.get('t') || '';
  if (!/^[a-f0-9]{48}$/.test(t)) return page('Havola noto‘g‘ri', '<h1>Havola noto‘g‘ri</h1><p><a class="btn" href="/">Kirish oynasi</a></p>');
  return page(
    'CRM’ga kirish',
    `<h1>CRM’ga kirish</h1><form method="post" action="/auth"><input type="hidden" name="t" value="${esc(t)}"><button class="btn btn-primary" type="submit">Kirish</button></form>`
  );
}

// POST /auth (forma) — tokenni tekshiradi va sessiya beradi
export async function completeLogin(request, env) {
  const form = await request.formData().catch(() => null);
  const token = String(form?.get('t') || '');
  const at = now();
  const fail = page('Havola eskirgan', '<h1>Havola eskirgan yoki ishlatilgan</h1><p>Kirish oynasida yangi havola so‘rang.</p><p><a class="btn" href="/">Kirish oynasi</a></p>');
  if (!/^[a-f0-9]{48}$/.test(token)) return fail;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT tg_id, expires_at FROM auth_tokens WHERE token_hash = ?1 AND kind = 'login'").bind(hash).first();
  if (row) await env.DB.prepare('DELETE FROM auth_tokens WHERE token_hash = ?1').bind(hash).run();
  if (!row || Number(row.expires_at) < at) return fail;
  const user = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(row.tg_id).first();
  if (!user) return fail;
  const session = randomToken();
  await env.DB
    .prepare("INSERT INTO auth_tokens (token_hash, tg_id, kind, expires_at, created_at) VALUES (?1, ?2, 'session', ?3, ?4)")
    .bind(await sha256Hex(session), row.tg_id, at + SESSION_TTL, at)
    .run();
  return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': cookie(session, SESSION_TTL) } });
}

// Joriy foydalanuvchi (sessiya bo'yicha) yoki null
export async function currentUser(request, env) {
  const token = readCookie(request);
  if (!token || !/^[a-f0-9]{48}$/.test(token)) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB
    .prepare(
      `SELECT u.tg_id, u.name, u.role, t.expires_at FROM auth_tokens t JOIN crm_users u ON u.tg_id = t.tg_id
       WHERE t.token_hash = ?1 AND t.kind = 'session' AND u.active = 1`
    )
    .bind(hash)
    .first();
  if (!row || Number(row.expires_at) < now()) return null;
  return { tg_id: Number(row.tg_id), name: row.name, role: row.role, hash };
}

export async function logout(env, user) {
  await env.DB.prepare('DELETE FROM auth_tokens WHERE token_hash = ?1').bind(user.hash).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
}
