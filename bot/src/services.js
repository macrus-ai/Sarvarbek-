// So'rov yuborish, so'rov bo'yicha qaror va moderatsiya: mini ilova ham, bot tugmalari ham shu funksiyalardan foydalanadi

import { ALL_REGIONS, findFollowers, findReach, findReelsReach, findVideoStyle, isUgc, splitRegions } from './constants.js';
import {
  addModCards, closeBusinessCampaigns, closeCampaignByAdmin, closeCampaignIfFull, decideApplication, enqueueAdBroadcast, getApplicationFull, getCampaign,
  getSetting, getUser, insertApplication, listModCards, openAdsForBlogger, removeModCards, setApplicationNotify, setCampaignModeration, setModeration, setVideoStyleOnce
} from './db.js';
import { followersLabel, reachLabel, reelsLabel, regionLabel, tr } from './i18n.js';
import { ensureAccess } from './access.js';
import { approvalRules } from './rules.js';
import { TelegramError } from './telegram.js';
import { adminIds, botIdOf, isAdmin, isApproved, isManagedId, isRegistered, profileUrl, MANAGED_BASE, now } from './util.js';

export class AppError extends Error {
  constructor(code, status = 400, extra = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

export const appUrl = (ctx, tab) => `${ctx.origin}/${tab ? `?tab=${tab}` : ''}`;

// Tasdiqlangan foydalanuvchining bosh menyusi. Bloger ma'lumotlarini yangilaydi,
// biznes esa ilova ichidan o'chirib, qaytadan ro'yxatdan o'tadi (eski vazifalar qolmasin).
// Rasm yubormagan blogerga alohida tugma (UGC blogeridan rasm so'ralmaydi)
const photoRow = (T, user) =>
  user?.role === 'blogger' && (!user.stats_file_id || user.stats_hidden) && !user.ugc_only ? [[{ text: T.sendPhotoButton, callback_data: 'edit:photo' }]] : [];

export const homeKeyboard = (T, ctx, role, user = null) => ({
  inline_keyboard: [
    [{ text: T.openApp, web_app: { url: appUrl(ctx) } }],
    ...photoRow(T, user),
    // Biznesni o'chirish tugmasi bu yerda yo'q: tasodifan bosilmasin. U faqat ilova ichida (Vazifalarim sahifasining pastida)
    ...(role === 'business' ? [[{ text: T.guideButton, callback_data: 'guide:elon' }]] : [[{ text: T.updateProfile, callback_data: 'reg:restart' }]]),
    [{ text: T.rulesButton, callback_data: 'rules:show' }]
  ]
});
// Yozish maydoni ostidagi tugmalar: "/" buyruqlarining o'zi. Telegram ularni o'ng tomondagi belgi bilan ochib-yopadi.
// Ilova bu yerda web_app tugma emas: pastki klaviaturadan ochilgan mini ilova foydalanuvchini tanimaydi.
export function menuKeyboard(T, role) {
  const b = (key) => ({ text: T.menu[key] });
  return {
    keyboard: [
      [b('app')],
      ...(role === 'blogger' ? [[b('xabarlar'), b('qoidalar')]] : [[b('video')], [b('qoidalar'), b('taklif')]]),
      [b('lang'), b('privacy'), b('help')]
    ],
    resize_keyboard: true
  };
}

// Pastki tugmalarni alohida xabar bilan beradi (bosh menyu xabarida ichki tugmalar bor, ikkalasi birga sig'maydi).
// Yuborilmasa ham asosiy xabar yetib borishi kerak.
export async function sendMenuKeyboard(ctx, tgId, T, role) {
  try {
    await ctx.tg.send(tgId, T.menuReady, { reply_markup: menuKeyboard(T, role) });
  } catch (e) {
    console.warn('menu keyboard failed:', e.message);
  }
}

export const pendingKeyboard = (T, user = null) => ({ inline_keyboard: [...photoRow(T, user), [{ text: T.editProfile, callback_data: 'reg:restart' }]] });
export const resubmitKeyboard = (T) => ({ inline_keyboard: [[{ text: T.resubmit, callback_data: 'reg:restart' }]] });

export function decisionKeyboard(T, appId, ctx, geo = null) {
  return {
    inline_keyboard: [
      [
        { text: T.accept, callback_data: `ap:a:${appId}` },
        { text: T.reject, callback_data: `ap:r:${appId}` }
      ],
      ...(geo ? [[geo]] : []),
      [{ text: T.openRequests, web_app: { url: appUrl(ctx, 'requests') } }]
    ]
  };
}

// Blogerning obunachilari vazifa talabiga yetadimi. Bloger oraliq tanlaydi ("1000-5000"), shuning uchun
// oraliqning yuqori chegarasi talabdan katta bo'lsa — mos ("1000-5000" bloger "kamida 3000" vazifasiga o'tadi,
// "0-1000" bloger "kamida 1000" vazifasiga o'tmaydi). Oraliq noma'lum (eski profil) bo'lsa — mos deb hisoblanadi.
// db.js dagi adBroadcastTargets ham shu qoidaga amal qiladi.
export function followersOk(blogger, campaign) {
  const range = findFollowers(blogger.followers);
  return !(campaign.min_followers > 0 && range && range.max !== null && range.max <= campaign.min_followers);
}

// Blogerning asosiy o'rtacha ko'rishlari oralig'i: Instagram — reels (yangi ustun, bo'lmasa eski "Reels va postlar"),
// Telegram — post, YouTube va boshqalar — video (users.reach).
export function viewsRange(blogger) {
  if (blogger.platform === 'Instagram') return findReelsReach(blogger.reels_views || blogger.reels_reach);
  return findReach(blogger.reach);
}

// Ko'rishlar talabi: qoida obunachilar bilan bir xil. Ko'rishlar kiritilmagan bo'lsa — mos emas
// (biznes aynan ko'rish talab qilgan, tekshirib bo'lmaydigan blogerni o'tkazmaymiz).
export function viewsOk(blogger, campaign) {
  const min = Number(campaign.min_views) || 0;
  if (min <= 0) return true;
  const range = viewsRange(blogger);
  return Boolean(range) && (range.max === null || range.max > min);
}

// Hudud talabi: vazifa butun O'zbekiston uchun bo'lsa — hammaga mos, aks holda blogerning auditoriya hududi
// vazifa hududlaridan biri bo'lishi kerak (hududi kiritilmagan bloger — mos emas)
export function regionOk(blogger, campaign) {
  return !campaign.region || campaign.region === ALL_REGIONS || splitRegions(campaign.region).includes(blogger.region);
}

// Vazifaning bloger javob bermagan hamma talablari (bo'sh ro'yxat — so'rov yubora oladi).
// Mini ilova har biri uchun sababini va nima qilish kerakligini ko'rsatadi:
// min / need — vazifa talabi, have — blogerning profilidagi qiymat (tayyor yozuv, blogerning tilida).
export function unmetRequirements(blogger, campaign) {
  const lang = blogger.lang;
  const out = [];
  if (blogger.ugc_only && !isUgc(campaign)) out.push({ type: 'ugc_only' });
  if (!followersOk(blogger, campaign)) {
    out.push({ type: 'followers', min: campaign.min_followers, have: followersLabel(blogger.followers, lang) });
  }
  if (!viewsOk(blogger, campaign)) {
    const range = viewsRange(blogger);
    const have = !range ? '' : blogger.platform === 'Instagram'
      ? reelsLabel(blogger.reels_views || blogger.reels_reach, lang)
      : reachLabel(blogger.reach, lang);
    out.push({ type: range ? 'views' : 'views_unknown', min: Number(campaign.min_views) || 0, have });
  }
  if (!regionOk(blogger, campaign)) {
    out.push({
      type: blogger.region ? 'region' : 'region_unknown',
      need: regionLabel(campaign.region, lang),
      have: regionLabel(blogger.region, lang)
    });
  }
  return out;
}

// Jamoa boshqaradigan biznesga kelgan so'rov: tugmalar guruhda ishlaydi (guruhda web_app tugmasi mumkin emas)
export const managedDecisionKeyboard = (T, appId, geo = null) => ({
  inline_keyboard: [
    [
      { text: T.accept, callback_data: `mp:a:${appId}` },
      { text: T.reject, callback_data: `mp:r:${appId}` }
    ],
    ...(geo ? [[geo]] : [])
  ]
});

// Bloger reklama vazifasiga so'rov yuboradi; biznesga bot orqali xabar boradi
// opts.ugcAck: bloger UGC shartini (video biznesga beriladi, o'z sahifasiga joylanmaydi) ko'rib tasdiqladi.
// Eski mini ilova buni yubormaydi: u UGC'ni oddiy post deb ko'rsatardi, shuning uchun so'rov rad etiladi.
export async function applyToCampaign(ctx, blogger, campaignId, message, opts = {}) {
  if (!isApproved(blogger) || blogger.role !== 'blogger') throw new AppError('forbidden', 403);

  const c = await getCampaign(ctx.db, campaignId, blogger.tg_id);
  if (!c) throw new AppError('not_found', 404);
  if (c.moderation !== 'approved') throw new AppError('not_found', 404);
  if (c.status !== 'active') throw new AppError('campaign_closed', 409);
  if (c.my_status) throw new AppError('already_applied', 409);
  if (c.accepted >= c.slots) throw new AppError('campaign_full', 409);
  if (isUgc(c) && !opts.ugcAck) throw new AppError('ugc_ack', 409);
  if (blogger.ugc_only && !isUgc(c)) throw new AppError('ugc_only', 409);

  if (!followersOk(blogger, c)) throw new AppError('followers_low', 409, { min: c.min_followers });
  if (!viewsOk(blogger, c)) {
    throw new AppError(viewsRange(blogger) ? 'views_low' : 'views_unknown', 409, { min: Number(c.min_views) || 0 });
  }
  if (!regionOk(blogger, c)) throw new AppError('region_mismatch', 409, { region: regionLabel(c.region, blogger.lang) });

  // Video uslubi hali so'ralmagan bloger (eski yoki savolga javob bermagan): ilova so'rov bilan birga so'raydi,
  // shunda biznes belgisiz AI blogerni "jonli" deb o'ylamaydi. Mavjud javob bu yerda o'zgarmaydi.
  if (!blogger.video_style) {
    if (!findVideoStyle(opts.videoStyle)) throw new AppError('video_style', 409);
    await setVideoStyleOnce(ctx.db, blogger.tg_id, opts.videoStyle);
  }

  const row = await insertApplication(ctx.db, c.id, blogger.tg_id, message);
  if (!row) throw new AppError('already_applied', 409);

  await notifyBusiness(ctx, row.id);
  return { id: row.id, status: 'pending' };
}

// Biznesga yangi so'rov: blogerning profili va statistikasi (skrinshot bo'lsa — rasm bilan).
// Telegram profili va telefon raqami faqat qabul qilinganda ochiladi.
async function notifyBusiness(ctx, appId) {
  const a = await getApplicationFull(ctx.db, appId);
  // Jamoa kiritgan biznesning Telegrami yo'q: so'rov jamoaga boradi
  if (isManagedId(a.business_id)) {
    const msg = await notifyAdmins(
      ctx,
      (TA) => ({
        text: `${TA.managedHead(a)}\n${TA.newApplication(a, true)}`,
        photo: a.stats_file_id || null,
        extra: { reply_markup: managedDecisionKeyboard(TA, a.id, geoButton(TA, a.blogger_id, a)) }
      }),
      'ads'
    );
    if (msg) await setApplicationNotify(ctx.db, a.id, msg.chat.id, msg.message_id);
    return;
  }
  const T = tr(a.business_lang);
  try {
    const msg = await deliver(ctx, a.business_id, {
      text: T.newApplication(a),
      photo: a.stats_file_id || null,
      extra: { reply_markup: decisionKeyboard(T, a.id, ctx, geoButton(T, a.blogger_id, a)) }
    });
    await setApplicationNotify(ctx.db, a.id, a.business_id, msg.message_id);
  } catch (e) {
    // Biznes botni bloklagan bo'lishi mumkin: so'rov baribir ilovada ko'rinadi
    console.warn('notify business failed:', e.message);
  }
}

// Xabar matnini yoki (rasmli xabarda) rasm ostidagi matnni almashtiradi
export async function editMessage(ctx, chatId, messageId, text, extra = {}) {
  try {
    return await ctx.tg.edit(chatId, messageId, text, extra);
  } catch (e) {
    if (!(e instanceof TelegramError) || e.code !== 400) throw e;
    return ctx.tg.editCaption(chatId, messageId, text, extra);
  }
}

// Biznes so'rovni qabul qiladi yoki rad etadi; blogerga bot orqali javob boradi
export async function decide(ctx, business, appId, decision) {
  if (decision !== 'accepted' && decision !== 'rejected') throw new AppError('invalid', 400);
  if (!isApproved(business) || business.role !== 'business') throw new AppError('forbidden', 403);

  const changes = await decideApplication(ctx.db, appId, business.tg_id, decision);
  const a = await getApplicationFull(ctx.db, appId);
  if (!a || a.business_id !== business.tg_id) throw new AppError('not_found', 404);
  if (!changes) throw new AppError(a.status !== 'pending' ? 'already_decided' : 'campaign_full', 409);

  // Oxirgi o'rin to'lgan bo'lsa, vazifa o'zi yopiladi
  const filled = decision === 'accepted' && (await closeCampaignIfFull(ctx.db, a.campaign_id));

  // Biznesdagi xabardan tugmalarni olib, natijani yozib qo'yamiz
  const managed = isManagedId(a.business_id);
  const TB = tr(managed ? 'uz' : a.business_lang);
  if (a.notify_message_id) {
    const accepted = managed ? TB.managedAccepted(a) : TB.statusAccepted(a);
    const status = decision === 'accepted' ? accepted : TB.statusRejected;
    const head = managed ? `${TB.managedHead(a)}\n` : '';
    try {
      await editMessage(ctx, a.notify_chat_id, a.notify_message_id, `${head}${TB.newApplication(a, true)}\n\n${status}`, {
        // Hududlar rasmi tugmasi qaror qilingandan keyin ham qoladi
        reply_markup: { inline_keyboard: geoButton(TB, a.blogger_id, a) ? [[geoButton(TB, a.blogger_id, a)]] : [] }
      });
    } catch (e) {
      console.warn('edit business message failed:', e.message);
    }
  }

  const TG = tr(a.blogger_lang);
  try {
    // UGC: bloger tayyor videoni shu botga yuboradi (ugcvideo.js)
    const videoRow = decision === 'accepted' && isUgc(a) ? [[{ text: TG.ugcSendVideo, callback_data: `uv:s:${a.id}` }]] : [];
    await ctx.tg.send(a.blogger_id, decision === 'accepted' ? TG.toBloggerAccepted(a) : TG.toBloggerRejected(a), {
      reply_markup: { inline_keyboard: [...videoRow, [{ text: TG.openApp, web_app: { url: appUrl(ctx, 'mine') } }]] }
    });
  } catch (e) {
    console.warn('notify blogger failed:', e.message);
  }

  // Jamoa kiritgan biznesda Telegram yo'q: xabar so'rov kartasi turgan chatga boradi
  const filledChat = filled && (managed ? a.notify_chat_id : a.business_id);
  if (filledChat) {
    try {
      await ctx.tg.send(filledChat, TB.campaignFilled(a.title));
    } catch (e) {
      console.warn('notify business failed:', e.message);
    }
  }

  return { id: a.id, status: a.status };
}

/* ---------- Jamoaga xabarlar va moderatsiya ---------- */

// Jamoa guruhlari (botni guruhga qo'shib, /ulash bilan bog'lanadi). Har biri alohida guruh bo'lishi mumkin:
//   blogger — yangi blogerlar, business — yangi bizneslar, ads — yangi reklama vazifalari
export const MOD_CHAT_KEYS = { blogger: 'chat_blogger', business: 'chat_business', ads: 'chat_ads' };

// Vazifalar guruhi ulanmagan bo'lsa, vazifalar bizneslar guruhiga keladi
const CHAT_ROUTES = {
  blogger: [MOD_CHAT_KEYS.blogger],
  business: [MOD_CHAT_KEYS.business],
  ads: [MOD_CHAT_KEYS.ads, MOD_CHAT_KEYS.business]
};

export async function moderationChat(ctx, kind) {
  for (const key of CHAT_ROUTES[kind] || CHAT_ROUTES.business) {
    const value = await getSetting(ctx.db, key);
    if (value) return Number(value);
  }
  return null;
}

export async function isModerationChat(ctx, chatId) {
  if (chatId == null) return false;
  const chats = await Promise.all(Object.values(MOD_CHAT_KEYS).map((key) => getSetting(ctx.db, key)));
  return chats.some((value) => value && Number(value) === Number(chatId));
}

// Moderator: ADMIN_IDS dagi admin yoki moderatsiya guruhidagi tugmani bosgan a'zo
export async function canModerate(ctx, userId, chatId) {
  return isAdmin(userId, ctx.env) || (await isModerationChat(ctx, chatId));
}

// Moderatorlar bo'lmasa (ADMIN_IDS ham, guruh ham yo'q), yangi profillar avtomatik tasdiqlanadi
export async function moderationEnabled(ctx) {
  if (adminIds(ctx.env).length) return true;
  return Boolean((await moderationChat(ctx, 'blogger')) || (await moderationChat(ctx, 'business')));
}

// UGC video fayli (file_id): video — { fileId, kind, caption }
export const sendVideoFile = (ctx, chatId, video, extra = {}) => ctx.tg.file(chatId, video.kind, video.fileId, video.caption, extra);

// Xabarni yuboradi. Profil havolasi tugmasini Telegram qabul qilmasa, tugmasiz qayta yuboradi.
// Rasm (file_id) bo'lsa — rasm ostida matn bilan; rasmni yuborib bo'lmasa — oddiy matn.
// Video (UGC fayli) bo'lsa — avval video, keyin matn unga javob sifatida; videoni yuborib bo'lmasa — faqat matn.
export async function deliver(ctx, chatId, { text, extra: extraIn = {}, photo, video }) {
  let extra = extraIn;
  if (video) {
    try {
      const sent = await sendVideoFile(ctx, chatId, video);
      if (sent?.message_id) extra = { ...extra, reply_parameters: { message_id: sent.message_id, allow_sending_without_reply: true } };
    } catch (e) {
      // Masalan, fayl Telegram'da vaqtincha topilmadi: karta baribir boradi ("Videoni qayta yuborish" tugmasi bilan)
      if (!(e instanceof TelegramError) || e.code !== 400) throw e;
      console.warn('send video failed, sending text:', e.message);
    }
  }
  if (photo) {
    try {
      return await ctx.tg.photo(chatId, photo, text, extra);
    } catch (e) {
      // Masalan, matn rasm osti uchun juda uzun (1024 belgi) yoki rasm topilmadi
      if (!(e instanceof TelegramError) || e.code !== 400) throw e;
      console.warn('send photo failed, sending text:', e.message);
    }
  }
  try {
    return await ctx.tg.send(chatId, text, extra);
  } catch (e) {
    const rows = extra.reply_markup?.inline_keyboard;
    if (!(e instanceof TelegramError) || e.code !== 400 || !rows?.some((row) => row.some((b) => b.url))) throw e;
    const keyboard = rows.map((row) => row.filter((b) => !b.url)).filter((row) => row.length);
    return ctx.tg.send(chatId, text, { ...extra, reply_markup: { inline_keyboard: keyboard } });
  }
}

// Jamoaga xabar. build(T) => { text, extra, photo? }. kind: 'blogger' | 'business' | 'ads' (qaysi guruhga).
// Guruh ulangan bo'lsa — guruhga (o'zbekcha), aks holda ADMIN_IDS dagilarga shaxsan.
// Xato bo'lsa ham asosiy ish to'xtamaydi. Oxirgi yuborilgan xabarni qaytaradi (bo'lmasa null).
// onSent(msg, lang) — har bir yuborilgan xabar uchun.
export async function notifyAdmins(ctx, build, kind = 'business', onSent = () => {}) {
  const chat = await moderationChat(ctx, kind);
  if (chat) {
    try {
      const msg = await deliver(ctx, chat, build(tr('uz')));
      onSent(msg, 'uz');
      return msg;
    } catch (e) {
      // Bot guruhdan chiqarilgan bo'lishi mumkin: xabar yo'qolmasin, adminlarga yuboramiz
      console.warn('notify moderation chat failed:', e.message);
    }
  }
  let last = null;
  for (const id of adminIds(ctx.env)) {
    try {
      const admin = await getUser(ctx.db, id);
      last = await deliver(ctx, id, build(tr(admin?.lang)));
      onSent(last, admin?.lang === 'ru' ? 'ru' : 'uz');
    } catch (e) {
      console.warn('notify admin failed:', e.message);
    }
  }
  return last;
}

// mode: 'new' | 'resubmitted' (tasdiqlash/rad etish) yoki 'updated' (tasdiqlangan profil o'zgardi — bloklash)
export function moderationKeyboard(T, u, mode) {
  const rows =
    mode === 'updated'
      ? [[{ text: T.modBlock, callback_data: `mod:b:${u.tg_id}` }]]
      : u.role === 'blogger'
        ? [
            // Obunachisi kam bloger: jamoa uni faqat UGC video uchun qabul qiladi (users.ugc_only)
            [
              { text: T.modApprove, callback_data: `mod:a:${u.tg_id}` },
              { text: T.modApproveUgc, callback_data: `mod:u:${u.tg_id}` }
            ],
            [{ text: T.modReject, callback_data: `mod:r:${u.tg_id}` }]
          ]
        : [[
            { text: T.modApprove, callback_data: `mod:a:${u.tg_id}` },
            { text: T.modReject, callback_data: `mod:r:${u.tg_id}` }
          ]];
  if (mode === 'updated' && u.ugc_only) rows.unshift([{ text: T.modFullAccess, callback_data: `mod:f:${u.tg_id}` }]);
  const url = u.role === 'blogger' ? profileUrl(u.platform, u.profile) : null;
  if (url) rows.push([{ text: T.modProfile, url }]);
  // Ikkinchi skrinshot (hududlar): kartada bitta rasm sig'adi, shuning uchun uni tugma bilan alohida yuboramiz
  const geo = geoButton(T, u.tg_id, u);
  if (geo) rows.push([geo]);
  return { inline_keyboard: rows };
}

// Bloger kartasi statistika skrinshoti bilan keladi (bo'lsa)
// Blogerning hududlar skrinshoti tugmasi (bo'lsa). Bosilganda bot rasmni shu chatga, kartaga javob qilib
// yuboradi (bot.js, 'geo'): brauzer ochilmaydi. Kalit tugmada turadi: rasmni faqat tugmani ko'rgan oladi.
export function geoButton(T, bloggerId, u) {
  if (u.role === 'business' || !u.stats2_file_id || !u.stats2_key) return null;
  return { text: T.geoButton, callback_data: `geo:${u.stats2_key}:${bloggerId}` };
}

const moderationMessage = (T, u, mode) => ({
  text: mode === 'updated' ? T.modUpdated(u) : T.modNew(u, mode === 'resubmitted'),
  photo: u.role === 'blogger' ? u.stats_file_id || null : null,
  extra: { reply_markup: moderationKeyboard(T, u, mode) }
});

const cardRow = (msg, userId, mode, lang) => ({ chat_id: msg.chat.id, message_id: msg.message_id, user_id: userId, mode, lang });

// Profil kartasini jamoaga yuboradi va shu foydalanuvchining eski kartalarini o'chiradi: guruhda faqat
// oxirgi ma'lumotlar qoladi. Yangi karta yuborilmay qolsa, eskilari joyida turadi.
export async function sendModerationCard(ctx, u, mode = 'new') {
  let old = [];
  try {
    old = await listModCards(ctx.db, u.tg_id);
  } catch (e) {
    console.warn('list moderation cards failed:', e.message);
  }
  const sent = [];
  const last = await notifyAdmins(ctx, (T) => moderationMessage(T, u, mode), u.role, (msg, lang) =>
    sent.push(cardRow(msg, u.tg_id, mode, lang))
  );
  if (!sent.length) return last;
  try {
    await addModCards(ctx.db, sent);
    await removeModCards(ctx.db, await deleteCards(ctx, old));
  } catch (e) {
    console.warn('replace moderation cards failed:', e.message);
  }
  return last;
}

// /moderatsiya ro'yxati: kartani aynan shu chatga yuboradi. Qatorni qaytaradi: chaqiruvchi hammasini
// bitta addModCards bilan yozadi (Cloudflare'ning 50 ta so'rov limiti).
export async function sendModerationCardTo(ctx, u, chatId, lang = 'uz') {
  return cardRow(await deliver(ctx, chatId, moderationMessage(tr(lang), u, 'new')), u.tg_id, 'new', lang);
}

// Kartalarni Telegramdan o'chiradi. Bot 48 soatdan eski xabarni (guruhda admin bo'lmasa) o'chira olmaydi:
// unda ma'lumot va tugmalar olib tashlanadi. Endi kuzatish shart bo'lmagan kartalarni qaytaradi.
async function deleteCards(ctx, cards) {
  const finished = [];
  for (const c of cards) {
    try {
      try {
        await ctx.tg.remove(c.chat_id, c.message_id);
      } catch (e) {
        if (!(e instanceof TelegramError) || e.code !== 400) throw e;
        await editMessage(ctx, c.chat_id, c.message_id, tr(c.lang).modReplaced, { reply_markup: { inline_keyboard: [] } });
      }
      finished.push(c);
    } catch (e) {
      console.warn('delete moderation card failed:', e.message);
      // 400/403 — xabar yo'q yoki chatga kirib bo'lmaydi; boshqa xato (masalan, 429) keyingi safar qayta uriniladi
      if (e instanceof TelegramError && (e.code === 400 || e.code === 403)) finished.push(c);
    }
  }
  return finished;
}

// Qaror qilingan kartada qoladigan tugmalar: havolalar (profil) va hududlar skrinshoti
export const decidedKeyboard = (markup) =>
  (markup?.inline_keyboard || []).map((row) => row.filter((b) => b.url || String(b.callback_data || '').startsWith('geo:'))).filter((row) => row.length);

// Qaror satri: kim tasdiqladi (ugcOnly — faqat UGC uchun), rad etdi yoki blokladi
export const decisionLine = (T, action, who, ugcOnly = false) =>
  action === 'a'
    ? `${T.modApproved(who)}${ugcOnly ? ` · ${T.ugcOnlyTag}` : ''}`
    : action === 'b' ? T.modBlocked(who) : T.modRejected(who);

// Qaror boshqa kartada yoki admin panelda qabul qilindi: qolgan kartalarda ham natija yoziladi, tugmalar olinadi.
// pressed — tugmasi bosilgan karta ({ chatId, messageId }), uni bot.js o'zi tahrirlaydi.
async function closeCards(ctx, target, action, moderatorId, pressed, label) {
  try {
    const cards = (await listModCards(ctx.db, target.tg_id)).filter(
      (c) => !(pressed && c.chat_id === pressed.chatId && c.message_id === pressed.messageId)
    );
    if (!cards.length) return;
    const moderator = await getUser(ctx.db, moderatorId);
    const who = label || moderator?.name || moderator?.first_name || '';
    for (const c of cards) {
      const T = tr(c.lang);
      const { text, extra } = moderationMessage(T, target, c.mode);
      const keyboard = decidedKeyboard(extra.reply_markup);
      try {
        await editMessage(ctx, c.chat_id, c.message_id, `${text}\n\n${decisionLine(T, action, who, target.ugc_only)}`, {
          reply_markup: { inline_keyboard: keyboard }
        });
      } catch (e) {
        console.warn('close moderation card failed:', e.message);
      }
    }
  } catch (e) {
    console.warn('close moderation cards failed:', e.message);
  }
}

// Moderator qarori. action: 'a' — tasdiqlash, 'r' — rad etish, 'b' — bloklash (tasdiqlangan profilni)
// label — qarorni odam emas, tekshiruvchi agent qabul qilganda kartada yoziladigan nom.
// ugcOnly — faqat UGC video uchun qabul; har qanday boshqa qaror bu cheklovni olib tashlaydi (setModeration).
export async function moderate(ctx, moderatorId, targetId, action, pressed = null, { label = null, ugcOnly = false } = {}) {
  const status = action === 'a' ? 'approved' : 'rejected';
  const target = await getUser(ctx.db, targetId);
  if (!target || !isRegistered(target)) throw new AppError('gone', 404);
  if (ugcOnly && target.role !== 'blogger') throw new AppError('invalid', 400);
  if (!(await setModeration(ctx.db, targetId, status, moderatorId, ugcOnly))) throw new AppError('already', 409);
  // Rad etilgan biznesning vazifalari blogerlarga ko'rinmasin
  if (status === 'rejected' && target.role === 'business') await closeBusinessCampaigns(ctx.db, targetId);
  // Tasdiqlangan biznesda bepul sinov shu paytdan boshlanadi (muddat: access.js)
  if (status === 'approved') await ensureAccess(ctx.db, { ...target, moderation: 'approved' });
  target.ugc_only = ugcOnly ? 1 : 0;
  await closeCards(ctx, target, action, moderatorId, pressed, label);

  // Jamoa kiritgan biznesning Telegrami yo'q
  if (isManagedId(targetId)) return { target, status };

  const T = tr(target.lang);
  try {
    if (status === 'approved') {
      const base = target.role === 'business' ? T.approvedBusiness : ugcOnly ? T.approvedUgcBlogger : T.approvedBlogger;
      const askStats = target.role === 'blogger' && !target.stats_file_id;
      const text = askStats ? `${base}\n\n${T.sendStatsLater}` : base;
      await ctx.tg.send(targetId, text, { reply_markup: homeKeyboard(T, ctx, target.role, target) });
      // Tasdiq xabaridan keyin darhol rolga mos qoidalar
      const rules = await approvalRules(ctx.db, target, botIdOf(ctx.env.BOT_TOKEN));
      // Pastki tugmalar qoidalar xabari bilan keladi; qoidalar yuborilmaydigan holatda alohida xabar bilan
      if (rules) await ctx.tg.send(targetId, rules, { reply_markup: menuKeyboard(T, target.role) });
      else await sendMenuKeyboard(ctx, targetId, T, target.role);
    } else {
      await ctx.tg.send(targetId, T.rejectedNotice, { reply_markup: resubmitKeyboard(T) });
    }
  } catch (e) {
    // Foydalanuvchi botni bloklagan bo'lishi mumkin: qaror baribir saqlanadi
    console.warn('notify moderated user failed:', e.message);
  }
  if (status === 'approved') await sendOpenAds(ctx, target);
  return { target, status };
}

// "Faqat UGC" cheklovini olib tashlaydi (obunachi 500 dan oshganda agent yoki jamoa tugmasi).
// Cheklov bo'lmasa false. Xabar yuborilmasa ham kirish ochiq qoladi.
export async function openFullAccess(ctx, userId) {
  const res = await ctx.db
    .prepare("UPDATE users SET ugc_only = 0, updated_at = ?2 WHERE tg_id = ?1 AND ugc_only = 1 AND moderation = 'approved'")
    .bind(userId, now())
    .run();
  if (!res.meta.changes) return false;
  const user = await getUser(ctx.db, userId);
  const T = tr(user.lang);
  try {
    await ctx.tg.send(userId, T.fullAccessOpened, { reply_markup: homeKeyboard(T, ctx, user.role, user) });
  } catch (e) {
    console.warn('notify full access failed:', e.message);
  }
  await sendOpenAds(ctx, user);
  return true;
}

// Yangi tasdiqlangan blogerga hozir ochiq mos vazifalar haqida bitta xabar (ro'yxat + har biriga tugma).
// Yangi vazifalar haqidagi xabarlar (broadcast.js) faqat vazifa tasdiqlangan paytdagi blogerlarga boradi,
// shuning uchun keyin qo'shilgan bloger avvalgi vazifalarni shu xabardan biladi. Xato bo'lsa ham tasdiqlash to'xtamaydi.
export const OPEN_ADS_SHOWN = 5;
export async function sendOpenAds(ctx, user) {
  if (user.role !== 'blogger' || Number(user.notify_ads) === 0) return 0;
  try {
    const ads = (await openAdsForBlogger(ctx.db, user)).filter((c) => followersOk(user, c));
    if (!ads.length) return 0;
    const T = tr(user.lang);
    const shown = ads.slice(0, OPEN_ADS_SHOWN);
    await ctx.tg.send(user.tg_id, T.openAdsForBlogger(shown, ads.length), {
      reply_markup: {
        inline_keyboard: [
          ...shown.map((c) => [{ text: T.openAdButton(c.title), web_app: { url: `${ctx.origin}/?c=${c.id}` } }]),
          ...(ads.length > shown.length ? [[{ text: T.allAdsButton, web_app: { url: appUrl(ctx) } }]] : []),
          [{ text: T.notifyOffButton, callback_data: 'ntf:off' }]
        ]
      }
    });
    return ads.length;
  } catch (e) {
    console.warn('send open ads failed:', e.message);
    return 0;
  }
}

/* ---------- Reklama vazifalari moderatsiyasi ---------- */

// Vazifa kartasining tugmalari: moderatsiyada — tasdiqlash/rad etish, tasdiqlangan — yopish
export function adKeyboard(T, c) {
  if (c.moderation === 'pending') {
    return {
      inline_keyboard: [[
        { text: T.modApprove, callback_data: `cm:a:${c.id}` },
        { text: T.modReject, callback_data: `cm:r:${c.id}` }
      ]]
    };
  }
  return { inline_keyboard: [[{ text: T.adminClose, callback_data: `adm:close:${c.id}` }]] };
}

// Yangi vazifa kartasi vazifalar guruhiga (kontakt — biznes egasining ismi)
export function sendAdCard(ctx, c, contact, { chatId = null, lang = 'uz' } = {}) {
  const build = (T) => ({
    text: T.adminNewCampaign({ ...c, business_contact: contact }),
    extra: { reply_markup: adKeyboard(T, c) }
  });
  if (chatId) return deliver(ctx, chatId, build(tr(lang)));
  return notifyAdmins(ctx, build, 'ads');
}

// Moderator qarori: action 'a' — tasdiqlash (blogerlarga ko'rinadi), 'r' — rad etish
export async function moderateCampaign(ctx, moderatorId, campaignId, action) {
  const status = action === 'a' ? 'approved' : 'rejected';
  const c = await getCampaign(ctx.db, campaignId, 0);
  if (!c) throw new AppError('gone', 404);
  if (!(await setCampaignModeration(ctx.db, campaignId, status, moderatorId))) throw new AppError('already', 409);
  // Rad etilgan vazifa yopiladi: faol vazifalar limitidan joy egallamasin
  if (status === 'rejected') await closeCampaignByAdmin(ctx.db, campaignId);
  // Tasdiqlangan vazifa haqida mos blogerlarga xabar boradi (cron orqali, src/broadcast.js)
  if (status === 'approved') await enqueueAdBroadcast(ctx.db, campaignId);

  if (isManagedId(c.business_id)) return { campaign: { ...c, moderation: status } };
  const owner = await getUser(ctx.db, c.business_id);
  const T = tr(owner?.lang);
  try {
    if (status === 'approved') {
      await ctx.tg.send(c.business_id, T.toBusinessAdApproved(c.title), {
        reply_markup: { inline_keyboard: [[{ text: T.openApp, web_app: { url: appUrl(ctx, 'campaigns') } }]] }
      });
    } else {
      await ctx.tg.send(c.business_id, T.toBusinessAdRejected(c.title));
    }
  } catch (e) {
    console.warn('notify business about ad failed:', e.message);
  }
  return { campaign: { ...c, moderation: status } };
}

// Faqat shu blogerning hali javobsiz so'rovlari yopiladi: takror chaqirilsa, xabar ikkinchi marta bormaydi.
// Jamoa boshqaradigan bizneslarning so'rovlariga jamoa o'zi javob beradi, ular bu yerda yopilmaydi.
export async function closeUnanswered(ctx, bloggerId, ids) {
  const marks = ids.map((_, i) => `?${i + 4}`).join(', ');
  const { results } = await ctx.db
    .prepare(
      `UPDATE applications SET status = 'rejected', updated_at = ?1
       WHERE blogger_id = ?2 AND status = 'pending'
         AND campaign_id IN (SELECT id FROM campaigns WHERE business_id < ?3)
         AND id IN (${marks})
       RETURNING campaign_id`
    )
    .bind(now(), bloggerId, MANAGED_BASE, ...ids)
    .all();
  if (!results.length) return { closed: 0, notified: false };
  const blogger = await getUser(ctx.db, bloggerId);
  const campaignIds = results.map((r) => r.campaign_id);
  const { results: campaigns } = await ctx.db
    .prepare(`SELECT title FROM campaigns WHERE id IN (${campaignIds.map((_, i) => `?${i + 1}`).join(', ')}) ORDER BY id`)
    .bind(...campaignIds)
    .all();
  const T = tr(blogger?.lang);
  try {
    await ctx.tg.send(bloggerId, T.unansweredClosed(blogger?.name, campaigns.map((c) => c.title)), {
      reply_markup: { inline_keyboard: [[{ text: T.openApp, web_app: { url: appUrl(ctx) } }]] }
    });
  } catch (e) {
    console.warn('notify blogger failed:', e.message);
    return { closed: results.length, notified: false };
  }
  return { closed: results.length, notified: true };
}

// Cron: yopilgan vazifada javobsiz qolgan so'rovlar. O'rni to'lgan vazifada darrov, boshqa sababda yopilganida
// UNANSWERED_GRACE dan keyin yopiladi (biznes shu orada yuborilgan so'rovlardan tanlab ulgurishi uchun).
// Bitta ishga tushishda bitta bloger: Cloudflare'ning 50 ta so'rov chegarasi.
export const UNANSWERED_GRACE = 3 * 24 * 3600;
const CAMPAIGN_FULL = "(SELECT COUNT(*) FROM applications x WHERE x.campaign_id = c.id AND x.status = 'accepted') >= c.slots";

export async function runAutoClose(ctx, { ts = now() } = {}) {
  // O'rni to'lgan, lekin ochiq qolib ketgan vazifa yopiladi
  await ctx.db
    .prepare(`UPDATE campaigns AS c SET status = 'closed', updated_at = ?1 WHERE c.status = 'active' AND ${CAMPAIGN_FULL}`)
    .bind(ts)
    .run();
  const { results } = await ctx.db
    .prepare(
      `SELECT a.id, a.blogger_id FROM applications a JOIN campaigns c ON c.id = a.campaign_id
       WHERE a.status = 'pending' AND c.status = 'closed' AND c.business_id < ?1 AND (c.updated_at <= ?2 OR ${CAMPAIGN_FULL})
       ORDER BY a.blogger_id, a.id LIMIT 50`
    )
    .bind(MANAGED_BASE, ts - UNANSWERED_GRACE)
    .all();
  if (!results.length) return null;
  const bloggerId = results[0].blogger_id;
  return closeUnanswered(ctx, bloggerId, results.filter((r) => r.blogger_id === bloggerId).map((r) => r.id));
}
