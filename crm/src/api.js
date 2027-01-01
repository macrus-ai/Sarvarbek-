// CRM interfeysi uchun API (/api/*). Hamma so'rov sessiya bilan; o'zgartiruvchi so'rovlar faqat o'z sahifamizdan (Origin).

import { accessInfo, businessState, businessStates, TRIAL_ENDING_DAYS } from './botdb.js';
import { fmtPhone, keysOfManual } from './keys.js';
import { EDITABLE_FIELDS, effectiveStage, Ingest, logActivity, MANUAL_STAGES, SOURCES, STAGES, derived, stageLabel, withManual } from './leads.js';
import { backfillSearch, getSetting, setSetting } from './sync.js';
import { clearFails, LOGIN_RE, normLogin } from './auth.js';
import { adminIds, bad, clean, CRM_USER_BASE, DAY, endOfToday, hashPassword, HttpError, isManagedId, json, normSearch, now, sheetText, startOfDay, ymdOf } from './util.js';
import { armClock } from './clock.js';
import { listDevices, publicKey, pushUser, subscribe, testPush, unsubscribe } from './push.js';
import { coldCounts, confirmPay, listOperators, payReport, saveOperator } from './operator.js';
import { robotStatus, saveRobot } from './robots.js';
import { loadDaysOff, saveDayOff, upcoming } from './calendar.js';
import { AREAS, SECTOR_GROUPS } from './groups.js';
import { mergeLeads, pickKept } from './merge.js';
import { deletePerson, listPeople, parsePerson, savePerson } from './people.js';
import { salesReport, saveDeal, savePlan, isSettled } from './sales.js';
import { ackReminders, addTaskStmt, answerAsk, assignLeads, assignStmts, dueCount, dueInfo, giveWithTask, listTemplates, LOST_CODES, lostReason, closeStmts, moveOverdue, NO_ASK, OUTCOMES, REST, restDue, parseTask, queueNext, queueStats, report, saveOutcome, saveTemplate } from './work.js';

const PAGE = 50;

// Ro'yxat va kanban uchun lidning qisqa ko'rinishi
function brief(l, b, at) {
  return {
    id: Number(l.id),
    name: l.name,
    category: l.category,
    region: l.region,
    phones: l.phones,
    instagram: l.instagram,
    telegram: l.telegram,
    source: l.source,
    sheet_status: l.sheet_status,
    in_pipeline: Boolean(l.in_pipeline),
    stage: effectiveStage(l, b, at),
    owner_id: l.owner_id ? Number(l.owner_id) : null,
    dup_of: l.dup_of ? Number(l.dup_of) : null,
    bot: b ? accessInfo(b, at) : null,
    next_task: l.next_due ? { due_at: Number(l.next_due), title: l.next_title } : null,
    last_contact_at: l.last_contact_at ? Number(l.last_contact_at) : null,
    last_outcome: l.last_outcome || null,
    attempts: Number(l.attempts) || 0,
    amount: l.amount && !isSettled(l, b) ? Number(l.amount) : null,
    pay_date: l.pay_date || null,
    ask: l.ask_at ? { at: Number(l.ask_at), by: Number(l.ask_by), reason: l.ask_reason } : null,
    updated_at: Number(l.updated_at)
  };
}

const NEXT_TASK = `(SELECT MIN(t.due_at) FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL) AS next_due,
  (SELECT t.title FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL ORDER BY t.due_at LIMIT 1) AS next_title`;

async function botStates(env, leads) {
  if (!env.BOT_DB || !leads.some((l) => l.bot_tg_id)) return new Map();
  return businessStates(env.BOT_DB);
}

// Asosiy qoida: admin hamma mijozni, xodim faqat o'ziga biriktirilganini ko'radi va o'zgartiradi.
// Mijozga tegadigan hamma amal getLead yoki getTask orqali o'tadi; ro'yxatlar ownScope bilan cheklanadi.
const isAdmin = (user) => user.role === 'admin';
const canSee = (user, ownerId) => isAdmin(user) || Number(ownerId) === user.tg_id;
const ownScope = (user) => (isAdmin(user) ? '1 = 1' : `l.owner_id = ${Number(user.tg_id)}`);

async function getLead(env, user, id) {
  const l = await env.DB.prepare('SELECT * FROM leads WHERE id = ?1').bind(id).first();
  if (!l || !canSee(user, l.owner_id)) throw new HttpError(404, isAdmin(user) ? 'Mijoz topilmadi' : 'Mijoz topilmadi yoki sizga biriktirilmagan');
  return l;
}

async function getTask(env, user, id) {
  const t = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?1').bind(id).first();
  if (!t) throw new HttpError(404, 'Vazifa topilmadi');
  return { t, l: await getLead(env, user, t.lead_id) };
}

// Boshqalarning logini faqat adminga ko'rinadi
async function usersMap(env, me) {
  const { results } = await env.DB.prepare('SELECT tg_id, name, role, active, login, daily_plan, pass_hash IS NOT NULL AS has_password FROM crm_users ORDER BY created_at').all();
  return results.map((u) => ({ tg_id: Number(u.tg_id), name: u.name, role: u.role, active: Boolean(u.active), login: me.role === 'admin' || Number(u.tg_id) === me.tg_id ? u.login || null : null, has_password: Boolean(u.has_password), daily_plan: me.role === 'admin' || Number(u.tg_id) === me.tg_id ? Number(u.daily_plan) || null : null }));
}

