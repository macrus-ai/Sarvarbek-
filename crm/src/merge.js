// Dublikat kartalarni birlashtirish (faqat admin, faqat "ehtimoliy dublikat" belgisi bor juftlik).
// Hammasi bitta batch'da: yarmida yiqilsa, hech narsa o'zgarmaydi. O'chgan kartaning nusxasi lead_merges da qoladi.
// leads ga bog'langan yangi jadval qo'shilsa, CHILD_TABLES ga ham qo'shilsin (test/merge.test.js buni tekshiradi):
// aks holda uning qatorlari karta bilan birga o'chib ketadi.

import { activityStmt, EDITABLE_FIELDS, isManual, mergePhones, derived, stageLabel, withManual } from './leads.js';
import { paidUntil } from './sales.js';
import { bad } from './util.js';

export const CHILD_TABLES = ['contact_keys', 'sheet_rows', 'activities', 'tasks', 'lead_people', 'robot_runs'];
const SHEET_FIELDS = ['sheet_key', 'sheet_status', 'sheet_date', 'sheet_note', 'sheet_last_contact', 'wb_status', 'wb_at'];
const CONTACT_FIELDS = ['last_contact_at', 'last_contact_by', 'last_outcome', 'attempts'];
const ASK_FIELDS = ['ask_at', 'ask_by', 'ask_code', 'ask_reason'];
const RANK = ['new', 'contact', 'talks'];

// Botga bog'langani qoladi, bo'lmasa eskisi
export function pickKept(a, b) {
  if (Boolean(a.bot_tg_id) !== Boolean(b.bot_tg_id)) return a.bot_tg_id ? [a, b] : [b, a];
  return Number(a.id) < Number(b.id) ? [a, b] : [b, a];
}

export function mergeFields(k, g, openTasks) {
  const f = {};
  const manual = [];
  for (const c of [...EDITABLE_FIELDS, 'source_note']) {
    if (k[c] || !g[c] || isManual(k, c)) continue;
    f[c] = g[c];
    if (isManual(g, c)) manual.push(c);
  }
  f.manual_fields = withManual(k.manual_fields, manual);
  f.phones = mergePhones(k.phones, g.phones);
  if (!k.sheet_key && g.sheet_key) for (const c of SHEET_FIELDS) f[c] = g[c];
  if ((Number(g.last_contact_at) || 0) > (Number(k.last_contact_at) || 0)) for (const c of CONTACT_FIELDS) f[c] = g[c];
  if (k.amount == null && g.amount != null) for (const c of ['amount', 'pay_date', 'paid_base']) f[c] = g[c];
  if (!k.owner_id && g.owner_id) for (const c of ['owner_id', 'assigned_at', 'assigned_by']) f[c] = g[c];
  f.bot_tg_id = k.bot_tg_id ?? g.bot_tg_id;
  f.in_pipeline = Math.max(Number(k.in_pipeline), Number(g.in_pipeline));
  f.created_at = Math.min(Number(k.created_at), Number(g.created_at));

  // Rad etgan mijozning hali hech kim ishlamagan nusxasi uni qayta "Yangi" qilib qo'ymasin
  const lost = [k, g].filter((l) => l.stage === 'lost');
  const live = [k, g].filter((l) => l.stage !== 'lost');
  const worked = (l) => l.last_contact_at || l.bot_tg_id || l.stage !== 'new' || openTasks.some((t) => Number(t.lead_id) === Number(l.id));
  if (lost.length && !live.some(worked)) {
    const from = k.stage === 'lost' ? k : g;
    Object.assign(f, { stage: 'lost', lost_reason: from.lost_reason, lost_code: from.lost_code });
  } else {
    Object.assign(f, { stage: live.map((l) => l.stage).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0], lost_reason: null, lost_code: null });
  }
  // Yopish so'rovi: yopilgan yoki ishi davom etayotgan (ochiq vazifali) kartada qolmaydi, aks holda yo'qolmaydi
  const ask = f.stage === 'lost' || openTasks.length ? null : [k, g].find((l) => l.ask_at);
  for (const c of ASK_FIELDS) f[c] = ask?.[c] ?? null;
  const other = [k.dup_of, g.dup_of].map(Number).find((id) => id && id !== Number(k.id) && id !== Number(g.id));
  f.dup_of = other || null;
  Object.assign(f, derived({ ...k, ...f }));
  return f;
}

