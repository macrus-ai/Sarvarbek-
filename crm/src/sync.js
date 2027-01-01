// Agentlar jadvali ("Ovoza kunlik agent jadvali", Brendlar varag'i) bilan sinxron.
//
// Jadvalga bog'langan Apps Script (crm/apps-script/Crm.gs, syncCrm) har 10 daqiqada shu manzilga uch bosqichda yozadi:
//   1. phase 'diff'  — hamma qatorning [kalit, xesh] ro'yxati. CRM qaysi qatorlar yangi yoki o'zgarganini aytadi.
//   2. phase 'rows'  — o'sha qatorlarning to'liq ma'lumoti (bir so'rovda 25 tagacha).
//   3. phase 'done'  — tugadi. Javobda jadvalning Holat ustuniga qaytib yoziladigan qiymatlar (sozlamada yoqilgan bo'lsa).
// Har 'diff' so'rovi CRM uchun "soat" vazifasini ham bajaradi: botda yangi ro'yxatdan o'tgan bizneslar shu paytda olinadi
// (CRM'da cron yo'q: Cloudflare akkauntidagi cron chegarasi boshqa botlarga kerak).
//
// Kalit bot tokenidan hosil qilinadi: Apps Script'da BOT_TOKEN allaqachon bor, yangi maxfiy qiymat kerak emas.

import { sendDigest } from './digest.js';
import { businessStates, newBusinesses } from './botdb.js';
import { sweepPay } from './operator.js';
import { effectiveStage, ingestBotBusinesses, ingestSheetRows, derived } from './leads.js';
import { json, now, safeEqual, sha256Hex } from './util.js';

export const SHEET_NAME = 'Brendlar';
export const MAX_ROWS = 100;

export async function syncKey(botToken) {
  return (await sha256Hex(`miqyos-crm:${botToken}`)).slice(0, 48);
}

export async function getSetting(db, key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first('value');
}
export async function setSetting(db, key, value) {
  await db
    .prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, value == null ? null : String(value))
    .run();
}

// Botdagi yangi bizneslarni olish (oxirgi ko'rilgan ro'yxatdan o'tish vaqtidan keyingilari)
export async function pullBot(env, at = now()) {
  if (!env.BOT_DB) return { created: 0, linked: 0 };
  const since = Number(await getSetting(env.DB, 'bot_since')) || 0;
  const list = await newBusinesses(env.BOT_DB, since, 25);
  const stats = await ingestBotBusinesses(env.DB, list, at);
  if (list.length) await setSetting(env.DB, 'bot_since', Math.max(...list.map((u) => Number(u.registered_at) || 0)));
  await setSetting(env.DB, 'bot_pulled_at', at);
  return stats;
}

// CRM bosqichidan jadvaldagi Holat. Agentlar Holat'ni qat'iy ro'yxat bilan tekshiradi, shuning uchun faqat uchta qiymat.
const WRITEBACK = {
  contact: 'Javob berdi',
  talks: 'Javob berdi',
  registered: "Qo'shildi",
  active: "Qo'shildi",
  ending: "Qo'shildi",
  paid: "Qo'shildi",
  lost: 'Rad etdi'
};
// Faqat shu holatlar ustidan yoziladi (agent yoki odam qo'ygan boshqa qiymatga tegilmaydi)
const OVERWRITABLE = new Set(['Yangi', 'Yozildi', 'Yuborilgan', 'Yuborildi', 'Rejalashtirilgan', 'Yuborilmagan', 'Direct yopiq', 'Javob berdi']);

export function writebackFor(lead, stage) {
  const to = WRITEBACK[stage];
  if (!to || !lead.sheet_key) return null;
  const from = lead.sheet_status || '';
  if (from === to) return null;
  if (from === "Qo'shildi" || from === 'Qo‘shildi') return null;
  if (from === 'Rad etdi') return to === "Qo'shildi" ? { key: lead.sheet_key, from, to } : null;
  if (from && !OVERWRITABLE.has(from)) return null;
  return { key: lead.sheet_key, from, to };
}

async function pendingWriteback(env, at) {
  if ((await getSetting(env.DB, 'writeback')) !== 'on') return [];
  const { results } = await env.DB
    .prepare(
      `SELECT id, sheet_key, sheet_status, stage, bot_tg_id, wb_status, wb_at FROM leads
       WHERE sheet_key IS NOT NULL AND (in_pipeline = 1 OR stage = 'lost')`
    )
    .all();
  const states = env.BOT_DB && results.some((l) => l.bot_tg_id) ? await businessStates(env.BOT_DB) : new Map();
  const out = [];
  for (const l of results) {
    const wb = writebackFor(l, effectiveStage(l, states.get(Number(l.bot_tg_id)), at));
    if (!wb) continue;
    // Har bosqich uchun bir marta so'raladi. Keyin jadvalda kimdir boshqa qiymat qo'ysa, CRM uni qayta bosib ketmaydi.
    if (l.wb_status === wb.to) continue;
    out.push({ ...wb, id: l.id });
    if (out.length >= 50) break;
  }
  if (out.length) {
    await env.DB.batch(out.map((w) => env.DB.prepare('UPDATE leads SET wb_status = ?1, wb_at = ?2 WHERE id = ?3').bind(w.to, at, w.id)));
  }
  return out.map(({ key, from, to }) => ({ key, from, to }));
}

