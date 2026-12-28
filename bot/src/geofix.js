// Bir martalik ish: eski kartalardagi «📍 Hududlar skrinshoti» tugmasini yangisiga almashtiradi.
// 2026-12-16 gacha bu tugma brauzerda ochiladigan havola edi; endi bosilganda bot rasmni chatning o'zida
// yuboradi (bot.js, 'geo'). Migratsiya settings.geo_buttons_fix = 'go' qo'yadi, cron har daqiqada bir
// guruhdan tugmalarni yangilaydi: avval moderatsiya kartalari (mod_cards), keyin bizneslarga kelgan so'rovlar.
// Holat: 'go' → {"phase":"cards"|"apps","after":N} → 'done'. Matn o'zgarmaydi, faqat tugmalar.

import { getApplicationFull, getSetting, getUser } from './db.js';
import { tr } from './i18n.js';
import { isTemporary, swapState } from './rules.js';
import { decidedKeyboard, decisionKeyboard, geoButton, managedDecisionKeyboard, moderationKeyboard } from './services.js';
import { TelegramError } from './telegram.js';
import { isManagedId } from './util.js';

export const GEO_FIX = 'geo_buttons_fix';

// Profil kartasi: qaror hali qilinmagan bo'lsa — to'liq tugmalar, aks holda faqat qoladiganlari
function cardKeyboard(card, u) {
  const full = moderationKeyboard(tr(card.lang), u, card.mode);
  const open = card.mode === 'updated' ? u.moderation === 'approved' : u.moderation === 'pending';
  return open ? full : { inline_keyboard: decidedKeyboard(full) };
}

// Biznesga kelgan so'rov: javob kutilyapti — qaror tugmalari, aks holda faqat hududlar tugmasi
function appKeyboard(ctx, a) {
  const managed = isManagedId(a.business_id);
  const T = tr(managed ? 'uz' : a.business_lang);
  const geo = geoButton(T, a.blogger_id, a);
  if (!geo) return null;
  if (a.status !== 'pending') return { inline_keyboard: [[geo]] };
  return managed ? managedDecisionKeyboard(T, a.id, geo) : decisionKeyboard(T, a.id, ctx, geo);
}

async function nextCards(db, after, limit) {
  const r = await db
    .prepare(
      `SELECT m.rowid AS rid, m.chat_id, m.message_id, m.user_id, m.mode, m.lang FROM mod_cards m
       JOIN users u ON u.tg_id = m.user_id
       WHERE m.rowid > ?1 AND u.role = 'blogger' AND u.stats2_file_id IS NOT NULL
       ORDER BY m.rowid LIMIT ?2`
    )
    .bind(after, limit)
    .all();
  return r.results || [];
}

async function nextApps(db, after, limit) {
  const r = await db
    .prepare(
      `SELECT a.id AS rid FROM applications a JOIN users u ON u.tg_id = a.blogger_id
       WHERE a.id > ?1 AND a.notify_message_id IS NOT NULL AND u.stats2_file_id IS NOT NULL
       ORDER BY a.id LIMIT ?2`
    )
    .bind(after, limit)
    .all();
  return r.results || [];
}

// Bir martalik ish: moderatsiyada kutayotgan blogerlarning eski kartalariga «🎬 UGC uchun» tugmasini qo'shadi.
// Holat (settings.ugc_buttons_fix): 'go' → oxirgi karta raqami → 'done'. Matn o'zgarmaydi, faqat tugmalar.
export const UGC_FIX = 'ugc_buttons_fix';