/* ---------- Bugun ---------- */
// who: 'me' (standart, menejer uchun), 'all' yoki foydalanuvchi ID. Vazifalar — bajaruvchi bo'yicha, mijozlar — mas'ul bo'yicha
// (mas'uli yo'q mijozlar faqat adminga ko'rinadi). Xodim uchun har doim faqat o'ziniki.
const whoId = (user, v) => {
  const p = v || (isAdmin(user) ? 'all' : 'me');
  return !isAdmin(user) || p === 'me' ? user.tg_id : p === 'all' ? null : Number(p) || user.tg_id;
};
const NEW_DAYS = 7;
async function today(env, user, url, at) {
  await backfillSearch(env.DB);
  const who = whoId(user, url.searchParams.get('who'));
  const end = endOfToday(at);
  const day0 = startOfDay(at);
  const tasksOf = async (from, to, limit) => {
    const { results } = await env.DB
      .prepare(
        `SELECT t.id, t.title, t.note, t.due_at, t.assignee_id, l.id AS lead_id, l.name AS lead_name, l.phones, COUNT(*) OVER () AS total
         FROM tasks t JOIN leads l ON l.id = t.lead_id
         WHERE t.done_at IS NULL AND l.stage != 'lost' AND t.due_at >= ?1 AND t.due_at < ?2 AND (?3 IS NULL OR t.assignee_id = ?3)
         ORDER BY t.due_at LIMIT ?4`
      )
      .bind(from, to, who, limit)
      .all();
    return { total: Number(results[0]?.total || 0), items: results.map(({ total, ...t }) => t) };
  };
  // Bugungi soati o'tgan vazifa kun oxirigacha "Bugungi"da turadi, "Muddati o'tgan"ga ertasi kuni o'tadi
  const overdue = await tasksOf(0, day0, 100);
  const now_ = await tasksOf(day0, end + 1, 100);
  const upcoming = await tasksOf(end + 1, end + 1 + 7 * DAY, 50);
  const { results: pipe } = await env.DB
    .prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l WHERE l.in_pipeline = 1 AND l.stage != 'lost' AND (?1 IS NULL OR l.owner_id = ?1 OR (?2 = 1 AND l.owner_id IS NULL))`)
    .bind(who, isAdmin(user) && who === user.tg_id ? 1 : 0)
    .all();
  const states = await botStates(env, pipe);
  // Yopish so'rovi kutayotganlar ro'yxatlarga kirmaydi: endi navbat adminda
  const items = pipe.filter((l) => !l.ask_at).map((l) => brief(l, states.get(Number(l.bot_tg_id)), at));
  const { results: asking } = isAdmin(user)
    ? await env.DB.prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l WHERE l.ask_at IS NOT NULL AND (?1 IS NULL OR l.ask_by = ?1) ORDER BY l.ask_at`).bind(who === user.tg_id ? null : who).all()
    : { results: [] };
  const asks = asking.map((l) => brief(l, states.get(Number(l.bot_tg_id)), at));
  // Tugaganiga bir haftadan oshganlar "Keyingi qadamsiz"ga o'tadi, bo'lim cheksiz o'smaydi
  const ending = items.filter((l) => l.stage === 'ending' && (l.bot?.until || 0) > at - 7 * DAY).sort((a, b) => (a.bot?.until || 0) - (b.bot?.until || 0));
  // Botda yaqinda ro'yxatdan o'tgan, hali xodimga berilmagan va gaplashilmagan: admin shu yerdan yuboradi
  const regAt = new Map(pipe.map((l) => [Number(l.id), Number(states.get(Number(l.bot_tg_id))?.registered_at) || 0]));
  const botNew = isAdmin(user) && (who === null || who === user.tg_id)
    ? items.filter((l) => l.bot && !l.owner_id && !l.last_contact_at && l.stage !== 'paid' && l.bot.moderation !== 'rejected' && regAt.get(l.id) > at - NEW_DAYS * DAY)
      .map((l) => ({ ...l, registered_at: regAt.get(l.id) })).sort((a, b) => b.registered_at - a.registered_at)
    : [];
  const inBotNew = new Set(botNew.map((l) => l.id));
  const isFresh = (l) => !inBotNew.has(l.id) && !l.next_task && !l.last_contact_at && ['new', 'registered'].includes(l.stage);
  const fresh = items.filter(isFresh).sort((a, b) => b.id - a.id);
  const noTask = items.filter((l) => !l.next_task && l.stage !== 'paid' && !isFresh(l) && !inBotNew.has(l.id) && !ending.includes(l)).sort((a, b) => (a.last_contact_at || 0) - (b.last_contact_at || 0));
  const cap = (list) => ({ total: list.length, items: list.slice(0, 30) });
  return { overdue, today: now_, upcoming, asks: cap(asks), bot_new: cap(botNew), fresh: cap(fresh), ending: cap(ending), no_task: cap(noTask), due: await dueCount(env, user, at), sync: await syncStatus(env, at) };
}

async function syncStatus(env, at) {
  const syncedAt = Number(await getSetting(env.DB, 'sheet_synced_at')) || null;
  return {
    sheet_synced_at: syncedAt,
    sheet_stale: !syncedAt || at - syncedAt > 3600,
    sheet_rows_total: Number(await getSetting(env.DB, 'sheet_rows_total')) || 0,
    bot_pulled_at: Number(await getSetting(env.DB, 'bot_pulled_at')) || null,
    writeback: (await getSetting(env.DB, 'writeback')) === 'on'
  };
}

/* ---------- Voronka ---------- */
async function pipeline(env, user, at) {
  const { results } = await env.DB
    .prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l WHERE l.in_pipeline = 1 AND ${ownScope(user)} ORDER BY l.updated_at DESC LIMIT 1000`)
    .all();
  const states = await botStates(env, results);
  return { stages: STAGES, leads: results.map((l) => brief(l, states.get(Number(l.bot_tg_id)), at)) };
}

/* ---------- Baza (hamma lidlar) ---------- */
async function list(env, user, url, at) {
  const p = url.searchParams;
  const where = [ownScope(user)];
  const args = [];
  const q = normSearch(p.get('q')).slice(0, 100);
  if (q) {
    // Har so'z alohida qidiriladi ("lola kafe" ham "kafe Lola"ni topadi)
    const numeric = /^[\d\s()+.-]+$/.test(q); // telefon bo'laklari alohida so'z sifatida qidirilmaydi
    const words = (numeric ? [q] : q.split(' ')).map((w) => w.replace(/^@/, '')).filter(Boolean).slice(0, 6).map((w) => {
      args.push(`%${w.replace(/[\\%_]/g, '\\$&')}%`);
      return `(l.search LIKE ?${args.length} ESCAPE '\\' OR EXISTS (SELECT 1 FROM lead_people h WHERE h.lead_id = l.id AND h.search LIKE ?${args.length} ESCAPE '\\'))`;
    });
    const either = words.length ? [`(${words.join(' AND ')})`] : [];
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 4 && numeric) {
      args.push(`%${digits.slice(-9)}%`);
      either.push(`l.id IN (SELECT lead_id FROM contact_keys WHERE kind = 'phone' AND value LIKE ?${args.length})`);
    }
    if (either.length) where.push(`(${either.join(' OR ')})`);
  }
  const filters = { source: 'l.source', status: 'l.sheet_status', sector: 'l.sector', area: 'l.area' };
  for (const [k, col] of Object.entries(filters)) {
    const v = p.get(k);
    if (!v) continue;
    if (v === '-') where.push(`(${col} IS NULL OR ${col} = '')`);
    else {
      args.push(v);
      where.push(`${col} = ?${args.length}`);
    }
  }
  if (p.get('pipeline') === '1') where.push('l.in_pipeline = 1');
  if (p.get('pipeline') === '0') where.push('l.in_pipeline = 0');
  const owner = p.get('owner');
  if (owner === '-') where.push('l.owner_id IS NULL');
  else if (owner) {
    args.push(owner === 'me' ? user.tg_id : Number(owner) || 0);
    where.push(`l.owner_id = ?${args.length}`);
  }
  if (p.get('contacted') === '1') where.push('l.last_contact_at IS NOT NULL');
  if (p.get('contacted') === '0') where.push('l.last_contact_at IS NULL');
  if (p.get('reach') === '0') where.push(`NOT ${REACHABLE}`);
  if (p.get('phone') === '1' || p.get('reach') === 'phone') where.push("EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind = 'phone')");
  if (p.get('dup') === '1') where.push('l.dup_of IS NOT NULL');
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const pn = Number(p.get('page'));
  const page = Number.isSafeInteger(pn) ? Math.min(Math.max(0, pn), 10000) : 0;
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM leads l ${sql}`).bind(...args).first('n');
  const { results } = await env.DB
    .prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l ${sql} ORDER BY COALESCE(l.sheet_date, strftime('%Y-%m-%d', l.created_at, 'unixepoch')) DESC, l.id DESC LIMIT ${PAGE} OFFSET ${page * PAGE}`)
    .bind(...args)
    .all();
  const states = await botStates(env, results);
  return { total: Number(total), page, page_size: PAGE, leads: results.map((l) => brief(l, states.get(Number(l.bot_tg_id)), at)) };
}

// Yozsa yoki qo'ng'iroq qilsa bo'ladigan aloqasi bormi
const REACHABLE = "EXISTS (SELECT 1 FROM contact_keys c WHERE c.lead_id = l.id AND c.kind IN ('phone', 'ig', 'tg', 'email'))";

// Filtrlar uchun qiymatlar
async function facets(env, user) {
  const q = async (col) =>
    (await env.DB.prepare(`SELECT ${col} AS v, COUNT(*) AS n FROM leads l WHERE ${ownScope(user)} AND ${col} IS NOT NULL AND ${col} != '' GROUP BY ${col} ORDER BY n DESC LIMIT 60`).all()).results;
  const named = (rows, list) => list.map((x) => ({ v: x.id, label: x.label, n: Number(rows.find((r) => r.v === x.id)?.n) || 0 })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const areas = named(await q('area'), AREAS);
  const none = Number(await env.DB.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${ownScope(user)} AND l.area IS NULL`).first('n'));
  return { statuses: await q('sheet_status'), sectors: named(await q('sector'), SECTOR_GROUPS), areas: none ? [...areas, { v: '-', label: 'Aniqlanmagan yoki onlayn', n: none }] : areas, sources: await q('source'), source_labels: SOURCES };
}

