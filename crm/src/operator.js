// Operator: har ish kuni mijoz avtomatik yuboriladi va haqi hisoblanadi.
//
// Taqsimlash (src/clock.js, robotlardan oldin): ish kunlari (src/calendar.js), 09:00–15:00, har operatorga kuniga bir marta.
// - Tegilmagan mijozlari auto_leads tagacha to'ldiriladi. Kechagilari ishlanmagan bo'lsa, ustiga yig'ilib ketmaydi.
// - Avval botdagi bizneslar (hali vazifasi tasdiqlanmagani, sinovi ochig'i oldin), keyin telefoni bor sovuq baza.
// - Tanlangan soha va viloyat faqat sovuq bazaga ta'sir qiladi va cheklov emas, navbat: tugasa, boshqasidan to'ldiriladi.
//   Bot bizneslari hamisha oldin: egasiz turganiga robot ham vazifa qo'ymaydi (robots.js sharing).
// - Mijozning eski robot vazifasi ham o'tadi va bugungi ish vaqtiga ko'chadi.
//
// Haq: "faol biznes" va "birinchi to'lov" pay_log ga bir marta yoziladi (sweepPay, jadval sinxroni har 10 daqiqada chaqiradi),
// summa esa har safar shartlardan hisoblanadi (payReport).

import { businessStates, canDistribute, firstApprovals } from './botdb.js';
import { inWorkHours, loadDaysOff } from './calendar.js';
import { isArea, isSectorGroup } from './groups.js';
import { pushUser } from './push.js';
import { usedSlots } from './robots.js';
import { bad, DAY, HttpError, slotAt, ymdOf } from './util.js';
import { assignStmts, CLAIM_TTL, OUTCOMES } from './work.js';

export const MAX_AUTO = 50;
const LATE_LOG = 2 * 3600; // vazifa qo'ng'iroq paytida joylanib, natija keyin yozilgan bo'lsa ham hisoblanadi
const PAYOUT_DAYS = 5; // muddat tugagach haq shuncha kun ichida beriladi
const MAX_SUM = 100_000_000;
const PRICE = { single: 49000, paid: 199000 }; // faqat taxmin, admin tasdiqlaydi
// Birinchi marta to'lagan bizneslar soni -> hamma birinchi to'lovlardan foiz
export const TIERS = [[20, 20], [10, 15], [1, 10]];
export const pctFor = (n) => TIERS.find(([from]) => n >= from)?.[1] || 0;

const dayFrom = (ymd) => Date.parse(`${ymd}T00:00:00+05:00`) / 1000;
const dayTo = (ymd) => (ymd ? dayFrom(ymd) + DAY - 1 : Infinity);

/* ---------- Shartlar (admin) ---------- */
export async function listOperators(db) {
  const { results } = await db.prepare('SELECT * FROM operators ORDER BY starts, tg_id').all();
  return results.map((o) => ({ ...o, tg_id: Number(o.tg_id), auto_leads: Number(o.auto_leads), bonus: Number(o.bonus) }));
}

