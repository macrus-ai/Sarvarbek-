// CRM interfeysi uchun API (/api/*). Hamma so'rov sessiya bilan; o'zgartiruvchi so'rovlar faqat o'z sahifamizdan (Origin).

import { accessInfo, businessState, businessStates, TRIAL_ENDING_DAYS } from './botdb.js';
import { fmtPhone, keysOfManual } from './keys.js';
import { effectiveStage, Ingest, logActivity, MANUAL_STAGES, SOURCES, STAGES, searchText, stageLabel } from './leads.js';
import { getSetting, setSetting } from './sync.js';
import { LOGIN_RE, normLogin } from './auth.js';
import { clean, DAY, endOfToday, hashPassword, isManagedId, json, normSearch, now, sheetText } from './util.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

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
    updated_at: Number(l.updated_at)
  };
}

const NEXT_TASK = `(SELECT MIN(t.due_at) FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL) AS next_due,
  (SELECT t.title FROM tasks t WHERE t.lead_id = l.id AND t.done_at IS NULL ORDER BY t.due_at LIMIT 1) AS next_title`;

async function botStates(env, leads) {
  if (!env.BOT_DB || !leads.some((l) => l.bot_tg_id)) return new Map();
  return businessStates(env.BOT_DB);
}

async function getLead(env, id) {
  const l = await env.DB.prepare('SELECT * FROM leads WHERE id = ?1').bind(id).first();
  if (!l) throw new HttpError(404, 'Lid topilmadi');
  return l;
}

async function usersMap(env) {
  const { results } = await env.DB.prepare('SELECT tg_id, name, role, active, login, pass_hash IS NOT NULL AS has_password FROM crm_users ORDER BY created_at').all();
  return results.map((u) => ({ tg_id: Number(u.tg_id), name: u.name, role: u.role, active: Boolean(u.active), login: u.login || null, has_password: Boolean(u.has_password) }));
}