/* ---------- Lid kartasi ---------- */
async function card(env, user, id, at) {
  const l = await getLead(env, user, id);
  const b = l.bot_tg_id && env.BOT_DB ? await businessState(env.BOT_DB, l.bot_tg_id) : null;
  const { results: activities } = await env.DB
    .prepare('SELECT id, user_id, kind, text, created_at, outcome FROM activities WHERE lead_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 200')
    .bind(id)
    .all();
  const { results: tasks } = await env.DB
    .prepare('SELECT id, title, note, due_at, assignee_id, done_at, created_by, created_at FROM tasks WHERE lead_id = ?1 ORDER BY done_at IS NOT NULL, due_at')
    .bind(id)
    .all();
  const { results: keys } = await env.DB.prepare('SELECT kind, value FROM contact_keys WHERE lead_id = ?1').bind(id).all();
  const dup = l.dup_of ? await env.DB.prepare('SELECT id, name, owner_id FROM leads WHERE id = ?1').bind(l.dup_of).first() : null;
  return {
    lead: {
      ...l,
      dup_of: undefined,
      in_pipeline: Boolean(l.in_pipeline),
      effective_stage: effectiveStage(l, b, at),
      rest: await restDue(env.DB, l, user, at).then((due) => (due ? { due, days: REST.days } : null)),
      amount_settled: Boolean(l.amount) && isSettled(l, b),
      bot: b ? { ...accessInfo(b, at), managed: isManagedId(b.tg_id) } : null,
      dup: !dup ? null : canSee(user, dup.owner_id) ? { id: Number(dup.id), name: dup.name } : HIDDEN_DUP
    },
    keys: keys.map((k) => ({ ...k, label: k.kind === 'phone' ? fmtPhone(k.value) : k.value })),
    people: await listPeople(env.DB, id),
    activities,
    tasks,
    stages: STAGES
  };
}

// Xodimga boshqalarning mijozi haqida faqat "bazada bor" deyiladi: nomi ham, raqami ham chiqmaydi
const HIDDEN_DUP = { id: null, name: 'boshqa mijoz' };

async function duplicatesFor(env, user, keys) {
  if (!keys.length) return [];
  const out = [];
  const found = new Set();
  for (const k of keys) {
    const r = await env.DB
      .prepare('SELECT l.id, l.name, l.owner_id FROM contact_keys c JOIN leads l ON l.id = c.lead_id WHERE c.kind = ?1 AND c.value = ?2')
      .bind(k.kind, k.value)
      .first();
    if (!r || found.has(Number(r.id))) continue;
    found.add(Number(r.id));
    out.push({ ...(canSee(user, r.owner_id) ? { id: Number(r.id), name: r.name } : HIDDEN_DUP), kind: k.kind, value: k.kind === 'phone' ? fmtPhone(k.value) : k.value });
  }
  return out;
}

// To'ldirilgan, lekin tanib bo'lmagan aloqa jimgina yo'qolmasin
function requireKeys(f, keys) {
  if (f.phone && !keys.some((k) => k.kind === 'phone')) throw bad(`Telefon raqamini tanib bo‘lmadi: ${f.phone}. +998 90 123 45 67 ko‘rinishida yozing (chet el raqamini izohga yozing).`);
  if (f.instagram && !keys.some((k) => k.kind === 'ig')) throw bad(`Instagram nomini tanib bo‘lmadi: ${f.instagram}`);
  if (f.telegram && !keys.some((k) => k.kind === 'tg')) throw bad(`Telegram nomini tanib bo‘lmadi: ${f.telegram}`);
}

async function createLead(env, user, body, at) {
  const f = {
    name: clean(body.name, 300),
    phone: clean(body.phone, 100),
    instagram: clean(body.instagram, 200),
    telegram: clean(body.telegram, 200),
    category: clean(body.category, 200) || null,
    region: clean(body.region, 100) || null,
    note: String(body.note ?? '').trim().slice(0, 4000),
    source: SOURCES[body.source] && body.source !== 'sheet' && body.source !== 'bot' ? body.source : 'manual'
  };
  if (!f.name) throw bad('Biznes nomini yozing');
  const keys = keysOfManual(f);
  requireKeys(f, keys);
  const dups = await duplicatesFor(env, user, keys);
  if (dups.some((d) => !d.id)) throw bad('Bu telefon yoki akkaunt bazada bor va sizga biriktirilmagan. Adminga ayting, u mijozni sizga yuboradi.');
  if (dups.length && !body.force) return { ok: false, duplicates: dups };
  // id to'qnashsa (shu paytda sinxron ham lid qo'shgan) bir marta qayta urinamiz
  for (let attempt = 0; ; attempt++) {
    try {
      return await insertManual(env, user, f, keys, dups, at);
    } catch (e) {
      if (attempt >= 2) throw e;
    }
  }
}