export async function addUgcButtons(ctx, { limit = 8 } = {}) {
  const state = await getSetting(ctx.db, UGC_FIX);
  if (!state || state === 'done') return null;
  const start = state === 'go' ? 0 : Number(state);
  if (!Number.isSafeInteger(start)) return null;
  const res = await ctx.db
    .prepare(
      `SELECT m.rowid AS rid, m.chat_id, m.message_id, m.user_id, m.mode, m.lang FROM mod_cards m
       JOIN users u ON u.tg_id = m.user_id
       WHERE m.rowid > ?1 AND m.mode != 'updated' AND u.role = 'blogger' AND u.reg_step = 'done' AND u.moderation = 'pending'
       ORDER BY m.rowid LIMIT ?2`
    )
    .bind(start, limit)
    .all();
  const rows = res.results || [];
  const claimed = rows.length === limit ? String(rows[rows.length - 1].rid) : 'done';
  // Ikki cron ustma-ust ishlasa, bir guruhni faqat bittasi oladi
  if (!(await swapState(ctx.db, UGC_FIX, state, claimed))) return null;

  let fixed = 0;
  let skipped = 0;
  let after = start;
  for (const row of rows) {
    try {
      // Jamoa shu orada qaror qilgan bo'lsa, cardKeyboard qaror tugmalarini qaytarmaydi
      const u = await getUser(ctx.db, row.user_id);
      if (u) {
        await ctx.tg.editMarkup(row.chat_id, row.message_id, cardKeyboard(row, u));
        fixed += 1;
      } else skipped += 1;
    } catch (e) {
      if (isTemporary(e) && !(e instanceof TelegramError && e.code === 400)) {
        // Keyingi daqiqada shu kartadan davom etadi
        await swapState(ctx.db, UGC_FIX, claimed, String(after));
        return { fixed, skipped, done: false };
      }
      skipped += 1;
    }
    after = row.rid;
  }
  return { fixed, skipped, done: claimed === 'done' };
}

// Bitta ishga tushish. Qaytaradi: { phase, fixed, skipped, done } yoki null (ish yo'q yoki navbatni boshqasi oldi).
// Har bir xabar: 1–2 ta D1 so'rovi va 1 ta Telegram so'rovi — limit 10 Cloudflare'ning 50 tasidan ancha kam.
export async function fixGeoButtons(ctx, { limit = 10 } = {}) {
  const state = await getSetting(ctx.db, GEO_FIX);
  if (!state || state === 'done') return null;
  let pos = { phase: 'cards', after: 0 };
  if (state !== 'go') {
    try {
      pos = JSON.parse(state);
    } catch {
      return null;
    }
  }

  const rows = pos.phase === 'cards' ? await nextCards(ctx.db, pos.after, limit) : await nextApps(ctx.db, pos.after, limit);
  const full = rows.length === limit;
  const claimed = full
    ? JSON.stringify({ phase: pos.phase, after: rows[rows.length - 1].rid })
    : pos.phase === 'cards'
      ? JSON.stringify({ phase: 'apps', after: 0 })
      : 'done';
  // Ikki cron ustma-ust ishlasa, bir guruhni faqat bittasi oladi
  if (!(await swapState(ctx.db, GEO_FIX, state, claimed))) return null;

  let fixed = 0;
  let skipped = 0;
  let after = pos.after;
  let stopped = false;
  for (const row of rows) {
    try {
      let chatId;
      let messageId;
      let markup;
      if (pos.phase === 'cards') {
        const u = await getUser(ctx.db, row.user_id);
        [chatId, messageId, markup] = [row.chat_id, row.message_id, u && cardKeyboard(row, u)];
      } else {
        const a = await getApplicationFull(ctx.db, row.rid);
        [chatId, messageId, markup] = [a?.notify_chat_id, a?.notify_message_id, a && appKeyboard(ctx, a)];
      }
      if (markup && chatId && messageId) {
        await ctx.tg.editMarkup(chatId, messageId, markup);
        fixed += 1;
      } else skipped += 1;
    } catch (e) {
      // "Kuting" yoki tarmoq xatosi: keyingi daqiqada shu xabardan davom etamiz.
      // Xabar o'chirilgan, juda eski yoki o'zgarmagan (400/403) — o'tkazib yuboramiz.
      if (isTemporary(e) && !(e instanceof TelegramError && e.code === 400)) {
        stopped = true;
        break;
      }
      skipped += 1;
    }
    after = row.rid;
  }
  if (stopped) await swapState(ctx.db, GEO_FIX, claimed, JSON.stringify({ phase: pos.phase, after }));
  return { phase: pos.phase, fixed, skipped, done: !stopped && claimed === 'done' };
}
