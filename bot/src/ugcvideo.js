// UGC video fayli: bloger tayyor videoni havola o'rniga to'g'ridan-to'g'ri bot chatiga yuboradi.
//
//   1. Bloger "🎬 Videoni yuborish" ni bosadi (qabul xabarida, eslatmada, mini ilovada) yoki videoni shunchaki chatga tashlaydi.
//   2. Bot videoni so'rovga biriktiradi: Telegram file_id saqlanadi, fayl yuklab olinmaydi (hajm cheklovi yo'q).
//   3. Biznesga video va "✅ Bajarildi" / "✏️ Tuzatish kerak" tugmali karta boradi (results.js dagi odatdagi oqim).
//
// Video qaysi so'rovga tegishli:
//   - bloger tugmani bosgan bo'lsa — o'sha so'rov (users.ugc_wait_app, bir kun amal qiladi);
//   - tasdiqlanmagan UGC so'rovi bitta bo'lsa — o'sha;
//   - bir nechta bo'lsa — bot doim so'raydi (videoga javob xabaridagi tugmalar; video qayta yuborilmaydi).
//     Taxmin qilinmaydi: bir biznes uchun tayyorlangan video boshqa biznesga ketib qolmasligi kerak.
// Havola yuborish (Drive va boshqa) mini ilovada zaxira yo'l sifatida qoladi.

import { isUgc } from './constants.js';
import { getApplicationFull, listUgcOpen, updateUser } from './db.js';
import { tr } from './i18n.js';
import { resultVideo, submitVideo } from './results.js';
import { AppError, appUrl, canModerate, sendVideoFile } from './services.js';
import { isApproved, isManagedId, now } from './util.js';

const VIDEO_EXT = /\.(mp4|mov|m4v|avi|mkv|webm|3gp|mpe?g|wmv)$/i;
// Ovozsiz videoni Telegram "animation" (GIF) qiladi. Qisqa GIF video emas, uzunrog'i — ovozsiz video.
const ANIMATION_MIN_SECONDS = 10;
// "Videoni yuborish" bosilgandan keyin shuncha vaqt ichida kelgan video o'sha so'rovga biriktiriladi.
// Eskirgan bosish hisobga olinmaydi: bir nechta so'rov bo'lsa, video boshqa biznesga ketib qolmasin.
export const WAIT_TTL = 86400;

