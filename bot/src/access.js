// Biznesning platformadan foydalanish muddati (dostup).
//
// - Bepul davr (plan 'trial'): 2 ta reklama vazifasi, FREE_UNTIL gacha yoki tasdiqlangandan TRIAL_DAYS kun (qaysi kech bo'lsa).
//   Rad etilgan vazifa hisoblanmaydi. Vazifalar tugasa, yangisini joylab bo'lmaydi, joylanganlari muddat oxirigacha turadi.
// - Bitta vazifa (plan 'single'): to'langan sondagi vazifa (users.access_ads, standart 1), odatda 30 kun.
// - 1 oy (plan 'paid'): vazifa soni cheklanmaydi, faqat bir vaqtdagi faol vazifalar soni.
//   Pullik ta'riflar admin paneldan ochiladi: boshlanish va tugash sanasi, izoh.
// - Bitta vazifadagi blogerlar va faol vazifalar chegarasi ta'rifga bog'liq: planLimits().
// - Muddat tugash sanasining boshida (Toshkent vaqti bilan 00:00) cron (index.js dagi scheduled) dostupni yopadi:
//   faol vazifalar yopiladi, biznesga va jamoaga xabar boradi. Bir kun oldin biznesga eslatma boradi.
//   Adminlar esidan chiqsa ham, bot o'zi yopadi.
// - Jamoa kiritgan biznes (managed.js, Telegrami yo'q): biznesga xabar yuborilmaydi, faqat jamoaga.

import { notifyAdmins, AppError } from './services.js';
import { esc, isManagedId, now } from './util.js';

export const TRIAL_DAYS = 14;
export const TRIAL_ADS = 2;
export const FREE_UNTIL = '2027-02-01'; // shu kun 00:00 (Toshkent) gacha hamma yangi biznesga bepul

// Sana o'tgach undan darak beruvchi matnlar (rules.js, ai.js, /taklif PDF'i, saytdagi data-until) o'zi almashadi
export const freePeriodOpen = (at = now()) => at < dayStart(FREE_UNTIL);

// slots: bitta vazifada qabul qilinadigan blogerlar; active: bir vaqtdagi faol vazifalar
const PLAN_LIMITS = {
  trial: { slots: 5, active: 2, ads: TRIAL_ADS },
  single: { slots: 5, active: 5, ads: 1 },
  paid: { slots: 10, active: 5, ads: null }
};
export function planLimits(user) {
  const l = PLAN_LIMITS[user?.access_plan] || PLAN_LIMITS.trial;
  const ads = l.ads == null ? null : Number(user?.access_ads) || l.ads;
  return { slots: l.slots, active: Math.max(l.active, ads || 0), ads };
}
export const CONTACT = '@Miqyos_menejer · +998 93 000 84 99';

// Pullik ta'rif narxlari (so'm). O'zgartirilsa: mini ilova (public/app.js, priceList), admin paneldagi paketlar
// (public/admin/admin.js, PACKAGES) va qoidalar (rules.js, 18-band) ham yangilanadi.
export const PRICE_TEXT = {
  uz: '💳 <b>Ta’riflar:</b>\n• 1 ta vazifa — 49 000 so‘m (30 kun, 5 tagacha bloger)\n• 1 oy — 199 000 so‘m (vazifalar soni cheklanmaydi, bir vaqtda 5 tagacha faol)\n• Hammasini biz qilamiz — 480 000 so‘m (3 ta post)',
  ru: '💳 <b>Тарифы:</b>\n• 1 задание — 49 000 сум (30 дней, до 5 блогеров)\n• 1 месяц — 199 000 сум (число заданий не ограничено, одновременно до 5 активных)\n• Всё сделаем мы — 480 000 сум (3 публикации)'
};
// Boshlanish aksiyasi: PROMO_END gacha va pullik ta'rifdagi bizneslar PROMO_LIMIT taga yetguncha ko'rsatiladi
export const PROMO_LIMIT = 30;
export const PROMO_END = '2026-12-16'; // shu kun 00:00 (Toshkent) dan boshlab yo'q: "15-dekabrgacha"
const PROMO_TEXT = {
  uz: '🎁 Birinchi 30 ta biznesga aksiya: oyiga 99 000 so‘m (3 oygacha), 15-dekabrgacha to‘laganlar uchun.',
  ru: '🎁 Акция для первых 30 бизнесов: 99 000 сум в месяц (до 3 месяцев), при оплате до 15 декабря.'
};

