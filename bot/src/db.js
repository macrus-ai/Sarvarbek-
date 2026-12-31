// D1 (SQLite) bazasi bilan ishlash

import { FOLLOWERS, REACH, REELS_REACH } from './constants.js';
import { now } from './util.js';

const USER_FIELDS = [
  'first_name', 'username', 'lang', 'role', 'reg_step', 'name', 'phone', 'company',
  'category', 'platform', 'profile', 'followers', 'niche', 'video_style', 'region', 'registered_at',
  'moderation', 'moderated_by', 'moderated_at', 'reach', 'reels_reach', 'reels_views', 'posts_views',
  'accounts_reached', 'stats_file_id', 'stats_key', 'stats2_file_id', 'stats2_key', 'stats_hidden', 'notify_ads', 'ref', 'ugc_wait_app', 'ugc_wait_at', 'ugc_only', 'edit_step'
];

/* ---------- Foydalanuvchilar ---------- */

export function getUser(db, id) {
  return db.prepare('SELECT * FROM users WHERE tg_id = ?1').bind(id).first();
}

// Foydalanuvchi qatorini yaratadi (yo'q bo'lsa) va Telegram ismi/username ni yangilaydi.
// botId — foydalanuvchi shu botga yozdi (bot orqali kelgan xabar yoki tugma; mini ilovada null).
// Har so'rovda yozmaslik uchun: avval o'qiladi, yozuv faqat yangi foydalanuvchi yoki ism/username/bot
// o'zgargan bo'lsa bajariladi (D1 da yozuv sekin: u asosiy bazaga boradi).
export async function touchUser(db, from, lang, botId = null) {
  const firstName = from.first_name ?? null;
  const username = from.username ?? null;
  const existing = await getUser(db, from.id);
  if (
    existing &&
    (existing.first_name ?? null) === firstName &&
    (existing.username ?? null) === username &&
    (botId == null || Number(existing.bot_id) === botId)
  ) {
    return existing;
  }

  const ts = now();
  await db
    .prepare(
      `INSERT INTO users (tg_id, first_name, username, lang, bot_id, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?6, ?5, ?5)
       ON CONFLICT (tg_id) DO UPDATE SET
         first_name = excluded.first_name,
         username = excluded.username,
         bot_id = COALESCE(excluded.bot_id, users.bot_id),
         updated_at = excluded.updated_at`
    )
    .bind(from.id, firstName, username, lang, ts, botId)
    .run();
  return getUser(db, from.id);
}

