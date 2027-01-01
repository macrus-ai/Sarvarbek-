// Robotlar: mijoz unutilib qolmasligi uchun vazifani CRM o'zi qo'yadi.
// Ish kunlari (src/calendar.js), kuniga bir marta, 09:00 dan keyin (src/clock.js chaqiradi). Vazifalar 10:00 dan 15 daqiqa oraliq bilan.
//
// - Mijozning ochiq vazifasi bo'lsa, robot aralashmaydi (sinov tugashi bundan mustasno: vazifa sinovdan keyinga
//   qo'yilgan bo'lsa, kech bo'ladi). O'tkazib yuborilgani yozilmaydi, keyingi kun yana tekshiriladi.
// - Bitta sababga bitta vazifa: robot_runs (rule, lead_id, event_key).
// - Bir odamda bajarilmagan robot vazifasi ko'pi bilan DAILY_CAP ta (eski, bugungi va keyingi kunlarniki): eskisi turganda ustiga
//   yig'ilmaydi. Shoshilinchi oldin, qolgani joy bo'shaganda. Sinovi tugayotgani to'la bo'lsa ham kuniga URGENT_EXTRA tagacha qo'yiladi.
// - Operatorga avto-taqsimlash yoqilgan bo'lsa (src/operator.js), hali gaplashilmagan mas'ulsiz biznesga vazifa qo'yilmaydi:
//   u navbati bilan operatorga boradi, vazifa ham o'shanda operatorga qo'yiladi.
// - Qolgan mas'ulsiz mijozniki adminga tushadi, mas'ul belgilanmaydi. Mijoz yuborilsa, vazifa ham o'tadi (assignStmts).

import { businessStates, canDistribute } from './botdb.js';
import { getSetting, setSetting } from './sync.js';
import { inWorkHours, loadDaysOff } from './calendar.js';
import { bad, DAY, now, slotAt, startOfDay, ymdOf } from './util.js';

export const DAILY_CAP = 10;
export const URGENT_EXTRA = 3;

// Kimda bugunga nechta ochiq robot vazifasi bor
export async function usedSlots(db, at) {
  const day = startOfDay(at);
  const { results } = await db.prepare('SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE done_at IS NULL AND created_by IS NULL AND due_at >= ?1 AND due_at < ?2 GROUP BY assignee_id').bind(day, day + DAY).all();
  return new Map(results.map((r) => [Number(r.assignee_id), Number(r.n)]));
}

const date = (ts) => ymdOf(ts).split('-').reverse().join('.');
const trialOn = (b, at) => b?.access_plan === 'trial' && Number(b.access_until) > at;

// Tartib muhim: bitta mijozga bir kunda birinchi mos kelgan qoida ishlaydi.
// match -> { key, title, note, sort } yoki null
const ENDING = 'Sinov tugayapti: ta’rifni taklif qilish';
const FIRST_AD = 'Birinchi vazifani birga joylash';
const EXPIRED = 'Sinovi tugagan: bog‘lanish';
function expiredNote(b) {
  const ads = Number(b.ads) || 0;
  const how = b.phone ? 'Qo‘ng‘iroq qilib' : 'Botda telefoni yo‘q, Telegram’dan yozib';
  return `Bepul sinov ${date(Number(b.access_until))} kuni tugagan. ${ads ? `Joylagan vazifalari: ${ads} ta.` : 'Bitta ham vazifa joylamagan.'} ${how}, nima to‘xtatganini so‘rang va hozirgi taklifni ayting.`;
}

