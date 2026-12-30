// Bot bazasini (ovoza-db, binding BOT_DB) o'qish. CRM bot bazasiga HECH QACHON yozmaydi:
// bot bazasiga boradigan hamma so'rov shu faylda va faqat SELECT (test/botdb.test.js buni tekshiradi).

import { DAY, now } from './util.js';

export const TRIAL_ENDING_DAYS = 3;

const BUSINESS_COLS = `u.tg_id, u.username, u.first_name, u.name, u.phone, u.company, u.category, u.region, u.ref,
  u.moderation, u.access_plan, u.access_from, u.access_until, u.access_ads, u.registered_at, u.created_at, u.managed_by`;

// Ro'yxatdan o'tgan yangi bizneslar (registered_at > since), eski -> yangi
export async function newBusinesses(botDb, since, limit = 100) {
  const { results } = await botDb
    .prepare(
      `SELECT ${BUSINESS_COLS} FROM users u
       WHERE u.role = 'business' AND u.registered_at IS NOT NULL AND u.registered_at > ?1
       ORDER BY u.registered_at LIMIT ?2`
    )
    .bind(since, limit)
    .all();
  return results;
}

// Hamma bizneslarning ta'rif holati va vazifalar soni (rad etilgan vazifa hisoblanmaydi)
export async function businessStates(botDb) {
  const { results } = await botDb
    .prepare(
      `SELECT ${BUSINESS_COLS},
         (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id AND COALESCE(c.moderation, 'approved') != 'rejected') AS ads,
         (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id AND c.status = 'active' AND COALESCE(c.moderation, 'approved') = 'approved') AS active_ads
       FROM users u WHERE u.role = 'business' AND u.registered_at IS NOT NULL`
    )
    .all();
  return new Map(results.map((r) => [Number(r.tg_id), r]));
}

export async function businessState(botDb, tgId) {
  return botDb
    .prepare(
      `SELECT ${BUSINESS_COLS},
         (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id AND COALESCE(c.moderation, 'approved') != 'rejected') AS ads,
         (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id AND c.status = 'active' AND COALESCE(c.moderation, 'approved') = 'approved') AS active_ads
       FROM users u WHERE u.tg_id = ?1 AND u.role = 'business'`
    )
    .bind(tgId)
    .first();
}

// Har biznesning birinchi vazifasi qachon tasdiqlangan (yopilgani ham kiradi). Juda eski vazifada tasdiq vaqti yo'q
export async function firstApprovals(botDb) {
  const { results } = await botDb
    .prepare("SELECT business_id, MIN(COALESCE(moderated_at, created_at)) AS at FROM campaigns WHERE moderation = 'approved' GROUP BY business_id")
    .all();
  return new Map(results.map((r) => [Number(r.business_id), Number(r.at)]));
}

// Operatorga avtomatik yuborsa bo'ladigan biznes: tasdiqlangan, pullik ta'rifi bo'lmagan va bog'lanish yo'li bor
export const canDistribute = (b) => b?.access_plan === 'trial' && b.moderation === 'approved' && Boolean(b.phone || b.username);

// Kirish oynasida @username: faqat CRM foydalanuvchilari (5 tagacha) ichidan, tg_id (asosiy kalit) bo'yicha.
// Butun users jadvalini o'qimaydi, shuning uchun kirish oynasi orqali bot bazasining kunlik limitini tugatib bo'lmaydi.
export async function tgIdByUsername(botDb, username, crmIds) {
  const ids = crmIds.map(Number).filter(Boolean).slice(0, 20);
  if (!ids.length) return null;
  const row = await botDb
    .prepare(`SELECT tg_id FROM users WHERE tg_id IN (${ids.map((_, i) => `?${i + 2}`).join(', ')}) AND lower(username) = ?1`)
    .bind(String(username).toLowerCase(), ...ids)
    .first();
  return row ? Number(row.tg_id) : null;
}

// Bot holatidan voronka bosqichi:
//   registered — ro'yxatdan o'tdi (moderatsiyada yoki sinovda, hali vazifa yo'q)
//   active     — sinovda va kamida bitta vazifa joyladi
//   ending     — sinov 3 kun ichida tugaydi yoki tugagan; pullik ta'rif tugagan
//   paid       — pullik ta'rif amalda
export function derivedStage(b, at = now()) {
  if (!b) return null;
  const until = Number(b.access_until) || 0;
  if (b.access_plan === 'paid') return until > at ? 'paid' : 'ending';
  if (b.access_plan === 'trial') {
    if (until && until - at <= TRIAL_ENDING_DAYS * DAY) return 'ending';
    return Number(b.ads) > 0 ? 'active' : 'registered';
  }
  return 'registered';
}

// Kartada ko'rsatiladigan qisqa holat
export function accessInfo(b, at = now()) {
  if (!b) return null;
  const until = Number(b.access_until) || null;
  const daysLeft = until ? Math.ceil((until - at) / DAY) : null;
  return {
    tg_id: Number(b.tg_id),
    username: b.username || null,
    moderation: b.moderation || null,
    plan: b.access_plan || null,
    until,
    days_left: daysLeft,
    ads: Number(b.ads) || 0,
    active_ads: Number(b.active_ads) || 0,
    ref: b.ref || null,
    registered_at: Number(b.registered_at) || null
  };
}
