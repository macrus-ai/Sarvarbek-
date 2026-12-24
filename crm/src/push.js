// Brauzer push-bildirishnomasi: CRM yopiq bo'lsa ham eslatma chiqadi.
// Xabar BO'SH yuboriladi (faqat VAPID imzosi): Google / Apple serveriga mijoz ma'lumoti ketmaydi, matnni qurilmadagi
// public/sw.js CRM'dan (/api/due) sessiya bilan o'zi oladi.
// VAPID_JWK (GitHub secret) bo'lmasa, o'chiq. Kalit almashtirilsa, hamma qurilmada qayta yoqish kerak bo'ladi.

import { bad, now } from './util.js';
import { REMIND_BEFORE } from './work.js';

const MAX_DEVICES = 5;
const FRESH = 3600; // yangi obunaga push serveri birinchi soniyalarda adashib 410 qaytarishi mumkin (sinovda ko'rilgan): o'chirilmaydi
const LATE = 3600; // bundan ko'p kechikkan vazifa uchun push yuborilmaydi (sahifada baribir ko'rinadi)
const HOSTS = /^(fcm\.googleapis\.com|[\w-]+\.google\.com|[\w.-]+\.push\.services\.mozilla\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));

function vapidJwk(env) {
  try {
    const k = JSON.parse(env.VAPID_JWK || 'null');
    return k?.d && k.x && k.y ? k : null;
  } catch {
    return null;
  }
}

export function publicKey(env) {
  const k = vapidJwk(env);
  return k ? b64url([4, ...unb64(k.x), ...unb64(k.y)]) : null;
}