async function insertManual(env, user, f, keys, dups, at) {
  const ing = await new Ingest(env.DB, at).load(keys);
  const l = ing.newLead({
    name: f.name,
    category: f.category,
    region: f.region,
    phones: keys.filter((k) => k.kind === 'phone').map((k) => fmtPhone(k.value)).join(', ') || null,
    instagram: keys.find((k) => k.kind === 'ig')?.value || null,
    telegram: keys.find((k) => k.kind === 'tg')?.value || null,
    contact: [f.phone, f.instagram, f.telegram].filter(Boolean).join('; ') || null,
    source: f.source,
    in_pipeline: 1,
    owner_id: user.tg_id,
    dup_of: dups[0]?.id || null
  });
  ing.attachKeys(l, keys);
  ing.activity(l.id, 'system', `Qo‘lda qo‘shildi (${SOURCES[f.source]})`, user.tg_id);
  if (f.note) ing.activity(l.id, 'note', f.note, user.tg_id);
  await ing.commit();
  // owner_id upsert'da yo'q: alohida
  await env.DB.prepare('UPDATE leads SET owner_id = ?1 WHERE id = ?2').bind(user.tg_id, l.id).run();
  return { ok: true, id: l.id };
}

const EDIT_LABEL = { name: 'Nom', category: 'Soha', region: 'Viloyat', address: 'Manzil', link: 'Havola', offer: 'Blogerlarga beradi', contact: 'Aloqa' };
const EDITABLE = { name: 300, category: 200, region: 100, address: 300, link: 500, offer: 1000, contact: 1000 };

