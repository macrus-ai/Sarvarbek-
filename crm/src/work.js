// Menejerning kundalik ishi: aloqa natijasi, qo'ng'iroqlar navbati, hisobot va tayyor matnlar.

import { businessStates, derivedStage } from './botdb.js';
import { activityStmt, stageLabel } from './leads.js';
import { bad, clean, DAY, endOfToday, HttpError, startOfDay } from './util.js';

// Aloqa natijalari. next — taklif qilinadigan keyingi qadam (interfeys to'ldiradi, menejer o'zgartira oladi).
//   talked  — odam bilan gaplashildi (urinishlar hisobi 0 bo'ladi)
//   promote — sovuq bazadagi biznes voronkaga kiradi ("Aloqa o'rnatildi")
export const OUTCOMES = [
  { id: 'no_answer', label: 'Ko‘tarmadi', talked: false, next: { title: 'Qayta qo‘ng‘iroq', days: 1 } },
  { id: 'callback', label: 'Keyinroq qo‘ng‘iroq qiling', talked: true, next: { title: 'Qayta qo‘ng‘iroq', days: 1 } },
  { id: 'interested', label: 'Qiziqdi', talked: true, promote: true, next: { title: 'Taklif yuborish', days: 0 } },
  { id: 'thinking', label: 'O‘ylab ko‘radi', talked: true, promote: true, next: { title: 'Javobini so‘rash', days: 3 } },
  { id: 'refused', label: 'Rad etdi', talked: true, lost: true },
  { id: 'wrong_number', label: 'Raqam noto‘g‘ri', talked: false, next: { title: 'Instagram yoki Telegramga yozish', days: 0 } },
  { id: 'wrote', label: 'Xabar yozdim', talked: false, message: true, next: { title: 'Javobini so‘rash', days: 2 } }
];
const outcomeOf = (id) => OUTCOMES.find((o) => o.id === id);

export const LOST_CODES = {
  not_interested: 'Qiziqmadi',
  expensive: 'Qimmat',
  no_answer: 'Javob bermadi',
  no_bloggers: 'Bloger bilan ishlamaydi',
  invalid: 'Mijoz emas yoki xato yozuv',
  other: 'Boshqa'
};

// Yo'qotish sababi: tayyor kod + ixtiyoriy izoh. Kod berilmasa, izohning o'zi (kod "other").
export function lostReason(code, note) {
  const text = clean(note, 500);
  if (!Object.hasOwn(LOST_CODES, String(code))) {
    if (!text) throw bad('Yo‘qotish sababini tanlang');
    return { code: 'other', text };
  }
  if (code === 'other' && !text) throw bad('Sababini yozing');
  return { code, text: code === 'other' ? text : [LOST_CODES[code], text].filter(Boolean).join(': ') };
}

// Lidni "Yo'qotildi" qiladi va ochiq vazifalarini yopadi. Sovuq bazadagi lid voronkaga chiqarilmaydi.
export function lostStmts(db, l, reason, userId, at) {
  return [
    db.prepare("UPDATE leads SET stage = 'lost', lost_reason = ?1, lost_code = ?2, updated_at = ?3 WHERE id = ?4").bind(reason.text, reason.code, at, l.id),
    db.prepare('UPDATE tasks SET done_at = ?1 WHERE lead_id = ?2 AND done_at IS NULL').bind(at, l.id),
    activityStmt(db, l.id, 'stage', `Bosqich: ${l.in_pipeline ? stageLabel(l.stage) : 'Baza'} → ${stageLabel('lost')}. Sabab: ${reason.text}`, at, userId, `lost:${reason.code}`)
  ];
}

