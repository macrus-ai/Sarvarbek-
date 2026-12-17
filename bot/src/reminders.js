// Avtomatik eslatmalar (cron, index.js dagi scheduled). Har biri bir marta yuboriladi.
//
//   1. So'rov 2 kun javobsiz            — biznesga bitta xabar (nechta so'rov kutayotgani bilan)
//   2. Vazifa muddati o'tdi, natija yo'q — blogerga
//   3. Natija 3 kun tekshirilmadi       — biznesga, "Bajarildi" / "Muammo bor" tugmalari bilan
//   4. Ro'yxatdan o'tish 1 kun chala    — foydalanuvchiga, "Davom ettirish" tugmasi bilan
//   5. 1-eslatmadan 3 kun o'tib ham chala — yana bir marta, to'xtagan savolga mos maslahat bilan
//      (navbatda oxirgi: boshqa eslatmalardan qolgan joyni oladi)
//
// Faqat Toshkent vaqti bilan 09:00–21:00 da. MAX_AGE dan eski holatlarga yuborilmaydi (birinchi joylashda
// eski yozuvlar bo'yicha ommaviy xabar ketmasin). Bitta ishga tushishda SEND_LIMIT tadan ko'p emas
// (Cloudflare bepul tarifida so'rovlar soni cheklangan).
// Jamoa kiritgan biznes (managed.js) o'rniga xabar jamoaga boradi.

import { tr } from './i18n.js';
import { resultKeyboard } from './results.js';
import { appUrl, deliver, notifyAdmins } from './services.js';
import { TelegramError } from './telegram.js';
import { MANAGED_BASE, botIdOf, isManagedId, now } from './util.js';

const DAY = 86400;
export const PENDING_AFTER = 2 * DAY;
export const REVIEW_AFTER = 3 * DAY;
export const REG_AFTER = DAY;
export const MAX_AGE = 14 * DAY;
export const REG2_AFTER = 3 * DAY;
export const REG2_MAX_AGE = 60 * DAY;
const SEND_LIMIT = 5;

// Toshkent: UTC+5 (yozgi vaqt yo'q)
export const reminderHours = (ts) => {
  const hour = new Date((ts + 5 * 3600) * 1000).getUTCHours();
  return hour >= 9 && hour < 21;
};

const isTemporary = (e) => !(e instanceof TelegramError) || e.code === 429 || !e.code || e.code >= 500;

const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
const run = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).run()).meta.changes;

// So'rov javobsiz: bitta biznesga bitta xabar
const PENDING_WHERE = `a.status = 'pending' AND a.pending_reminded_at IS NULL AND a.created_at <= ?1 AND a.created_at > ?2
  AND c.status = 'active' AND c.moderation = 'approved'
  AND (SELECT COUNT(*) FROM applications x WHERE x.campaign_id = c.id AND x.status = 'accepted') < c.slots`;

async function pendingJobs(ctx, ts, botId, limit) {
  const range = [ts - PENDING_AFTER, ts - MAX_AGE];
  const rows = await all(
    ctx.db,
    `SELECT b.tg_id, b.lang, b.company, b.name, COUNT(*) AS n
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
      WHERE ${PENDING_WHERE} AND b.role = 'business' AND b.moderation = 'approved'
        AND (b.bot_id = ?3 OR b.tg_id >= ${MANAGED_BASE})
      GROUP BY b.tg_id ORDER BY MIN(a.created_at) LIMIT ?4`,
    ...range, botId, limit
  );
  const mark = (value, was, businessId) =>
    run(
      ctx.db,
      `UPDATE applications SET pending_reminded_at = ?3 WHERE id IN (
         SELECT a.id FROM applications a JOIN campaigns c ON c.id = a.campaign_id
          WHERE ${PENDING_WHERE.replace('a.pending_reminded_at IS NULL', `a.pending_reminded_at IS ${was}`)}
            AND c.business_id = ?4)`,
      ...range, value, businessId
    );
  return rows.map((r) => ({
    claim: () => mark(ts, 'NULL', r.tg_id),
    release: () => mark(null, String(Number(ts)), r.tg_id),
    send: () => {
      if (isManagedId(r.tg_id)) {
        return notifyAdmins(ctx, (T) => ({ text: T.remindManagedPending(r.company || r.name, r.n) }), 'ads');
      }
      const T = tr(r.lang);
      return ctx.tg.send(r.tg_id, T.remindPending(r.n), {
        reply_markup: { inline_keyboard: [[{ text: T.openRequests, web_app: { url: appUrl(ctx, 'requests') } }]] }
      });
    }
  }));
}

