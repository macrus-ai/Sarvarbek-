// Menejerning kundalik ishi: aloqa natijasi, qo'ng'iroqlar navbati, hisobot va tayyor matnlar.

import { businessStates, derivedStage } from './botdb.js';
import { activityStmt, stageLabel } from './leads.js';
import { isWorkday, loadDaysOff } from './calendar.js';
import { bad, clean, DAY, endOfToday, freeSlots, HttpError, startOfDay, ymdOf } from './util.js';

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
export function lostStmts(db, l, reason, userId, at, by = '') {
  return [
    db.prepare("UPDATE leads SET stage = 'lost', lost_reason = ?1, lost_code = ?2, updated_at = ?3, ask_at = NULL, ask_by = NULL, ask_code = NULL, ask_reason = NULL WHERE id = ?4").bind(reason.text, reason.code, at, l.id),
    db.prepare('UPDATE tasks SET done_at = ?1 WHERE lead_id = ?2 AND done_at IS NULL').bind(at, l.id),
    activityStmt(db, l.id, 'stage', `Bosqich: ${l.in_pipeline ? stageLabel(l.stage) : 'Baza'} → ${stageLabel('lost')}. Sabab: ${reason.text}${by}`, at, userId, `lost:${reason.code}`)
  ];
}

/* ---------- Yopish so'rovi ---------- */
// Xodim mijozni o'zi yopolmaydi: so'rov adminning "Bugun"iga tushadi. Shu vaqtda eslatmalar to'xtaydi, robot aralashmaydi.
// Yangi natija, vazifa, bosqich yoki mas'ul so'rovni bekor qiladi: mijoz bilan ish davom etyapti.
export const NO_ASK = 'ask_at = NULL, ask_by = NULL, ask_code = NULL, ask_reason = NULL';
export const closeStmts = (db, l, reason, user, at) => (user.role === 'admin' || l.stage === 'lost' ? lostStmts(db, l, reason, user.tg_id, at) : [
  db.prepare('UPDATE leads SET ask_at = ?1, ask_by = ?2, ask_code = ?3, ask_reason = ?4, updated_at = ?1 WHERE id = ?5').bind(at, user.tg_id, reason.code, reason.text, l.id),
  db.prepare('UPDATE tasks SET done_at = ?1 WHERE lead_id = ?2 AND done_at IS NULL').bind(at, l.id),
  activityStmt(db, l.id, 'stage', `Yopishni so‘radi. Sabab: ${reason.text}`, at, user.tg_id)
]);

