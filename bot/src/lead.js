// Saytdagi "Reklama arizasi" formasi (biznes.html#ariza, assets/js/lead.js).
//
//   POST /public/lead — biznes egasi ariza qoldiradi. Kirish talab qilinmaydi, shuning uchun spamga qarshi:
//     - ko'rinmas "tuzoq" maydon (website): odam uni ko'rmaydi, bot to'ldiradi;
//     - forma ochilgandan keyin kamida MIN_FILL_MS o'tgan bo'lishi kerak (t — brauzer hisoblagan vaqt);
//     - har bir maydon uzunligi cheklangan, telefon faqat O'zbekiston raqami;
//     - bitta manzildan (IP xeshi) 10 daqiqada IP_LIMIT tadan ko'p ariza qabul qilinmaydi;
//     - shu telefon bilan 1 soat ichida qayta yuborilsa, jamoaga ikkinchi marta xabar bormaydi.
//   Ariza avval site_leads jadvaliga yoziladi, keyin bizneslar guruhiga (yoki ADMIN_IDS ga) karta ketadi.
//   Kartadagi "✅ Bog'landim" tugmasi (lead:done:<id>, bot.js) arizani "contacted" qiladi.

import { esc, json, normalizePhone, now } from './util.js';
import { notifyAdmins } from './services.js';

export const LEAD_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400'
};

export const MIN_FILL_MS = 3000;
const IP_LIMIT = 3;
const IP_WINDOW = 10 * 60;
const PHONE_WINDOW = 60 * 60;
export const DEALS = ['barter', 'money', 'ugc', 'unsure'];

const LIMITS = { name: 80, business: 120, product: 600, telegram: 40, city: 60, comment: 600 };