export async function updateUser(db, id, fields) {
  const keys = Object.keys(fields).filter((k) => USER_FIELDS.includes(k));
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = ?${i + 1}`).join(', ');
  const values = keys.map((k) => fields[k] ?? null);
  await db
    .prepare(`UPDATE users SET ${sets}, updated_at = ?${keys.length + 1} WHERE tg_id = ?${keys.length + 2}`)
    .bind(...values, now(), id)
    .run();
}

// Referal kodlar bo'yicha hisobot: kod, jami kelganlar, ro'yxatdan o'tganlar, tasdiqlangan blogerlar va bizneslar.
// code berilsa — faqat shu kod.
export async function getRefStats(db, code = null) {
  const res = await db
    .prepare(
      `SELECT ref,
              COUNT(*) AS total,
              SUM(CASE WHEN reg_step = 'done' THEN 1 ELSE 0 END) AS registered,
              SUM(CASE WHEN reg_step = 'done' AND role = 'blogger' AND moderation = 'approved' THEN 1 ELSE 0 END) AS bloggers,
              SUM(CASE WHEN reg_step = 'done' AND role = 'business' AND moderation = 'approved' THEN 1 ELSE 0 END) AS businesses
       FROM users
       WHERE ref IS NOT NULL AND (?1 IS NULL OR ref = ?1)
       GROUP BY ref
       ORDER BY total DESC`
    )
    .bind(code)
    .all();
  return res.results ?? [];
}

// Shu referal kod bilan kelgan foydalanuvchilar (eng yangisi birinchi). Telefon chiqarilmaydi.
export async function listRefUsers(db, code, limit = 30) {
  const res = await db
    .prepare(
      `SELECT tg_id, name, username, role, reg_step, moderation, platform, profile, followers, company, created_at
       FROM users WHERE ref = ?1 ORDER BY created_at DESC LIMIT ?2`
    )
    .bind(code, limit)
    .all();
  return res.results ?? [];
}

/* ---------- Moderatsiya ---------- */

// Qaror faqat holat haqiqatan o'zgarsa yoziladi: ikki moderator bir vaqtda bossa, biri "allaqachon" oladi.
export async function setModeration(db, id, status, moderatorId, ugcOnly = false) {
  const res = await db
    .prepare(
      `UPDATE users SET moderation = ?1, moderated_by = ?2, moderated_at = ?3, updated_at = ?3, ugc_only = ?5
       WHERE tg_id = ?4 AND reg_step = 'done' AND (moderation IS NULL OR moderation != ?1)`
    )
    .bind(status, moderatorId ?? null, now(), id, ugcOnly ? 1 : 0)
    .run();
  return res.meta.changes > 0;
}

// Jamoaga yuborilgan profil kartalari (mod_cards). Bitta batch — bitta so'rov (Cloudflare limiti).
export async function addModCards(db, cards) {
  if (!cards.length) return;
  await db.batch(
    cards.map((c) =>
      db
        .prepare('INSERT OR REPLACE INTO mod_cards (chat_id, message_id, user_id, mode, lang, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(c.chat_id, c.message_id, c.user_id, c.mode, c.lang, now())
    )
  );
}

// Eng yangilari; limit — bitta so'rovda Telegramga juda ko'p murojaat qilinmasin
export async function listModCards(db, userId, limit = 10) {
  const { results } = await db
    .prepare('SELECT * FROM mod_cards WHERE user_id = ?1 ORDER BY created_at DESC, message_id DESC LIMIT ?2')
    .bind(userId, limit)
    .all();
  return results;
}

export async function removeModCards(db, cards) {
  if (!cards.length) return;
  await db.batch(
    cards.map((c) => db.prepare('DELETE FROM mod_cards WHERE chat_id = ?1 AND message_id = ?2').bind(c.chat_id, c.message_id))
  );
}

// Vazifa bo'yicha qaror (holat haqiqatan o'zgarsagina)
export async function setCampaignModeration(db, id, status, moderatorId) {
  const res = await db
    .prepare(
      `UPDATE campaigns SET moderation = ?1, moderated_by = ?2, moderated_at = ?3, updated_at = ?3
       WHERE id = ?4 AND (moderation IS NULL OR moderation != ?1)`
    )
    .bind(status, moderatorId ?? null, now(), id)
    .run();
  return res.meta.changes > 0;
}

export async function listPendingCampaigns(db, limit = 15) {
  const { results } = await db
    .prepare(`${CAMPAIGN_SELECT} WHERE c.moderation = 'pending' AND c.status = 'active' ORDER BY c.created_at, c.id LIMIT ?2`)
    .bind(0, limit)
    .all();
  return results;
}

export async function listPendingUsers(db, limit = 15) {
  const { results } = await db
    .prepare(
      `SELECT * FROM users WHERE moderation = 'pending' AND reg_step = 'done'
       ORDER BY registered_at, tg_id LIMIT ?1`
    )
    .bind(limit)
    .all();
  return results;
}

/* ---------- Sozlamalar ---------- */

export async function getSetting(db, key) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first();
  return row ? row.value : null;
}

export async function setSetting(db, key, value) {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(key, String(value), now())
    .run();
}

/* ---------- Reklama vazifalari (jadvalda: campaigns) ---------- */

// ?1 — ko'rayotgan foydalanuvchi (uning so'rovi holatini qo'shish uchun)
const CAMPAIGN_SELECT = `
  SELECT c.*, u.company AS business_name,
    (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'accepted') AS accepted,
    (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'pending') AS pending,
    (SELECT a.status FROM applications a WHERE a.campaign_id = c.id AND a.blogger_id = ?1) AS my_status
  FROM campaigns c
  JOIN users u ON u.tg_id = c.business_id`;

const CAMPAIGN_ORDER = {
  new: 'c.created_at DESC, c.id DESC',
  value: 'c.value DESC, c.created_at DESC, c.id DESC'
};

// region: shu hudud uchun (hududlaridan biri shu bo'lgan) vazifalar va butun O'zbekiston uchun vazifalar ('all')
export async function listActiveCampaigns(db, { viewerId, category, platform, region, sort = 'new' }) {
  const where = ["c.status = 'active'", "c.moderation = 'approved'"];
  const args = [viewerId];
  // category — tur id'lari ro'yxati (bitta tur yoki butun soha)
  if (category?.length) {
    const marks = category.map((c) => {
      args.push(c);
      return `?${args.length}`;
    });
    where.push(`c.category IN (${marks.join(',')})`);
  }
  if (platform) {
    args.push(platform);
    // UGC'da platforma "biznes videoni qayerda ishlatadi" degani: bloger filtri uni yashirmaydi
    where.push(`(c.content_mode = 'ugc' OR instr(',' || c.platforms || ',', ',' || ?${args.length} || ',') > 0)`);
  }
  if (region) {
    args.push(region);
    where.push(`(c.region = 'all' OR instr(',' || c.region || ',', ',' || ?${args.length} || ',') > 0)`);
  }
  const order = CAMPAIGN_ORDER[sort] || CAMPAIGN_ORDER.new;
  const { results } = await db
    .prepare(`${CAMPAIGN_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 300`)
    .bind(...args)
    .all();
  return results;
}

export function getCampaign(db, id, viewerId) {
  return db.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?2`).bind(viewerId, id).first();
}