// Admin javobi. ok: yopiladi (hisobotda so'ragan xodimniki bo'lib sanaladi), aks holda xodimga qayta bog'lanish vazifasi qo'yiladi
export async function answerAsk(env, user, l, body, at) {
  const db = env.DB;
  // at: admin ko'rgan so'rov. Shu orada xodim ishni davom ettirgan yoki qayta so'ragan bo'lsa, eskisiga javob o'tmaydi
  if (!l.ask_at || Number(body.at) !== Number(l.ask_at)) throw new HttpError(409, 'Bu so‘rov o‘zgargan yoki hal qilingan. Sahifani yangilang');
  if (body.ok === true) {
    await db.batch(lostStmts(db, l, { code: l.ask_code, text: l.ask_reason }, Number(l.ask_by), at, `. Admin tasdiqladi: ${user.name}`));
    return { ok: true };
  }
  const note = String(body.note ?? '').trim().slice(0, 1000);
  const owner = l.owner_id && (await db.prepare('SELECT 1 AS x FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(l.owner_id).first()) ? Number(l.owner_id) : user.tg_id;
  const [due] = await slotsFor(db, owner, 1, at);
  await db.batch([
    db.prepare(`UPDATE leads SET in_pipeline = 1, updated_at = ?1, ${NO_ASK} WHERE id = ?2`).bind(at, l.id),
    addTaskStmt(db, l.id, { title: 'Yana bog‘lanish: admin yopmadi', due, assignee: owner, note: note || `Yopish sababi: ${l.ask_reason}` }, user, at),
    activityStmt(db, l.id, 'stage', `Yopish so‘rovi qaytarildi${note ? `: ${note}` : ''}`, at, user.tg_id)
  ]);
  return { ok: true };
}

export async function checkAssignee(db, id) {
  if (!(await db.prepare('SELECT 1 AS x FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(id).first())) throw bad('Bunday foydalanuvchi yo‘q');
}

// Xodim vazifani faqat o'ziga qo'yadi (keep: vazifaning hozirgi bajaruvchisi, tahrirda o'zgarmasa ruxsat)
export async function parseTask(db, body, user, at, { fallback = user.tg_id, keep = null } = {}) {
  const title = clean(body.title, 300);
  const due = Number(body.due_at);
  if (!title) throw bad('Vazifani yozing');
  if (!Number.isFinite(due) || due < at - 365 * DAY || due > at + 3 * 365 * DAY) throw bad('Muddat noto‘g‘ri');
  const assignee = body.assignee_id ? Number(body.assignee_id) : Number(fallback);
  if (user.role !== 'admin' && assignee !== user.tg_id && assignee !== Number(keep)) throw new HttpError(403, 'Vazifani faqat o‘zingizga qo‘ya olasiz');
  if (assignee !== user.tg_id) await checkAssignee(db, assignee);
  return { title, due: Math.floor(due), assignee, note: String(body.note ?? '').trim().slice(0, 2000) || null };
}

export const addTaskStmt = (db, leadId, t, user, at) =>
  db
    .prepare('INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at, note) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(leadId, t.title, t.due, t.assignee, user.tg_id, at, t.note);

/* ---------- Mijozni xodimga yuborish ---------- */
// Xodim faqat o'ziga biriktirilgan mijozlarni ko'radi. Yuborilgan mijoz voronkaga chiqadi (aks holda "Bugun"da ko'rinmaydi),
// "Yo'qotildi" bo'lsa qayta "Yangi" bo'ladi, ochiq vazifalari yangi mas'ulga o'tadi: eslatma to'g'ri odamga chiqsin.
export function assignStmts(db, ids, owner, name, user, at) {
  const list = JSON.stringify(ids);
  const IN = 'IN (SELECT value FROM json_each(?1))';
  return [
    db
      .prepare(`INSERT INTO activities (lead_id, user_id, kind, text, created_at) SELECT id, ?2, 'system', ?3 || CASE WHEN stage = 'lost' THEN '. Qayta ochildi' ELSE '' END, ?4 FROM leads WHERE id ${IN}`)
      .bind(list, user.auto ? null : user.tg_id, `Mas’ul: ${name}${user.auto ? ' (avtomatik)' : ''}`, at),
    db
      .prepare(
        `UPDATE leads SET owner_id = ?2, assigned_at = ?3, assigned_by = ?4, in_pipeline = 1, updated_at = ?3,
           stage = CASE WHEN stage = 'lost' THEN 'new' ELSE stage END, lost_reason = NULL, lost_code = NULL, ask_at = NULL, ask_by = NULL, ask_code = NULL, ask_reason = NULL,
           queue_by = NULL, queue_at = NULL, queue_skip_at = NULL WHERE id ${IN}`
      )
      .bind(list, owner, at, user.tg_id),
    db.prepare(`UPDATE tasks SET assignee_id = ?2, remind_ack_at = NULL WHERE done_at IS NULL AND assignee_id IS NOT ?2 AND lead_id ${IN}`).bind(list, owner)
  ];
}

// pairs: [[vazifa ID, yangi muddat], ...]. Eslatma qaytadan chiqadi
const setDueStmt = (db, pairs) =>
  db
    .prepare(
      `UPDATE tasks SET due_at = (SELECT json_extract(value, '$[1]') FROM json_each(?1) WHERE json_extract(value, '$[0]') = tasks.id), remind_ack_at = NULL
       WHERE done_at IS NULL AND id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))`
    )
    .bind(JSON.stringify(pairs));

// Xodimning eng yaqin n ta bo'sh ish vaqti
async function slotsFor(db, assignee, n, at) {
  const { results } = await db.prepare('SELECT due_at FROM tasks WHERE done_at IS NULL AND assignee_id = ?1 AND due_at >= ?2').bind(assignee, at).all();
  const off = await loadDaysOff(db);
  return freeSlots(at, n, new Set(results.map((t) => Number(t.due_at))), (t) => isWorkday(t, off));
}

// Muddati o'tgan robot vazifalari xodimga "kechikkan" bo'lib bormasin: uning eng yaqin bo'sh ish vaqtlariga ko'chadi.
// Odam qo'ygan vazifa va kelajakdagi muddatlarga tegilmaydi.
// call: botdan yangi kelgan biznes yuborilganda ochiq vazifasi bo'lmasa, yaqin vaqtga "qo'ng'iroq qilish" qo'yiladi.
async function sendTaskStmts(db, ids, owner, user, at, call) {
  const list = JSON.stringify(ids);
  const { results: open } = await db.prepare('SELECT id, lead_id, due_at, created_by FROM tasks WHERE done_at IS NULL AND lead_id IN (SELECT value FROM json_each(?1)) ORDER BY due_at, id').bind(list).all();
  const old = open.filter((t) => t.created_by === null && Number(t.due_at) < at);
  const busy = new Set(open.map((t) => Number(t.lead_id)));
  const bare = call ? ids.filter((id) => !busy.has(id)) : [];
  if (!old.length && !bare.length) return [];
  const slots = await slotsFor(db, owner, old.length + bare.length, at);
  const out = bare.map((id, i) => addTaskStmt(db, id, { title: 'Yangi biznes: qo‘ng‘iroq qilish', due: slots[i], assignee: owner, note: 'Botda yaqinda ro‘yxatdan o‘tdi. Tanishib, birinchi vazifani birga joylang.' }, user, at));
  if (old.length) out.push(setDueStmt(db, old.map((t, i) => [Number(t.id), slots[bare.length + i]])));
  return out;
}

// "Muddati o'tgan"larni bir bosishda ko'chirish (faqat admin): har kimniki o'zining bo'sh vaqtlariga, avval bugunga,
// sig'magani keyingi ish kunlariga. who: null — hammaniki
export async function moveOverdue(env, user, who, at) {
  const db = env.DB;
  const { results } = await db
    .prepare("SELECT t.id, t.assignee_id FROM tasks t JOIN leads l ON l.id = t.lead_id WHERE t.done_at IS NULL AND l.stage != 'lost' AND t.due_at < ?1 AND (?2 IS NULL OR t.assignee_id = ?2) ORDER BY t.due_at, t.id LIMIT 500")
    .bind(startOfDay(at), who)
    .all();
  if (!results.length) return { ok: true, today: 0, later: 0 };
  const pairs = [];
  for (const [assignee, tasks] of Map.groupBy(results, (t) => t.assignee_id)) {
    const slots = await slotsFor(db, assignee, tasks.length, at);
    pairs.push(...tasks.map((t, i) => [Number(t.id), slots[i]]));
  }
  await db.batch([
    db
      .prepare("INSERT INTO activities (lead_id, user_id, kind, text, created_at) SELECT lead_id, ?2, 'task', 'Muddati o‘tgan vazifa ko‘chirildi: ' || title, ?3 FROM tasks WHERE done_at IS NULL AND id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))")
      .bind(JSON.stringify(pairs), user.tg_id, at),
    setDueStmt(db, pairs)
  ]);
  const today = pairs.filter(([, due]) => due <= endOfToday(at)).length;
  return { ok: true, today, later: pairs.length - today };
}

export async function assignLeads(env, user, body, at) {
  const db = env.DB;
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number))].filter((n) => Number.isSafeInteger(n) && n > 0);
  if (!ids.length) throw bad('Mijozlarni tanlang');
  if (ids.length > 200) throw bad('Bir martada ko‘pi bilan 200 ta mijoz yuboring');
  const owner = Number(body.owner_id);
  const u = await db.prepare('SELECT name FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(owner).first();
  if (!u) throw bad('Xodimni tanlang');
  const { results } = await db.prepare('SELECT id, owner_id FROM leads WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all();
  const move = results.filter((l) => Number(l.owner_id) !== owner);
  // Boshqa xodim ishlayotgan mijoz bexosdan olib qo'yilmasin
  const taken = move.filter((l) => l.owner_id && Number(l.owner_id) !== user.tg_id).length;
  if (taken && !body.force) return { ok: false, taken };
  if (move.length) {
    const moved = move.map((l) => Number(l.id));
    await db.batch([...assignStmts(db, moved, owner, u.name, user, at), ...(await sendTaskStmts(db, moved, owner, user, at, Boolean(body.call)))]);
  }
  return { ok: true, count: move.length, name: u.name };
}

// Admin vazifani mas'ul bo'lmagan xodimga bersa, mijoz ham unga o'tadi (aks holda xodim vazifasini ocha olmaydi)
export async function giveWithTask(db, lead, assignee, user, at) {
  if (assignee === user.tg_id || Number(lead.owner_id) === assignee) return;
  const u = await db.prepare('SELECT name, role FROM crm_users WHERE tg_id = ?1').bind(assignee).first();
  if (u?.role !== 'manager') return;
  await db.batch([
    db.prepare('UPDATE leads SET owner_id = ?1, assigned_at = ?2, assigned_by = ?3, in_pipeline = 1 WHERE id = ?4').bind(assignee, at, user.tg_id, lead.id),
    // Oldingi xodimning vazifalari ham o'tadi, adminniki o'zida qoladi
    db
      .prepare("UPDATE tasks SET assignee_id = ?1, remind_ack_at = NULL WHERE lead_id = ?2 AND done_at IS NULL AND assignee_id IS NOT ?1 AND assignee_id IN (SELECT tg_id FROM crm_users WHERE role = 'manager')")
      .bind(assignee, lead.id),
    activityStmt(db, lead.id, 'system', `Mas’ul: ${u.name} (vazifa berildi)`, at, user.tg_id)
  ]);
}

/* ---------- CRM ichidagi eslatma ---------- */
export const REMIND_BEFORE = 20 * 60;

// Interfeys har 30 soniyada so'raydi: 20 daqiqa ichida boshlanadigan (yoki o'tib ketgan) va hali ko'rilmagan vazifalarim
// Ko'p bo'lsa, eng yangi 20 tasi: endi kelgan eslatma eski kechikkanlar orasida yo'qolmasin
export async function dueInfo(env, user, at) {
  const { results } = await env.DB
    .prepare(
      `SELECT t.id, t.title, t.note, t.due_at, t.pushed_at, l.id AS lead_id, l.name AS lead_name, l.phones FROM tasks t JOIN leads l ON l.id = t.lead_id
       WHERE t.done_at IS NULL AND t.remind_ack_at IS NULL AND t.due_at <= ?1 AND t.assignee_id = ?2 AND l.stage != 'lost' ORDER BY t.due_at DESC LIMIT 20`
    )
    .bind(at + REMIND_BEFORE, user.tg_id)
    .all();
  const fresh = await env.DB
    .prepare('SELECT COUNT(*) AS n, MAX(assigned_at) AS new_at FROM leads WHERE owner_id = ?1 AND assigned_by != ?1 AND assigned_at > (SELECT assign_seen_at FROM crm_users WHERE tg_id = ?1)')
    .bind(user.tg_id)
    .first();
  // pushed_at, new_at, test_at: fon skripti (public/sw.js) qaysi birini ko'rsatishni shundan biladi
  const testAt = await env.DB.prepare('SELECT MAX(test_at) AS x FROM push_subs WHERE token_hash = ?1 AND test_at > ?2').bind(user.hash || '', at - 120).first('x');
  const ask = user.role === 'admin' ? await env.DB.prepare('SELECT COUNT(*) AS n, MAX(ask_at) AS at FROM leads WHERE ask_at IS NOT NULL').first() : null;
  return { due: await dueCount(env, user, at), at, asks: Number(ask?.n) || 0, ask_at: Number(ask?.at) || null, reminders: results.reverse(), new_leads: Number(fresh.n), new_at: Number(fresh.new_at) || null, test_at: Number(testAt) || null };
}

export async function ackReminders(env, user, body, at) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isSafeInteger).slice(0, 50);
  if (ids.length) {
    await env.DB
      .prepare('UPDATE tasks SET remind_ack_at = ?1 WHERE assignee_id = ?2 AND due_at <= ?3 AND id IN (SELECT value FROM json_each(?4))')
      .bind(at, user.tg_id, at + REMIND_BEFORE, JSON.stringify(ids))
      .run();
  }
  const seen = Number(body.leads_at);
  if (Number.isSafeInteger(seen) && seen > 0) await env.DB.prepare('UPDATE crm_users SET assign_seen_at = MAX(assign_seen_at, ?1) WHERE tg_id = ?2').bind(Math.min(seen, at), user.tg_id).run();
  return { ok: true };
}

/* ---------- Ko'p marta ko'tarmagan mijoz ---------- */
// Ketma-ket 5 marta ko'tarmasa, yopilmaydi: 30 kundan keyin qayta qo'ng'iroq. Bir kunda ketma-ket terib qo'yish
// hisobga o'tmasin: urinishlar kamida 3 xil kunda bo'lishi kerak (navbatdagi "ko'tarmadi" ham qo'shib sanaladi).
export const REST = { tries: 5, dates: 3, days: 30 };
export async function restDue(db, l, user, at) {
  if (l.stage === 'lost' || Number(l.attempts) + 1 < REST.tries) return null;
  const n = await db
    .prepare(
      `SELECT COUNT(DISTINCT (created_at + 18000) / 86400) AS n FROM activities WHERE lead_id = ?1 AND outcome = 'no_answer' AND created_at < ?2
         AND created_at > COALESCE((SELECT MAX(created_at) FROM activities WHERE lead_id = ?1 AND outcome IN (SELECT value FROM json_each(?3))), 0)`
    )
    .bind(Number(l.id), startOfDay(at), JSON.stringify(OUTCOMES.filter((o) => o.talked).map((o) => o.id)))
    .first('n');
  if (Number(n) + 1 < REST.dates) return null;
  return (await slotsFor(db, l.owner_id || user.tg_id, 1, startOfDay(at) + REST.days * DAY))[0];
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
  // Admin xodimning mijozi bilan gaplashsa, keyingi qadam mas'ul xodimda qoladi
  let next = !lost && body.next ? await parseTask(db, body.next, user, at, { fallback: l.owner_id || user.tg_id }) : null;
  if (next && !next.note) next.note = note.slice(0, 2000) || null; // eslatmada nima gaplashilgani ko'rinsin

  // Ketma-ket yozilgan natijalarning keyingi qadami bir daqiqaga to'planmasin: vaqtga tegilmagan bo'lsa, eng yaqin bo'sh vaqt.
  // Bugungi qadam boshqa kunga surilmaydi: bugun joy qolmasa, o'z vaqtida turadi
  if (next && body.next.spread) {
    const [slot] = await slotsFor(db, next.assignee, 1, next.due - 30 * 60);
    if (next.due > endOfToday(at) || slot <= endOfToday(at)) next.due = slot;
  }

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
  // Keyingi qadam o'chirib yuborilsa ham mijoz izsiz yo'qolmaydi
  if (!next && o.id === 'no_answer' && open.length === close.length) {
    const due = await restDue(db, l, user, at);
    if (due) next = { title: o.next.title, due, assignee: Number(l.owner_id || user.tg_id), note: note.slice(0, 2000) || null };
  }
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
           owner_id = COALESCE(owner_id, ?2), ${NO_ASK}
         WHERE id = ?5`
      )
      .bind(at, user.tg_id, o.id, o.talked ? 1 : 0, id),
    activityStmt(db, id, o.message ? 'message' : 'call', text, at, user.tg_id, o.id)
  ];
  for (const t of close) stmts.push(db.prepare('UPDATE tasks SET done_at = ?1 WHERE id = ?2 AND done_at IS NULL').bind(at, t));
  if (lost) {
    if (l.stage !== 'lost') stmts.push(...closeStmts(db, l, lost, user, at));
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
      stmts.push(addTaskStmt(db, id, next, user, at));
    }
  }
  await db.batch(stmts);
  if (next) await giveWithTask(db, { ...l, owner_id: l.owner_id || user.tg_id }, next.assignee, user, at);
  return { ok: true, asked: Boolean(lost) && l.stage !== 'lost' && user.role !== 'admin' };
}

/* ---------- Qo'ng'iroqlar navbati ---------- */
export const CLAIM_TTL = 2 * 3600; // navbatdan olib, ishlamay qo'yilgan mijoz 2 soatdan keyin bo'shaydi

// Bo'sh yoki o'zimniki, telefoni bor, hali hech kim gaplashmagan va ochiq vazifasi yo'q mijozlar. ?1 = men, ?2 = band muddati, ?4 = pullik ta'rifdagilar
const QUEUE_WHERE = `COALESCE(l.bot_tg_id, 0) NOT IN (SELECT value FROM json_each(?4)) AND l.stage != 'lost' AND l.ask_at IS NULL AND l.last_contact_at IS NULL
  AND (l.owner_id IS NULL OR l.owner_id = ?1)
  AND (l.queue_by IS NULL OR l.queue_by = ?1 OR COALESCE(l.queue_at, 0) < ?2)`;
const NO_TASK = ' AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL)';
const HAS_PHONE = " AND EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind = 'phone')";
// Telefoni yo'q, lekin Instagram yoki Telegrami bor: qo'ng'iroqqa emas, "Yozish" navbatiga tushadi
const WRITE_ONLY = `NOT${HAS_PHONE.slice(4)} AND EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind IN ('ig', 'tg'))`;
// Marketing va reklama tashkilotlariga Miqyos nomidan yozilmaydi (foydalanuvchi qoidasi). Kirillda birinchi harfsiz: SQLite katta harfni kichraytirmaydi
const AGENCY = ['reklam', 'marketing', 'smm', 'target', 'prodyuser', 'prodakshn', 'production', 'еклам', 'аркетинг', 'родюсер', 'родакшн']
  .map((w) => `lower(l.name || ' ' || COALESCE(l.category, '')) LIKE '%${w}%'`).join(' OR ');
// O'ziga yuborilganida robot vazifasi to'siq emas: u ham shu aloqani so'raydi, natija saqlansa yopiladi
const MINE = 'l.owner_id = ?1 AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL AND t.created_by IS NOT NULL)';
const QUEUE_SOURCE = {
  mine: `${MINE} AND NOT (${WRITE_ONLY})`,
  write_own: `${MINE} AND ${WRITE_ONLY}`,
  // Admin: o'ziniki va bo'sh mijozlar. Jadvalda "Yozildi" bo'lsa, ikkinchi marta yozilmaydi
  write: `${WRITE_ONLY} AND ((${MINE}) OR (l.owner_id IS NULL AND COALESCE(l.sheet_status, '') NOT IN ('Yozildi', 'Rad etdi', 'Qo''shildi', 'Qo‘shildi') AND NOT (${AGENCY})${NO_TASK}))`,
  bot: `l.in_pipeline = 1 AND l.bot_tg_id IS NOT NULL${HAS_PHONE}${NO_TASK}`,
  cold: `l.in_pipeline = 0 AND COALESCE(l.sheet_status, '') NOT IN ('Rad etdi', 'Qo''shildi', 'Qo‘shildi')${HAS_PHONE}${NO_TASK}`
};

// Pullik ta'rifdagi mijozga "birinchi qo'ng'iroq" kerak emas
async function paidIds(env, at) {
  if (!env.BOT_DB) return '[]';
  return JSON.stringify([...(await businessStates(env.BOT_DB))].filter(([, b]) => derivedStage(b, at) === 'paid').map(([id]) => Number(id)));
}

export async function queueStats(env, user, area, at, paid = null) {
  const skip = paid || (await paidIds(env, at));
  const admin = user.role === 'admin';
  const count = async (src) =>
    Number(await env.DB.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${QUEUE_SOURCE[src]} AND ${QUEUE_WHERE} AND (?3 = '' OR l.area = ?3)`).bind(user.tg_id, at - CLAIM_TTL, area, skip).first('n'));
  const plan = await env.DB.prepare('SELECT daily_plan FROM crm_users WHERE tg_id = ?1').bind(user.tg_id).first('daily_plan');
  const day = await env.DB
    .prepare("SELECT COALESCE(SUM(kind = 'call'), 0) AS calls, COALESCE(SUM(kind = 'message'), 0) AS messages, COALESCE(SUM(kind = 'call' AND outcome IN ('callback', 'interested', 'thinking', 'refused')), 0) AS talked FROM activities WHERE kind IN ('call', 'message') AND user_id = ?1 AND created_at >= ?2")
    .bind(user.tg_id, startOfDay(at))
    .first();
  return { mine: await count('mine'), bot: admin ? await count('bot') : 0, cold: admin ? await count('cold') : 0, write: await count(admin ? 'write' : 'write_own'), calls: Number(day.calls), messages: Number(day.messages), talked: Number(day.talked), plan: isWorkday(at, await loadDaysOff(env.DB)) ? Number(plan) || null : null };
}