/* ---------- Bugun ---------- */
async function today(env, user, at) {
  const end = endOfToday(at);
  const { results: tasks } = await env.DB
    .prepare(
      `SELECT t.id, t.title, t.due_at, t.assignee_id, l.id AS lead_id, l.name AS lead_name, l.phones
       FROM tasks t JOIN leads l ON l.id = t.lead_id
       WHERE t.done_at IS NULL AND t.due_at <= ?1 ORDER BY t.due_at LIMIT 200`
    )
    .bind(end)
    .all();
  const { results: upcoming } = await env.DB
    .prepare(
      `SELECT t.id, t.title, t.due_at, t.assignee_id, l.id AS lead_id, l.name AS lead_name, l.phones
       FROM tasks t JOIN leads l ON l.id = t.lead_id
       WHERE t.done_at IS NULL AND t.due_at > ?1 AND t.due_at <= ?2 ORDER BY t.due_at LIMIT 50`
    )
    .bind(end, end + 7 * DAY)
    .all();
  // Voronkadagi lidlar: yangi (hali vazifasi yo'q) va sinovi tugayotganlar
  const { results: pipe } = await env.DB
    .prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l WHERE l.in_pipeline = 1 AND l.stage != 'lost'`)
    .all();
  const states = await botStates(env, pipe);
  const items = pipe.map((l) => brief(l, states.get(Number(l.bot_tg_id)), at));
  const fresh = items.filter((l) => l.stage === 'new' && !l.next_task).sort((a, b) => b.updated_at - a.updated_at).slice(0, 30);
  const ending = items.filter((l) => l.stage === 'ending').sort((a, b) => (a.bot?.until || 0) - (b.bot?.until || 0));
  const noTask = items.filter((l) => !l.next_task && ['contact', 'talks', 'registered', 'active'].includes(l.stage)).slice(0, 30);
  return {
    overdue: tasks.filter((t) => Number(t.due_at) < at),
    today: tasks.filter((t) => Number(t.due_at) >= at),
    upcoming,
    fresh,
    ending,
    no_task: noTask,
    sync: await syncStatus(env, at)
  };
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
async function pipeline(env, at) {
  const { results } = await env.DB
    .prepare(`SELECT l.*, ${NEXT_TASK} FROM leads l WHERE l.in_pipeline = 1 ORDER BY l.updated_at DESC LIMIT 1000`)
    .all();
  const states = await botStates(env, results);
  return { stages: STAGES, leads: results.map((l) => brief(l, states.get(Number(l.bot_tg_id)), at)) };
}

/* ---------- Baza (hamma lidlar) ---------- */
async function list(env, url, at) {
  const p = url.searchParams;
  const where = [];
  const args = [];
  const q = normSearch(p.get('q'));
  if (q) {
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 5) {
      args.push(`%${digits.slice(-9)}%`);
      where.push(`(l.id IN (SELECT lead_id FROM contact_keys WHERE kind = 'phone' AND value LIKE ?${args.length}))`);
    } else {
      args.push(`%${q.replace(/[%_]/g, '')}%`);
      where.push(`l.search LIKE ?${args.length}`);
    }
  }
  const filters = { source: 'l.source', status: 'l.sheet_status', region: 'l.region' };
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

// Filtrlar uchun qiymatlar
async function facets(env) {
  const q = async (col) =>
    (await env.DB.prepare(`SELECT ${col} AS v, COUNT(*) AS n FROM leads WHERE ${col} IS NOT NULL AND ${col} != '' GROUP BY ${col} ORDER BY n DESC LIMIT 60`).all()).results;
  return { statuses: await q('sheet_status'), regions: await q('region'), sources: await q('source'), source_labels: SOURCES };
}

/* ---------- Lid kartasi ---------- */
async function card(env, id, at) {
  const l = await getLead(env, id);
  const b = l.bot_tg_id && env.BOT_DB ? await businessState(env.BOT_DB, l.bot_tg_id) : null;
  const { results: activities } = await env.DB
    .prepare('SELECT id, user_id, kind, text, created_at FROM activities WHERE lead_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 200')
    .bind(id)
    .all();
  const { results: tasks } = await env.DB
    .prepare('SELECT id, title, due_at, assignee_id, done_at, created_by, created_at FROM tasks WHERE lead_id = ?1 ORDER BY done_at IS NOT NULL, due_at')
    .bind(id)
    .all();
  const { results: keys } = await env.DB.prepare('SELECT kind, value FROM contact_keys WHERE lead_id = ?1').bind(id).all();
  const dup = l.dup_of ? await env.DB.prepare('SELECT id, name FROM leads WHERE id = ?1').bind(l.dup_of).first() : null;
  return {
    lead: {
      ...l,
      in_pipeline: Boolean(l.in_pipeline),
      effective_stage: effectiveStage(l, b, at),
      bot: b ? { ...accessInfo(b, at), managed: isManagedId(b.tg_id) } : null,
      dup: dup ? { id: Number(dup.id), name: dup.name } : null
    },
    keys: keys.map((k) => ({ ...k, label: k.kind === 'phone' ? fmtPhone(k.value) : k.value })),
    activities,
    tasks,
    stages: STAGES
  };
}

async function duplicatesFor(env, keys) {
  if (!keys.length) return [];
  const out = [];
  for (const k of keys) {
    const r = await env.DB
      .prepare('SELECT l.id, l.name FROM contact_keys c JOIN leads l ON l.id = c.lead_id WHERE c.kind = ?1 AND c.value = ?2')
      .bind(k.kind, k.value)
      .first();
    if (r && !out.some((x) => x.id === Number(r.id))) out.push({ id: Number(r.id), name: r.name, kind: k.kind, value: k.kind === 'phone' ? fmtPhone(k.value) : k.value });
  }
  return out;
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
  const dups = await duplicatesFor(env, keys);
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

const EDITABLE = { name: 300, category: 200, region: 100, address: 300, link: 500, offer: 1000, contact: 1000 };

async function updateLead(env, user, id, body, at) {
  const l = await getLead(env, id);
  const sets = [];
  const args = [];
  for (const [k, max] of Object.entries(EDITABLE)) {
    if (body[k] === undefined) continue;
    const v = clean(body[k], max);
    if (k === 'name' && !v) throw bad('Nom bo‘sh bo‘lmasin');
    args.push(v || null);
    sets.push(`${k} = ?${args.length}`);
  }
  if (body.owner_id !== undefined) {
    const owner = body.owner_id ? Number(body.owner_id) : null;
    if (owner && !(await env.DB.prepare('SELECT 1 FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(owner).first())) throw bad('Bunday foydalanuvchi yo‘q');
    args.push(owner);
    sets.push(`owner_id = ?${args.length}`);
  }
  if (body.clear_dup) sets.push('dup_of = NULL', 'dup_dismissed = 1');
  // Yangi aloqa qo'shish (telefon, Instagram, Telegram): kalitlar ham qo'shiladi, boshqa lidniki bo'lsa ogohlantiramiz
  const added = keysOfManual({ phone: clean(body.add_phone, 200), instagram: clean(body.add_instagram, 200), telegram: clean(body.add_telegram, 200) });
  const conflicts = [];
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
    if (ig && !l.instagram) { args.push(ig); sets.push(`instagram = ?${args.length}`); }
    const tgName = ok.find((k) => k.kind === 'tg')?.value;
    if (tgName && !l.telegram) { args.push(tgName); sets.push(`telegram = ?${args.length}`); }
    if (ok.length) await logActivity(env.DB, id, 'system', `Aloqa qo‘shildi: ${ok.map((k) => (k.kind === 'phone' ? fmtPhone(k.value) : '@' + k.value)).join(', ')}`, user.tg_id, at);
  }
  if (!sets.length) return { ok: true, conflicts };
  args.push(at);
  sets.push(`updated_at = ?${args.length}`);
  args.push(id);
  await env.DB.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?${args.length}`).bind(...args).run();
  const fresh = await getLead(env, id);
  await env.DB.prepare('UPDATE leads SET search = ?1 WHERE id = ?2').bind(searchText(fresh), id).run();
  if (body.owner_id !== undefined && Number(l.owner_id || 0) !== Number(body.owner_id || 0)) {
    const name = body.owner_id ? (await env.DB.prepare('SELECT name FROM crm_users WHERE tg_id = ?1').bind(Number(body.owner_id)).first('name')) : null;
    await logActivity(env.DB, id, 'system', name ? `Mas’ul: ${name}` : 'Mas’ul olib tashlandi', user.tg_id, at);
  }
  if (body.clear_dup && l.dup_of) await logActivity(env.DB, id, 'system', 'Dublikat belgisi olib tashlandi', user.tg_id, at);
  return { ok: true, conflicts: [...new Set(conflicts)] };
}