// Xabardagi video: { fileId, kind } yoki null
export function videoOf(msg) {
  if (msg?.video?.file_id) return { fileId: msg.video.file_id, kind: 'video' };
  if (msg?.animation?.file_id) {
    return Number(msg.animation.duration) >= ANIMATION_MIN_SECONDS ? { fileId: msg.animation.file_id, kind: 'animation' } : null;
  }
  const d = msg?.document;
  if (d?.file_id && (/^video\//i.test(d.mime_type || '') || VIDEO_EXT.test(d.file_name || ''))) return { fileId: d.file_id, kind: 'document' };
  return null;
}

// Video yoki boshqa fayl (rasm bu yerga kirmaydi: u statistika skrinshoti)
export const hasMedia = (msg) => Boolean(msg?.video || msg?.animation || msg?.document || msg?.video_note || msg?.audio || msg?.voice);

const appKeyboard = (T, ctx) => ({ inline_keyboard: [[{ text: T.openApp, web_app: { url: appUrl(ctx, 'mine') } }]] });

// Belgilar bo'yicha qisqartiradi (emoji o'rtasidan kesilmasin)
const short = (s, max = 48) => {
  const chars = [...s];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : s;
};

// Bloger "Videoni yuborish" ni bosdi (bot tugmasi yoki mini ilova): keyingi video shu so'rovga biriktiriladi
export async function requestVideo(ctx, blogger, appId) {
  if (!isApproved(blogger) || blogger.role !== 'blogger') throw new AppError('forbidden', 403);
  const a = await getApplicationFull(ctx.db, appId);
  if (!a || a.blogger_id !== blogger.tg_id) throw new AppError('not_found', 404);
  if (!isUgc(a)) throw new AppError('not_ugc', 409);
  if (a.status !== 'accepted') throw new AppError('not_accepted', 409);
  if (a.result_status === 'confirmed') throw new AppError('result_confirmed', 409);
  await updateUser(ctx.db, blogger.tg_id, { ugc_wait_app: a.id, ugc_wait_at: now() });
  await ctx.tg.send(blogger.tg_id, tr(blogger.lang).ugcVideoPrompt(a));
  return a;
}

// Videoni so'rovga biriktiradi va biznesga yetkazadi. Qaytaradi: so'rov yoki null (biriktirib bo'lmadi).
async function attach(ctx, user, appId, media, caption) {
  const T = tr(user.lang);
  let a;
  try {
    a = await submitVideo(ctx, user, appId, { ...media, note: caption });
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    await ctx.tg.send(user.tg_id, T.ugcVideoGone);
    return null;
  }
  if (user.ugc_wait_app) await updateUser(ctx.db, user.tg_id, { ugc_wait_app: null, ugc_wait_at: null });
  try {
    // "Boshqa video yuborish": keyingi video aynan shu so'rovdagi videoni almashtiradi
    await ctx.tg.send(user.tg_id, T.ugcVideoSent(a), {
      reply_markup: { inline_keyboard: [[{ text: T.ugcSendAnother, callback_data: `uv:s:${a.id}` }], ...appKeyboard(T, ctx).inline_keyboard] }
    });
  } catch (e) {
    console.warn('confirm video to blogger failed:', e.message);
  }
  return a;
}

// Ro'yxatdan o'tgan bloger chatga video yoki fayl yubordi. true — xabar shu yerda hal qilindi.
export async function receiveMedia(ctx, user, msg) {
  const T = tr(user.lang);
  const id = user.tg_id;
  const media = videoOf(msg);
  const waiting = user.ugc_wait_app && now() - (user.ugc_wait_at || 0) <= WAIT_TTL ? user.ugc_wait_app : null;
  const open = await listUgcOpen(ctx.db, id, waiting);
  if (!open.length) {
    // UGC so'rovi yo'q bloger boshqa fayl yubordi: odatdagi javob (bosh menyu)
    if (!media) return false;
    await ctx.tg.send(id, T.ugcNoOpen, { reply_markup: appKeyboard(T, ctx) });
    return true;
  }
  if (!media) {
    await ctx.tg.send(id, T.ugcNotVideo);
    return true;
  }
  // Tugma bosilgan so'rov yoki yagona ochiq so'rov. Bir nechta bo'lsa taxmin qilinmaydi: boshqa so'rov tekshiruvda
  // tursa ham, bu video uning tuzatilgan varianti bo'lishi mumkin.
  const target = open.find((a) => a.id === waiting) || (open.length === 1 ? open[0] : null);
  if (target) {
    await attach(ctx, user, target.id, media, msg.caption);
    return true;
  }
  await ctx.tg.send(id, T.ugcChoose, {
    reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
    reply_markup: {
      inline_keyboard: open.map((a) => [
        { text: short(`${a.title}${a.company ? ` · ${a.company}` : ''}`), callback_data: `uv:p:${a.id}` }
      ])
    }
  });
  return true;
}

// "Bu video qaysi vazifa uchun?" tugmasi. Video tugma javob bergan xabarda (replied).
// true — video biriktirildi; false — asl xabar topilmadi, bloger videoni qayta yuboradi (so'rov eslab qolindi);
// null — biriktirib bo'lmadi (blogerga xabar yuborildi).
export async function pickVideo(ctx, user, appId, replied) {
  const media = videoOf(replied);
  if (!media) {
    await requestVideo(ctx, user, appId);
    return false;
  }
  return (await attach(ctx, user, appId, media, replied.caption)) ? true : null;
}

// Biznes (jamoa boshqaradigan biznesda — jamoa) videoni shu chatga qayta oladi
export async function resendVideo(ctx, user, appId, chatId) {
  const a = await getApplicationFull(ctx.db, appId);
  if (!a?.result_file_id) throw new AppError('not_found', 404);
  const owner = a.business_id === user.tg_id && chatId === user.tg_id;
  const team = isManagedId(a.business_id) && (await canModerate(ctx, user.tg_id, chatId));
  if (!owner && !team) throw new AppError('not_found', 404);
  await sendVideoFile(ctx, chatId, resultVideo(tr(chatId === user.tg_id ? user.lang : 'uz'), a));
  return a;
}