export async function listBusinessCampaigns(db, businessId) {
  const { results } = await db
    .prepare(`${CAMPAIGN_SELECT} WHERE c.business_id = ?1 ORDER BY (c.status = 'active') DESC, c.created_at DESC, c.id DESC LIMIT 200`)
    .bind(businessId)
    .all();
  return results;
}

export function countActiveCampaigns(db, businessId) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM campaigns WHERE business_id = ?1 AND status = 'active'")
    .bind(businessId)
    .first('n');
}

export async function createCampaign(db, businessId, c) {
  const ts = now();
  const row = await db
    .prepare(
      `INSERT INTO campaigns
         (business_id, title, category, value, platforms, format, min_followers, days, slots, city, description,
          region, moderation, status, created_at, updated_at, min_views, deal_type, content_mode, usage_months, ads_allowed, video_spec)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'active', ?14, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
       RETURNING id`
    )
    .bind(
      businessId, c.title, c.category, c.value, c.platforms.join(','), c.format,
      c.minFollowers, c.days, c.slots, c.city || null, c.description || null, c.region || 'all',
      c.moderation || 'pending', ts, c.minViews || 0, c.dealType || 'barter',
      c.contentMode === 'ugc' ? 'ugc' : 'post', c.usageMonths || 0, c.adsAllowed ? 1 : 0,
      c.contentMode === 'ugc' && c.videoSpec ? JSON.stringify(c.videoSpec) : ''
    )
    .first();
  return row.id;
}

export async function setCampaignStatus(db, id, businessId, status) {
  const res = await db
    .prepare('UPDATE campaigns SET status = ?1, updated_at = ?2 WHERE id = ?3 AND business_id = ?4')
    .bind(status, now(), id, businessId)
    .run();
  return res.meta.changes;
}

export function closeBusinessCampaigns(db, businessId) {
  return db
    .prepare("UPDATE campaigns SET status = 'closed', updated_at = ?1 WHERE business_id = ?2 AND status = 'active'")
    .bind(now(), businessId)
    .run();
}

/* ---------- So'rovlar ---------- */

// Takroriy so'rov bo'lsa null qaytaradi
export function insertApplication(db, campaignId, bloggerId, message) {
  const ts = now();
  return db
    .prepare(
      `INSERT OR IGNORE INTO applications (campaign_id, blogger_id, message, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, 'pending', ?4, ?4)
       RETURNING id`
    )
    .bind(campaignId, bloggerId, message || null, ts)
    .first();
}

export function getApplicationFull(db, id) {
  return db
    .prepare(
      `SELECT a.*, c.title, c.deal_type, c.content_mode, c.usage_months, c.ads_allowed, c.video_spec, c.value, c.business_id, c.slots, c.format, c.status AS campaign_status,
         (SELECT COUNT(*) FROM applications h WHERE h.blogger_id = a.blogger_id AND h.result_status = 'confirmed' AND h.case_hidden = 0) AS done_count,
         (SELECT ROUND(AVG(h.rating), 1) FROM applications h WHERE h.blogger_id = a.blogger_id AND h.result_status = 'confirmed' AND h.case_hidden = 0) AS avg_rating,
         b.name AS business_contact, b.company, b.phone AS business_phone, b.username AS business_username, b.lang AS business_lang,
         g.name AS blogger_name, g.phone AS blogger_phone, g.username AS blogger_username, g.lang AS blogger_lang,
         g.platform, g.profile, g.followers, g.niche, g.video_style, g.region, g.reach, g.reels_reach, g.reels_views, g.posts_views,
         g.accounts_reached,
         CASE WHEN g.stats_hidden = 0 THEN g.stats_file_id END AS stats_file_id,
         CASE WHEN g.stats_hidden = 0 THEN g.stats2_file_id END AS stats2_file_id,
         CASE WHEN g.stats_hidden = 0 THEN g.stats2_key END AS stats2_key
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       JOIN users g ON g.tg_id = a.blogger_id
       WHERE a.id = ?1`
    )
    .bind(id)
    .first();
}

// Faqat kampaniya egasi va faqat "pending" holatdagi so'rov uchun ishlaydi.
// Qabul qilishda bo'sh o'rin borligi ham shu yerda tekshiriladi.
export async function decideApplication(db, id, businessId, status) {
  const res = await db
    .prepare(
      `UPDATE applications SET status = ?1, updated_at = ?2, accepted_at = CASE WHEN ?1 = 'accepted' THEN ?2 END
       WHERE id = ?3 AND status = 'pending'
         AND campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?4)
         AND (?1 = 'rejected' OR
           (SELECT COUNT(*) FROM applications a2 WHERE a2.campaign_id = applications.campaign_id AND a2.status = 'accepted')
             < (SELECT c.slots FROM campaigns c WHERE c.id = applications.campaign_id))`
    )
    .bind(status, now(), id, businessId)
    .run();
  return res.meta.changes;
}