async function setStage(env, user, id, body, at) {
  const l = await getLead(env, id);
  const stage = String(body.stage || '');
  if (!MANUAL_STAGES.has(stage)) throw bad('Bu bosqich bot holatidan avtomatik hisoblanadi');
  const reason = clean(body.reason, 500);
  if (stage === 'lost' && !reason) throw bad('Yo‘qotish sababini yozing');
  await env.DB
    .prepare('UPDATE leads SET stage = ?1, lost_reason = ?2, in_pipeline = 1, updated_at = ?3 WHERE id = ?4')
    .bind(stage, stage === 'lost' ? reason : null, at, id)
    .run();
  const from = l.in_pipeline ? stageLabel(l.stage) : 'Baza';
  await logActivity(env.DB, id, 'stage', `Bosqich: ${from} → ${stageLabel(stage)}${stage === 'lost' ? `. Sabab: ${reason}` : ''}`, user.tg_id, at);
  return { ok: true };
}

async function setPipeline(env, user, id, body, at) {
  const l = await getLead(env, id);
  const on = Boolean(body.on);
  if (Boolean(l.in_pipeline) === on) return { ok: true };
  await env.DB.prepare('UPDATE leads SET in_pipeline = ?1, updated_at = ?2 WHERE id = ?3').bind(on ? 1 : 0, at, id).run();
  await logActivity(env.DB, id, 'stage', on ? 'Voronkaga qo‘shildi' : 'Voronkadan bazaga qaytarildi', user.tg_id, at);
  return { ok: true };
}

async function addNote(env, user, id, body, at) {
  await getLead(env, id);
  const text = String(body.text ?? '').trim().slice(0, 4000);
  if (!text) throw bad('Izoh bo‘sh');
  const kind = body.kind === 'call' ? 'call' : 'note';
  await logActivity(env.DB, id, kind, text, user.tg_id, at);
  await env.DB.prepare('UPDATE leads SET updated_at = ?1 WHERE id = ?2').bind(at, id).run();
  return { ok: true };
}