export const RULES = [
  {
    id: 'ending',
    label: 'Sinov tugayapti',
    hint: 'Sinov muddati tugashiga shuncha kun qolganda: ta’rifni taklif qilish',
    days: 3,
    max: 14,
    match(l, b, days, at) {
      if (!trialOn(b, at)) return null;
      const until = Number(b.access_until);
      if (until - at > days * DAY || (l.open_due && Number(l.open_due) < until)) return null;
      return { key: until, sort: until, title: ENDING, note: `Bepul sinov ${date(until)} kuni tugaydi. Joylagan vazifalari: ${Number(b.ads) || 0} ta.` };
    }
  },
  {
    id: 'no_ads',
    label: 'Ro‘yxatdan o‘tdi, vazifa joylamadi',
    hint: 'Botda tasdiqlangan biznes shuncha kun ichida bitta ham vazifa joylamasa: birga joylash',
    days: 2,
    max: 30,
    match(l, b, days, at) {
      if (l.open_due || !trialOn(b, at) || b.moderation !== 'approved' || Number(b.ads) > 0) return null;
      // Tasdiqlanguncha vazifa joylab bo'lmaydi: kunlar sinov boshlanganidan sanaladi
      const from = Math.max(Number(b.registered_at) || 0, Number(b.access_from) || 0);
      if (at - from < days * DAY) return null;
      return { key: Number(b.registered_at), sort: Number(b.access_until), title: FIRST_AD, note: `Botda ${date(Number(b.registered_at))} kuni ro‘yxatdan o‘tgan, hali vazifa joylamagan. Qo‘ng‘iroq qilib, birinchi vazifani birga yozib bering.` };
    }
  },
  {
    id: 'silent',
    label: 'Aloqa uzilib qoldi',
    hint: 'Gaplashilgan mijoz bilan shuncha kun aloqa bo‘lmasa va keyingi qadam bo‘lmasa: qayta bog‘lanish',
    days: 7,
    max: 60,
    match(l, b, days, at) {
      // Hali hech kim gaplashmagan mijoz bu yerga kirmaydi: u "Qo'ng'iroqlar" navbatida turishi kerak
      if (l.open_due || !l.last_contact_at) return null;
      if (b?.access_plan === 'paid' && Number(b.access_until) > at) return null;
      // Vazifa natija belgilanmay yopilgan bo'lsa, kunlar o'shandan sanaladi
      const last = Math.max(Number(l.last_contact_at), Number(l.last_done) || 0);
      if (at - last < days * DAY) return null;
      return { key: last, sort: last, title: 'Qayta bog‘lanish', note: `Oxirgi aloqa ${date(Number(l.last_contact_at))} kuni bo‘lgan, keyingi qadam belgilanmagan.` };
    }
  },
  {
    id: 'expired', // oxirida: eski sinovlar shoshilinch vazifalarning kunlik o'rnini egallamasin
    label: 'Sinovi tugagan, hali gaplashilmagan',
    hint: 'Sinov tugaganidan shuncha kun o‘tib ham hech kim gaplashmagan bo‘lsa: bog‘lanish. Yaqinda tugaganlari oldin',
    days: 1,
    max: 60,
    match(l, b, days, at) {
      // Gaplashilgan mijoz bu yerga kirmaydi: unga "Aloqa uzilib qoldi" qaraydi
      if (l.open_due || l.last_contact_at || b?.access_plan !== 'trial' || b.moderation !== 'approved') return null;
      const until = Number(b.access_until) || 0;
      if (!until || at - until < days * DAY) return null;
      return { key: until, sort: -until, title: EXPIRED, note: expiredNote(b) };
    }
  }
];

export async function robotSettings(db) {
  let saved = {};
  try {
    saved = JSON.parse(await getSetting(db, 'robots')) || {};
  } catch { /* standart qiymatlar */ }
  return RULES.map(({ id, label, hint, days, max }) => ({ id, label, hint, max, on: saved[id]?.on ?? true, days: saved[id]?.days ?? days }));
}

export async function robotStatus(db) {
  let last = null;
  try {
    last = JSON.parse(await getSetting(db, 'robots_last'));
  } catch { /* hali ishlamagan */ }
  return { rules: await robotSettings(db), last, cap: DAILY_CAP };
}

export async function saveRobot(db, body) {
  const rules = await robotSettings(db);
  const r = rules.find((x) => x.id === body?.id);
  if (!r) throw bad('Bunday qoida yo‘q');
  if (body.on !== undefined) r.on = Boolean(body.on);
  if (body.days !== undefined) {
    const n = Number(body.days);
    if (!Number.isInteger(n) || n < 1 || n > r.max) throw bad(`Kun 1 dan ${r.max} gacha bo‘lsin`);
    r.days = n;
  }
  await setSetting(db, 'robots', JSON.stringify(Object.fromEntries(rules.map((x) => [x.id, { on: x.on, days: x.days }]))));
}