/* ---------- Xavfsiz barter: natija (src/results.js) ---------- */

// Bloger natijani yuboradi yoki qayta yuboradi. Faqat o'z, qabul qilingan va hali tasdiqlanmagan so'rovi uchun.
// Natija — post havolasi (postUrl) yoki UGC video fayli (fileId, fileKind): oxirgi yuborilgani qoladi, ikkinchisi tozalanadi.
export async function saveResult(db, id, bloggerId, { postUrl = null, views, note, fileId = null, fileKind = null }) {
  const res = await db
    .prepare(
      `UPDATE applications SET result_status = 'submitted', post_url = ?1, result_views = ?2, result_note = ?3,
         result_at = ?4, dispute_note = NULL, updated_at = ?4, result_file_id = ?7, result_file_kind = ?8
       WHERE id = ?5 AND blogger_id = ?6 AND status = 'accepted'
         AND (result_status IS NULL OR result_status IN ('submitted', 'disputed'))`
    )
    .bind(postUrl, views ?? null, note || null, now(), id, bloggerId, fileId, fileId ? fileKind : null)
    .run();
  return res.meta.changes > 0;
}

// Blogerning hali tasdiqlanmagan UGC so'rovlari (src/ugcvideo.js): avval firstId (bloger tugmasini bosgan so'rov,
// ro'yxat chegarasidan chiqib qolmasin), keyin video kutayotganlari (hali yuborilmagan yoki tuzatish so'ralgan),
// oxirida biznes tekshirayotganlari.
export async function listUgcOpen(db, bloggerId, firstId = null, limit = 6) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.result_status, c.title, b.company
         FROM applications a
         JOIN campaigns c ON c.id = a.campaign_id
         JOIN users b ON b.tg_id = c.business_id
        WHERE a.blogger_id = ?1 AND a.status = 'accepted' AND c.content_mode = 'ugc'
          AND (a.result_status IS NULL OR a.result_status IN ('submitted', 'disputed'))
        ORDER BY (a.id = ?3) DESC, (a.result_status IS NULL OR a.result_status = 'disputed') DESC, a.accepted_at DESC, a.id DESC
        LIMIT ?2`
    )
    .bind(bloggerId, limit, firstId ?? 0)
    .all();
  return results;
}

// Bloger biznes ustidan shikoyat qiladi. Faqat o'z, qabul qilingan, natijasi tasdiqlanmagan so'rovi uchun, bir marta.
export async function saveComplaint(db, id, bloggerId, { reason, note }) {
  const res = await db
    .prepare(
      `UPDATE applications SET complaint_reason = ?1, complaint_note = ?2, complaint_at = ?3, updated_at = ?3
       WHERE id = ?4 AND blogger_id = ?5 AND status = 'accepted' AND complaint_at IS NULL
         AND (result_status IS NULL OR result_status <> 'confirmed')`
    )
    .bind(reason, note || null, now(), id, bloggerId)
    .run();
  return res.meta.changes > 0;
}

// Biznes natija bo'yicha qaror qiladi: 'confirmed' yoki 'disputed'. Faqat yuborilgan natija uchun.
export async function decideResult(db, id, businessId, status, { review = null, rating = null, note = null } = {}) {
  const ts = now();
  const res = await db
    .prepare(
      `UPDATE applications SET result_status = ?1,
         confirmed_at = CASE WHEN ?1 = 'confirmed' THEN ?2 ELSE NULL END,
         review = CASE WHEN ?1 = 'confirmed' THEN ?3 ELSE review END,
         rating = CASE WHEN ?1 = 'confirmed' THEN ?4 ELSE rating END,
         dispute_note = CASE WHEN ?1 = 'disputed' THEN ?5 ELSE NULL END,
         updated_at = ?2
       WHERE id = ?6 AND status = 'accepted' AND result_status = 'submitted'
         AND campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?7)`
    )
    .bind(status, ts, review, rating, note, id, businessId)
    .run();
  return res.meta.changes > 0;
}

// Tasdiqlangan natijaga biznes keyinroq fikr va baho qo'shadi (yoki o'zgartiradi)
export async function saveReview(db, id, businessId, { review, rating }) {
  const res = await db
    .prepare(
      `UPDATE applications SET review = ?1, rating = ?2, updated_at = ?3
       WHERE id = ?4 AND result_status = 'confirmed'
         AND campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?5)`
    )
    .bind(review, rating, now(), id, businessId)
    .run();
  return res.meta.changes > 0;
}

export async function setCaseHidden(db, id, hidden) {
  const res = await db
    .prepare("UPDATE applications SET case_hidden = ?1 WHERE id = ?2 AND result_status = 'confirmed' AND case_hidden != ?1")
    .bind(hidden ? 1 : 0, id)
    .run();
  return res.meta.changes > 0;
}

// Saytdagi keys sahifasi uchun biznesning ochiq id'si. Yo'q bo'lsa yaratiladi.
export async function ensurePublicId(db, businessId, makeId) {
  const row = await db.prepare('SELECT public_id FROM users WHERE tg_id = ?1').bind(businessId).first();
  if (!row) return null;
  if (row.public_id) return row.public_id;
  for (let i = 0; i < 5; i += 1) {
    const id = makeId();
    try {
      const res = await db
        .prepare('UPDATE users SET public_id = ?1 WHERE tg_id = ?2 AND public_id IS NULL')
        .bind(id, businessId)
        .run();
      if (res.meta.changes > 0) return id;
      // Boshqa so'rov bir vaqtda yaratib qo'ygan
      return (await db.prepare('SELECT public_id FROM users WHERE tg_id = ?1').bind(businessId).first('public_id')) || null;
    } catch (e) {
      // Juda kam holat: shu id band (UNIQUE). Boshqasini sinaymiz.
      if (!/unique/i.test(String(e?.message))) throw e;
    }
  }
  throw new Error('public id collision');
}

// Saytda ko'rinadigan keyslar: tasdiqlangan, yashirilmagan natija; biznes va vazifa tasdiqlangan
const CASE_WHERE = `a.result_status = 'confirmed' AND a.case_hidden = 0
  AND b.moderation = 'approved' AND b.public_id IS NOT NULL AND c.moderation = 'approved'
  AND c.content_mode = 'post'`;

// Keyslari bor bizneslar ro'yxati (eng so'nggi keys birinchi)
export async function listCaseBusinesses(db, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT b.public_id, b.company, b.category, b.region,
         COUNT(*) AS cases,
         COUNT(DISTINCT a.campaign_id) AS campaigns,
         COUNT(DISTINCT a.blogger_id) AS bloggers,
         COALESCE(SUM(a.result_views), 0) AS views,
         MAX(a.confirmed_at) AS last_at,
         (SELECT c2.id FROM campaigns c2 JOIN applications a2 ON a2.campaign_id = c2.id
           WHERE c2.business_id = b.tg_id AND a2.result_status = 'confirmed' AND a2.case_hidden = 0 AND c2.content_mode = 'post'
             AND c2.image_key IS NOT NULL AND c2.image_file_id IS NOT NULL
           ORDER BY a2.confirmed_at DESC LIMIT 1) AS cover_id
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       WHERE ${CASE_WHERE}
       GROUP BY b.tg_id
       ORDER BY last_at DESC
       LIMIT ?1`
    )
    .bind(limit)
    .all();
  return results;
}

