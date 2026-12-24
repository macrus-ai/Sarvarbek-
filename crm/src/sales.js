// Savdo raqamlari: kunlik reja, kutilayotgan tushum va konversiya.
// Guruhga ketadigan hisobot (src/digest.js) bularni ishlatmaydi: u faqat work.js dagi report() dan.

import { businessState, businessStates } from './botdb.js';
import { activityStmt } from './leads.js';
import { bad, ymdOf } from './util.js';
import { OUTCOMES, periodOf } from './work.js';

const MAX_AMOUNT = 10_000_000_000;
export const MAX_PLAN = 500;
export const fmtSum = (n) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} so‘m`;
const dmy = (s) => s.split('-').reverse().join('.');

/* ---------- Kutilayotgan summa ---------- */
export function parseDeal(body) {
  const digits = String(body.amount ?? '').replace(/so[‘’'`ʻ]?m/i, '').replace(/\s/g, '');
  if (!digits) return { amount: null, pay_date: null };
  const amount = /^\d{1,12}$/.test(digits) ? Number(digits) : 0;
  if (!amount || amount > MAX_AMOUNT) throw bad('Summani so‘mda, faqat raqam bilan yozing. Masalan: 199 000');
  const day = String(body.pay_date ?? '').trim();
  if (day && (!/^20\d\d-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)) throw bad('To‘lov sanasi noto‘g‘ri');
  return { amount, pay_date: day || null };
}

// Summa belgilangan mijoz voronkada bo'ladi: aks holda kutilayotgan tushum qayerdan chiqqani ko'rinmaydi
export async function saveDeal(env, l, body, user, at) {
  const db = env.DB;
  const d = parseDeal(body);
  if (d.amount === (l.amount == null ? null : Number(l.amount)) && d.pay_date === (l.pay_date || null)) return { ok: true };
  const text = d.amount ? `Kutilayotgan to‘lov: ${fmtSum(d.amount)}${d.pay_date ? `, ${dmy(d.pay_date)}` : ''}` : 'Kutilayotgan to‘lov olib tashlandi';
  const promote = Boolean(d.amount) && !l.in_pipeline && l.stage !== 'lost';
  await db.batch([
    db
      .prepare('UPDATE leads SET amount = ?1, pay_date = ?2, paid_base = ?3, updated_at = ?4, in_pipeline = MAX(in_pipeline, ?5) WHERE id = ?6')
      .bind(d.amount, d.pay_date, d.amount ? await paidUntil(env, l.bot_tg_id) : null, at, promote ? 1 : 0, l.id),
    activityStmt(db, l.id, 'system', `${text}${promote ? '. Voronkaga qo‘shildi' : ''}`, at, user.tg_id)
  ]);
  return { ok: true };
}

// Botdagi pullik ta'rif qachongacha (pullik bo'lmasa 0)
export async function paidUntil(env, botTgId) {
  const b = botTgId && env.BOT_DB ? await businessState(env.BOT_DB, botTgId) : null;
  return b && b.access_plan === 'paid' ? Number(b.access_until) || 0 : 0;
}
// Summa yozilgandan keyin pullik ta'rif ochilgan yoki uzaytirilgan bo'lsa, to'langan. Keyin yozilgan summa — navbatdagi to'lov.
export const isSettled = (l, b) => Boolean(b) && b.access_plan === 'paid' && Number(b.access_until) > (Number(l.paid_base) || 0);

function money(leads, states, at) {
  const today = ymdOf(at);
  const month = today.slice(0, 7);
  const zero = () => ({ sum: 0, n: 0 });
  const out = { month: zero(), late: zero(), later: zero(), no_date: zero(), items: [] };
  for (const l of leads) {
    if (isSettled(l, states.get(Number(l.bot_tg_id)))) continue;
    const kind = !l.pay_date ? 'no_date' : l.pay_date < today ? 'late' : l.pay_date.slice(0, 7) === month ? 'month' : 'later';
    out[kind].sum += Number(l.amount);
    out[kind].n += 1;
    out.items.push({ id: Number(l.id), name: l.name, owner_id: l.owner_id ? Number(l.owner_id) : null, amount: Number(l.amount), pay_date: l.pay_date, kind });
  }
  out.items.sort((a, b) => (a.pay_date || '9999').localeCompare(b.pay_date || '9999') || b.amount - a.amount);
  out.items = out.items.slice(0, 50);
  return out;
}