// Bajarilmay turgan robot vazifasi eskirib qolmasin: sinov shu orada tugagan bo'lsa, matni "Sinovi tugagan"ga o'zgaradi (muddati
// o'sha), sababi yo'qolgan bo'lsa (to'ladi, vazifa joyladi, sinovi uzaydi) yopiladi. Odam tahrirlagan vazifaga tegilmaydi.
export async function refreshStale(env, at) {
  if (!env.BOT_DB) return 0;
  const db = env.DB;
  const { results } = await db
    .prepare(
      `SELECT t.id, t.title, t.note, t.lead_id, l.bot_tg_id FROM tasks t JOIN leads l ON l.id = t.lead_id
       WHERE t.done_at IS NULL AND t.created_by IS NULL AND l.bot_tg_id IS NOT NULL
         AND ((t.title IN (?1, ?3) AND t.note LIKE 'Bepul sinov %') OR (t.title = ?2 AND t.note LIKE 'Botda %'))`
    )
    .bind(ENDING, FIRST_AD, EXPIRED)
    .all();
  if (!results.length) return 0;
  const states = await businessStates(env.BOT_DB);
  const change = [];
  const close = [];
  for (const t of results) {
    const b = states.get(Number(t.bot_tg_id));
    if (!b) continue;
    const until = Number(b.access_until) || 0;
    const row = [Number(t.id), Number(t.lead_id), t.title];
    const ended = b.access_plan === 'trial' && until > 0 && until <= at;
    if (ended && t.title !== EXPIRED) change.push([...row, EXPIRED, expiredNote(b), until]);
    else if (b.access_plan === 'paid' && until > at) close.push([...row, 'biznes to‘ladi']);
    else if (trialOn(b, at) && (t.title === EXPIRED || (t.title === ENDING && !t.note.includes(date(until))))) close.push([...row, 'sinovi uzaytirilgan']);
    else if (trialOn(b, at) && t.title === FIRST_AD && Number(b.ads) > 0) close.push([...row, 'biznes vazifa joylagan']);
  }
  const v = (i) => `json_extract(value, '$[${i}]')`;
  const stmts = [];
  if (change.length) {
    const list = JSON.stringify(change);
    stmts.push(
      db.prepare(`UPDATE tasks SET title = ?2, note = (SELECT ${v(4)} FROM json_each(?1) WHERE ${v(0)} = tasks.id) WHERE done_at IS NULL AND id IN (SELECT ${v(0)} FROM json_each(?1))`).bind(list, EXPIRED),
      db.prepare(`INSERT OR IGNORE INTO robot_runs (rule, lead_id, event_key, created_at) SELECT 'expired', ${v(1)}, ${v(5)}, ?2 FROM json_each(?1)`).bind(list, at),
      db.prepare(`INSERT INTO activities (lead_id, user_id, kind, text, created_at) SELECT ${v(1)}, NULL, 'system', 'Robot vazifani yangiladi: ' || ${v(3)}, ?2 FROM json_each(?1)`).bind(list, at)
    );
  }
  if (close.length) {
    const list = JSON.stringify(close);
    stmts.push(
      db.prepare(`UPDATE tasks SET done_at = ?2 WHERE done_at IS NULL AND id IN (SELECT ${v(0)} FROM json_each(?1))`).bind(list, at),
      db.prepare(`INSERT INTO activities (lead_id, user_id, kind, text, created_at) SELECT ${v(1)}, NULL, 'system', 'Robot vazifani yopdi: ' || ${v(2)} || ' (' || ${v(3)} || ')', ?2 FROM json_each(?1)`).bind(list, at)
    );
  }
  if (stmts.length) await db.batch(stmts);
  return change.length + close.length;
}

