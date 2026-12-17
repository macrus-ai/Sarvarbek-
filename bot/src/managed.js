// Jamoa admin paneldan kiritgan bizneslar (botga hali yozmagan, uni jamoa boshqaradi):
//   1. Admin biznesni va uning vazifasini kiritadi (tasdiqlangan holda; biznesning roziligi majburiy).
//   2. Blogerning so'rovi va natijasi vazifalar guruhiga (yoki adminlarga) keladi. Guruhdagi tugma yoki
//      admin panel orqali jamoa biznes nomidan javob beradi.
//   3. Admin bir martalik havola beradi. Biznes uni botda ochib tasdiqlasa, profil, vazifalar va so'rovlar
//      uning Telegramiga o'tadi va oddiy biznesga aylanadi.

import { isCategory } from './constants.js';
import { getApplicationFull, getUser } from './db.js';
import { tr } from './i18n.js';
import { decideResultBy } from './results.js';
import { AppError, decide, homeKeyboard, sendMenuKeyboard, notifyAdmins } from './services.js';
import { sha256Hex } from './telegram.js';
import { MANAGED_BASE, botIdOf, isManagedId, normalizePhone, now } from './util.js';

const CLAIM_TTL = 7 * 24 * 3600;
export const CLAIM_TOKEN_RE = /^[0-9a-f]{32}$/;

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const randomHex = (bytes) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

// Tasodifiy ichki id: o'chirilgan biznesning id'si qayta ishlatilmaydi
function newManagedId() {
  const [hi, lo] = crypto.getRandomValues(new Uint32Array(2));
  return MANAGED_BASE + (hi % 0x10000) * 0x100000000 + lo;
}

/* ---------- Biznes ---------- */

// Chegaralar botdagi ro'yxatdan o'tish bilan bir xil
export function validateBusiness(b) {
  const company = text(b.company);
  const name = text(b.name);
  const phone = normalizePhone(b.phone, { strict: true });
  const errors = [];
  if (company.length < 2 || company.length > 80) errors.push('company');
  if (name.length < 2 || name.length > 60) errors.push('name');
  if (!isCategory(b.category)) errors.push('category');
  if (!phone) errors.push('phone');
  if (b.lang !== 'uz' && b.lang !== 'ru') errors.push('lang');
  return { data: { company, name, category: b.category, phone, lang: b.lang }, errors };
}

const assertValid = (errors) => {
  if (errors.length) throw new AppError('invalid', 400, { fields: errors });
};

// Shu telefon bilan boshqa biznes bo'lsa, ikkinchisi ochilmaydi
async function ensurePhoneFree(db, phone, exceptId = 0) {
  const row = await db
    .prepare("SELECT company FROM users WHERE role = 'business' AND reg_step = 'done' AND phone = ?1 AND tg_id != ?2 LIMIT 1")
    .bind(phone, exceptId)
    .first();
  if (row) throw new AppError('duplicate_phone', 409, { company: row.company || '' });
}

export async function createManagedBusiness(ctx, adminId, body) {
  const { data: b, errors } = validateBusiness(body);
  if (body.consent !== true) errors.push('consent');
  assertValid(errors);
  await ensurePhoneFree(ctx.db, b.phone);
  const id = newManagedId();
  const ts = now();
  // bot_id — hozirgi bot: eski botdan ko'chish xabari (oldbot.js) bu yozuvga yuborilmasin
  await ctx.db
    .prepare(
      `INSERT INTO users (tg_id, first_name, lang, role, reg_step, name, phone, company, category, registered_at,
         moderation, moderated_by, moderated_at, notify_ads, bot_id, managed_by, managed_consent_at, created_at, updated_at)
       VALUES (?1, ?2, ?3, 'business', 'done', ?2, ?4, ?5, ?6, ?7, 'approved', ?8, ?7, 0, ?9, ?8, ?7, ?7, ?7)`
    )
    .bind(id, b.name, b.lang, b.phone, b.company, b.category, ts, adminId, botIdOf(ctx.env.BOT_TOKEN))
    .run();
  return id;
}

// Faqat jamoa boshqarayotgan biznes
export async function getManaged(db, id) {
  const user = isManagedId(id) ? await getUser(db, id) : null;
  if (!user) throw new AppError('not_managed', 409);
  return user;
}

export async function updateManagedBusiness(ctx, id, body) {
  await getManaged(ctx.db, id);
  const { data: b, errors } = validateBusiness(body);
  assertValid(errors);
  await ensurePhoneFree(ctx.db, b.phone, id);
  await ctx.db
    .prepare('UPDATE users SET company = ?1, name = ?2, first_name = ?2, category = ?3, phone = ?4, lang = ?5, updated_at = ?6 WHERE tg_id = ?7')
    .bind(b.company, b.name, b.category, b.phone, b.lang, now(), id)
    .run();
}

/* ---------- Biznes nomidan javob (so'rov va natija) ---------- */

async function managedOwner(ctx, appId) {
  const a = await getApplicationFull(ctx.db, appId);
  if (!a) throw new AppError('not_found', 404);
  return getManaged(ctx.db, a.business_id);
}

export async function decideForManaged(ctx, appId, decision) {
  return decide(ctx, await managedOwner(ctx, appId), appId, decision);
}

export async function decideResultForManaged(ctx, appId, decision, extra) {
  return decideResultBy(ctx, await managedOwner(ctx, appId), appId, decision, extra);
}

/* ---------- Biznesga topshirish ---------- */