/* ---------- Konversiya ---------- */
// Voronka bosqichlari bo'yicha hisoblanmaydi: botdagi biznes birdan "Ro'yxatdan o'tdi"ga tushadi va foiz 100 dan oshib ketardi.
// Ikki alohida yo'l, har qadam oldingisining ichida. Hozirgi holat: davrda boshlangan mijoz bugungacha qayergacha yetgani.
const step = (label, list, prev) => ({ label, n: list.length, pct: prev ? (prev.length ? Math.round((list.length / prev.length) * 100) : null) : null });
function funnel(start, steps) {
  const out = [];
  let list = start;
  let prev = null;
  for (const [label, test] of steps) {
    list = list.filter(test);
    out.push(step(label, list, prev));
    prev = list;
  }
  return out;
}

const ids = (test) => OUTCOMES.filter(test).map((o) => `'${o.id}'`).join(', ');
const TALKED = ids((o) => o.talked);
const POSITIVE = ids((o) => o.promote);
const isPaid = (b, at) => Boolean(b) && b.access_plan === 'paid' && Number(b.access_until) > at;

export async function salesReport(env, user, url, at) {
  const { from, to } = periodOf(url, at);
  const me = user.role === 'admin' ? null : user.tg_id;
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const states = env.BOT_DB ? await businessStates(env.BOT_DB) : new Map();

  const contacted = await all(
    `SELECT l.bot_tg_id, MIN(a.created_at) AS first_at, MAX(a.outcome IN (${TALKED})) AS talked, MAX(a.outcome IN (${POSITIVE})) AS positive
     FROM activities a JOIN leads l ON l.id = a.lead_id
     WHERE a.outcome IS NOT NULL AND a.outcome NOT LIKE 'lost:%' AND (?3 IS NULL OR a.user_id = ?3)
     GROUP BY l.id HAVING MIN(a.created_at) >= ?1 AND MIN(a.created_at) < ?2`,
    from, to, me
  );
  for (const c of contacted) {
    c.b = states.get(Number(c.bot_tg_id));
    // Gaplashgandan keyin botda ro'yxatdan o'tgan bo'lsa, natija belgilanmagan bo'lsa ham qiziqqan
    c.positive = Boolean(Number(c.positive)) || (c.b && Number(c.b.registered_at) > Number(c.first_at));
  }
  const bot = (await all('SELECT bot_tg_id FROM leads WHERE bot_tg_id IS NOT NULL AND (?1 IS NULL OR owner_id = ?1)', me))
    .map((l) => states.get(Number(l.bot_tg_id)))
    .filter((b) => b && Number(b.registered_at) >= from && Number(b.registered_at) < to);

  const deals = await all("SELECT id, name, owner_id, bot_tg_id, amount, pay_date, paid_base FROM leads WHERE amount IS NOT NULL AND in_pipeline = 1 AND stage != 'lost' AND (?1 IS NULL OR owner_id = ?1)", me);
  return {
    money: money(deals, states, at),
    funnels: {
      sales: funnel(contacted, [
        ['Aloqa qilindi', () => true],
        ['Gaplashildi', (c) => Number(c.talked) || c.positive],
        ['Qiziqdi yoki o‘ylaydi', (c) => c.positive],
        ['Botda bor', (c) => c.b],
        ['To‘ladi', (c) => isPaid(c.b, at)]
      ]),
      bot: funnel(bot, [
        ['Ro‘yxatdan o‘tdi', () => true],
        ['Tasdiqlandi', (b) => b.moderation === 'approved' || isPaid(b, at)],
        ['Vazifa joyladi yoki to‘ladi', (b) => Number(b.ads) > 0 || isPaid(b, at)],
        ['To‘ladi', (b) => isPaid(b, at)]
      ])
    }
  };
}

/* ---------- Kunlik reja ---------- */
export async function savePlan(db, body) {
  const n = Number(body?.calls);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PLAN) throw bad(`Reja 0 dan ${MAX_PLAN} gacha bo‘lsin (0: reja yo‘q)`);
  const r = await db.prepare('UPDATE crm_users SET daily_plan = ?1 WHERE tg_id = ?2 AND active = 1').bind(n || null, Number(body.tg_id) || 0).run();
  if (!r.meta.changes) throw bad('Bunday foydalanuvchi yo‘q');
}