async function updateLead(env, user, id, body, at) {
  const l = await getLead(env, user, id);
  const owner = body.owner_id === undefined ? undefined : Number(body.owner_id) || null;
  const newOwner = owner !== undefined && owner !== (Number(l.owner_id) || null);
  if (newOwner) requireAdmin(user);
  const ownerName = newOwner && owner ? await env.DB.prepare('SELECT name FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(owner).first('name') : null;
  if (newOwner && owner && !ownerName) throw bad('Bunday foydalanuvchi yo‘q');
  const sets = [];
  const args = [];
  const manual = [];
  const addForm = { phone: clean(body.add_phone, 200), instagram: clean(body.add_instagram, 200), telegram: clean(body.add_telegram, 200) };
  const added = keysOfManual(addForm);
  if (added.length > 8) throw bad('Bir martada ko‘pi bilan 8 ta aloqa qo‘shing');
  requireKeys(addForm, added);
  const changes = [];
  for (const [k, max] of Object.entries(EDITABLE)) {
    if (body[k] === undefined) continue;
    const v = clean(body[k], max) || null;
    if (k === 'name' && !v) throw bad('Nom bo‘sh bo‘lmasin');
    if (v === (l[k] || null)) continue;
    args.push(v);
    sets.push(`${k} = ?${args.length}`);
    manual.push(k);
    changes.push(`${EDIT_LABEL[k]}: ${l[k] || '—'} → ${v || '—'}`);
  }
  if (body.clear_dup) sets.push('dup_of = NULL', 'dup_dismissed = 1');
  // Yangi aloqa qo'shish (telefon, Instagram, Telegram): kalitlar ham qo'shiladi, boshqa lidniki bo'lsa ogohlantiramiz
  const conflicts = [];
  const shown = (ids) => (isAdmin(user) ? [...new Set(ids)] : ids.map(() => 0)); // xodimga faqat soni
  if (added.length) {
    const newPhones = [];
    const ok = [];
    for (const k of added) {
      const owner = await env.DB.prepare('SELECT lead_id FROM contact_keys WHERE kind = ?1 AND value = ?2').bind(k.kind, k.value).first('lead_id');
      if (owner && Number(owner) !== id) {
        conflicts.push(Number(owner));
        continue;
      }
      if (!owner) await env.DB.prepare('INSERT OR IGNORE INTO contact_keys (kind, value, lead_id) VALUES (?1, ?2, ?3)').bind(k.kind, k.value, id).run();
      ok.push(k);
      if (k.kind === 'phone' && !String(l.phones || '').includes(fmtPhone(k.value))) newPhones.push(fmtPhone(k.value));
    }
    if (newPhones.length) {
      args.push([l.phones, ...newPhones].filter(Boolean).join(', '));
      sets.push(`phones = ?${args.length}`);
    }
    const ig = ok.find((k) => k.kind === 'ig')?.value;
    if (ig && !l.instagram) { args.push(ig); sets.push(`instagram = ?${args.length}`); manual.push('instagram'); }
    const tgName = ok.find((k) => k.kind === 'tg')?.value;
    if (tgName && !l.telegram) { args.push(tgName); sets.push(`telegram = ?${args.length}`); manual.push('telegram'); }
    if (ok.length) await logActivity(env.DB, id, 'system', `Aloqa qo‘shildi: ${ok.map((k) => (k.kind === 'phone' ? fmtPhone(k.value) : '@' + k.value)).join(', ')}`, user.tg_id, at);
  }
  // Boshqa mijozning raqami yozildi: "ehtimoliy dublikat" belgisi, admin kartadan birlashtira oladi
  if (conflicts.length && !l.dup_of && !l.dup_dismissed) {
    args.push(conflicts[0]);
    sets.push(`dup_of = ?${args.length}`);
  }
  if (newOwner) {
    if (owner) await env.DB.batch(assignStmts(env.DB, [id], owner, ownerName, user, at));
    else {
      await env.DB.batch([
        env.DB.prepare('UPDATE leads SET owner_id = NULL, assigned_at = NULL, assigned_by = NULL, updated_at = ?1 WHERE id = ?2').bind(at, id),
        env.DB.prepare('UPDATE tasks SET assignee_id = ?1, remind_ack_at = NULL WHERE lead_id = ?2 AND done_at IS NULL AND assignee_id IS NOT ?1').bind(user.tg_id, id)
      ]);
      await logActivity(env.DB, id, 'system', 'Mas’ul olib tashlandi', user.tg_id, at);
    }
  }
  if (!sets.length) return { ok: true, conflicts: shown(conflicts) };
  if (manual.length) {
    args.push(withManual(l.manual_fields, manual.filter((k) => EDITABLE_FIELDS.has(k))));
    sets.push(`manual_fields = ?${args.length}`);
  }
  args.push(at);
  sets.push(`updated_at = ?${args.length}`);
  args.push(id);
  await env.DB.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?${args.length}`).bind(...args).run();
  const fresh = await getLead(env, user, id);
  const d = derived(fresh);
  await env.DB.prepare('UPDATE leads SET search = ?1, sector = ?2, area = ?3 WHERE id = ?4').bind(d.search, d.sector, d.area, id).run();
  if (changes.length) await logActivity(env.DB, id, 'system', `Tahrirlandi. ${changes.join('; ')}`, user.tg_id, at);
  if (body.clear_dup && l.dup_of) await logActivity(env.DB, id, 'system', 'Dublikat belgisi olib tashlandi', user.tg_id, at);
  return { ok: true, conflicts: shown(conflicts) };
}

async function setStage(env, user, id, body, at) {
  const l = await getLead(env, user, id);
  const stage = String(body.stage || '');
  if (!MANUAL_STAGES.has(stage)) throw bad('Bu bosqich bot holatidan avtomatik hisoblanadi');
  if (stage === 'lost') {
    const reason = lostReason(body.code, body.reason);
    if (l.stage === 'lost' && l.lost_reason === reason.text) return { ok: true };
    await env.DB.batch(closeStmts(env.DB, l, reason, user, at));
    return { ok: true, asked: !isAdmin(user) && l.stage !== 'lost' };
  }
  if (l.in_pipeline && l.stage === stage) return { ok: true };
  await env.DB
    .prepare('UPDATE leads SET stage = ?1, lost_reason = NULL, lost_code = NULL, in_pipeline = 1, updated_at = ?2, ask_at = NULL, ask_by = NULL, ask_code = NULL, ask_reason = NULL WHERE id = ?3')
    .bind(stage, at, id)
    .run();
  const from = l.in_pipeline || l.stage === 'lost' ? stageLabel(l.stage) : 'Baza';
  await logActivity(env.DB, id, 'stage', `Bosqich: ${from} → ${stageLabel(stage)}`, user.tg_id, at);
  return { ok: true };
}

async function setPipeline(env, user, id, body, at) {
  const l = await getLead(env, user, id);
  const on = Boolean(body.on);
  if (Boolean(l.in_pipeline) === on) return { ok: true };
  // Bazaga qaytarilgan mijoz "Bugun"dan yo'qoladi: bu ham yopish bilan teng
  if (!on) requireAdmin(user);
  await env.DB.prepare("UPDATE leads SET in_pipeline = ?1, updated_at = ?2, stage = CASE WHEN ?1 = 1 AND stage = 'lost' THEN 'new' ELSE stage END WHERE id = ?3").bind(on ? 1 : 0, at, id).run();
  await logActivity(env.DB, id, 'stage', on ? 'Voronkaga qo‘shildi' : 'Voronkadan bazaga qaytarildi', user.tg_id, at);
  return { ok: true };
}

/* ---------- Aloqa shaxslari ---------- */
async function getPerson(env, user, id) {
  const p = await env.DB.prepare('SELECT * FROM lead_people WHERE id = ?1').bind(id).first();
  if (!p) throw new HttpError(404, 'Bu odam topilmadi');
  await getLead(env, user, p.lead_id);
  return p;
}

// Telefoni mijozning aloqalariga ham qo'shiladi (qidiruv, dublikat tekshiruvi, qo'ng'iroq tugmasi)
async function putPerson(env, user, leadId, old, body, at) {
  await getLead(env, user, leadId);
  const p = parsePerson(body);
  await savePerson(env.DB, leadId, old, p, user, at);
  const r = p.phone && p.phone !== old?.phone ? await updateLead(env, user, leadId, { add_phone: fmtPhone(p.phone) }, at) : null;
  return { ok: true, conflicts: r?.conflicts || [] };
}

/* ---------- Dublikatni birlashtirish ---------- */
// Avval preview: qaysi karta qoladi va kimda bo'ladi. confirm bilan: birlashtiradi.
async function mergeLead(env, user, id, body, at) {
  requireAdmin(user);
  const a = await getLead(env, user, id);
  const b = await getLead(env, user, Number(body.other) || 0);
  if (body.confirm) return mergeLeads(env, a, b, user, at);
  const info = async (l) => {
    const n = (sql) => env.DB.prepare(sql).bind(l.id).first('n').then(Number);
    return {
      id: Number(l.id), name: l.name, phones: l.phones, instagram: l.instagram, telegram: l.telegram, source: l.source, in_bot: Boolean(l.bot_tg_id), stage: l.stage, in_pipeline: Boolean(l.in_pipeline),
      owner_id: Number(l.owner_id) || null, amount: l.amount == null ? null : Number(l.amount), last_contact_at: Number(l.last_contact_at) || null,
      open_tasks: await n('SELECT COUNT(*) AS n FROM tasks WHERE lead_id = ?1 AND done_at IS NULL'), history: await n('SELECT COUNT(*) AS n FROM activities WHERE lead_id = ?1')
    };
  };
  const [k, g] = pickKept(a, b);
  return { keep: await info(k), drop: await info(g), owner_id: Number(k.owner_id || g.owner_id) || null, blocked: Boolean(k.bot_tg_id && g.bot_tg_id) };
}

async function addNote(env, user, id, body, at) {
  await getLead(env, user, id);
  const text = String(body.text ?? '').trim().slice(0, 4000);
  if (!text) throw bad('Izoh bo‘sh');
  const kind = body.kind === 'call' ? 'call' : 'note';
  await logActivity(env.DB, id, kind, text, user.tg_id, at);
  if (kind === 'call') await env.DB.prepare('UPDATE leads SET updated_at = ?1, last_contact_at = ?1, last_contact_by = ?2 WHERE id = ?3').bind(at, user.tg_id, id).run();
  else await env.DB.prepare('UPDATE leads SET updated_at = ?1 WHERE id = ?2').bind(at, id).run();
  return { ok: true };
}

async function addTask(env, user, id, body, at) {
  const l = await getLead(env, user, id);
  const t = await parseTask(env.DB, body, user, at, { fallback: l.owner_id || user.tg_id });
  await addTaskStmt(env.DB, id, t, user, at).run();
  await giveWithTask(env.DB, l, t.assignee, user, at);
  // Yo'qotilgan mijozga vazifa qo'yilsa, u voronkaga qaytadi (aks holda vazifa "Bugun"da ko'rinmaydi)
  await env.DB.prepare(`UPDATE leads SET in_pipeline = 1, lost_reason = NULL, lost_code = NULL, ${NO_ASK}, stage = CASE WHEN stage = 'lost' THEN 'contact' ELSE stage END WHERE id = ?1`).bind(id).run();
  if (l.stage === 'lost') await logActivity(env.DB, id, 'stage', 'Qayta tiklandi: yangi vazifa qo‘yildi', user.tg_id, at);
  await env.DB.prepare('UPDATE leads SET updated_at = ?1 WHERE id = ?2').bind(at, id).run();
  return { ok: true };
}

async function doneTask(env, user, taskId, body, at) {
  const { t, l } = await getTask(env, user, taskId);
  const undo = Boolean(body.undo);
  if (Boolean(t.done_at) !== undo) return { ok: true }; // allaqachon shu holatda (ikki marta bosilgan)
  const result = clean(body.result, 1000);
  // Xodim oxirgi vazifani natijasiz yopmasin: mijoz keyingi qadamsiz unutilib qoladi
  if (!undo && !isAdmin(user) && result.length < 10 && l.stage !== 'lost') {
    const other = await env.DB.prepare('SELECT 1 AS x FROM tasks WHERE lead_id = ?1 AND done_at IS NULL AND id != ?2 LIMIT 1').bind(t.lead_id, taskId).first();
    const b = !other && l.bot_tg_id && env.BOT_DB ? await businessState(env.BOT_DB, l.bot_tg_id) : null;
    if (!other && effectiveStage(l, b, at) !== 'paid') throw bad('Natijani yozing, kamida 10 ta belgi');
  }
  await env.DB.prepare('UPDATE tasks SET done_at = ?1 WHERE id = ?2').bind(undo ? null : at, taskId).run();
  if (undo && l.ask_at) await env.DB.prepare(`UPDATE leads SET ${NO_ASK} WHERE id = ?1`).bind(t.lead_id).run();
  await logActivity(env.DB, t.lead_id, 'task', `${undo ? 'Vazifa qayta ochildi' : 'Vazifa bajarildi'}: ${t.title}${result ? `. Natija: ${result}` : ''}`, user.tg_id, at);
  return { ok: true };
}

// Vazifani ko'chirish yoki o'zgartirish
async function editTask(env, user, taskId, body, at) {
  const { t, l } = await getTask(env, user, taskId);
  if (t.done_at) throw bad('Bu vazifa bajarilgan');
  const n = await parseTask(env.DB, { title: body.title ?? t.title, due_at: body.due_at ?? t.due_at, assignee_id: body.assignee_id ?? t.assignee_id, note: body.note ?? t.note }, user, at, { keep: t.assignee_id });
  // Muddat yoki bajaruvchi o'zgarsa, eslatma qaytadan chiqadi
  const rearm = n.due !== Number(t.due_at) || n.assignee !== Number(t.assignee_id);
  await env.DB
    .prepare('UPDATE tasks SET title = ?1, due_at = ?2, assignee_id = ?3, note = ?4, remind_ack_at = CASE WHEN ?5 = 1 THEN NULL ELSE remind_ack_at END WHERE id = ?6')
    .bind(n.title, n.due, n.assignee, n.note, rearm ? 1 : 0, taskId)
    .run();
  if (n.assignee !== Number(t.assignee_id)) await giveWithTask(env.DB, l, n.assignee, user, at);
  await logActivity(env.DB, t.lead_id, 'task', `Vazifa o‘zgartirildi: ${n.title}`, user.tg_id, at);
  return { ok: true };
}

async function deleteTask(env, user, taskId, at) {
  const { t } = await getTask(env, user, taskId);
  if (user.role !== 'admin' && ![Number(t.created_by), Number(t.assignee_id)].includes(user.tg_id)) throw new HttpError(403, 'Bu boshqa xodimning vazifasi');
  await env.DB.prepare('DELETE FROM tasks WHERE id = ?1').bind(taskId).run();
  await logActivity(env.DB, t.lead_id, 'task', `Vazifa o‘chirildi: ${t.title}`, user.tg_id, at);
  return { ok: true };
}

/* ---------- Foydalanuvchilar (faqat admin) ---------- */
const MAX_USERS = 5;
const requireAdmin = (user) => {
  if (user.role !== 'admin') throw new HttpError(403, 'Faqat admin uchun');
};

async function addUser(env, user, body, at) {
  requireAdmin(user);
  // Telegram ID ixtiyoriy: berilmasa, xodim faqat login va parol bilan kiradi
  const local = !String(body.tg_id ?? '').trim();
  const id = local ? Number((await env.DB.prepare('SELECT MAX(tg_id) AS m FROM crm_users WHERE tg_id >= ?1').bind(CRM_USER_BASE).first('m')) || CRM_USER_BASE) + 1 : Number(body.tg_id);
  const name = clean(body.name, 100);
  const role = body.role === 'admin' || adminIds(env).includes(id) ? 'admin' : 'manager'; // ADMIN_IDS dagilar doim admin
  if (!Number.isSafeInteger(id) || id <= 0 || (!local && id >= CRM_USER_BASE)) throw bad('Telegram ID raqam bo‘lishi kerak');
  if (!name) throw bad('Ismini yozing');
  // Login va parol avval tekshiriladi: xato bo'lsa, yarim ochilgan hisob qolmaydi
  const withLogin = local || body.login || body.password;
  if (withLogin) await checkCredentials(env, id, body);
  const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_users WHERE active = 1 AND tg_id != ?1').bind(id).first('n');
  if (Number(active) >= MAX_USERS) throw bad(`CRM ${MAX_USERS} ta foydalanuvchiga mo‘ljallangan`);
  await env.DB
    .prepare(
      `INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (?1, ?2, ?3, 1, ?4)
       ON CONFLICT(tg_id) DO UPDATE SET name = excluded.name, role = excluded.role, active = 1`
    )
    .bind(id, name, role, at)
    .run();
  if (withLogin) await setCredentials(env, user, id, body, at);
  return { ok: true, tg_id: id };
}

async function removeUser(env, user, id) {
  requireAdmin(user);
  if (id === user.tg_id) throw bad('O‘zingizni o‘chira olmaysiz');
  if (adminIds(env).includes(id)) throw bad('CRM egasini chiqarib bo‘lmaydi');
  // Chiqarilgan odamning login va paroli ham o'chadi (qayta qo'shilsa eski parol ishlamasin, login bo'shasin)
  await env.DB.prepare('UPDATE crm_users SET active = 0, login = NULL, pass_hash = NULL, pass_set_at = NULL WHERE tg_id = ?1').bind(id).run();
  // Ishi egasiz qolmasin: mijozlari bo'shaydi, ochiq vazifalari chiqargan adminga o'tadi
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_tokens WHERE tg_id = ?1').bind(id),
    // Hisoblangan haqi hisobotda qoladi, foiz esa faqat ishlagan davridagi to'lovlardan
    env.DB.prepare("UPDATE operators SET auto_leads = 0, pay_until = MIN(COALESCE(pay_until, ?2), ?2) WHERE tg_id = ?1").bind(id, ymdOf(now())),
    env.DB.prepare('UPDATE leads SET owner_id = NULL WHERE owner_id = ?1').bind(id),
    env.DB.prepare('UPDATE tasks SET assignee_id = ?1, remind_ack_at = NULL WHERE assignee_id = ?2 AND done_at IS NULL').bind(user.tg_id, id)
  ]);
  return { ok: true };
}

// Login va parol o'rnatish. O'ziniki: istalgan foydalanuvchi (boshqa sessiyalari yopiladi, joriysi qoladi).
// Boshqaniki: faqat admin (o'sha odamning hamma sessiyasi yopiladi).
export const MIN_PASSWORD = 8;
async function checkCredentials(env, targetId, body) {
  const login = normLogin(body.login);
  const password = String(body.password ?? '');
  if (!LOGIN_RE.test(login)) throw bad('Login 3–32 belgi: lotin harflari, raqamlar, nuqta, _ yoki -');
  if (password.length < MIN_PASSWORD) throw bad(`Parol kamida ${MIN_PASSWORD} belgi bo‘lsin`);
  if (password.length > 200) throw bad('Parol juda uzun');
  if (password.toLowerCase() === login) throw bad('Parol login bilan bir xil bo‘lmasin');
  const taken = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE login = ?1 AND tg_id != ?2').bind(login, targetId).first();
  if (taken) throw bad('Bu login band, boshqasini tanlang');
  return { login, password };
}

async function setCredentials(env, user, targetId, body, at) {
  const own = targetId === user.tg_id;
  if (!own) requireAdmin(user);
  const target = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(targetId).first();
  if (!target) throw new HttpError(404, 'Bunday foydalanuvchi yo‘q');
  const { login, password } = await checkCredentials(env, targetId, body);
  await env.DB
    .prepare('UPDATE crm_users SET login = ?1, pass_hash = ?2, pass_set_at = ?3 WHERE tg_id = ?4')
    .bind(login, await hashPassword(password), at, targetId)
    .run();
  if (own) await env.DB.prepare("DELETE FROM auth_tokens WHERE tg_id = ?1 AND kind = 'session' AND token_hash != ?2").bind(targetId, user.hash).run();
  else await env.DB.prepare('DELETE FROM auth_tokens WHERE tg_id = ?1').bind(targetId).run();
  await clearFails(env.DB, login);
  return { ok: true, login };
}

async function settings(env, user, body) {
  requireAdmin(user);
  if (body.writeback !== undefined) await setSetting(env.DB, 'writeback', body.writeback ? 'on' : 'off');
  if (body.robot !== undefined) await saveRobot(env.DB, body.robot);
  if (body.plan !== undefined) await savePlan(env.DB, body.plan);
  if (body.operator) await saveOperator(env.DB, body.operator);
  if (body.day_off) {
    await saveDayOff(env.DB, body.day_off, now());
    return { ok: true, days_off: upcoming(now(), await loadDaysOff(env.DB)) };
  }
  return { ok: true };
}

/* ---------- Eksport (CSV, faqat admin) ---------- */
const localTime = (ts) => (ts ? new Date((Number(ts) + 5 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ') : '');
const ACTIVITY_KINDS = { note: 'Izoh', call: 'Qo‘ng‘iroq', message: 'Xabar', stage: 'Bosqich', task: 'Vazifa', sheet: 'Jadval', bot: 'Bot', system: 'Tizim' };

function csvFile(cols, rows, name, at) {
  // Telefonlar ("+998 90 ...") formula emas: oldiga ' qo'yilmaydi
  const cell = (v) => `"${(/^\+998 [\d ,+]+$/.test(String(v ?? '')) ? String(v) : sheetText(v ?? '')).replace(/"/g, '""')}"`;
  const lines = [cols.map(([h]) => cell(h)).join(','), ...rows.map((l) => cols.map(([, f]) => cell(f(l))).join(','))];
  return new Response(`﻿${lines.join('\r\n')}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}-${ymdOf(at)}.csv"`,
      'cache-control': 'no-store'
    }
  });
}