export async function promoOpen(db, at = now()) {
  if (at >= dayStart(PROMO_END)) return false;
  const n = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'business' AND access_plan = 'paid'").first('n');
  return Number(n) < PROMO_LIMIT;
}

const priceBlock = (lang, promo) => `${PRICE_TEXT[lang]}${promo ? `\n${PROMO_TEXT[lang]}` : ''}`;

const DAY = 86400;
const TZ = 5 * 3600; // Toshkent, UTC+5
// Bitta cron ishga tushishida nechta biznes (Cloudflare bepul tarifi: 50 ta tashqi so'rov)
const CRON_BATCH = 3;

/* ---------- Sanalar (Toshkent vaqti) ---------- */

// '2026-12-31' -> shu kun boshining unix vaqti (Toshkent 00:00). Noto'g'ri bo'lsa null.
export function dayStart(ymd) {
  const m = String(ymd ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms / 1000 - TZ;
}

// unix -> '2026-12-31' (Toshkent)
export function ymdOf(ts) {
  return new Date((Number(ts) + TZ) * 1000).toISOString().slice(0, 10);
}

// unix -> '31.12.2026' (Toshkent)
export function fmtDate(ts) {
  const [y, m, d] = ymdOf(ts).split('-');
  return `${d}.${m}.${y}`;
}

/* ---------- Holat ---------- */

// Tasdiqlangan biznesda hali muddat yo'q bo'lsa, bepul sinov shu paytdan boshlanadi. Yangilangan foydalanuvchini qaytaradi.
export async function ensureAccess(db, user) {
  if (!user || user.role !== 'business' || user.moderation !== 'approved' || user.access_plan) return user;
  const ts = now();
  const until = Math.max(ts + TRIAL_DAYS * DAY, dayStart(FREE_UNTIL));
  await db
    .prepare(
      `UPDATE users SET access_plan = 'trial', access_from = ?1, access_until = ?2, access_warned_at = NULL,
         access_closed_at = NULL, updated_at = ?1
       WHERE tg_id = ?3 AND access_plan IS NULL`
    )
    .bind(ts, until, user.tg_id)
    .run();
  return { ...user, access_plan: 'trial', access_from: ts, access_until: until, access_warned_at: null, access_closed_at: null };
}

// Bepul sinovda joylangan vazifalar soni (rad etilganlari hisoblanmaydi)
export function trialAdsUsed(db, user) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM campaigns WHERE business_id = ?1 AND created_at >= ?2 AND moderation IS NOT 'rejected'")
    .bind(user.tg_id, Number(user.access_from) || 0)
    .first('n');
}

// Mini ilova va admin panel uchun: { plan, from, until, active, daysLeft, adsUsed, adsLimit, note }
export async function accessOut(db, user) {
  if (!user || user.role !== 'business' || !user.access_plan) return null;
  const until = Number(user.access_until) || 0;
  const left = until - now();
  const limits = planLimits(user);
  return {
    plan: user.access_plan,
    from: user.access_from ? ymdOf(user.access_from) : null,
    until: until ? ymdOf(until) : null,
    active: left > 0,
    daysLeft: left > 0 ? Math.ceil(left / DAY) : 0,
    adsUsed: limits.ads ? Number(await trialAdsUsed(db, user)) || 0 : null,
    adsLimit: limits.ads,
    slotsMax: limits.slots,
    activeMax: limits.active,
    note: user.access_note || null,
    promo: await promoOpen(db),
    closedAt: user.access_closed_at || null
  };
}

// Yangi vazifa joylashdan oldin: muddat ochiqmi, ta'rifdagi vazifalar tugamaganmi va blogerlar soni chegaradami.
export async function assertCanPost(db, user, slots = 1) {
  const u = await ensureAccess(db, user);
  if (!u || u.role !== 'business') return u;
  if (!u.access_until || Number(u.access_until) <= now()) {
    throw new AppError('access_expired', 403, { plan: u.access_plan || null, contact: CONTACT });
  }
  const limits = planLimits(u);
  if (limits.ads && (Number(await trialAdsUsed(db, u)) || 0) >= limits.ads) {
    throw new AppError('trial_ads_used', 403, { plan: u.access_plan, limit: limits.ads, contact: CONTACT });
  }
  if (slots > limits.slots) throw new AppError('slots_limit', 400, { limit: limits.slots });
  return u;
}

/* ---------- Admin: ta'rif ochish ---------- */