// Bitta ustunli belgi (so'rov yoki foydalanuvchi): avval band qilinadi, vaqtinchalik xatoda qaytariladi
const marker = (ctx, ts, table, column, idColumn, id, free = `${column} IS NULL`) => ({
  claim: () => run(ctx.db, `UPDATE ${table} SET ${column} = ?1 WHERE ${idColumn} = ?2 AND (${free})`, ts, id),
  release: () => run(ctx.db, `UPDATE ${table} SET ${column} = NULL WHERE ${idColumn} = ?1 AND ${column} = ?2`, id, ts)
});

// Vazifa muddati o'tdi, bloger natijani yubormadi
async function postJobs(ctx, ts, botId, limit) {
  const rows = await all(
    ctx.db,
    `SELECT a.id, a.blogger_id, c.title, c.content_mode, g.lang
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users g ON g.tg_id = a.blogger_id
      WHERE a.status = 'accepted' AND a.result_status IS NULL AND a.post_reminded_at IS NULL
        AND a.accepted_at + c.days * ${DAY} <= ?1 AND a.accepted_at + c.days * ${DAY} > ?2
        AND g.role = 'blogger' AND g.moderation = 'approved' AND g.bot_id = ?3
      ORDER BY a.accepted_at LIMIT ?4`,
    ts, ts - MAX_AGE, botId, limit
  );
  return rows.map((r) => ({
    ...marker(ctx, ts, 'applications', 'post_reminded_at', 'id', r.id),
    send: () => {
      const T = tr(r.lang);
      const ugc = r.content_mode === 'ugc';
      const videoRow = ugc ? [[{ text: T.ugcSendVideo, callback_data: `uv:s:${r.id}` }]] : [];
      return ctx.tg.send(r.blogger_id, T.remindPost(r.title, ugc), {
        reply_markup: { inline_keyboard: [...videoRow, [{ text: T.openApp, web_app: { url: appUrl(ctx, 'mine') } }]] }
      });
    }
  }));
}

// Natija yuborilgan, biznes tekshirmadi
async function reviewJobs(ctx, ts, botId, limit) {
  const free = 'a.review_reminded_at IS NULL OR a.review_reminded_at < a.result_at';
  const rows = await all(
    ctx.db,
    `SELECT a.id, a.post_url, a.result_file_id, c.title, c.content_mode, c.business_id, b.lang, b.company, b.name AS business_contact,
            b.phone AS business_phone, g.name AS blogger_name
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       JOIN users g ON g.tg_id = a.blogger_id
      WHERE a.result_status = 'submitted' AND (${free}) AND a.result_at <= ?1 AND a.result_at > ?2
        AND b.moderation = 'approved' AND (b.bot_id = ?3 OR b.tg_id >= ${MANAGED_BASE})
      ORDER BY a.result_at LIMIT ?4`,
    ts - REVIEW_AFTER, ts - MAX_AGE, botId, limit
  );
  return rows.map((r) => ({
    ...marker(ctx, ts, 'applications', 'review_reminded_at', 'id', r.id, 'review_reminded_at IS NULL OR review_reminded_at < result_at'),
    send: () => {
      if (isManagedId(r.business_id)) {
        return notifyAdmins(
          ctx,
          (T) => ({
            text: `${T.managedHead(r)}\n${T.remindReview(r)}`,
            extra: { reply_markup: resultKeyboard(T, r, 'mr') }
          }),
          'ads'
        );
      }
      const T = tr(r.lang);
      return deliver(ctx, r.business_id, { text: T.remindReview(r), extra: { reply_markup: resultKeyboard(T, r) } });
    }
  }));
}