export function getCaseBusiness(db, publicId) {
  return db
    .prepare("SELECT tg_id, public_id, company, category, region FROM users WHERE public_id = ?1 AND role = 'business' AND moderation = 'approved'")
    .bind(publicId)
    .first();
}

// Biznesning tasdiqlangan reklama vazifalari (natijasi bormi-yo'qmi, hammasi)
export async function listCaseCampaigns(db, businessId) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.title, c.category, c.value, c.deal_type, c.platforms, c.format, c.region, c.city, c.status,
         c.image_file_id, c.image_key, c.created_at,
         (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'accepted') AS accepted
       FROM campaigns c
       WHERE c.business_id = ?1 AND c.moderation = 'approved' AND c.content_mode = 'post'
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 100`
    )
    .bind(businessId)
    .all();
  return results;
}

// Biznesning saytda ko'rinadigan natijalari (bloger telefoni va Telegrami olinmaydi)
export async function listCaseResults(db, businessId) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.campaign_id, a.post_url, a.result_views, a.result_note, a.review, a.rating, a.confirmed_at,
         g.name AS blogger_name, g.platform, g.profile, g.followers
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       JOIN users g ON g.tg_id = a.blogger_id
       WHERE c.business_id = ?1 AND ${CASE_WHERE}
       ORDER BY a.confirmed_at DESC, a.id DESC
       LIMIT 500`
    )
    .bind(businessId)
    .all();
  return results;
}