// body: { plan: 'paid' | 'single' | 'trial', from: 'YYYY-MM-DD', until: 'YYYY-MM-DD', ads?, note? }
export async function setAccess(ctx, adminId, business, body) {
  const plan = Object.hasOwn(PLAN_LIMITS, body?.plan ?? '') ? body.plan : null;
  let from = dayStart(body?.from);
  const until = dayStart(body?.until);
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 200) : '';
  const fields = [];
  if (!plan) fields.push('plan');
  if (from == null) fields.push('from');
  if (until == null || (from != null && until <= from)) fields.push('until');
  // Vazifalar soni: bo'sh bo'lsa, ta'rifning standarti
  const adsRaw = String(body?.ads ?? '').trim();
  const ads = plan === 'paid' || !adsRaw ? null : Number(adsRaw);
  if (ads != null && !(Number.isInteger(ads) && ads >= 1 && ads <= 50)) fields.push('ads');
  if (fields.length) throw new AppError('invalid', 400, { fields });

  // Vazifalar access_from dan sanaladi. Shu davrning o'zi tahrirlansa, hisob saqlanadi; bugun ochilgan yangi davrga
  // esa bugun, lekin undan oldin joylangan vazifa qo'shilmaydi.
  if (business.access_plan === plan && business.access_from && ymdOf(business.access_from) === body.from) {
    from = Number(business.access_from);
  } else if (ymdOf(now()) === body.from) from = now();

  await ctx.db
    .prepare(
      `UPDATE users SET access_plan = ?1, access_from = ?2, access_until = ?3, access_note = ?4, access_set_by = ?5, access_ads = ?8,
         access_warned_at = NULL, access_closed_at = NULL, updated_at = ?6
       WHERE tg_id = ?7`
    )
    .bind(plan, from, until, note || null, adminId, now(), business.tg_id, ads)
    .run();

  // Biznesga xabar (faqat muddat hozir ochiq bo'lsa)
  if (until > now() && !isManagedId(business.tg_id)) {
    const T = TEXT[business.lang === 'ru' ? 'ru' : 'uz'];
    try {
      await ctx.tg.send(business.tg_id, T.opened(plan, fmtDate(from), fmtDate(until), planLimits({ access_plan: plan, access_ads: ads })));
    } catch (e) {
      console.warn('access opened notice failed:', e.message);
    }
  }
}

/* ---------- Cron: eslatma va yopish ---------- */

export async function runAccessCron(ctx) {
  const ts = now();
  const result = { warned: 0, closed: 0 };

  // Muddat tugadi: faol vazifalar yopiladi, biznesga va jamoaga xabar
  const { results: expired = [] } = await ctx.db
    .prepare(
      `SELECT * FROM users WHERE access_until IS NOT NULL AND access_until <= ?1 AND access_closed_at IS NULL
         AND role = 'business' ORDER BY access_until LIMIT ?2`
    )
    .bind(ts, CRON_BATCH)
    .all();
  let promo = null; // aksiya hali ochiqmi (faqat kerak bo'lganda so'raladi)
  for (const u of expired) {
    const [closed] = await ctx.db.batch([
      ctx.db
        .prepare("UPDATE campaigns SET status = 'closed', updated_at = ?1 WHERE business_id = ?2 AND status = 'active'")
        .bind(ts, u.tg_id),
      ctx.db.prepare('UPDATE users SET access_closed_at = ?1 WHERE tg_id = ?2').bind(ts, u.tg_id)
    ]);
    result.closed++;
    const n = closed?.meta?.changes ?? 0;
    if (u.moderation === 'approved' && !isManagedId(u.tg_id)) {
      const lang = u.lang === 'ru' ? 'ru' : 'uz';
      promo ??= await promoOpen(ctx.db);
      try {
        await ctx.tg.send(u.tg_id, TEXT[lang].closed(u.access_plan, n, priceBlock(lang, promo)));
      } catch (e) {
        console.warn('access closed notice failed:', e.message);
      }
    }
    await notifyAdmins(ctx, () => ({ text: TEXT.uz.adminClosed(u, n) }), 'business');
  }

  // Ertaga tugaydi: biznesga bir martalik eslatma
  const { results: soon = [] } = await ctx.db
    .prepare(
      `SELECT * FROM users WHERE access_until > ?1 AND access_until <= ?2 AND access_warned_at IS NULL
         AND access_closed_at IS NULL AND role = 'business' AND moderation = 'approved' ORDER BY access_until LIMIT ?3`
    )
    .bind(ts, ts + DAY, CRON_BATCH)
    .all();
  for (const u of soon) {
    await ctx.db.prepare('UPDATE users SET access_warned_at = ?1 WHERE tg_id = ?2').bind(ts, u.tg_id).run();
    result.warned++;
    if (isManagedId(u.tg_id)) continue;
    const lang = u.lang === 'ru' ? 'ru' : 'uz';
    promo ??= await promoOpen(ctx.db);
    try {
      await ctx.tg.send(u.tg_id, TEXT[lang].warn(u.access_plan, fmtDate(u.access_until), priceBlock(lang, promo)));
    } catch (e) {
      console.warn('access warn notice failed:', e.message);
    }
  }

  return result.warned || result.closed ? result : null;
}