// Keyingi mijozni beradi va uni band qiladi (ikki kishiga bitta raqam tushmaydi). skip — o'tkazib yuborilgan mijoz navbat oxiriga.
export async function queueNext(env, user, body, at) {
  const db = env.DB;
  // Xodim faqat o'ziga yuborilganlar ichidan oladi
  const source = user.role !== 'admin' ? (body.source === 'write' ? 'write_own' : 'mine') : Object.hasOwn(QUEUE_SOURCE, String(body.source)) ? body.source : 'cold';
  const area = clean(body.area, 40);
  const paid = await paidIds(env, at);
  if (Number(body.skip) > 0) {
    await db
      .prepare('UPDATE leads SET queue_skip_at = ?1, queue_by = NULL, queue_at = NULL WHERE id = ?2 AND queue_by = ?3')
      .bind(at, Number(body.skip), user.tg_id)
      .run();
  }
  const { results } = await db
    .prepare(
      `SELECT l.id FROM leads l WHERE ${QUEUE_SOURCE[source]} AND ${QUEUE_WHERE} AND (?3 = '' OR l.area = ?3)
       ORDER BY COALESCE(l.queue_by = ?1, 0) DESC, l.queue_skip_at IS NOT NULL, l.queue_skip_at, l.owner_id IS NULL,${['mine', 'write_own'].includes(source) ? ' l.bot_tg_id IS NULL, l.sector,' : ''}
         COALESCE(l.sheet_date, strftime('%Y-%m-%d', l.created_at, 'unixepoch')) DESC, l.id DESC LIMIT 6`
    )
    .bind(user.tg_id, at - CLAIM_TTL, area, paid)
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
  return { id, stats: await queueStats(env, user, area, at, paid) };
}