const clean = (v, max) => {
  const s = String(v ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim();
  return s.length > max ? null : s;
};

// "@user", "t.me/user", "https://t.me/user" -> "user"
export function tgUsername(v) {
  const s = String(v ?? '').trim().replace(/^https?:\/\//i, '').replace(/^(t\.me|telegram\.me)\//i, '').replace(/^@/, '');
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(s) ? s : null;
}

async function ipHash(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (!ip) return null;
  const bytes = new TextEncoder().encode(`${ip}|${env.BOT_TOKEN || ''}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Forma ma'lumotini tekshiradi: { lead } yoki { error, field? }
export function validateLead(body) {
  if (!body || typeof body !== 'object') return { error: 'bad_request' };
  const out = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = clean(body[key], max);
    if (v === null) return { error: 'too_long', field: key };
    out[key] = v;
  }
  if (out.name.length < 2) return { error: 'required', field: 'name' };
  if (out.business.length < 2) return { error: 'required', field: 'business' };
  if (out.product.length < 3) return { error: 'required', field: 'product' };
  const phone = normalizePhone(body.phone, { strict: true });
  if (!phone) return { error: 'phone', field: 'phone' };
  const deal = DEALS.includes(body.deal) ? body.deal : 'unsure';
  let telegram = null;
  if (out.telegram) {
    telegram = tgUsername(out.telegram);
    if (!telegram) return { error: 'telegram', field: 'telegram' };
  }
  return {
    lead: {
      name: out.name,
      phone,
      business: out.business,
      product: out.product,
      deal,
      telegram,
      city: out.city || null,
      comment: out.comment || null,
      lang: body.lang === 'ru' ? 'ru' : 'uz'
    }
  };
}

// Jamoaga boradigan karta (matn va tugmalar)
export function leadCard(T, lead, { contactedBy } = {}) {
  const rows = [];
  if (lead.telegram) rows.push([{ text: T.leadTgButton, url: `https://t.me/${lead.telegram}` }]);
  if (!contactedBy) rows.push([{ text: T.leadDoneButton, callback_data: `lead:done:${lead.id}` }]);
  const lines = [
    T.leadTitle(lead.id),
    '',
    `${T.leadName}: <b>${esc(lead.name)}</b>`,
    `${T.leadBusiness}: <b>${esc(lead.business)}</b>`,
    `${T.leadPhone}: ${esc(lead.phone)}`,
    lead.telegram ? `Telegram: @${esc(lead.telegram)}` : null,
    lead.city ? `${T.leadCity}: ${esc(lead.city)}` : null,
    `${T.leadDeal}: ${T.leadDeals[lead.deal] || lead.deal}`,
    '',
    `${T.leadProduct}:`,
    esc(lead.product),
    lead.comment ? `\n${T.leadComment}:\n${esc(lead.comment)}` : null,
    '',
    lead.lang === 'ru' ? T.leadLangRu : T.leadLangUz,
    contactedBy ? `\n<b>${T.leadContacted(esc(contactedBy))}</b>` : null
  ].filter((l) => l !== null);
  return { text: lines.join('\n'), extra: { reply_markup: { inline_keyboard: rows } } };
}

export async function handleLead(request, ctx) {
  const reply = (data, status = 200) => {
    const res = json(data, status);
    Object.entries(LEAD_HEADERS).forEach(([k, v]) => res.headers.set(k, v));
    return res;
  };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: LEAD_HEADERS });
  if (request.method !== 'POST') return reply({ error: 'method' }, 405);

  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: 'too_long' }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: 'bad_request' }, 400);
  }

  // Tuzoq maydon to'ldirilgan yoki forma juda tez yuborilgan: bot. Javob "ok" — bot farqini bilmasin.
  if (String(body?.website ?? '').trim() || !(Number(body?.t) >= MIN_FILL_MS)) return reply({ ok: true });

  const { lead, error, field } = validateLead(body);
  if (error) return reply({ error, field }, 400);

  const db = ctx.db;
  const t = now();
  const hash = await ipHash(request, ctx.env);
  if (hash) {
    const recent = await db
      .prepare('SELECT COUNT(*) AS n FROM site_leads WHERE ip_hash = ?1 AND created_at > ?2')
      .bind(hash, t - IP_WINDOW)
      .first();
    if (Number(recent?.n) >= IP_LIMIT) return reply({ error: 'rate' }, 429);
  }
  // Shu raqam yaqinda ariza qoldirgan: qayta saqlamaymiz va jamoani bezovta qilmaymiz
  const dup = await db
    .prepare('SELECT id FROM site_leads WHERE phone = ?1 AND created_at > ?2')
    .bind(lead.phone, t - PHONE_WINDOW)
    .first();
  if (dup) return reply({ ok: true });

  const res = await db
    .prepare(
      `INSERT INTO site_leads (name, phone, business, product, deal, telegram, city, comment, lang, ip_hash, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)`
    )
    .bind(lead.name, lead.phone, lead.business, lead.product, lead.deal, lead.telegram, lead.city, lead.comment, lead.lang, hash, t)
    .run();
  const saved = { ...lead, id: Number(res.meta?.last_row_id) };

  // Guruhga xabar. Javob kutmasin: xato bo'lsa ham ariza bazada qoladi.
  let first = null;
  const send = notifyAdmins(ctx, (T) => leadCard(T, saved), 'business', (msg) => {
    if (!first && msg?.message_id && msg.chat?.id) first = msg;
  })
    .then(() =>
      first
        ? db
            .prepare('UPDATE site_leads SET chat_id = ?1, message_id = ?2 WHERE id = ?3')
            .bind(first.chat.id, first.message_id, saved.id)
            .run()
        : null
    )
    .catch((e) => console.error('lead notify failed:', e));
  if (ctx.exec?.waitUntil) ctx.exec.waitUntil(send);
  else await send;

  return reply({ ok: true, id: saved.id });
}

export async function getLead(db, id) {
  return db.prepare('SELECT * FROM site_leads WHERE id = ?1').bind(id).first();
}

export async function markLeadContacted(db, id, by) {
  await db
    .prepare("UPDATE site_leads SET status = 'contacted', contacted_by = ?1, updated_at = ?2 WHERE id = ?3")
    .bind(by, now(), id)
    .run();
}