/* ---------- Matnlar ---------- */

const TEXT = {
  uz: {
    warn: (plan, date, prices) =>
      `⏳ <b>${plan === 'trial' ? 'Bepul sinov muddati' : 'Ta’rifingiz muddati'} ${date} kuni tugaydi.</b>\n\n` +
      `Shundan keyin faol vazifalaringiz yopiladi va yangi vazifa joylab bo‘lmaydi.\n\n` +
      `${prices}\n\nDavom ettirish uchun pullik ta’rif ulang: ${CONTACT}`,
    closed: (plan, n, prices) =>
      `🔒 <b>${plan === 'trial' ? 'Bepul sinov muddati tugadi.' : 'Ta’rifingiz muddati tugadi.'}</b>\n\n` +
      `${n ? `Faol vazifalaringiz (${n} ta) yangi so‘rovlarga yopildi. Qabul qilingan blogerlar bilan ish davom etadi.\n\n` : ''}${prices}\n\nYangi vazifa joylash uchun pullik ta’rif ulang: ${CONTACT}`,
    opened: (plan, from, until, l) =>
      `✅ <b>${plan === 'trial' ? 'Bepul davr' : 'Pullik ta’rif'} ochildi: ${from} – ${until}.</b>\n\n` +
      `${l.ads ? `Vazifalar: ${l.ads} ta` : `Bir vaqtda ${l.active} tagacha faol vazifa`}, har birida ${l.slots} tagacha bloger.\n` +
      `Endi reklama vazifasi joylashingiz mumkin. Yopilgan vazifalar qayta ochilmaydi: yangi vazifa joylang. ` +
      `Muddat ${until} kuni tugaydi.`,
    adminClosed: (u, n) =>
      `🔒 <b>Dostup yopildi</b>: ${esc(u.company || u.name || u.tg_id)}${u.name && u.company ? ` (${esc(u.name)})` : ''}\n` +
      `${u.access_plan === 'trial' ? 'Bepul sinov' : 'Pullik ta’rif'} ${fmtDate(u.access_until)} kuni tugadi. Yopilgan faol vazifalar: ${n} ta.\n` +
      `Ta’rifni admin panelda, biznes kartasida uzaytirish mumkin.`
  },
  ru: {
    warn: (plan, date, prices) =>
      `⏳ <b>${plan === 'trial' ? 'Бесплатный пробный период' : 'Срок вашего тарифа'} заканчивается ${date}.</b>\n\n` +
      `После этого активные задания закроются, и разместить новое будет нельзя.\n\n` +
      `${prices}\n\nЧтобы продолжить, подключите платный тариф: ${CONTACT}`,
    closed: (plan, n, prices) =>
      `🔒 <b>${plan === 'trial' ? 'Бесплатный пробный период закончился.' : 'Срок вашего тарифа закончился.'}</b>\n\n` +
      `${n ? `Активные задания (${n}) закрыты для новых заявок. Работа с принятыми блогерами продолжается.\n\n` : ''}${prices}\n\nЧтобы размещать задания, подключите платный тариф: ${CONTACT}`,
    opened: (plan, from, until, l) =>
      `✅ <b>${plan === 'trial' ? 'Бесплатный период' : 'Платный тариф'} открыт: ${from} – ${until}.</b>\n\n` +
      `${l.ads ? `Заданий: ${l.ads}` : `Одновременно до ${l.active} активных заданий`}, в каждом до ${l.slots} блогеров.\n` +
      `Теперь можно размещать задания. Закрытые задания снова не открываются: разместите новое. ` +
      `Срок заканчивается ${until}.`
  }
};