// Tasdiqlangan natijalar (admin /korishlar ro'yxati): eng so'nggisi birinchi, saytdan yashirilganlari ham
export async function listConfirmedResults(db, limit = 30) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.post_url, a.result_views, a.case_hidden, b.company, g.name AS blogger_name
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       JOIN users g ON g.tg_id = a.blogger_id
       WHERE a.result_status = 'confirmed' AND c.content_mode = 'post'
       ORDER BY a.confirmed_at DESC, a.id DESC
       LIMIT ?1`
    )
    .bind(limit)
    .all();
  return results;
}

// Admin tasdiqlangan keysning ko'rishlar sonini yangilaydi (saytdagi raqam shundan olinadi)
export async function setResultViews(db, id, views) {
  const res = await db
    .prepare("UPDATE applications SET result_views = ?1 WHERE id = ?2 AND result_status = 'confirmed'")
    .bind(views, id)
    .run();
  return res.meta.changes > 0;
}

export function setApplicationNotify(db, id, chatId, messageId) {
  return db
    .prepare('UPDATE applications SET notify_chat_id = ?1, notify_message_id = ?2 WHERE id = ?3')
    .bind(chatId, messageId, id)
    .run();
}

// Blogerning so'rovlari. Biznes bilan aloqa ma'lumotlari faqat qabul qilinganda beriladi.
// Rasmni qo'yadi yoki (image = null) olib tashlaydi. Faqat vazifa egasi uchun ishlaydi.
export async function setCampaignImage(db, id, businessId, image) {
  const res = await db
    .prepare('UPDATE campaigns SET image_file_id = ?1, image_thumb_id = ?2, image_key = ?3, updated_at = ?4 WHERE id = ?5 AND business_id = ?6')
    .bind(image?.fileId ?? null, image?.thumbId ?? null, image?.key ?? null, now(), id, businessId)
    .run();
  return res.meta.changes > 0;
}

export async function listBloggerApplications(db, bloggerId) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.status, a.message, a.created_at, a.updated_at, a.complaint_reason, a.complaint_at,
         a.result_status, a.post_url, a.result_file_id, a.result_views, a.result_note, a.dispute_note, a.review, a.rating,
         c.id AS campaign_id, c.title, c.value, c.deal_type, c.content_mode, c.usage_months, c.ads_allowed, c.video_spec, c.format, c.days, c.city, c.region, c.status AS campaign_status,
         c.image_file_id, c.image_key,
         b.company,
         CASE WHEN a.status = 'accepted' THEN b.name END AS contact_name,
         CASE WHEN a.status = 'accepted' THEN b.phone END AS contact_phone,
         CASE WHEN a.status = 'accepted' THEN b.username END AS contact_username
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       WHERE a.blogger_id = ?1
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT 200`
    )
    .bind(bloggerId)
    .all();
  return results;
}

// Biznesga kelgan so'rovlar. Bloger telefoni faqat qabul qilinganda beriladi.
export async function listBusinessRequests(db, businessId) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.status, a.message, a.created_at,
         a.result_status, a.post_url, a.result_file_id, a.result_views, a.result_note, a.dispute_note, a.review, a.rating,
         c.id AS campaign_id, c.title, c.content_mode,
         (SELECT COUNT(*) FROM applications h WHERE h.blogger_id = a.blogger_id AND h.result_status = 'confirmed' AND h.case_hidden = 0) AS done_count,
         (SELECT ROUND(AVG(h.rating), 1) FROM applications h WHERE h.blogger_id = a.blogger_id AND h.result_status = 'confirmed' AND h.case_hidden = 0) AS avg_rating,
         g.tg_id AS blogger_id, g.name, g.platform, g.profile, g.followers, g.niche, g.video_style, g.region,
         g.reach, g.reels_reach, g.reels_views, g.posts_views, g.accounts_reached,
         CASE WHEN g.stats_hidden = 0 AND g.stats_file_id IS NOT NULL THEN g.stats_key END AS stats_key,
         CASE WHEN g.stats_hidden = 0 AND g.stats2_file_id IS NOT NULL THEN g.stats2_key END AS stats2_key,
         CASE WHEN a.status = 'accepted' THEN g.username END AS username,
         CASE WHEN a.status = 'accepted' THEN g.phone END AS phone
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users g ON g.tg_id = a.blogger_id
       WHERE c.business_id = ?1
       ORDER BY (a.status = 'pending' OR a.result_status = 'submitted') DESC, (g.stats_hidden = 0 AND g.stats_file_id IS NOT NULL) DESC, a.created_at DESC, a.id DESC
       LIMIT 300`
    )
    .bind(businessId)
    .all();
  return results;
}

export function getStats(db) {
  return db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE role = 'business' AND reg_step = 'done') AS businesses,
         (SELECT COUNT(*) FROM users WHERE role = 'blogger' AND reg_step = 'done') AS bloggers,
         (SELECT COUNT(*) FROM campaigns WHERE status = 'active') AS active,
         (SELECT COUNT(*) FROM applications) AS applications,
         (SELECT COUNT(*) FROM applications WHERE status = 'accepted') AS accepted,
         (SELECT COUNT(*) FROM users WHERE moderation = 'pending' AND reg_step = 'done') AS pending,
         (SELECT COUNT(*) FROM campaigns WHERE moderation = 'pending' AND status = 'active') AS pending_ads`
    )
    .first();
}

/* ---------- Ma'lumotlarni o'chirish va moderatsiya ---------- */