export async function checkAssignee(db, id) {
  if (!(await db.prepare('SELECT 1 AS x FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(id).first())) throw bad('Bunday foydalanuvchi yo‘q');
}

export async function parseTask(db, body, user, at) {
  const title = clean(body.title, 300);
  const due = Number(body.due_at);
  if (!title) throw bad('Vazifani yozing');
  if (!Number.isFinite(due) || due < at - 365 * DAY || due > at + 3 * 365 * DAY) throw bad('Muddat noto‘g‘ri');
  const assignee = body.assignee_id ? Number(body.assignee_id) : user.tg_id;
  if (assignee !== user.tg_id) await checkAssignee(db, assignee);
  return { title, due: Math.floor(due), assignee };
}

/* ---------- Aloqa natijasi ---------- */
// Hammasi bitta batch'da: tarix, urinishlar, bosqich, eski vazifani yopish va keyingi qadam. Yarmida qolib ketmaydi.
export async function saveOutcome(env, user, l, body, at) {
  const db = env.DB;
  const o = outcomeOf(body.outcome);
  if (!o) throw bad('Natijani tanlang');
  const id = Number(l.id);
  const note = String(body.note ?? '').trim().slice(0, 4000);
  const lost = o.lost ? lostReason(body.lost_code, body.lost_note) : null;
  const next = !lost && body.next ? await parseTask(db, body.next, user, at) : null;

  // Aloqa uzilib, so'rov qayta yuborilgan bo'lsa, ikkinchi marta yozilmaydi
  const text = [o.label, note].filter(Boolean).join('. ');
  const same = await db
    .prepare('SELECT 1 AS x FROM activities WHERE lead_id = ?1 AND user_id = ?2 AND outcome = ?3 AND text = ?4 AND created_at > ?5')
    .bind(id, user.tg_id, o.id, text, at - 60)
    .first();
  if (same) return { ok: true };

  const { results: open } = await db.prepare('SELECT id FROM tasks WHERE lead_id = ?1 AND done_at IS NULL').bind(id).all();
  const wanted = new Set((Array.isArray(body.close_tasks) ? body.close_tasks : []).map(Number));
  const close = open.map((t) => Number(t.id)).filter((t) => wanted.has(t));
  const promoted = Boolean(o.promote) && !l.in_pipeline;
  // Voronkadagi mijoz keyingi qadamsiz qolmasin
  // Navbatdan chiqqan sovuq mijoz ham ("ko'tarmadi", "keyinroq") izsiz yo'qolmasin
  const mustPlan = l.in_pipeline || promoted || o.id === 'callback' || (o.id === 'no_answer' && Number(l.attempts) < 2);
  if (!lost && !next && open.length === close.length && mustPlan && (l.stage !== 'lost' || o.id === 'callback')) throw bad('Keyingi qadamni belgilang');

  const stmts = [
    // Mas'ulsiz mijoz birinchi ishlagan odamniki bo'ladi
    db
      .prepare(
        `UPDATE leads SET last_contact_at = ?1, last_contact_by = ?2, last_outcome = ?3, updated_at = ?1,
           attempts = CASE WHEN ?4 = 1 THEN 0 WHEN ?3 = 'no_answer' THEN attempts + 1 ELSE attempts END,
           owner_id = COALESCE(owner_id, ?2)
         WHERE id = ?5`
      )
      .bind(at, user.tg_id, o.id, o.talked ? 1 : 0, id),
    activityStmt(db, id, o.message ? 'message' : 'call', text, at, user.tg_id, o.id)
  ];
  for (const t of close) stmts.push(db.prepare('UPDATE tasks SET done_at = ?1 WHERE id = ?2 AND done_at IS NULL').bind(at, t));
  if (lost) {
    if (l.stage !== 'lost') stmts.push(...lostStmts(db, l, lost, user.tg_id, at));
  } else {
    // Botdagi biznesning bosqichi bot holatidan hisoblanadi: unda faqat "Yo'qotildi" bekor qilinadi
    const raise = o.promote && (l.stage === 'lost' || (l.stage === 'new' && !l.bot_tg_id));
    // Yo'qotilgan mijozga yangi qadam qo'yilsa, u qaytadi (aks holda vazifasi hech qayerda ko'rinmaydi)
    const revive = l.stage === 'lost' && !o.promote && (next || o.id === 'callback');
    if (revive) {
      stmts.push(db.prepare('UPDATE leads SET stage = ?1, lost_reason = NULL, lost_code = NULL WHERE id = ?2').bind(l.in_pipeline ? 'contact' : 'new', id), activityStmt(db, id, 'stage', `Qayta tiklandi: ${o.label}`, at, user.tg_id));
    }
    if (raise || promoted) {
      stmts.push(db.prepare('UPDATE leads SET in_pipeline = 1, stage = ?1, lost_reason = NULL, lost_code = NULL WHERE id = ?2').bind(raise ? 'contact' : l.stage, id));
      if (promoted) stmts.push(activityStmt(db, id, 'stage', `Voronkaga qo‘shildi: ${o.label}`, at, user.tg_id));
    }
    if (next) {
      stmts.push(
        db.prepare('INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, next.title, next.due, next.assignee, user.tg_id, at)
      );
    }
  }
  await db.batch(stmts);
  return { ok: true };
}

/* ---------- Qo'ng'iroqlar navbati ---------- */
const CLAIM_TTL = 2 * 3600; // navbatdan olib, ishlamay qo'yilgan mijoz 2 soatdan keyin bo'shaydi

// Bo'sh yoki o'zimniki, telefoni bor, hali hech kim gaplashmagan va ochiq vazifasi yo'q mijozlar. ?1 = men, ?2 = band muddati, ?4 = pullik ta'rifdagilar
const QUEUE_WHERE = `COALESCE(l.bot_tg_id, 0) NOT IN (SELECT value FROM json_each(?4)) AND l.stage != 'lost' AND l.last_contact_at IS NULL
  AND (l.owner_id IS NULL OR l.owner_id = ?1)
  AND (l.queue_by IS NULL OR l.queue_by = ?1 OR COALESCE(l.queue_at, 0) < ?2)
  AND EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind = 'phone')
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL)`;
const QUEUE_SOURCE = {
  bot: 'l.in_pipeline = 1 AND l.bot_tg_id IS NOT NULL',
  cold: "l.in_pipeline = 0 AND COALESCE(l.sheet_status, '') NOT IN ('Rad etdi', 'Qo''shildi', 'Qo‘shildi')"
};

// Pullik ta'rifdagi mijozga "birinchi qo'ng'iroq" kerak emas
async function paidIds(env, at) {
  if (!env.BOT_DB) return '[]';
  return JSON.stringify([...(await businessStates(env.BOT_DB))].filter(([, b]) => derivedStage(b, at) === 'paid').map(([id]) => Number(id)));
}

export async function queueStats(env, user, region, at, paid = null) {
  const skip = paid || (await paidIds(env, at));
  const count = (src) =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${QUEUE_SOURCE[src]} AND ${QUEUE_WHERE} AND (?3 = '' OR l.region = ?3)`).bind(user.tg_id, at - CLAIM_TTL, region, skip).first('n');
  const day = await env.DB
    .prepare("SELECT COUNT(*) AS calls, COALESCE(SUM(outcome IN ('callback', 'interested', 'thinking', 'refused')), 0) AS talked FROM activities WHERE kind = 'call' AND user_id = ?1 AND created_at >= ?2")
    .bind(user.tg_id, startOfDay(at))
    .first();
  return { bot: Number(await count('bot')), cold: Number(await count('cold')), calls: Number(day.calls), talked: Number(day.talked) };
}

// Keyingi mijozni beradi va uni band qiladi (ikki kishiga bitta raqam tushmaydi). skip — o'tkazib yuborilgan mijoz navbat oxiriga.
export async function queueNext(env, user, body, at) {
  const db = env.DB;
  const source = QUEUE_SOURCE[body.source] ? body.source : 'cold';
  const region = clean(body.region, 100);
  const paid = await paidIds(env, at);
  if (Number(body.skip) > 0) {
    await db
      .prepare('UPDATE leads SET queue_skip_at = ?1, queue_by = NULL, queue_at = NULL WHERE id = ?2 AND queue_by = ?3')
      .bind(at, Number(body.skip), user.tg_id)
      .run();
  }
  const { results } = await db
    .prepare(
      `SELECT l.id FROM leads l WHERE ${QUEUE_SOURCE[source]} AND ${QUEUE_WHERE} AND (?3 = '' OR l.region = ?3)
       ORDER BY COALESCE(l.queue_by = ?1, 0) DESC, l.queue_skip_at IS NOT NULL, l.queue_skip_at, l.owner_id IS NULL,
         COALESCE(l.sheet_date, strftime('%Y-%m-%d', l.created_at, 'unixepoch')) DESC, l.id DESC LIMIT 6`
    )
    .bind(user.tg_id, at - CLAIM_TTL, region, paid)
    .all();
  let id = null;
  for (const r of results) {
    const got = await db
      .prepare('UPDATE leads SET queue_by = ?1, queue_at = ?2 WHERE id = ?3 AND last_contact_at IS NULL AND (owner_id IS NULL OR owner_id = ?1) AND (queue_by IS NULL OR queue_by = ?1 OR COALESCE(queue_at, 0) < ?4)')
      .bind(user.tg_id, at, r.id, at - CLAIM_TTL)
      .run();
    if (got.meta.changes) {
      id = Number(r.id);
      break;
    }
  }
  // Bir odamda bitta band: manba yoki viloyat almashtirilsa, oldingisi bo'shaydi
  await db.prepare('UPDATE leads SET queue_by = NULL, queue_at = NULL WHERE queue_by = ?1 AND id != ?2').bind(user.tg_id, id || 0).run();
  return { id, stats: await queueStats(env, user, region, at, paid) };
}

/* ---------- Hisobot ---------- */
export async function report(env, user, url, at) {
  const day0 = startOfDay(at);
  const periods = { today: [day0, at + 1], yesterday: [day0 - DAY, day0], week: [day0 - 6 * DAY, at + 1], month: [day0 - 29 * DAY, at + 1] };
  const period = periods[url.searchParams.get('period')] ? url.searchParams.get('period') : 'today';
  const [from, to] = periods[period];
  const db = env.DB;
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const acts = await all('SELECT user_id, outcome, COUNT(*) AS n FROM activities WHERE created_at >= ?1 AND created_at < ?2 AND outcome IS NOT NULL AND user_id IS NOT NULL GROUP BY user_id, outcome', from, to);
  const joined = await all(
    "SELECT l.owner_id AS user_id, COUNT(DISTINCT l.id) AS n FROM activities a JOIN leads l ON l.id = a.lead_id WHERE a.kind = 'bot' AND a.created_at >= ?1 AND a.created_at < ?2 AND l.owner_id IS NOT NULL AND a.text LIKE 'Botda ro%' AND EXISTS (SELECT 1 FROM activities c WHERE c.lead_id = l.id AND c.outcome IS NOT NULL AND c.created_at <= a.created_at) GROUP BY l.owner_id",
    from, to
  );
  const tasks = await all(
    "SELECT t.assignee_id AS user_id, SUM(t.due_at < ?1) AS overdue, COUNT(*) AS open FROM tasks t JOIN leads l ON l.id = t.lead_id WHERE t.done_at IS NULL AND l.stage != 'lost' GROUP BY t.assignee_id",
    day0
  );
  // Menejer faqat o'z natijasini ko'radi
  const users = (await all('SELECT tg_id, name, active FROM crm_users ORDER BY created_at')).filter((u) => user.role === 'admin' || Number(u.tg_id) === user.tg_id);
  const rows = users.map((u) => {
    const mine = acts.filter((a) => Number(a.user_id) === Number(u.tg_id));
    const sum = (...ids) => mine.filter((a) => ids.includes(a.outcome)).reduce((n, a) => n + Number(a.n), 0);
    const t = tasks.find((x) => Number(x.user_id) === Number(u.tg_id));
    return {
      tg_id: Number(u.tg_id),
      name: u.name,
      active: Boolean(u.active),
      calls: sum(...OUTCOMES.filter((o) => !o.message).map((o) => o.id)),
      talked: sum(...OUTCOMES.filter((o) => o.talked).map((o) => o.id)),
      positive: sum('interested', 'thinking'),
      messages: sum('wrote'),
      registered: Number(joined.find((x) => Number(x.user_id) === Number(u.tg_id))?.n || 0),
      lost: mine.filter((a) => a.outcome.startsWith('lost:')).reduce((n, a) => n + Number(a.n), 0),
      overdue: Number(t?.overdue || 0),
      open: Number(t?.open || 0)
    };
  }).filter((r) => r.active || r.calls || r.messages);
  const ids = new Set(users.map((u) => Number(u.tg_id)));
  const reasons = {};
  for (const a of acts) if (a.outcome.startsWith('lost:') && ids.has(Number(a.user_id))) reasons[a.outcome.slice(5)] = (reasons[a.outcome.slice(5)] || 0) + Number(a.n);
  return { period, rows, reasons: Object.entries(reasons).map(([code, n]) => ({ label: LOST_CODES[code] || code, n })).sort((a, b) => b.n - a.n) };
}

// Menyudagi son: menga tegishli, muddati bugun tugaydigan yoki o'tgan vazifalar
export async function dueCount(env, user, at) {
  return Number(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks t JOIN leads l ON l.id = t.lead_id WHERE t.done_at IS NULL AND t.due_at <= ?1 AND t.assignee_id = ?2 AND l.stage != 'lost'").bind(endOfToday(at), user.tg_id).first('n')
  );
}

/* ---------- Tayyor matnlar ---------- */
export async function listTemplates(db) {
  return (await db.prepare('SELECT id, title, channel, body FROM templates ORDER BY channel, id').all()).results;
}

export async function saveTemplate(env, body, id, at) {
  const title = clean(body.title, 100);
  const text = String(body.body ?? '').trim().slice(0, 4000);
  const channel = body.channel === 'call' ? 'call' : 'message';
  if (!title) throw bad('Matn nomini yozing');
  if (!text) throw bad('Matn bo‘sh');
  if (id) {
    const r = await env.DB.prepare('UPDATE templates SET title = ?1, channel = ?2, body = ?3, updated_at = ?4 WHERE id = ?5').bind(title, channel, text, at, id).run();
    if (!r.meta.changes) throw new HttpError(404, 'Matn topilmadi');
  } else {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM templates').first('n');
    if (Number(n) >= 30) throw bad('Matnlar 30 tadan oshmasin');
    await env.DB.prepare('INSERT INTO templates (title, channel, body, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(title, channel, text, at).run();
  }
  return { ok: true };
}