function ymd(v, label, required = false) {
  const s = String(v ?? '').trim();
  if (!s && !required) return null;
  if (!/^20\d\d-\d\d-\d\d$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw bad(`${label} noto‘g‘ri`);
  return s;
}

function sum(v, max = MAX_SUM) {
  const s = String(v ?? '').replace(/so[‘’'`ʻ]?m/i, '').replace(/\s/g, '');
  if (!/^\d{1,9}$/.test(s) || Number(s) > max) throw bad('Summani so‘mda, faqat raqam bilan yozing. Masalan: 199 000');
  return Number(s);
}

export async function saveOperator(db, body) {
  const id = Number(body?.tg_id) || 0;
  if (body.remove) {
    await db.prepare('DELETE FROM operators WHERE tg_id = ?1').bind(id).run();
    return;
  }
  const u = await db.prepare("SELECT 1 AS x FROM crm_users WHERE tg_id = ?1 AND active = 1 AND role = 'manager'").bind(id).first();
  if (!u) throw bad('Xodimni tanlang');
  const n = Number(body.auto_leads);
  if (!Number.isInteger(n) || n < 0 || n > MAX_AUTO) throw bad(`Mijozlar soni 0 dan ${MAX_AUTO} gacha bo‘lsin (0: yuborilmaydi)`);
  const starts = ymd(body.starts, 'Boshlanish sanasi', true);
  const ends = ymd(body.ends, 'Tugash sanasi');
  const until = ymd(body.pay_until, 'Foiz muddati');
  const sector = String(body.sector || '') || null;
  const area = String(body.area || '') || null;
  if (sector && !isSectorGroup(sector)) throw bad('Sohani ro‘yxatdan tanlang');
  if (area && !isArea(area)) throw bad('Viloyatni ro‘yxatdan tanlang');
  if (ends && ends < starts) throw bad('Tugash sanasi boshlanishidan oldin');
  if (until && until < starts) throw bad('Foiz muddati boshlanish sanasidan oldin');
  await db
    .prepare(
      `INSERT INTO operators (tg_id, auto_leads, starts, ends, bonus, pay_until, sector, area) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(tg_id) DO UPDATE SET auto_leads = excluded.auto_leads, starts = excluded.starts, ends = excluded.ends, bonus = excluded.bonus, pay_until = excluded.pay_until,
         sector = excluded.sector, area = excluded.area`
    )
    .bind(id, n, starts, ends, sum(body.bonus || 0), until, sector, area)
    .run();
}

/* ---------- Taqsimlash ---------- */
// Egasiz, hech kim gaplashmagan, dublikat belgisi yo'q, hozir navbatda band emas va odam qo'ygan vazifasi yo'q
const FREE = `l.owner_id IS NULL AND l.last_contact_at IS NULL AND l.stage != 'lost' AND l.dup_of IS NULL
  AND (l.queue_by IS NULL OR COALESCE(l.queue_at, 0) < ?1)
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL AND t.created_by IS NOT NULL)`;

// Sovuq bazadan berilishi mumkinlari: telefoni bor, rad etmagan
const COLD = `l.bot_tg_id IS NULL AND ${FREE} AND COALESCE(l.sheet_status, '') NOT IN ('Rad etdi', 'Qo''shildi', 'Qo‘shildi')
  AND EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind = 'phone')`;

// Sozlamalarda ko'rinadi: qaysi soha va viloyatda nechta mijoz qolgan
export async function coldCounts(db, at) {
  const { results } = await db.prepare(`SELECT l.sector, l.area, COUNT(*) AS n FROM leads l WHERE ${COLD} GROUP BY l.sector, l.area`).bind(at - CLAIM_TTL).all();
  return results.map((r) => ({ sector: r.sector, area: r.area, n: Number(r.n) }));
}

async function pickLeads(env, o, need, at) {
  const db = env.DB;
  const picked = [];
  if (env.BOT_DB) {
    const { results } = await db.prepare(`SELECT l.id, l.bot_tg_id FROM leads l WHERE l.bot_tg_id IS NOT NULL AND ${FREE}`).bind(at - CLAIM_TTL).all();
    if (results.length) {
      const states = await businessStates(env.BOT_DB);
      const approved = await firstApprovals(env.BOT_DB);
      const list = results
        .map((l) => ({ id: Number(l.id), b: states.get(Number(l.bot_tg_id)), done: approved.has(Number(l.bot_tg_id)) }))
        .filter((l) => canDistribute(l.b))
        .map((l) => ({ ...l, until: Number(l.b.access_until) || 0 }))
        .map((l) => ({ ...l, open: l.until > at }));
      // Sinovi ochiqlar: tez tugaydigani oldin. Tugaganlar: yaqinda tugagani oldin
      list.sort((a, b) => a.done - b.done || b.open - a.open || (a.open ? a.until - b.until : b.until - a.until) || a.id - b.id);
      picked.push(...list.slice(0, need).map((l) => l.id));
    }
  }
  if (picked.length < need) {
    const { results } = await db
      .prepare(
        `SELECT l.id FROM leads l WHERE ${COLD}
         ORDER BY l.in_pipeline DESC, COALESCE(l.sector = ?3, 0) DESC, COALESCE(l.area = ?4, 0) DESC, COALESCE(l.sheet_date, strftime('%Y-%m-%d', l.created_at, 'unixepoch')) DESC, l.id DESC LIMIT ?2`
      )
      .bind(at - CLAIM_TTL, need - picked.length, o.sector, o.area)
      .all();
    picked.push(...results.map((l) => Number(l.id)));
  }
  return picked;
}

export async function distribute(env, at) {
  const db = env.DB;
  if (!inWorkHours(at, await loadDaysOff(db))) return 0;
  const day = ymdOf(at);
  const { results: ops } = await db
    .prepare(
      `SELECT o.*, u.name FROM operators o JOIN crm_users u ON u.tg_id = o.tg_id AND u.active = 1 AND u.role = 'manager'
       WHERE o.auto_leads > 0 AND o.starts <= ?1 AND (o.ends IS NULL OR o.ends >= ?1) AND o.last_day IS NOT ?1 ORDER BY o.starts, o.tg_id`
    )
    .bind(day)
    .all();
  let total = 0;
  for (const o of ops) {
    const id = Number(o.tg_id);
    // Kun avval band qilinadi: ustma-ust chaqirilsa ham bir marta yuboriladi
    const claim = await db.prepare('UPDATE operators SET last_day = ?1 WHERE tg_id = ?2 AND last_day IS NOT ?1').bind(day, id).run();
    if (!claim.meta.changes) continue;
    let ids = [];
    try {
      const have = Number(await db.prepare("SELECT COUNT(*) AS n FROM leads WHERE owner_id = ?1 AND last_contact_at IS NULL AND stage != 'lost' AND ask_at IS NULL").bind(id).first('n'));
      const need = Number(o.auto_leads) - have;
      if (need > 0) ids = await pickLeads(env, o, need, at);
      const stmts = [db.prepare('UPDATE operators SET last_at = ?1, last_count = ?2 WHERE tg_id = ?3').bind(at, ids.length, id)];
      if (ids.length) {
        // assigned_by operatorning o'zi yoki bo'sh bo'lsa, "yangi mijozlar" xabari chiqmaydi (work.js dueInfo)
        const admin = await db.prepare("SELECT tg_id FROM crm_users WHERE active = 1 AND role = 'admin' ORDER BY created_at, tg_id LIMIT 1").first('tg_id');
        stmts.push(...assignStmts(db, ids, id, o.name, { tg_id: Number(admin) || 0, auto: true }, at));
        const { results: old } = await db.prepare('SELECT id, lead_id FROM tasks WHERE done_at IS NULL AND lead_id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all();
        old.sort((a, b) => ids.indexOf(Number(a.lead_id)) - ids.indexOf(Number(b.lead_id)));
        const used = (await usedSlots(db, at)).get(id) || 0;
        for (const [i, t] of old.entries()) stmts.push(db.prepare('UPDATE tasks SET due_at = ?1 WHERE id = ?2 AND done_at IS NULL').bind(slotAt(at, used + i), t.id));
      }
      await db.batch(stmts);
    } catch (e) {
      await db.prepare('UPDATE operators SET last_day = NULL WHERE tg_id = ?1 AND last_day = ?2').bind(id, day).run(); // keyingi urinishda qayta
      throw e;
    }
    total += ids.length;
    if (ids.length) await pushUser(env, id, at).catch((e) => console.warn('push failed:', e?.name));
  }
  return total;
}

/* ---------- Haq asoslarini yozib borish ---------- */
const WORKED = OUTCOMES.filter((o) => o.talked || o.message).map((o) => `'${o.id}'`).join(', '); // "ko'tarmadi" ish hisoblanmaydi

export async function sweepPay(env, at) {
  if (!env.BOT_DB) return;
  const db = env.DB;
  const states = await businessStates(env.BOT_DB);
  const { results: seen } = await db.prepare("SELECT bot_tg_id FROM pay_log WHERE kind = 'paid'").all();
  const known = new Set(seen.map((r) => Number(r.bot_tg_id)));
  const rows = [];
  for (const [id, b] of states) {
    if (known.has(id) || !PRICE[b.access_plan]) continue;
    const hint = PRICE[b.access_plan] * (b.access_plan === 'single' ? Number(b.access_ads) || 1 : 1);
    rows.push([id, 'paid', null, b.company || b.name || null, at, null, hint]);
  }

  // Birinchi tasdiq hamma biznesniki yoziladi: qayta tasdiqlansa yoki botdan o'chib qayta kelsa, "yangi faol biznes" bo'lib qolmasin
  const { results: have } = await db.prepare("SELECT bot_tg_id FROM pay_log WHERE kind = 'active'").all();
  const saved = new Set(have.map((r) => Number(r.bot_tg_id)));
  for (const [id, ok] of await firstApprovals(env.BOT_DB)) {
    if (!saved.has(id)) rows.push([id, 'active', null, states.get(id)?.company || states.get(id)?.name || null, ok, null, null]);
  }
  if (rows.length) {
    const v = (i) => `json_extract(value, '$[${i}]')`;
    await db
      .prepare(`INSERT OR IGNORE INTO pay_log (bot_tg_id, kind, user_id, name, at, contact_at, hint) SELECT ${[0, 1, 2, 3, 4, 5, 6].map(v).join(', ')} FROM json_each(?1)`)
      .bind(JSON.stringify(rows))
      .run();
  }

  // Tasdiqdan (to'lovdan) oldin ishlagan operatorga yoziladi, birinchi aloqa egasiga. Kartalar keyin birlashtirilsa ham topiladi
  const { results: work } = await db
    .prepare(
      `SELECT p.bot_tg_id, p.kind, a.user_id, a.created_at
       FROM pay_log p JOIN leads l ON l.bot_tg_id = p.bot_tg_id JOIN activities a ON a.lead_id = l.id JOIN operators o ON o.tg_id = a.user_id
       WHERE p.user_id IS NULL AND a.outcome IN (${WORKED})
         AND (a.created_at <= p.at OR (l.owner_id = a.user_id AND COALESCE(l.assigned_at, l.created_at) <= p.at AND a.created_at <= p.at + ${LATE_LOG}))
       ORDER BY a.created_at, a.id`
    )
    .all();
  const first = new Map();
  for (const w of work) if (!first.has(`${w.kind}:${w.bot_tg_id}`)) first.set(`${w.kind}:${w.bot_tg_id}`, w);
  if (first.size) await db.batch([...first.values()].map((w) => db.prepare("UPDATE pay_log SET user_id = ?1, contact_at = ?2 WHERE bot_tg_id = ?3 AND kind = ?4 AND user_id IS NULL").bind(w.user_id, w.created_at, w.bot_tg_id, w.kind)));
}

/* ---------- Haq hisobi ---------- */
// Admin hammani, operator faqat o'zini ko'radi. Sharti yo'q xodimda bo'lim chiqmaydi
export async function payReport(env, user) {
  const db = env.DB;
  const admin = user.role === 'admin';
  const ops = (await listOperators(db)).filter((o) => admin || o.tg_id === user.tg_id);
  if (!ops.length) return [];
  const { results } = await db
    .prepare(
      `SELECT p.*, l.id AS lead_id, l.name AS lead_name, l.owner_id FROM pay_log p LEFT JOIN leads l ON l.bot_tg_id = p.bot_tg_id
       WHERE p.user_id IS NOT NULL ORDER BY p.at DESC`
    )
    .all();
  const names = new Map((await db.prepare('SELECT tg_id, name FROM crm_users').all()).results.map((u) => [Number(u.tg_id), u.name]));
  return ops.map((o) => {
    // Faol biznes va to'lov alohida sanaladi: vazifasi oldin tasdiqlangan biznes to'lasa ham foiz beriladi
    const byBiz = new Map();
    for (const r of results) {
      const at = Number(r.at);
      if (Number(r.user_id) !== o.tg_id || at < dayFrom(o.starts)) continue;
      if (r.kind === 'paid' && at > dayTo(o.pay_until)) continue; // bo'sh: xodim ishlab turgan davrda
      const id = Number(r.bot_tg_id);
      const x = byBiz.get(id) || {
        bot_id: id,
        lead_id: r.lead_id && (admin || Number(r.owner_id) === user.tg_id) ? Number(r.lead_id) : null,
        name: r.lead_name || r.name || 'Biznes',
        at: null, counted: false, pay: null
      };
      if (r.kind === 'active') Object.assign(x, { at, counted: at <= dayTo(o.ends) });
      else x.pay = { at, hint: Number(r.hint) || null, amount: r.amount == null ? null : Number(r.amount) };
      byBiz.set(id, x);
    }
    const items = [...byBiz.values()];
    const active = items.filter((x) => x.counted).length;
    const paid = items.filter((x) => x.pay?.amount > 0);
    const base = paid.reduce((n, x) => n + x.pay.amount, 0);
    const pct = pctFor(paid.length);
    const share = Math.round((base * pct) / 100);
    return {
      tg_id: o.tg_id, name: names.get(o.tg_id) || 'Xodim', starts: o.starts, ends: o.ends, pay_until: o.pay_until, pay_by: o.ends ? ymdOf(dayFrom(o.ends) + PAYOUT_DAYS * DAY) : null, bonus: o.bonus,
      active, late: items.filter((x) => x.at && !x.counted).length, paid: paid.length, waiting: items.filter((x) => x.pay && x.pay.amount == null).length,
      base, pct, share, total: active * o.bonus + share, items
    };
  });
}

// Admin birinchi to'lov summasini tasdiqlaydi (0: to'lov emas, bekor qilish: null)
export async function confirmPay(db, botId, body) {
  const amount = body.amount === null ? null : sum(body.amount);
  const r = await db.prepare("UPDATE pay_log SET amount = ?1 WHERE bot_tg_id = ?2 AND kind = 'paid'").bind(amount, botId).run();
  if (!r.meta.changes) throw new HttpError(404, 'To‘lov topilmadi');
  return { ok: true };
}