// Foydalanuvchining barcha ma'lumotlari: profili, kampaniyalari va so'rovlari
export async function deleteUserData(db, id) {
  await db
    .prepare('DELETE FROM applications WHERE blogger_id = ?1 OR campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?1)')
    .bind(id)
    .run();
  await db.prepare('DELETE FROM ad_broadcasts WHERE campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?1)').bind(id).run();
  await db.prepare('DELETE FROM campaigns WHERE business_id = ?1').bind(id).run();
  await db.prepare('DELETE FROM business_claims WHERE business_id = ?1').bind(id).run();
  await db.prepare('DELETE FROM blogger_reviews WHERE user_id = ?1').bind(id).run();
  await db.prepare('DELETE FROM users WHERE tg_id = ?1').bind(id).run();
}

/* ---------- Yangi vazifa haqida blogerlarga xabar (src/broadcast.js) ---------- */

// Vazifa tasdiqlanganda navbatga qo'yiladi. Bir vazifa faqat bir marta (qayta ochilsa ham takrorlanmaydi).
export function enqueueAdBroadcast(db, campaignId) {
  return db
    .prepare('INSERT OR IGNORE INTO ad_broadcasts (campaign_id, created_at) VALUES (?1, ?2)')
    .bind(campaignId, now())
    .run();
}

export async function openAdBroadcasts(db, limit) {
  const { results } = await db
    .prepare('SELECT * FROM ad_broadcasts WHERE done_at IS NULL ORDER BY created_at, campaign_id LIMIT ?1')
    .bind(limit)
    .all();
  return results;
}

// Obunachilar oralig'ining yuqori chegarasi (services.js dagi followersOk bilan bir xil qoida):
// oraliq noma'lum yoki chegarasiz ('100000+') bo'lsa — talabga mos deb hisoblanadi.
const FOLLOWERS_MAX_SQL = `(CASE u.followers ${FOLLOWERS.map((f) => `WHEN '${f.id}' THEN ${f.max ?? 'NULL'}`).join(' ')} ELSE NULL END)`;

// O'rtacha ko'rishlar oralig'ining yuqori chegarasi (services.js dagi viewsOk bilan bir xil qoida):
// -1 — ko'rishlar kiritilmagan (talab bo'lsa mos emas), NULL — chegarasiz ('50000+').
const rangeMaxSql = (col, list) =>
  `CASE ${col} ${list.map((r) => `WHEN '${r.id}' THEN ${r.max ?? 'NULL'}`).join(' ')} ELSE -1 END`;
const VIEWS_MAX_SQL = `(CASE WHEN u.platform = 'Instagram' THEN (${rangeMaxSql('COALESCE(u.reels_views, u.reels_reach)', REELS_REACH)}) ELSE (${rangeMaxSql('u.reach', REACH)}) END)`;

// Vazifaga mos keyingi blogerlar (tg_id bo'yicha, afterId dan keyin):
// tasdiqlangan, xabarlarni o'chirmagan, platformasi vazifada bor, auditoriya hududi vazifa hududlaridan biri
// (yoki vazifa butun O'zbekiston uchun), obunachilari yetadi va hali so'rov yubormagan.
// botId — hozirgi bot: unga hali yozmagan (eski botdagi) blogerlarga bot xabar yubora olmaydi.
export async function adBroadcastTargets(db, c, afterId, limit, botId) {
  const { results } = await db
    .prepare(
      `SELECT u.tg_id, u.lang FROM users u
       WHERE u.role = 'blogger' AND u.reg_step = 'done' AND u.moderation = 'approved' AND u.notify_ads = 1
         AND (?9 = 'ugc' OR u.ugc_only = 0)
         AND u.bot_id = ?7
         AND u.tg_id > ?1
         AND (?9 = 'ugc' OR instr(',' || ?2 || ',', ',' || u.platform || ',') > 0)
         AND (?3 = 'all' OR instr(',' || ?3 || ',', ',' || u.region || ',') > 0)
         AND (?4 <= 0 OR ${FOLLOWERS_MAX_SQL} IS NULL OR ${FOLLOWERS_MAX_SQL} > ?4)
         AND (?8 <= 0 OR ${VIEWS_MAX_SQL} IS NULL OR ${VIEWS_MAX_SQL} > ?8)
         AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.campaign_id = ?5 AND a.blogger_id = u.tg_id)
       ORDER BY u.tg_id
       LIMIT ?6`
    )
    .bind(afterId, String(c.platforms || ''), c.region || 'all', Number(c.min_followers) || 0, c.id, limit, botId, Number(c.min_views) || 0, c.content_mode === 'ugc' ? 'ugc' : 'post')
    .all();
  return results;
}

// Navbatni oldinga suradi. done: true — bu vazifa bo'yicha xabarlar tugadi.
export function advanceAdBroadcast(db, campaignId, lastId, sent, done) {
  return db
    .prepare(
      `UPDATE ad_broadcasts SET last_tg_id = MAX(last_tg_id, ?1), sent = sent + ?2,
         done_at = CASE WHEN ?3 THEN ?4 ELSE done_at END
       WHERE campaign_id = ?5`
    )
    .bind(lastId, sent, done ? 1 : 0, now(), campaignId)
    .run();
}