/* ---------- Hisobot ---------- */
export function periodOf(url, at) {
  const day0 = startOfDay(at);
  const periods = { hour: [at - 3599, at + 1], today: [day0, at + 1], yesterday: [day0 - DAY, day0], week: [day0 - 6 * DAY, at + 1], month: [day0 - 29 * DAY, at + 1] };
  const period = periods[url.searchParams.get('period')] ? url.searchParams.get('period') : 'today';
  const [from, to] = periods[period];
  return { period, from, to };
}

export async function report(env, user, url, at) {
  const { period, from, to } = periodOf(url, at);
  const day0 = startOfDay(at);
  // Reja tarixi saqlanmaydi: faqat bitta kunlik davrda ko'rsatiladi
  const planned = ['today', 'yesterday'].includes(period) && isWorkday(from, await loadDaysOff(env.DB));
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
  const users = (await all('SELECT tg_id, name, active, daily_plan FROM crm_users ORDER BY created_at')).filter((u) => user.role === 'admin' || Number(u.tg_id) === user.tg_id);
  const rows = users.map((u) => {
    const mine = acts.filter((a) => Number(a.user_id) === Number(u.tg_id));
    const sum = (...ids) => mine.filter((a) => ids.includes(a.outcome)).reduce((n, a) => n + Number(a.n), 0);
    const t = tasks.find((x) => Number(x.user_id) === Number(u.tg_id));
    return {
      tg_id: Number(u.tg_id),
      name: u.name,
      active: Boolean(u.active),
      plan: planned ? Number(u.daily_plan) || null : null,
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