// Yangi havola eskisini bekor qiladi
export async function createClaim(ctx, adminId, businessId) {
  await getManaged(ctx.db, businessId);
  const token = randomHex(16);
  const ts = now();
  await ctx.db.prepare('DELETE FROM business_claims WHERE business_id = ?1 OR expires_at < ?2').bind(businessId, ts).run();
  await ctx.db
    .prepare('INSERT INTO business_claims (token_hash, business_id, created_by, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(await sha256Hex(token), businessId, adminId, ts + CLAIM_TTL, ts)
    .run();
  return { token, expiresAt: ts + CLAIM_TTL };
}

async function findClaim(ctx, token) {
  if (!CLAIM_TOKEN_RE.test(token || '')) return null;
  const row = await ctx.db
    .prepare('SELECT business_id FROM business_claims WHERE token_hash = ?1 AND expires_at >= ?2')
    .bind(await sha256Hex(token), now())
    .first();
  const business = row ? await getUser(ctx.db, row.business_id) : null;
  // Bloklangan biznes topshirilmaydi: havola blokni aylanib o'tmasin
  return business && business.moderation === 'approved' ? business : null;
}

// Kim qabul qila olmaydi: bloklangan (blokni aylanib o'tmasin) va bloger akkaunt
function claimRefused(user) {
  if (user.moderation === 'rejected') return 'rejected';
  return user.role === 'blogger' && user.registered_at ? 'blogger' : null;
}

// /start claim-<token>: nima qabul qilinayotgani ko'rsatiladi, o'tkazish tugma bosilgandan keyin
export async function previewClaim(ctx, user, token, privacy) {
  const business = await findClaim(ctx, token);
  if (!business) return ctx.tg.send(user.tg_id, tr(user.lang).claimGone);
  const lang = user.role ? user.lang : business.lang;
  const T = tr(lang);
  const refused = claimRefused(user);
  if (refused) return ctx.tg.send(user.tg_id, T.claimRefused(refused));
  return ctx.tg.send(user.tg_id, T.claimPreview(business, privacy(lang)), {
    reply_markup: { inline_keyboard: [[{ text: T.claimAccept, callback_data: `clm:y:${token}` }]] }
  });
}

// Profil, vazifalar, so'rovlar va keys sahifasi manzili Telegram akkauntga o'tadi.
// Qaytaradi: { error } yoki { user }
export async function acceptClaim(ctx, user, token) {
  const refused = claimRefused(user);
  if (refused) return { error: refused };
  const business = await findClaim(ctx, token);
  if (!business) return { error: 'gone' };
  const { db } = ctx;
  // Bir martalik: ikki kishi bir vaqtda bossa, faqat bittasi o'tadi
  const used = await db
    .prepare('DELETE FROM business_claims WHERE token_hash = ?1 AND expires_at >= ?2')
    .bind(await sha256Hex(token), now())
    .run();
  if (!used.meta.changes) return { error: 'gone' };

  const ts = now();
  const from = business.tg_id;
  const to = user.tg_id;
  // O'zi ro'yxatdan o'tgan biznesning ma'lumotlari saqlanadi, faqat vazifalar qo'shiladi
  const own = user.role === 'business' && user.reg_step === 'done' && user.registered_at;
  const profile = own
    ? db
        .prepare("UPDATE users SET moderation = 'approved', public_id = COALESCE(public_id, ?1), updated_at = ?2 WHERE tg_id = ?3")
        .bind(business.public_id ?? null, ts, to)
    : db
        .prepare(
          `UPDATE users SET role = 'business', reg_step = 'done', lang = ?1, name = ?2, phone = ?3, company = ?4, category = ?5,
             registered_at = ?6, moderation = 'approved', moderated_by = ?7, moderated_at = ?8,
             public_id = COALESCE(public_id, ?9), managed_by = ?7, managed_consent_at = ?10, updated_at = ?8
           WHERE tg_id = ?11`
        )
        .bind(
          business.lang, business.name, business.phone, business.company, business.category, business.registered_at,
          business.managed_by ?? null, ts, business.public_id ?? null, business.managed_consent_at ?? null, to
        );
  // Bitta tranzaksiya: yarim ko'chib qolmasin
  await db.batch([
    // Guruhdagi kartalar eskiradi: keyingi qaror (bloger kontakti bilan) u yerga yozilmasin
    db
      .prepare(
        `UPDATE applications SET notify_chat_id = NULL, notify_message_id = NULL
         WHERE campaign_id IN (SELECT id FROM campaigns WHERE business_id = ?1)`
      )
      .bind(from),
    db.prepare('UPDATE campaigns SET business_id = ?1 WHERE business_id = ?2').bind(to, from),
    db.prepare('UPDATE users SET public_id = NULL WHERE tg_id = ?1').bind(from),
    profile,
    db.prepare('DELETE FROM business_claims WHERE business_id = ?1').bind(from),
    db.prepare('DELETE FROM users WHERE tg_id = ?1').bind(from)
  ]);

  const fresh = await getUser(db, to);
  const T = tr(fresh.lang);
  const counts = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM campaigns WHERE business_id = ?1) AS ads,
         (SELECT COUNT(*) FROM applications a JOIN campaigns c ON c.id = a.campaign_id
           WHERE c.business_id = ?1 AND (a.status = 'pending' OR a.result_status = 'submitted')) AS waiting`
    )
    .bind(to)
    .first();
  await sendMenuKeyboard(ctx, to, T, 'business');
  try {
    await ctx.tg.send(to, T.claimDone(business.company, Number(counts.ads) || 0, Number(counts.waiting) || 0), {
      reply_markup: homeKeyboard(T, ctx, 'business')
    });
  } catch (e) {
    console.warn('notify claimed business failed:', e.message);
  }
  await notifyAdmins(ctx, (TA) => ({ text: TA.claimNotice(business.company, fresh) }), 'business');
  return { user: fresh };
}