// Yangi tasdiqlangan blogerga mos hozir ochiq vazifalar (eng yangisi birinchi): faol, tasdiqlangan,
// o'rinlari to'lmagan, platformasi va hududi mos, bloger hali so'rov yubormagan. Obunachilar talabi
// services.js dagi followersOk bilan tekshiriladi. Shu blogerga cron baribir yetib boradigan vazifalar
// (navbati ochiq, bloger hali navbatda oldinda) chiqarib tashlanadi: bir vazifa ikki marta kelmasin.
export async function openAdsForBlogger(db, u) {
  const { results } = await db
    .prepare(
      `SELECT c.*, biz.company AS business_name FROM campaigns c
       JOIN users biz ON biz.tg_id = c.business_id
       WHERE c.status = 'active' AND c.moderation = 'approved'
         AND (c.content_mode = 'ugc' OR instr(',' || c.platforms || ',', ',' || ?2 || ',') > 0)
         AND (?4 = 0 OR c.content_mode = 'ugc')
         AND (c.region = 'all' OR instr(',' || c.region || ',', ',' || ?3 || ',') > 0)
         AND (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'accepted') < c.slots
         AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.campaign_id = c.id AND a.blogger_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM ad_broadcasts b WHERE b.campaign_id = c.id AND b.done_at IS NULL AND b.last_tg_id < ?1)
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 100`
    )
    .bind(u.tg_id, String(u.platform || ''), String(u.region || ''), u.ugc_only ? 1 : 0)
    .all();
  return results;
}

// Botni bloklagan blogerlarga boshqa yuborilmaydi
export function disableAdNotifications(db, ids) {
  if (!ids.length) return null;
  const marks = ids.map((_, i) => `?${i + 1}`).join(', ');
  return db.prepare(`UPDATE users SET notify_ads = 0 WHERE tg_id IN (${marks})`).bind(...ids).run();
}

// Admin kampaniyani yopadi (egasidan qat'i nazar). Yopilgan kampaniyani qaytaradi.
// Admin vazifani tahrirlaydi (holat va moderatsiya o'zgarmaydi; rasm alohida: setCampaignImage)
export async function updateCampaignByAdmin(db, id, c) {
  const res = await db
    .prepare(
      `UPDATE campaigns SET title = ?1, category = ?2, value = ?3, platforms = ?4, format = ?5, min_followers = ?6,
         days = ?7, slots = ?8, city = ?9, description = ?10, region = ?11, updated_at = ?12, min_views = ?14, deal_type = ?15,
         usage_months = CASE WHEN content_mode = 'ugc' THEN ?16 ELSE 0 END,
         ads_allowed = CASE WHEN content_mode = 'ugc' THEN ?17 ELSE 0 END,
         video_spec = CASE WHEN content_mode = 'ugc' THEN ?18 ELSE '' END
       WHERE id = ?13`
    )
    .bind(
      c.title, c.category, c.value, c.platforms.join(','), c.format, c.minFollowers, c.days, c.slots,
      c.city || null, c.description || null, c.region || 'all', now(), id, c.minViews || 0, c.dealType || 'barter',
      c.usageMonths || 0, c.adsAllowed ? 1 : 0, c.videoSpec ? JSON.stringify(c.videoSpec) : ''
    )
    .run();
  return res.meta.changes;
}

// Barcha o'rinlar qabul qilingan bo'lsa, vazifani yopadi. 1 qaytsa — aynan shu chaqiruv yopdi.
export async function closeCampaignIfFull(db, id) {
  const res = await db
    .prepare(
      `UPDATE campaigns SET status = 'closed', updated_at = ?1
       WHERE id = ?2 AND status = 'active'
         AND (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = campaigns.id AND a.status = 'accepted') >= slots`
    )
    .bind(now(), id)
    .run();
  return res.meta.changes;
}

export async function closeCampaignByAdmin(db, id) {
  const res = await db
    .prepare("UPDATE campaigns SET status = 'closed', updated_at = ?1 WHERE id = ?2 AND status = 'active'")
    .bind(now(), id)
    .run();
  const row = await db
    .prepare('SELECT c.id, c.title, c.business_id, u.lang AS business_lang FROM campaigns c JOIN users u ON u.tg_id = c.business_id WHERE c.id = ?1')
    .bind(id)
    .first();
  return { changed: res.meta.changes > 0, campaign: row };
}

// Video uslubini faqat hali belgilanmagan bo'lsa yozadi (moderator yoki bloger qo'ygani ustidan yozilmaydi)
export const setVideoStyleOnce = (db, tgId, style) =>
  db.prepare('UPDATE users SET video_style = ?1 WHERE tg_id = ?2 AND video_style IS NULL').bind(style, tgId).run();