// tur: bo'sh — mijozlar, tarix, vazifalar
async function exportCsv(env, user, tur, at) {
  requireAdmin(user);
  if (tur === 'tarix' || tur === 'vazifalar') {
    const names = new Map((await usersMap(env, user)).map((u) => [u.tg_id, u.name]));
    const lead = [['Mijoz ID', (x) => x.lead_id], ['Mijoz', (x) => x.lead_name]];
    if (tur === 'tarix') {
      const { results } = await env.DB.prepare('SELECT a.*, l.name AS lead_name FROM activities a LEFT JOIN leads l ON l.id = a.lead_id ORDER BY a.created_at, a.id').all();
      return csvFile([['Vaqti', (x) => localTime(x.created_at)], ...lead, ['Turi', (x) => ACTIVITY_KINDS[x.kind] || x.kind], ['Kim', (x) => (x.user_id ? names.get(Number(x.user_id)) || 'Xodim' : 'CRM')], ['Matn', (x) => x.text]], results, 'miqyos-crm-tarix', at);
    }
    const { results } = await env.DB.prepare('SELECT t.*, l.name AS lead_name FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id ORDER BY t.due_at, t.id').all();
    return csvFile([['Muddati', (x) => localTime(x.due_at)], ...lead, ['Vazifa', (x) => x.title], ['Izoh', (x) => x.note], ['Bajaruvchi', (x) => names.get(Number(x.assignee_id))],
      ['Holati', (x) => (x.done_at ? 'Bajarildi' : 'Ochiq')], ['Bajarilgan vaqti', (x) => localTime(x.done_at)], ['Kim qo‘ydi', (x) => (x.created_by ? names.get(Number(x.created_by)) || 'Xodim' : 'Robot')], ['Qo‘yilgan vaqti', (x) => localTime(x.created_at)]], results, 'miqyos-crm-vazifalar', at);
  }
  const { results } = await env.DB.prepare('SELECT * FROM leads ORDER BY id').all();
  const states = await botStates(env, results);
  const names = new Map((await usersMap(env, user)).map((u) => [u.tg_id, u.name]));
  const outcome = new Map(OUTCOMES.map((o) => [o.id, o.label]));
  const people = new Map();
  for (const p of (await env.DB.prepare('SELECT lead_id, name, role, phone FROM lead_people ORDER BY decides DESC, id').all()).results) {
    const id = Number(p.lead_id);
    people.set(id, [people.get(id), [p.name, p.role, p.phone ? fmtPhone(p.phone) : null].filter(Boolean).join(', ')].filter(Boolean).join('; '));
  }
  const cols = [
    ['ID', (l) => l.id], ['Nomi', (l) => l.name], ['Soha', (l) => l.category], ['Soha guruhi', (l) => SECTOR_GROUPS.find((g) => g.id === l.sector)?.label], ['Viloyat', (l) => l.region],
    ['Telefon', (l) => l.phones], ['Instagram', (l) => l.instagram], ['Telegram', (l) => l.telegram],
    ['Manba', (l) => SOURCES[l.source] || l.source], ['Jadvaldagi holat', (l) => l.sheet_status],
    ['Voronkada', (l) => (l.in_pipeline ? 'ha' : 'yo‘q')],
    ['Bosqich', (l) => (l.in_pipeline ? stageLabel(effectiveStage(l, states.get(Number(l.bot_tg_id)), at)) : '')],
    ['Mas’ul', (l) => names.get(Number(l.owner_id))],
    ['Oxirgi aloqa', (l) => localTime(l.last_contact_at)],
    ['Oxirgi natija', (l) => outcome.get(l.last_outcome)],
    ['Yo‘qotish sababi', (l) => (l.stage === 'lost' ? l.lost_reason : '')],
    ['Kutilayotgan summa', (l) => l.amount], ['To‘lov sanasi', (l) => l.pay_date],
    ['Aloqa shaxslari', (l) => people.get(Number(l.id))],
    ['Havola', (l) => l.link]
  ];
  return csvFile(cols, results, 'miqyos-crm', at);
}