// Qidiruv qoidasi (normSearch) yoki guruhlar (src/groups.js) o'zgarganda eski lidlarning hosila ustunlari bo'lib-bo'lib qayta yoziladi
export const SEARCH_VERSION = 3;
export async function backfillSearch(db, limit = 100) {
  const [ver, cursor] = String((await getSetting(db, 'search_backfill')) || '0:0').split(':').map(Number);
  if (ver === SEARCH_VERSION && cursor < 0) return 0;
  const from = ver === SEARCH_VERSION ? cursor : 0;
  const { results } = await db
    .prepare('SELECT id, name, phones, instagram, telegram, category, region, address, contact FROM leads WHERE id > ?1 ORDER BY id LIMIT ?2')
    .bind(from, limit)
    .all();
  if (results.length) {
    await db
      .prepare(
        `UPDATE leads SET search = j.s, sector = j.sector, area = j.area
         FROM (SELECT json_extract(value, '$[0]') AS id, json_extract(value, '$[1]') AS s, json_extract(value, '$[2]') AS sector, json_extract(value, '$[3]') AS area FROM json_each(?1)) AS j
         WHERE leads.id = j.id`
      )
      .bind(JSON.stringify(results.map((l) => { const d = derived(l); return [Number(l.id), d.search, d.sector, d.area]; })))
      .run();
  }
  await setSetting(db, 'search_backfill', `${SEARCH_VERSION}:${results.length < limit ? -1 : Number(results.at(-1).id)}`);
  return results.length;
}

// Jadvalda yo'qolgan qatorlarni belgilaydi. Ro'yxat bo'sh yoki shubhali darajada qisqa bo'lsa (testCrm, chala o'qilgan jadval) tegmaydi.
async function markMissing(db, known, listed, at) {
  const live = known.filter((r) => !r.missing_at).length; // avval yo'qolganlar chegaraga kirmaydi
  if (!live || listed.size < live * 0.8) return;
  const gone = known.filter((r) => !listed.has(r.row_key) && !r.missing_at).map((r) => r.row_key);
  const back = known.filter((r) => listed.has(r.row_key) && r.missing_at).map((r) => r.row_key);
  const sql = 'UPDATE sheet_rows SET missing_at = ?1 WHERE row_key IN (SELECT value FROM json_each(?2))';
  if (gone.length) await db.prepare(sql).bind(at, JSON.stringify(gone)).run();
  if (back.length) await db.prepare(sql).bind(null, JSON.stringify(back)).run();
}

// Lid bog'langan qator jadvalda yo'qolgan (nomi, sanasi yoki havolasi o'zgargan) va shu biznesning boshqa qatori bor:
// lid o'sha qatorga ko'chadi. Xesh tozalanadi, keyingi sinxronda qator to'liq qayta yuboriladi.
async function repointRows(db, limit = 20) {
  const { results } = await db
    .prepare(
      `SELECT l.id, (SELECT r.row_key FROM sheet_rows r WHERE r.lead_id = l.id AND r.missing_at IS NULL ORDER BY r.updated_at DESC, r.row_key LIMIT 1) AS row_key
       FROM leads l JOIN sheet_rows m ON m.row_key = l.sheet_key
       WHERE m.missing_at IS NOT NULL AND EXISTS (SELECT 1 FROM sheet_rows r WHERE r.lead_id = l.id AND r.missing_at IS NULL) LIMIT ?1`
    )
    .bind(limit)
    .all();
  if (!results.length) return;
  await db.batch(
    results.flatMap((r) => [
      db.prepare('UPDATE leads SET sheet_key = ?1, sheet_status = (SELECT status FROM sheet_rows WHERE row_key = ?1) WHERE id = ?2').bind(r.row_key, r.id),
      db.prepare("UPDATE sheet_rows SET hash = '' WHERE row_key = ?1").bind(r.row_key)
    ])
  );
}

export async function handleSheetSync(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad json' }, 400);
  }
  if (!env.BOT_TOKEN || !safeEqual(String(body?.key || ''), await syncKey(env.BOT_TOKEN))) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  if (body.sheet && body.sheet !== SHEET_NAME) return json({ ok: false, error: 'unknown sheet' }, 400);
  const at = now();
  const db = env.DB;

  if (body.phase === 'diff') {
    const list = Array.isArray(body.rows) ? body.rows : [];
    const { results } = await db.prepare('SELECT row_key, hash, missing_at FROM sheet_rows').all();
    const have = new Map(results.map((r) => [r.row_key, r.hash]));
    const need = [];
    for (const item of list) {
      if (!Array.isArray(item)) continue;
      const [k, h] = item;
      if (typeof k === 'string' && k && have.get(k) !== String(h)) need.push(k);
    }
    await markMissing(db, results, new Set(list.map((x) => (Array.isArray(x) ? x[0] : null))), at);
    await setSetting(db, 'sheet_rows_total', list.length);
    let bot = null;
    try {
      bot = await pullBot(env, at);
    } catch (e) {
      console.warn('pullBot failed:', e.message);
    }
    try {
      await sweepPay(env, at);
    } catch (e) {
      console.warn('sweepPay failed:', e?.message);
    }
    try {
      await sendDigest(env, at);
    } catch (e) {
      console.warn('digest failed:', e?.name);
    }
    return json({ ok: true, need, bot });
  }

  if (body.phase === 'rows') {
    const rows = (Array.isArray(body.rows) ? body.rows : [])
      .filter((r) => r && typeof r.key === 'string' && r.key && r.data && typeof r.data === 'object')
      .slice(0, MAX_ROWS);
    const stats = await ingestSheetRows(db, rows, at);
    return json({ ok: true, ...stats });
  }

  if (body.phase === 'done') {
    await setSetting(db, 'sheet_synced_at', at);
    await repointRows(db);
    await backfillSearch(db);
    const applied = Array.isArray(body.applied) ? body.applied.filter((a) => a && typeof a.key === 'string').slice(0, 100) : [];
    if (applied.length) await setSetting(db, 'writeback_applied_at', at);
    const updates = await pendingWriteback(env, at);
    return json({ ok: true, updates });
  }

  return json({ ok: false, error: 'unknown phase' }, 400);
}