// Ro'yxatdan o'tish chala qolgan
async function regJobs(ctx, ts, botId, limit) {
  const rows = await all(
    ctx.db,
    `SELECT tg_id, lang FROM users
      WHERE reg_step IS NOT NULL AND reg_step <> 'done' AND reg_reminded_at IS NULL
        AND updated_at <= ?1 AND updated_at > ?2 AND bot_id = ?3 AND tg_id < ${MANAGED_BASE}
        AND COALESCE(moderation, '') <> 'rejected'
      ORDER BY updated_at LIMIT ?4`,
    ts - REG_AFTER, ts - MAX_AGE, botId, limit
  );
  return rows.map((r) => ({
    ...marker(ctx, ts, 'users', 'reg_reminded_at', 'tg_id', r.tg_id),
    send: () => {
      const T = tr(r.lang);
      return ctx.tg.send(r.tg_id, T.remindReg, {
        reply_markup: { inline_keyboard: [[{ text: T.resumeReg, callback_data: 'reg:resume' }]] }
      });
    }
  }));
}

// Ro'yxat chala, 1-eslatmadan keyin ham davom etmadi: ikkinchi va oxirgi eslatma.
// Vaqt 1-eslatmadan hisoblanadi (u 14 kunlik oynada ketgan); oxirgi 3 kunda botga yozganlarga yuborilmaydi.
async function reg2Jobs(ctx, ts, botId, limit) {
  const rows = await all(
    ctx.db,
    `SELECT tg_id, lang, reg_step, platform FROM users
      WHERE reg_step IS NOT NULL AND reg_step <> 'done' AND reg_reminded2_at IS NULL
        AND reg_reminded_at <= ?1 AND reg_reminded_at > ?2 AND updated_at <= ?1
        AND bot_id = ?3 AND tg_id < ${MANAGED_BASE}
        AND COALESCE(moderation, '') <> 'rejected'
      ORDER BY reg_reminded_at LIMIT ?4`,
    ts - REG2_AFTER, ts - REG2_MAX_AGE, botId, limit
  );
  return rows.map((r) => ({
    ...marker(ctx, ts, 'users', 'reg_reminded2_at', 'tg_id', r.tg_id),
    send: () => {
      const T = tr(r.lang);
      return ctx.tg.send(r.tg_id, T.remindReg2(r.reg_step, r.platform), {
        reply_markup: { inline_keyboard: [[{ text: T.resumeReg, callback_data: 'reg:resume' }]] }
      });
    }
  }));
}

const KINDS = { pending: pendingJobs, post: postJobs, review: reviewJobs, reg: regJobs, reg2: reg2Jobs };

// Bitta ishga tushish. Qaytaradi: { pending, post, review, reg, reg2, skipped } yoki null (hech narsa yuborilmadi).
export async function runReminders(ctx, { ts = now(), limit = SEND_LIMIT } = {}) {
  if (!reminderHours(ts)) return null;
  const botId = botIdOf(ctx.env.BOT_TOKEN);
  const result = { pending: 0, post: 0, review: 0, reg: 0, reg2: 0, skipped: 0 };
  let left = limit;

  for (const [kind, jobs] of Object.entries(KINDS)) {
    if (left <= 0) break;
    for (const job of await jobs(ctx, ts, botId, left)) {
      // Boshqa ishga tushish allaqachon olgan bo'lsa, ikki marta yuborilmaydi
      if (!(await job.claim())) continue;
      left -= 1;
      try {
        await job.send();
        result[kind] += 1;
      } catch (e) {
        if (isTemporary(e)) {
          await job.release();
          console.warn('reminders paused:', e.message);
          return result;
        }
        result.skipped += 1; // botni bloklagan yoki chat topilmadi
      }
    }
  }
  return left < limit ? result : null;
}
