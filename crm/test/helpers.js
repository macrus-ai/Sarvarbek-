// CRM testlari uchun: xotiradagi SQLite (D1 o'rniga) — CRM bazasi va bot bazasi (bot/migrations bilan), soxta Telegram

import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { syncKey } from '../src/sync.js';

export const TOKEN = '123456:TEST-token';
export const ORIGIN = 'https://crm.test';
export const OWNER = 5001;

// D1 API'sining kerakli qismi. Bot bazasi uchun bajarilgan SQL'lar `log` ga yoziladi (faqat SELECT tekshiruvi).
function d1(db, log = null) {
  const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  const statement = (sql, args = []) => ({
    sql,
    bind: (...values) => statement(sql, values.map(norm)),
    async first(column) {
      log?.push(sql);
      const row = db.prepare(sql).get(...args);
      if (!row) return null;
      const plain = { ...row };
      return column ? plain[column] : plain;
    },
    async all() {
      log?.push(sql);
      return { success: true, results: db.prepare(sql).all(...args).map((r) => ({ ...r })) };
    },
    async run() {
      log?.push(sql);
      const info = db.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    }
  });
  return {
    raw: db,
    prepare: (sql) => statement(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of list) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
}

function migrated(dirUrl, log) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(dirUrl).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, dirUrl), 'utf8'));
  }
  return d1(db, log);
}

export function createEnv(extra = {}) {
  const botLog = [];
  return {
    DB: migrated(new URL('../migrations/', import.meta.url)),
    BOT_DB: migrated(new URL('../../bot/migrations/', import.meta.url), botLog),
    BOT_TOKEN: TOKEN,
    ADMIN_IDS: String(OWNER),
    botLog,
    ...extra
  };
}

// Telegram'ga yuborilgan xabarlarni yozib oladi
export function fakeTelegram() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith('https://api.telegram.org/')) {
      const method = url.split('/').pop();
      calls.push({ method, body: JSON.parse(init.body || '{}') });
      return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

export async function req(env, method, path, { body, cookie, origin = ORIGIN, form } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  let payload;
  if (form) {
    payload = new URLSearchParams(form);
    headers['content-type'] = 'application/x-www-form-urlencoded';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: payload }), env);
}

export async function api(env, cookie, method, path, body) {
  const res = await req(env, method, `/api${path}`, { cookie, body });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, res };
}

// To'liq kirish: havola so'rash -> Telegram xabaridagi tokenni olish -> POST /auth -> cookie
export async function login(env, tg, who = String(OWNER)) {
  const before = tg.calls.length;
  await req(env, 'POST', '/auth/request', { body: { who } });
  const msg = tg.calls.slice(before).find((c) => c.method === 'sendMessage');
  if (!msg) return null;
  const url = new URL(msg.body.reply_markup.inline_keyboard[0][0].url);
  const res = await req(env, 'POST', '/auth', { form: { t: url.searchParams.get('t') } });
  const set = res.headers.get('set-cookie') || '';
  return set.split(';')[0];
}

let nextTg = 900000;
// Bot bazasiga biznes qo'shadi (bot sxemasi bo'yicha)
export async function addBotBusiness(env, f = {}) {
  const at = f.registered_at ?? Math.floor(Date.now() / 1000);
  const id = f.tg_id ?? (nextTg += 1);
  env.BOT_DB.raw
    .prepare(
      `INSERT INTO users (tg_id, first_name, username, lang, role, name, phone, company, category, region, ref, moderation,
         access_plan, access_from, access_until, registered_at, created_at, updated_at)
       VALUES (?, ?, ?, 'uz', 'business', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id, f.first_name ?? 'Aziz', f.username ?? null, f.name ?? 'Aziz', f.phone ?? null, f.company ?? 'Biznes', f.category ?? 'cafe',
      f.region ?? 'tashkent_city', f.ref ?? null, f.moderation ?? 'approved', 'access_plan' in f ? f.access_plan : 'trial', f.access_from ?? at,
      'access_until' in f ? f.access_until : at + 7 * 86400, at, at, at
    );
  return id;
}

export function addBotCampaign(env, businessId, f = {}) {
  const at = Math.floor(Date.now() / 1000);
  env.BOT_DB.raw
    .prepare(
      `INSERT INTO campaigns (business_id, title, category, value, platforms, format, days, slots, status, moderation, moderated_at, created_at, updated_at)
       VALUES (?, 'Vazifa', 'cafe', 100000, 'instagram', 'reels', 7, 3, ?, ?, ?, ?, ?)`
    )
    .run(businessId, f.status ?? 'active', f.moderation ?? 'approved', 'moderated_at' in f ? f.moderated_at : at, f.created_at ?? at, at);
}

// Jadval qatori: sarlavha -> qiymat
export const HEADERS = ['Sana', 'Nomi', 'Soha', 'Viloyat', 'Havola', 'Blogerlarga nima bera oladi', 'Aloqa', 'Manba', 'Holat', 'Izoh', 'Oxirgi aloqa sanasi', 'Manzil', 'Telefon', 'Instagram', 'Telegram'];

export function sheetRow(data, key = null) {
  const k = key ?? `k-${data.Nomi}-${data.Sana || ''}`;
  return { key: k, hash: JSON.stringify(data), data };
}

// Apps Script'ning to'liq sinxronini takrorlaydi: diff -> rows -> done
export async function syncSheet(env, rows) {
  const key = await syncKey(env.BOT_TOKEN);
  const post = async (body) => (await req(env, 'POST', '/sync/sheet', { body: { key, sheet: 'Brendlar', ...body }, origin: null })).json();
  const diff = await post({ phase: 'diff', rows: rows.map((r) => [r.key, r.hash]) });
  const need = new Set(diff.need);
  const send = rows.filter((r) => need.has(r.key));
  const results = [];
  for (let i = 0; i < send.length; i += 100) results.push(await post({ phase: 'rows', rows: send.slice(i, i + 100) }));
  const done = await post({ phase: 'done', applied: [] });
  return { diff, results, done };
}