async function addTask(env, user, id, body, at) {
  await getLead(env, id);
  const title = clean(body.title, 300);
  const due = Number(body.due_at);
  if (!title) throw bad('Vazifani yozing');
  if (!Number.isFinite(due) || due < at - 365 * DAY || due > at + 3 * 365 * DAY) throw bad('Muddat noto‘g‘ri');
  const assignee = body.assignee_id ? Number(body.assignee_id) : user.tg_id;
  await env.DB
    .prepare('INSERT INTO tasks (lead_id, title, due_at, assignee_id, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, title, Math.floor(due), assignee, user.tg_id, at)
    .run();
  if (!(await getLead(env, id)).in_pipeline) {
    await env.DB.prepare('UPDATE leads SET in_pipeline = 1 WHERE id = ?1').bind(id).run();
  }
  await env.DB.prepare('UPDATE leads SET updated_at = ?1 WHERE id = ?2').bind(at, id).run();
  return { ok: true };
}

async function doneTask(env, user, taskId, body, at) {
  const t = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?1').bind(taskId).first();
  if (!t) throw new HttpError(404, 'Vazifa topilmadi');
  const undo = Boolean(body.undo);
  await env.DB.prepare('UPDATE tasks SET done_at = ?1 WHERE id = ?2').bind(undo ? null : at, taskId).run();
  const result = clean(body.result, 1000);
  await logActivity(env.DB, t.lead_id, 'task', `${undo ? 'Vazifa qayta ochildi' : 'Vazifa bajarildi'}: ${t.title}${result ? `. Natija: ${result}` : ''}`, user.tg_id, at);
  return { ok: true };
}

/* ---------- Foydalanuvchilar (faqat admin) ---------- */
const MAX_USERS = 5;
const requireAdmin = (user) => {
  if (user.role !== 'admin') throw new HttpError(403, 'Faqat admin uchun');
};

async function addUser(env, user, body, at) {
  requireAdmin(user);
  const id = Number(body.tg_id);
  const name = clean(body.name, 100);
  const role = body.role === 'admin' ? 'admin' : 'manager';
  if (!Number.isSafeInteger(id) || id <= 0) throw bad('Telegram ID raqam bo‘lishi kerak');
  if (!name) throw bad('Ismini yozing');
  const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_users WHERE active = 1 AND tg_id != ?1').bind(id).first('n');
  if (Number(active) >= MAX_USERS) throw bad(`CRM ${MAX_USERS} ta foydalanuvchiga mo‘ljallangan`);
  await env.DB
    .prepare(
      `INSERT INTO crm_users (tg_id, name, role, active, created_at) VALUES (?1, ?2, ?3, 1, ?4)
       ON CONFLICT(tg_id) DO UPDATE SET name = excluded.name, role = excluded.role, active = 1`
    )
    .bind(id, name, role, at)
    .run();
  return { ok: true };
}

async function removeUser(env, user, id) {
  requireAdmin(user);
  if (id === user.tg_id) throw bad('O‘zingizni o‘chira olmaysiz');
  // Chiqarilgan odamning login va paroli ham o'chadi (qayta qo'shilsa eski parol ishlamasin, login bo'shasin)
  await env.DB.prepare('UPDATE crm_users SET active = 0, login = NULL, pass_hash = NULL, pass_set_at = NULL WHERE tg_id = ?1').bind(id).run();
  await env.DB.prepare('DELETE FROM auth_tokens WHERE tg_id = ?1').bind(id).run();
  return { ok: true };
}

// Login va parol o'rnatish. O'ziniki: istalgan foydalanuvchi (boshqa sessiyalari yopiladi, joriysi qoladi).
// Boshqaniki: faqat admin (o'sha odamning hamma sessiyasi yopiladi).
export const MIN_PASSWORD = 8;
async function setCredentials(env, user, targetId, body, at) {
  const own = targetId === user.tg_id;
  if (!own) requireAdmin(user);
  const target = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE tg_id = ?1 AND active = 1').bind(targetId).first();
  if (!target) throw new HttpError(404, 'Bunday foydalanuvchi yo‘q');
  const login = normLogin(body.login);
  const password = String(body.password ?? '');
  if (!LOGIN_RE.test(login)) throw bad('Login 3–32 belgi: lotin harflari, raqamlar, nuqta, _ yoki -');
  if (password.length < MIN_PASSWORD) throw bad(`Parol kamida ${MIN_PASSWORD} belgi bo‘lsin`);
  if (password.length > 200) throw bad('Parol juda uzun');
  if (password.toLowerCase() === login) throw bad('Parol login bilan bir xil bo‘lmasin');
  const taken = await env.DB.prepare('SELECT tg_id FROM crm_users WHERE login = ?1 AND tg_id != ?2').bind(login, targetId).first();
  if (taken) throw bad('Bu login band, boshqasini tanlang');
  await env.DB
    .prepare('UPDATE crm_users SET login = ?1, pass_hash = ?2, pass_set_at = ?3 WHERE tg_id = ?4')
    .bind(login, await hashPassword(password), at, targetId)
    .run();
  if (own) await env.DB.prepare("DELETE FROM auth_tokens WHERE tg_id = ?1 AND kind = 'session' AND token_hash != ?2").bind(targetId, user.hash).run();
  else await env.DB.prepare('DELETE FROM auth_tokens WHERE tg_id = ?1').bind(targetId).run();
  await env.DB.prepare('DELETE FROM login_fails WHERE login = ?1').bind(login).run();
  return { ok: true, login };
}

async function settings(env, user, body) {
  requireAdmin(user);
  if (body.writeback !== undefined) await setSetting(env.DB, 'writeback', body.writeback ? 'on' : 'off');
  return { ok: true };
}

/* ---------- Eksport (CSV, faqat admin) ---------- */
async function exportCsv(env, user, at) {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT * FROM leads ORDER BY id').all();
  const states = await botStates(env, results);
  const cols = [
    ['ID', (l) => l.id], ['Nomi', (l) => l.name], ['Soha', (l) => l.category], ['Viloyat', (l) => l.region],
    ['Telefon', (l) => l.phones], ['Instagram', (l) => l.instagram], ['Telegram', (l) => l.telegram],
    ['Manba', (l) => SOURCES[l.source] || l.source], ['Jadvaldagi holat', (l) => l.sheet_status],
    ['Voronkada', (l) => (l.in_pipeline ? 'ha' : 'yo‘q')],
    ['Bosqich', (l) => (l.in_pipeline ? stageLabel(effectiveStage(l, states.get(Number(l.bot_tg_id)), at)) : '')],
    ['Havola', (l) => l.link]
  ];
  const cell = (v) => `"${sheetText(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.map(([h]) => cell(h)).join(','), ...results.map((l) => cols.map(([, f]) => cell(f(l))).join(','))];
  return new Response(`﻿${lines.join('\r\n')}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="miqyos-crm-${new Date(at * 1000).toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store'
    }
  });
}