async function vapidHeader(env, endpoint, at) {
  const { kty, crv, x, y, d } = vapidJwk(env);
  const key = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = `${text({ typ: 'JWT', alg: 'ES256' })}.${text({ aud: new URL(endpoint).origin, exp: at + 12 * 3600, sub: 'https://miqyos.uz' })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head));
  return `vapid t=${head}.${b64url(sig)}, k=${publicKey(env)}`;
}

// 'ok' | 'gone' (obuna o'chirildi) | 'retry' (vaqtinchalik xato) | 'fail'
async function sendOne(env, endpoint, at) {
  let status = 0;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: await vapidHeader(env, endpoint, at), ttl: '14400', urgency: 'high' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    status = res.status;
  } catch (e) {
    console.warn('push failed:', e?.name);
    return 'retry';
  }
  if (status >= 200 && status < 300) return 'ok';
  if (status === 404 || status === 410) {
    const del = await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?1 AND created_at < ?2').bind(endpoint, at - FRESH).run();
    return del.meta.changes ? 'gone' : 'retry';
  }
  console.warn('push HTTP', status);
  return status === 429 || status >= 500 ? 'retry' : 'fail';
}

// Sessiyasi ochiq, faol foydalanuvchining qurilmalari
const LIVE = `FROM push_subs p JOIN auth_tokens s ON s.token_hash = p.token_hash AND s.tg_id = p.tg_id AND s.kind = 'session' AND s.expires_at > ?1
  JOIN crm_users u ON u.tg_id = p.tg_id AND u.active = 1`;

export async function pushUser(env, tgId, at = now()) {
  if (!vapidJwk(env)) return [];
  const { results } = await env.DB.prepare(`SELECT p.endpoint ${LIVE} WHERE p.tg_id = ?2 ORDER BY p.created_at DESC LIMIT ${MAX_DEVICES}`).bind(at, tgId).all();
  return Promise.all(results.map((r) => sendOne(env, r.endpoint, at)));
}

// Har daqiqada (src/clock.js): 20 daqiqa ichida boshlanadigan, hali ko'rilmagan vazifalar. Bir vazifaga bir marta.
export async function sendDue(env, at = now()) {
  if (!vapidJwk(env)) return 0;
  const { results } = await env.DB
    .prepare(
      `SELECT t.id, t.assignee_id FROM tasks t JOIN leads l ON l.id = t.lead_id
       WHERE t.done_at IS NULL AND t.remind_ack_at IS NULL AND t.due_at <= ?2 AND t.due_at > ?3 AND l.stage != 'lost'
         AND t.pushed_for IS NOT (t.due_at || ':' || t.assignee_id) AND t.assignee_id IN (SELECT p.tg_id ${LIVE}) LIMIT 200`
    )
    .bind(at, at + REMIND_BEFORE, at - LATE)
    .all();
  const byUser = new Map();
  for (const t of results) byUser.set(Number(t.assignee_id), [...(byUser.get(Number(t.assignee_id)) || []), Number(t.id)]);
  let sent = 0;
  for (const [tgId, ids] of byUser) {
    const list = JSON.stringify(ids);
    // Avval belgilanadi: qurilma signalni olishi bilan /api/due dan aynan shu vazifani ko'rsin
    await env.DB
      .prepare("UPDATE tasks SET pushed_for = due_at || ':' || assignee_id, pushed_at = ?1 WHERE assignee_id = ?2 AND id IN (SELECT value FROM json_each(?3))")
      .bind(at, tgId, list)
      .run();
    const r = await pushUser(env, tgId, at);
    if (r.includes('ok')) sent += 1;
    // Hech bir qurilmaga yetmadi: keyingi daqiqada qayta uriniladi
    else if (r.includes('retry') || r.includes('gone')) {
      await env.DB.prepare('UPDATE tasks SET pushed_for = NULL, pushed_at = NULL WHERE id IN (SELECT value FROM json_each(?1))').bind(list).run();
    }
  }
  return sent;
}

/* ---------- API ---------- */
// Qurilma nomi odam tanishi uchun: "Android telefon, Chrome"
export function deviceName(ua) {
  const s = String(ua || '');
  const kind = /iPhone|iPod/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad'
    : /Android/.test(s) ? (/Mobile/.test(s) ? 'Android telefon' : 'Android planshet')
      : /Windows/.test(s) ? 'Windows kompyuter' : /Macintosh/.test(s) ? 'Mac kompyuter' : /Linux|CrOS/.test(s) ? 'Kompyuter' : null;
  const app = /Edg(e|A|iOS)?\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /YaBrowser\//.test(s) ? 'Yandex' : /SamsungBrowser\//.test(s) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(s) ? 'Firefox' : /Chrome\/|CriOS\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : null;
  return kind && [kind, app].filter(Boolean).join(', ');
}
// Nomi saqlanmagan eski yozuv: push serveriga qarab
const byHost = (endpoint) => {
  const host = new URL(endpoint).hostname;
  return host.endsWith('.windows.com') ? 'Windows kompyuter' : host.endsWith('.apple.com') ? 'Apple qurilmasi' : 'Qurilma';
};

// Bildirishnoma boradigan qurilmalar: xodimga o'ziniki, adminga hammaniki. Manzil (endpoint) sahifaga berilmaydi
export async function listDevices(env, user, at) {
  const { results } = await env.DB.prepare(`SELECT p.tg_id, p.endpoint, p.device, p.created_at, p.token_hash ${LIVE} WHERE p.tg_id = ?2 OR ?3 ORDER BY p.created_at DESC`).bind(at, user.tg_id, user.role === 'admin' ? 1 : 0).all();
  return { devices: results.map((r) => ({ tg_id: Number(r.tg_id), name: r.device || byHost(r.endpoint), seen_at: Number(r.created_at), here: r.token_hash === user.hash })) };
}

export async function subscribe(env, user, body, at, ua) {
  if (!vapidJwk(env)) throw bad('Bildirishnoma hali sozlanmagan');
  const endpoint = String(body.endpoint || '');
  let url;
  try { url = new URL(endpoint); } catch { throw bad('Obuna manzili noto‘g‘ri'); }
  if (url.protocol !== 'https:' || url.port || url.username || !HOSTS.test(url.hostname) || endpoint.length > 1000) throw bad('Bu brauzer bildirishnomasi qo‘llanmaydi');
  await env.DB.batch([
    // Bitta qurilma: oxirgi kirgan odamniki
    env.DB
      .prepare(
        `INSERT INTO push_subs (endpoint, tg_id, token_hash, created_at, device) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(endpoint) DO UPDATE SET tg_id = excluded.tg_id, token_hash = excluded.token_hash, created_at = excluded.created_at, device = excluded.device, test_at = NULL`
      )
      .bind(endpoint, user.tg_id, user.hash, at, deviceName(ua)),
    env.DB.prepare(`DELETE FROM push_subs WHERE tg_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE tg_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ${MAX_DEVICES})`).bind(user.tg_id)
  ]);
  return { ok: true };
}

export async function unsubscribe(env, user, body) {
  await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?1 AND tg_id = ?2').bind(String(body.endpoint || ''), user.tg_id).run();
  return { ok: true };
}

// "Sinov xabari": faqat shu qurilmaga
export async function testPush(env, user, body, at) {
  const endpoint = String(body.endpoint || '');
  const r = await env.DB.prepare('UPDATE push_subs SET test_at = ?1 WHERE endpoint = ?2 AND tg_id = ?3 AND token_hash = ?4').bind(at, endpoint, user.tg_id, user.hash).run();
  if (!r.meta.changes || !vapidJwk(env)) throw bad('Avval bildirishnomani yoqing');
  let sent = await sendOne(env, endpoint, at);
  for (let i = 0; i < 3 && sent === 'retry'; i += 1) {
    await new Promise((done) => setTimeout(done, 1500));
    sent = await sendOne(env, endpoint, at);
  }
  if (sent !== 'ok') throw bad('Sinov xabari ketmadi. Bir daqiqadan keyin qayta urinib ko‘ring.');
  return { ok: true };
}
