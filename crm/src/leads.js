// Lidlar: jadvaldan va botdan kelganlarni qabul qilish, dublikatlarni birlashtirish, bosqichni hisoblash.
//
// Dublikat qoidasi: lid kalitlari (telefon, Instagram, Telegram, Telegram ID, email) contact_keys jadvalida, har kalit
// faqat bitta lidniki. Yangi yozuv bitta lidga mos kelsa, o'sha lidga qo'shiladi ("yana uchradi" tarixga yoziladi).
// Ikki xil lidga mos kelsa, avtomatik birlashtirilmaydi: lidga "ehtimoliy dublikat" belgisi (dup_of) qo'yiladi.

// Bot toifa va hudud kodlarini nomga aylantirish (bot kodi bilan bitta manba)
import { catLabel, regionLabel } from '../../bot/src/i18n.js';
import { derivedStage } from './botdb.js';
import { fmtPhone, keysOfBotUser, keysOfSheetRow } from './keys.js';
import { groupsOf } from './groups.js';
import { clean, normSearch, now } from './util.js';

export const STAGES = [
  { id: 'new', label: 'Yangi', manual: true },
  { id: 'contact', label: 'Aloqa o‘rnatildi', manual: true },
  { id: 'talks', label: 'Muzokara', manual: true },
  { id: 'registered', label: 'Ro‘yxatdan o‘tdi', manual: false },
  { id: 'active', label: 'Vazifa joyladi', manual: false },
  { id: 'ending', label: 'Sinov tugayapti', manual: false },
  { id: 'paid', label: 'To‘ladi', manual: false },
  { id: 'lost', label: 'Yo‘qotildi', manual: true }
];
export const MANUAL_STAGES = new Set(STAGES.filter((s) => s.manual).map((s) => s.id));
export const stageLabel = (id) => STAGES.find((s) => s.id === id)?.label || id;

export const SOURCES = {
  sheet: 'Agentlar jadvali',
  bot: 'Telegram bot',
  instagram: 'Instagram reklama',
  manual: 'Qo‘lda',
  call: 'Qo‘ng‘iroq',
  referral: 'Tavsiya'
};

// Jadvaldagi bu holatlar lidni voronkaga olib kiradi (biznes javob bergan yoki qo'shilgan)
export const PROMOTE_STATUSES = new Set(['Javob berdi', 'Qo‘shildi', "Qo'shildi"]);

// Instagram reklama tugmasi botga ?start=business-uz-ref-ig... belgisi bilan olib boradi (bot users.ref ga saqlaydi)
export const isInstagramRef = (ref) => /^(ig|insta|instagram)([-_.]|\d|$)/i.test(String(ref || ''));

// Lidning amaldagi bosqichi: "Yo'qotildi" qo'lda qo'yilgan bo'lsa, u ustun. Bot bilan bog'langan bo'lsa, bot holatidan.
export function effectiveStage(lead, botState, at = now()) {
  if (lead.stage === 'lost') return 'lost';
  if (lead.bot_tg_id && botState) return derivedStage(botState, at);
  return lead.stage;
}

export function searchText(l) {
  return normSearch([l.name, l.phones, l.instagram, l.telegram, l.category, l.region, l.address, l.contact].filter(Boolean).join(' '));
}

// Hosila ustunlar: lid matni o'zgargan har joyda birga qayta hisoblanadi
export const derived = (l) => ({ search: searchText(l), ...groupsOf(l) });