// Bugun qo'yiladigan vazifalar (bazaga yozmaydi)
export async function planRobots(env, at) {
  const db = env.DB;
  const conf = new Map((await robotSettings(db)).map((r) => [r.id, r]));
  const rules = RULES.filter((r) => conf.get(r.id).on);
  if (!rules.length) return [];
  const { results: users } = await db.prepare('SELECT tg_id, role FROM crm_users WHERE active = 1 ORDER BY created_at, tg_id').all();
  const active = new Set(users.map((u) => Number(u.tg_id)));
  const admin = users.find((u) => u.role === 'admin');
  const { results: leads } = await db
    .prepare(
      `SELECT l.id, l.bot_tg_id, l.owner_id, l.last_contact_at, l.dup_of,
         (SELECT MIN(t.due_at) FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL) AS open_due,
         (SELECT MAX(t.done_at) FROM tasks t WHERE t.lead_id = l.id) AS last_done
       FROM leads l WHERE l.in_pipeline = 1 AND l.stage != 'lost' AND l.ask_at IS NULL AND (l.bot_tg_id IS NOT NULL OR l.last_contact_at IS NOT NULL)`
    )
    .all();
  const states = env.BOT_DB && leads.some((l) => l.bot_tg_id) ? await businessStates(env.BOT_DB) : new Map();
  const { results: runs } = await db.prepare('SELECT rule, lead_id, event_key FROM robot_runs').all();
  const did = new Set(runs.map((r) => `${r.rule}:${r.lead_id}:${r.event_key}`));

  const sharing = await db
    .prepare("SELECT 1 AS x FROM operators o JOIN crm_users u ON u.tg_id = o.tg_id AND u.active = 1 AND u.role = 'manager' WHERE o.auto_leads > 0 AND o.starts <= ?1 AND (o.ends IS NULL OR o.ends >= ?1)")
    .bind(ymdOf(at))
    .first();

  const found = [];
  for (const l of leads) {
    const who = active.has(Number(l.owner_id)) ? Number(l.owner_id) : admin ? Number(admin.tg_id) : null;
    if (!who) continue;
    const b = states.get(Number(l.bot_tg_id));
    if (sharing && !l.owner_id && !l.last_contact_at && !l.dup_of && canDistribute(b)) continue;
    for (const [order, rule] of rules.entries()) {
      const m = rule.match(l, b, conf.get(rule.id).days, at);
      if (!m || did.has(`${rule.id}:${l.id}:${m.key}`)) continue;
      found.push({ rule: rule.id, order, lead: Number(l.id), who, ...m });
      break;
    }
  }
  found.sort((a, b) => a.order - b.order || a.sort - b.sort || a.lead - b.lead);

  const count = await usedSlots(db, at);
  const { results: open } = await db.prepare('SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE done_at IS NULL AND created_by IS NULL GROUP BY assignee_id').all();
  const backlog = new Map(open.map((r) => [Number(r.assignee_id), Number(r.n)]));
  const extra = new Map();
  return found.flatMap(({ order, sort, ...f }) => {
    const n = count.get(f.who) || 0;
    const have = backlog.get(f.who) || 0;
    if (have >= DAILY_CAP) {
      const x = extra.get(f.who) || 0;
      if (f.rule !== 'ending' || x >= URGENT_EXTRA) return [];
      extra.set(f.who, x + 1);
    }
    backlog.set(f.who, have + 1);
    count.set(f.who, n + 1);
    return [{ ...f, due: slotAt(at, n) }];
  });
}

export async function runRobots(env, at = now()) {
  const db = env.DB;
  if (!inWorkHours(at, await loadDaysOff(db))) return 0;
  const day = ymdOf(at);
  // Kun avval band qilinadi: ustma-ust chaqirilsa ham bir marta ishlaydi
  const claim = await db
    .prepare("INSERT INTO settings (key, value) VALUES ('robots_day', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value IS NOT excluded.value")
    .bind(day)
    .run();
  if (!claim.meta.changes) return 0;
  try {
    await refreshStale(env, at);
    const plan = await planRobots(env, at);
    const stmts = [db.prepare("INSERT INTO settings (key, value) VALUES ('robots_last', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ at, count: plan.length }))];
    if (plan.length) {
      const list = JSON.stringify(plan.map((p) => [p.rule, p.lead, p.key, p.title, p.note, p.due, p.who]));
      const v = (i) => `json_extract(value, '$[${i}]')`;
      stmts.push(
        // Takror bo'lsa, birlamchi kalit butun batch'ni bekor qiladi: ikkita vazifa chiqmaydi
        db.prepare(`INSERT INTO robot_runs (rule, lead_id, event_key, created_at) SELECT ${v(0)}, ${v(1)}, ${v(2)}, ?2 FROM json_each(?1)`).bind(list, at),
        db.prepare(`INSERT INTO tasks (lead_id, title, note, due_at, assignee_id, created_by, created_at) SELECT ${v(1)}, ${v(3)}, ${v(4)}, ${v(5)}, ${v(6)}, NULL, ?2 FROM json_each(?1)`).bind(list, at),
        db.prepare(`INSERT INTO activities (lead_id, user_id, kind, text, created_at) SELECT ${v(1)}, NULL, 'system', 'Robot vazifa qo‘ydi: ' || ${v(3)}, ?2 FROM json_each(?1)`).bind(list, at)
      );
    }
    await db.batch(stmts);
    return plan.length;
  } catch (e) {
    await db.prepare("DELETE FROM settings WHERE key = 'robots_day' AND value = ?1").bind(day).run(); // keyingi urinishda qayta
    throw e;
  }
}