/* ---------- Marshrutlar ---------- */
export async function handleApi(request, env, user, url) {
  const at = now();
  const m = request.method;
  const path = url.pathname.replace(/^\/api/, '');
  if (m !== 'GET' && request.headers.get('origin') !== url.origin) return json({ ok: false, error: 'origin' }, 403);
  const body = m === 'GET' ? {} : await request.json().catch(() => ({}));
  let match;
  try {
    if (m === 'GET' && path === '/me') {
      return json({ user: { tg_id: user.tg_id, name: user.name, role: user.role, login: user.login, has_password: user.has_password }, users: await usersMap(env), stages: STAGES, sources: SOURCES, trial_ending_days: TRIAL_ENDING_DAYS });
    }
    if (m === 'GET' && path === '/today') return json(await today(env, user, at));
    if (m === 'GET' && path === '/pipeline') return json(await pipeline(env, at));
    if (m === 'GET' && path === '/leads') return json(await list(env, url, at));
    if (m === 'GET' && path === '/facets') return json(await facets(env));
    if (m === 'GET' && path === '/check') {
      const keys = keysOfManual({ phone: url.searchParams.get('phone'), instagram: url.searchParams.get('instagram'), telegram: url.searchParams.get('telegram') });
      return json({ duplicates: await duplicatesFor(env, keys) });
    }
    if (m === 'GET' && path === '/export.csv') return await exportCsv(env, user, at);
    if (m === 'GET' && path === '/settings') return json({ sync: await syncStatus(env, at), users: await usersMap(env) });
    if (m === 'POST' && path === '/leads') return json(await createLead(env, user, body, at));
    if ((match = path.match(/^\/leads\/(\d+)$/))) {
      if (m === 'GET') return json(await card(env, Number(match[1]), at));
      if (m === 'PATCH') return json(await updateLead(env, user, Number(match[1]), body, at));
    }
    if (m === 'POST' && (match = path.match(/^\/leads\/(\d+)\/(stage|pipeline|notes|tasks)$/))) {
      const id = Number(match[1]);
      const fn = { stage: setStage, pipeline: setPipeline, notes: addNote, tasks: addTask }[match[2]];
      return json(await fn(env, user, id, body, at));
    }
    if (m === 'POST' && (match = path.match(/^\/tasks\/(\d+)\/done$/))) return json(await doneTask(env, user, Number(match[1]), body, at));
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