export const activityStmt = (db, leadId, kind, text, at, userId = null, outcome = null) =>
  db
    .prepare('INSERT INTO activities (lead_id, user_id, kind, text, created_at, outcome) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(leadId, userId, kind, String(text).slice(0, 4000), at, outcome);

export async function logActivity(db, leadId, kind, text, userId = null, at = now()) {
  await activityStmt(db, leadId, kind, text, at, userId).run();
}

const LEAD_COLS = [
  'id', 'name', 'category', 'region', 'address', 'link', 'offer', 'contact', 'phones', 'instagram', 'telegram',
  'source', 'source_note', 'sheet_key', 'sheet_status', 'sheet_date', 'sheet_note', 'sheet_last_contact',
  'bot_tg_id', 'in_pipeline', 'stage', 'dup_of', 'search', 'sector', 'area', 'created_at', 'updated_at'
];
// Sinxron yangilaydigan ustunlar. Foydalanuvchi boshqaradigan maydonlar (bosqich, mas'ul, yo'qotish sababi) tegilmaydi;
// voronkadan chiqarib yuborilmaydi (in_pipeline faqat 0 -> 1).
const SYNC_UPDATE = [
  'name', 'category', 'region', 'address', 'link', 'offer', 'contact', 'phones', 'instagram', 'telegram', 'source_note',
  'sheet_key', 'sheet_status', 'sheet_date', 'sheet_note', 'sheet_last_contact', 'search', 'sector', 'area', 'updated_at'
];

// CRM'da qo'lda tahrirlanadigan maydonlar. Qo'lda o'zgartirilgani leads.manual_fields da (",name,region,") belgilanadi.
export const EDITABLE_FIELDS = new Set(['name', 'category', 'region', 'address', 'link', 'offer', 'contact', 'instagram', 'telegram']);
export const isManual = (l, field) => String(l.manual_fields || '').includes(`,${field},`);
export const withManual = (current, fields) => {
  const all = new Set([...String(current || '').split(','), ...fields].filter(Boolean));
  return all.size ? `,${[...all].join(',')},` : '';
};
export const mergePhones = (...lists) => [...new Set(lists.flatMap((x) => String(x || '').split(',')).map((x) => x.trim()).filter(Boolean))].join(', ') || null;

// Yangi lid: oddiy INSERT. id to'qnashsa (boshqa so'rov shu paytda lid qo'shgan) butun batch bekor bo'ladi
// va qayta uriniladi: ikki xil biznes jimgina bitta lidga qo'shilib ketmaydi.
function insertLeadStmt(db, l) {
  return db
    .prepare(`INSERT INTO leads (${LEAD_COLS.join(', ')}) VALUES (${LEAD_COLS.map((_, i) => `?${i + 1}`).join(', ')})`)
    .bind(...LEAD_COLS.map((c) => (l[c] === undefined ? null : l[c])));
}

function upsertLeadStmt(db, l) {
  const placeholders = LEAD_COLS.map((_, i) => `?${i + 1}`).join(', ');
  const sets = [
    // Qo'lda o'zgartirilgan maydon saqlanadi (menejer lid o'qilgandan keyin tahrirlagan bo'lsa ham). Telefonlar faqat ko'payadi.
    ...SYNC_UPDATE.map((c) => {
      if (c === 'phones') return "phones = CASE WHEN length(COALESCE(leads.phones, '')) > length(COALESCE(excluded.phones, '')) THEN leads.phones ELSE excluded.phones END";
      if (EDITABLE_FIELDS.has(c)) return `${c} = CASE WHEN instr(leads.manual_fields, ',${c},') > 0 THEN leads.${c} ELSE excluded.${c} END`;
      return `${c} = excluded.${c}`;
    }),
    'bot_tg_id = COALESCE(leads.bot_tg_id, excluded.bot_tg_id)',
    'in_pipeline = MAX(leads.in_pipeline, excluded.in_pipeline)',
    'dup_of = CASE WHEN leads.dup_dismissed = 1 THEN leads.dup_of ELSE COALESCE(leads.dup_of, excluded.dup_of) END'
  ].join(', ');
  return db
    // Sinxron paytida birlashtirilib o'chgan karta qayta paydo bo'lmasin: tarix yozuvi bog'lanolmay batch bekor bo'ladi, keyingi sinxron to'g'ri kartani topadi
    .prepare(`INSERT INTO leads (${LEAD_COLS.join(', ')}) SELECT ${placeholders} WHERE NOT EXISTS (SELECT 1 FROM lead_merges WHERE dropped_id = ?1) ON CONFLICT(id) DO UPDATE SET ${sets}`)
    .bind(...LEAD_COLS.map((c) => (l[c] === undefined ? null : l[c])));
}

// Bir nechta lid va kalitlar bilan ishlash uchun xotiradagi holat (bitta so'rov ichida).
// D1 bepul tarifida bitta so'rovda 50 tagacha murojaat: hammasi bir necha SELECT va bitta batch bilan.
export class Ingest {
  constructor(db, at = now()) {
    this.db = db;
    this.at = at;
    this.keyMap = new Map(); // 'phone:998...' -> lead_id
    this.leads = new Map(); // id -> lead (o'zgargan yoki yuklangan)
    this.dirty = new Set();
    this.stmts = [];
    this.newKeys = [];
    this.maxId = 0;
    this.created = new Set();
  }

  // keys berilsa, faqat shu kalitlar o'qiladi (indeks bo'yicha): protsessor vaqti va D1 o'qishlari bazaning hajmiga bog'liq bo'lmaydi
  async load(keys = null) {
    if (!keys) {
      const { results } = await this.db.prepare('SELECT kind, value, lead_id FROM contact_keys').all();
      for (const r of results) this.keyMap.set(`${r.kind}:${r.value}`, Number(r.lead_id));
    } else {
      const byKind = new Map();
      for (const k of keys) {
        if (!byKind.has(k.kind)) byKind.set(k.kind, new Set());
        byKind.get(k.kind).add(k.value);
      }
      for (const [kind, set] of byKind) {
        const values = [...set];
        for (let i = 0; i < values.length; i += 90) {
          const part = values.slice(i, i + 90);
          const { results } = await this.db
            .prepare(`SELECT value, lead_id FROM contact_keys WHERE kind = ?1 AND value IN (${part.map((_, j) => `?${j + 2}`).join(', ')})`)
            .bind(kind, ...part)
            .all();
          for (const r of results) this.keyMap.set(`${kind}:${r.value}`, Number(r.lead_id));
        }
      }
    }
    // Birlashtirilgan karta raqami boshqa mijozga berilmaydi: ochiq qolgan eski karta begona mijozga yozib qo'ymasin
    this.maxId = Number((await this.db.prepare('SELECT MAX(COALESCE((SELECT MAX(id) FROM leads), 0), COALESCE((SELECT MAX(dropped_id) FROM lead_merges), 0)) AS m').first('m')) || 0);
    return this;
  }

  async loadLeads(ids) {
    const need = [...new Set(ids)].filter((id) => id && !this.leads.has(id));
    for (let i = 0; i < need.length; i += 90) {
      const part = need.slice(i, i + 90);
      const { results } = await this.db
        .prepare(`SELECT * FROM leads WHERE id IN (${part.map((_, j) => `?${j + 1}`).join(', ')})`)
        .bind(...part)
        .all();
      for (const r of results) this.leads.set(Number(r.id), { ...r, id: Number(r.id) });
    }
  }

  // Kalitlar bo'yicha mos lidlar (takrorsiz, topilish tartibida)
  matches(keys) {
    const ids = [];
    for (const k of keys) {
      const id = this.keyMap.get(`${k.kind}:${k.value}`);
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  newLead(fields) {
    this.maxId += 1;
    const l = {
      id: this.maxId, name: 'Nomsiz', in_pipeline: 0, stage: 'new', dup_of: null, bot_tg_id: null,
      created_at: this.at, updated_at: this.at, ...fields
    };
    this.leads.set(l.id, l);
    this.dirty.add(l.id);
    this.created.add(l.id);
    return l;
  }

  touch(l) {
    l.updated_at = this.at;
    this.dirty.add(l.id);
  }

  // Ehtimoliy dublikat belgisi ("Bu boshqa biznes" bosilgan bo'lsa qo'yilmaydi)
  markDup(l, otherId) {
    if (!otherId || otherId === l.id || l.dup_of || l.dup_dismissed) return;
    l.dup_of = otherId;
    this.touch(l);
  }

  // Kalitlarni lidga biriktiradi. Kalit boshqa lidniki bo'lsa, ehtimoliy dublikat belgisi.
  attachKeys(l, keys) {
    for (const k of keys) {
      const id = `${k.kind}:${k.value}`;
      const owner = this.keyMap.get(id);
      if (!owner) {
        this.keyMap.set(id, l.id);
        this.newKeys.push([k.kind, k.value, l.id]);
      } else this.markDup(l, owner);
    }
  }

  activity(leadId, kind, text, userId = null) {
    this.stmts.push(activityStmt(this.db, leadId, kind, text, this.at, userId));
  }

  async commit() {
    const out = [];
    for (const id of this.dirty) {
      const l = this.leads.get(id);
      Object.assign(l, derived(l));
      out.push(this.created.has(id) ? insertLeadStmt(this.db, l) : upsertLeadStmt(this.db, l));
    }
    for (const [kind, value, leadId] of this.newKeys) {
      out.push(this.db.prepare('INSERT OR IGNORE INTO contact_keys (kind, value, lead_id) VALUES (?1, ?2, ?3)').bind(kind, value, leadId));
    }
    // Lidlar birinchi yozilsin (tarix va kalitlar ularga bog'langan). Hammasi bitta batch'da: D1 batch bitta
    // tranzaksiya, yarmida yiqilsa hech narsa yozilmaydi va keyingi sinxron qayta urinadi.
    const all = [...out, ...this.stmts];
    if (all.length) await this.db.batch(all);
    this.created.clear();
    this.dirty.clear();
    this.stmts = [];
    this.newKeys = [];
  }
}

const fill = (l, field, value) => {
  if (field === 'phones') l.phones = mergePhones(l.phones, value);
  else if (value && !l[field] && !isManual(l, field)) l[field] = value;
};

const joinPhones = (keys) => keys.filter((k) => k.kind === 'phone').map((k) => fmtPhone(k.value)).join(', ');
const firstOf = (keys, kind) => keys.find((k) => k.kind === kind)?.value || null;

// Jadval qatoridan lid maydonlari (sarlavha nomi bo'yicha; eski "Shahar" ustuni ham qabul qilinadi)
export function sheetFields(r, keys) {
  return {
    name: clean(r.Nomi, 300) || 'Nomsiz',
    category: clean(r.Soha, 200) || null,
    region: clean(r.Viloyat || r.Shahar, 100) || null,
    address: clean(r.Manzil, 300) || null,
    link: clean(r.Havola, 500) || null,
    offer: clean(r['Blogerlarga nima bera oladi'], 1000) || null,
    contact: clean(r.Aloqa, 1000) || null,
    phones: joinPhones(keys) || null,
    instagram: firstOf(keys, 'ig'),
    telegram: firstOf(keys, 'tg'),
    source_note: clean(r.Manba, 300) || null,
    sheet_status: clean(r.Holat, 100) || null,
    sheet_date: isoDate(clean(r.Sana, 20)) || null,
    sheet_note: clean(r.Izoh, 2000) || null,
    sheet_last_contact: clean(r['Oxirgi aloqa sanasi'], 20) || null
  };
}

// "03.11.2026" -> "2026-11-03" (saralash to'g'ri bo'lsin); boshqa ko'rinish o'zgarmaydi
function isoDate(s) {
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s || '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;
}

const SHEET_ONLY = ['sheet_status', 'sheet_date', 'sheet_note', 'sheet_last_contact', 'source_note'];

function reviveLost(ing, l, why) {
  l.stage = 'contact';
  l.in_pipeline = 1;
  ing.stmts.push(ing.db.prepare("UPDATE leads SET stage = 'contact', lost_reason = NULL, lost_code = NULL WHERE id = ?1 AND stage = 'lost'").bind(l.id));
  ing.activity(l.id, 'stage', `Yo‘qotilgan mijoz qaytdi: ${why}`);
}

// Yopish so'rovi kutayotganda biznes o'zi qaytsa, so'rov bekor: admin eski sabab bilan yopib qo'ymasin
function dropAsk(ing, l, why) {
  if (!l.ask_at) return;
  l.ask_at = null;
  ing.stmts.push(ing.db.prepare('UPDATE leads SET ask_at = NULL, ask_by = NULL, ask_code = NULL, ask_reason = NULL WHERE id = ?1').bind(l.id));
  ing.activity(l.id, 'stage', `Yopish so‘rovi bekor bo‘ldi: ${why}`);
}

// Jadval qatorlarini qabul qiladi: rows = [{ key, hash, data: { Sarlavha: qiymat } }]
export async function ingestSheetRows(db, rows, at = now()) {
  const rowKeys = rows.map((row) => keysOfSheetRow(row.data));
  const ing = await new Ingest(db, at).load(rowKeys.flat());
  const known = new Map();
  for (let i = 0; i < rows.length; i += 90) {
    const part = rows.slice(i, i + 90).map((r) => r.key);
    const { results } = await db
      .prepare(`SELECT row_key, lead_id, status FROM sheet_rows WHERE row_key IN (${part.map((_, j) => `?${j + 1}`).join(', ')})`)
      .bind(...part)
      .all();
    for (const r of results) known.set(r.row_key, { lead_id: Number(r.lead_id), status: r.status });
  }
  const wanted = [...known.values()].map((r) => r.lead_id);
  for (const keys of rowKeys) wanted.push(...ing.matches(keys));
  await ing.loadLeads(wanted);

  const stats = { created: 0, updated: 0, merged: 0 };
  for (const [n, row] of rows.entries()) {
    const keys = rowKeys[n];
    const f = sheetFields(row.data, keys);
    const prev = known.get(row.key);
    let l = prev ? ing.leads.get(prev.lead_id) : null;
    let before = prev?.status || null; // oldingi holat: qator kaliti o'zgargan bo'lsa, liddagisi

    if (l) {
      // Jadvaldagi bo'sh katak CRM yoki bot to'ldirgan maydonni o'chirmasin (jadval maydonlari esa to'liq yangilanadi)
      // va qo'lda tuzatilgan maydonga tegmasin; telefonlar qo'shiladi, yo'qolmaydi
      if (l.sheet_key === row.key) for (const [k, v] of Object.entries(f)) {
        if (k === 'phones') fill(l, k, v);
        else if (SHEET_ONLY.includes(k) || (v && !isManual(l, k))) l[k] = v;
      }
      else for (const [k, v] of Object.entries(f)) if (!SHEET_ONLY.includes(k)) fill(l, k, v);
      if ((prev.status || null) !== f.sheet_status && f.sheet_status) {
        ing.activity(l.id, 'sheet', `Jadvalda holat: ${prev.status || '—'} → ${f.sheet_status}`);
      }
      stats.updated += 1;
    } else {
      const ids = ing.matches(keys);
      l = ids.length ? ing.leads.get(ids[0]) : null;
      if (l) {
        before = l.sheet_status || null;
        if (!l.sheet_key) {
          for (const [k, v] of Object.entries(f)) if (SHEET_ONLY.includes(k)) l[k] = v; else fill(l, k, v);
          l.sheet_key = row.key;
        } else for (const [k, v] of Object.entries(f)) if (!SHEET_ONLY.includes(k)) fill(l, k, v);
        ing.markDup(l, ids[1]);
        ing.activity(l.id, 'sheet', `Agentlar jadvalida yana uchradi: ${f.name}${f.sheet_date ? `, ${f.sheet_date}` : ''}`);
        stats.merged += 1;
      } else {
        l = ing.newLead({ ...f, source: 'sheet', sheet_key: row.key });
        ing.activity(l.id, 'sheet', `Agentlar jadvalidan qo‘shildi${f.sheet_date ? ` (${f.sheet_date})` : ''}`);
        stats.created += 1;
      }
    }
    // Voronkaga faqat holat shu safar o'zgarganda: qo'lda bazaga qaytarilgan lid keyingi sinxronda qaytib kelmaydi
    // CRM'ning o'zi jadvalga yozgan holat ham "javob berdi" hisoblanmaydi
    const answered = PROMOTE_STATUSES.has(f.sheet_status) && before !== f.sheet_status && l.wb_status !== f.sheet_status;
    if (answered && !l.in_pipeline && l.stage !== 'lost') {
      l.in_pipeline = 1;
      if (l.stage === 'new') l.stage = 'contact';
      ing.activity(l.id, 'stage', `Voronkaga qo‘shildi: jadvalda "${f.sheet_status}"`);
    }
    // "Yo'qotildi" lid keyin javob bergan bo'lsa, qayta tiklanadi
    if (answered && l.stage === 'lost') reviveLost(ing, l, `jadvalda "${f.sheet_status}"`);
    if (answered) dropAsk(ing, l, `jadvalda "${f.sheet_status}"`);
    ing.touch(l);
    ing.attachKeys(l, keys);
    ing.stmts.push(
      db
        .prepare(
          `INSERT INTO sheet_rows (row_key, lead_id, hash, status, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(row_key) DO UPDATE SET hash = excluded.hash, status = excluded.status, updated_at = excluded.updated_at, missing_at = NULL`
        )
        .bind(row.key, l.id, String(row.hash), f.sheet_status, at)
    );
  }
  // stage ham yangi lidda yozilishi kerak: upsert stage'ni faqat INSERT da qo'yadi.
  // Promote qilingan eski lidning bosqichi alohida yangilanadi.
  for (const id of ing.dirty) {
    const l = ing.leads.get(id);
    if (l.in_pipeline && l.stage === 'contact') {
      ing.stmts.push(db.prepare("UPDATE leads SET stage = 'contact' WHERE id = ?1 AND stage = 'new'").bind(id));
    }
  }
  await ing.commit();
  return stats;
}

// Botda ro'yxatdan o'tgan bizneslarni lidga aylantiradi (yoki mavjud lidga bog'laydi)
export async function ingestBotBusinesses(db, list, at = now()) {
  if (!list.length) return { created: 0, linked: 0 };
  const userKeys = list.map((u) => keysOfBotUser(u));
  const ing = await new Ingest(db, at).load(userKeys.flat());
  await ing.loadLeads(userKeys.flatMap((k) => ing.matches(k)));
  const stats = { created: 0, linked: 0 };
  for (const u of list) {
    const keys = keysOfBotUser(u);
    const ids = ing.matches(keys);
    const source = isInstagramRef(u.ref) ? 'instagram' : 'bot';
    const phones = joinPhones(keys) || null;
    const contactName = clean(u.name || u.first_name, 200);
    let l = ids.length ? ing.leads.get(ids[0]) : null;
    if (l) {
      if (l.bot_tg_id && Number(l.bot_tg_id) !== Number(u.tg_id)) {
        // Shu lid boshqa bot akkauntiga bog'langan: yangisini alohida ochib, dublikat belgisini qo'yamiz
        l = null;
      }
    }
    if (l) {
      const wasLinked = Boolean(l.bot_tg_id);
      l.bot_tg_id = Number(u.tg_id);
      fill(l, 'phones', phones);
      fill(l, 'telegram', u.username ? String(u.username).toLowerCase() : null);
      fill(l, 'category', catLabel(u.category, 'uz') || null);
      fill(l, 'region', regionLabel(u.region, 'uz') || null);
      fill(l, 'contact', contactName);
      if (!l.in_pipeline) l.in_pipeline = 1;
      if (!wasLinked && l.stage === 'lost') reviveLost(ing, l, 'botda ro‘yxatdan o‘tdi');
      if (!wasLinked) dropAsk(ing, l, 'botda ro‘yxatdan o‘tdi');
      ing.markDup(l, ids[1]);
      ing.touch(l);
      if (!wasLinked) ing.activity(l.id, 'bot', `Botda ro‘yxatdan o‘tdi (@miqyosbot)${u.ref ? `, belgi: ${u.ref}` : ''}`);
      stats.linked += 1;
    } else {
      l = ing.newLead({
        name: clean(u.company, 300) || contactName || 'Nomsiz',
        category: catLabel(u.category, 'uz') || null,
        region: regionLabel(u.region, 'uz') || null,
        contact: contactName || null,
        phones,
        telegram: u.username ? String(u.username).toLowerCase() : null,
        source,
        source_note: u.ref ? `Bot belgisi: ${u.ref}` : null,
        bot_tg_id: Number(u.tg_id),
        in_pipeline: 1,
        dup_of: ids[0] || null
      });
      ing.activity(l.id, 'bot', `Botda ro‘yxatdan o‘tdi (@miqyosbot)${u.ref ? `, belgi: ${u.ref}` : ''}`);
      stats.created += 1;
    }
    ing.attachKeys(l, keys);
  }
  await ing.commit();
  return stats;
}