export async function mergeLeads(env, a, b, user, at) {
  const db = env.DB;
  if (Number(a.id) === Number(b.id) || (Number(a.dup_of) !== Number(b.id) && Number(b.dup_of) !== Number(a.id))) throw bad('Faqat “ehtimoliy dublikat” belgisi bor kartalarni birlashtirish mumkin');
  if (a.bot_tg_id && b.bot_tg_id) throw bad('Ikkala karta ham botda alohida ro‘yxatdan o‘tgan, ularni birlashtirib bo‘lmaydi. Boshqa biznes bo‘lsa, “Bu boshqa biznes”ni bosing.');
  const [k, g] = pickKept(a, b);
  const keep = Number(k.id);
  const gone = Number(g.id);
  const { results: openTasks } = await db.prepare('SELECT id, lead_id FROM tasks WHERE done_at IS NULL AND lead_id IN (?1, ?2)').bind(keep, gone).all();
  const f = mergeFields(k, g, openTasks);
  if (f.amount != null && k.bot_tg_id) f.paid_base = await paidUntil(env, k.bot_tg_id);

  // Qo'lda tiklash kerak bo'lsa: ikkala kartaning eski holati va o'chganiga tegishli qatorlar
  const snapshot = { kept: k, dropped: g, rows: {} };
  for (const t of CHILD_TABLES) {
    const id = { contact_keys: "kind || ':' || value", sheet_rows: 'row_key', robot_runs: "rule || ':' || event_key" }[t] || 'id';
    snapshot.rows[t] = (await db.prepare(`SELECT ${id} AS x FROM ${t} WHERE lead_id = ?1`).bind(gone).all()).results.map((r) => r.x);
  }

  const cols = Object.keys(f);
  const owner = f.owner_id ?? k.owner_id;
  const stmts = [
    db.prepare('INSERT INTO lead_merges (dropped_id, kept_id, snapshot, user_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(gone, keep, JSON.stringify(snapshot), user.tg_id, at),
    // robot_runs da bir xil yozuv bo'lsa, o'chgan kartaniki karta bilan ketadi
    ...CHILD_TABLES.map((t) => db.prepare(`UPDATE OR IGNORE ${t} SET lead_id = ?1 WHERE lead_id = ?2`).bind(keep, gone)),
    db.prepare('UPDATE leads SET dup_of = ?1 WHERE dup_of = ?2 AND id != ?1').bind(keep, gone),
    db.prepare('DELETE FROM leads WHERE id = ?1').bind(gone),
    db
      .prepare(`UPDATE leads SET ${cols.map((c, i) => `${c} = ?${i + 1}`).join(', ')}, updated_at = ?${cols.length + 1}, queue_by = NULL, queue_at = NULL, queue_skip_at = NULL WHERE id = ?${cols.length + 2}`)
      .bind(...cols.map((c) => f[c] ?? null), at, keep),
    activityStmt(db, keep, 'system', `Dublikat birlashtirildi: ${g.name}${g.phones ? ` (${g.phones})` : ''}`, at, user.tg_id)
  ];
  // Mas'ul bo'lmagan xodimda qolgan vazifa hech kimga ko'rinmay qolardi
  if (owner) {
    stmts.push(
      db
        .prepare("UPDATE tasks SET assignee_id = ?1, remind_ack_at = NULL WHERE lead_id = ?2 AND done_at IS NULL AND assignee_id IS NOT ?1 AND assignee_id IN (SELECT tg_id FROM crm_users WHERE role = 'manager')")
        .bind(owner, keep)
    );
  }
  if (f.stage === 'lost') stmts.push(db.prepare('UPDATE tasks SET done_at = ?1 WHERE lead_id = ?2 AND done_at IS NULL').bind(at, keep));
  else if (k.stage === 'lost') stmts.push(activityStmt(db, keep, 'stage', `Qayta tiklandi: ${stageLabel(f.stage)}`, at, user.tg_id));
  await db.batch(stmts);
  return { ok: true, id: keep };
}