// Yopish so'rovi keldi: bildirishnoma ketmasa ham xato emas, so'rov "Bugun"da turadi
async function pushAdmins(env, at) {
  const { results } = await env.DB.prepare("SELECT tg_id FROM crm_users WHERE role = 'admin' AND active = 1").all();
  await Promise.all(results.map((u) => pushUser(env, Number(u.tg_id), at).catch((e) => console.warn('push failed:', e?.name))));
}

/* ---------- Marshrutlar ---------- */
export async function handleApi(request, env, user, url) {
  const at = now();
  const m = request.method;
  const path = url.pathname.replace(/^\/api/, '');
  if (m !== 'GET' && request.headers.get('origin') !== url.origin) return json({ ok: false, error: 'origin' }, 403);
  const raw = m === 'GET' ? {} : await request.json().catch(() => ({}));
  const body = raw && typeof raw === 'object' ? raw : {};
  let match;
  try {
    if (m === 'GET' && path === '/me') {
      return json({ user: { tg_id: user.tg_id, name: user.name, role: user.role, login: user.login, has_password: user.has_password }, users: await usersMap(env, user), stages: STAGES, sources: SOURCES, outcomes: OUTCOMES, lost_codes: LOST_CODES, templates: await listTemplates(env.DB), trial_ending_days: TRIAL_ENDING_DAYS, push_key: publicKey(env), sectors: SECTOR_GROUPS, areas: AREAS, days_off: upcoming(at, await loadDaysOff(env.DB)) });
    }
    if (m === 'GET' && path === '/today') return json(await today(env, user, url, at));
    if (m === 'GET' && path === '/due') return json(await dueInfo(env, user, at));
    if (m === 'POST' && path === '/due/ack') return json(await ackReminders(env, user, body, at));
    if (m === 'POST' && path === '/assign') {
      requireAdmin(user);
      const r = await assignLeads(env, user, body, at);
      // Mijoz yuborilgan bo'ldi: bildirishnoma ketmasa ham xato emas, sahifada baribir ko'rinadi
      if (r.ok && r.count && Number(body.owner_id) !== user.tg_id) await pushUser(env, Number(body.owner_id), at).catch((e) => console.warn('push failed:', e?.name));
      return json(r);
    }
    if (m === 'POST' && path === '/push') {
      const r = await subscribe(env, user, body, at, request.headers.get('user-agent'));
      await armClock(env);
      return json(r);
    }
    if (m === 'GET' && path === '/push/devices') return json(await listDevices(env, user, at));
    if (m === 'POST' && path === '/push/test') return json(await testPush(env, user, body, at));
    if (m === 'POST' && path === '/push/off') return json(await unsubscribe(env, user, body));
    if (m === 'GET' && path === '/queue') return json(await queueStats(env, user, clean(url.searchParams.get('area'), 40), at));
    if (m === 'POST' && path === '/queue/next') {
      const q = await queueNext(env, user, body, at);
      return json({ stats: q.stats, card: q.id ? await card(env, user, q.id, at) : null });
    }
    if (m === 'GET' && path === '/report') return json({ ...(await report(env, user, url, at)), ...(await salesReport(env, user, url, at)), pay: await payReport(env, user) });
    if (m === 'POST' && (match = path.match(/^\/pay\/(\d+)$/))) {
      requireAdmin(user);
      return json(await confirmPay(env.DB, Number(match[1]), body));
    }
    if ((match = path.match(/^\/templates(?:\/(\d+))?$/)) && (m === 'POST' || (m === 'DELETE' && match[1]))) {
      requireAdmin(user);
      if (m === 'POST') return json(await saveTemplate(env, body, Number(match[1]) || null, at));
      await env.DB.prepare('DELETE FROM templates WHERE id = ?1').bind(Number(match[1])).run();
      return json({ ok: true });
    }
    if (m === 'GET' && path === '/pipeline') return json(await pipeline(env, user, at));
    if (m === 'GET' && path === '/leads') return json(await list(env, user, url, at));
    if (m === 'GET' && path === '/facets') return json(await facets(env, user));
    if (m === 'GET' && path === '/check') {
      const keys = keysOfManual({ phone: url.searchParams.get('phone'), instagram: url.searchParams.get('instagram'), telegram: url.searchParams.get('telegram') });
      return json({ duplicates: await duplicatesFor(env, user, keys) });
    }
    if (m === 'GET' && path === '/export.csv') return await exportCsv(env, user, url.searchParams.get('tur'), at);
    if (m === 'GET' && path === '/settings') return json({ sync: await syncStatus(env, at), users: await usersMap(env, user), templates: await listTemplates(env.DB), robots: isAdmin(user) ? await robotStatus(env.DB) : null, operators: isAdmin(user) ? await listOperators(env.DB) : null, cold: isAdmin(user) ? await coldCounts(env.DB, at) : null });
    if (m === 'POST' && path === '/leads') return json(await createLead(env, user, body, at));
    if ((match = path.match(/^\/leads\/(\d+)$/))) {
      if (m === 'GET') return json(await card(env, user, Number(match[1]), at));
      if (m === 'PATCH') return json(await updateLead(env, user, Number(match[1]), body, at));
    }
    if (m === 'POST' && (match = path.match(/^\/leads\/(\d+)\/(stage|pipeline|notes|tasks|outcome|deal|people|merge)$/))) {
      const id = Number(match[1]);
      const fn = { stage: setStage, pipeline: setPipeline, notes: addNote, tasks: addTask, merge: mergeLead, people: (e, u, i, b, a) => putPerson(e, u, i, null, b, a), deal: async (e, u, i, b, a) => saveDeal(e, await getLead(e, u, i), b, u, a), outcome: async (e, u, i, b, a) => saveOutcome(e, u, await getLead(e, u, i), b, a) }[match[2]];
      const r = await fn(env, user, id, body, at);
      if (r.asked) await pushAdmins(env, at);
      return json(r);
    }
    if (m === 'POST' && (match = path.match(/^\/leads\/(\d+)\/ask$/))) {
      requireAdmin(user);
      return json(await answerAsk(env, user, await getLead(env, user, Number(match[1])), body, at));
    }
    if (m === 'POST' && path === '/tasks/overdue') {
      requireAdmin(user);
      return json(await moveOverdue(env, user, whoId(user, String(body.who || '')), at));
    }
    if (m === 'POST' && (match = path.match(/^\/tasks\/(\d+)\/done$/))) return json(await doneTask(env, user, Number(match[1]), body, at));
    if ((match = path.match(/^\/tasks\/(\d+)$/))) {
      if (m === 'PATCH') return json(await editTask(env, user, Number(match[1]), body, at));
      if (m === 'DELETE') return json(await deleteTask(env, user, Number(match[1]), at));
    }
    if ((match = path.match(/^\/people\/(\d+)$/)) && (m === 'PATCH' || m === 'DELETE')) {
      const p = await getPerson(env, user, Number(match[1]));
      if (m === 'PATCH') return json(await putPerson(env, user, Number(p.lead_id), p, body, at));
      await deletePerson(env.DB, p, user, at);
      return json({ ok: true });
    }
    if (m === 'POST' && path === '/users') return json(await addUser(env, user, body, at));
    if (m === 'DELETE' && (match = path.match(/^\/users\/(\d+)$/))) return json(await removeUser(env, user, Number(match[1])));
    if (m === 'POST' && path === '/settings') return json(await settings(env, user, body));
    if (m === 'POST' && path === '/password') return json(await setCredentials(env, user, user.tg_id, body, at));
    if (m === 'POST' && (match = path.match(/^\/users\/(\d+)\/password$/))) return json(await setCredentials(env, user, Number(match[1]), body, at));
    return json({ ok: false, error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, error: e.message }, e.status);
    throw e;
  }
}
