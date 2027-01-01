// Telegram xabarlari: ro'yxatdan o'tish, buyruqlar va tugmalar

import {
  ACCOUNTS_REACHED, FOLLOWERS, NICHES, PLATFORMS, REACH, REELS_REACH, REGIONS, SECTORS, VIDEO_STYLES, findAccountsReached,
  findFollowers, findSector, findReach, findReelsReach, findVideoStyle, isCategory, isNiche, isPlatform, isRegion, isUgc
} from './constants.js';
import {
  addModCards, closeBusinessCampaigns, closeCampaignByAdmin, deleteUserData, getApplicationFull, getRefStats, getSetting, getStats, getUser, listPendingCampaigns, listRefUsers,
  listPendingUsers, setSetting, touchUser, updateUser
} from './db.js';
import { createLoginLink } from './admin.js';
import { accountsLabel, catLabel, followersLabel, nicheLabel, reachLabel, reelsLabel, regionLabel, tr } from './i18n.js';
import { newImageKey } from './images.js';
import {
  AppError, MOD_CHAT_KEYS, adKeyboard, canModerate, decide, decisionLine, editMessage, homeKeyboard, sendMenuKeyboard, isModerationChat, moderate,
  moderateCampaign, moderationEnabled, pendingKeyboard, resubmitKeyboard, sendAdCard, sendModerationCard,
  sendModerationCardTo, sendOpenAds, openFullAccess
} from './services.js';
import { getLead, leadCard, markLeadContacted } from './lead.js';
import { queueReview, requestRecheck, reviewEnabled, wasNotFound } from './review.js';
import { accepts, classifyScreenshot } from './statscheck.js';
import { caseKeyboard, decideResultBy, hideCase, viewsCommand } from './results.js';
import { CLAIM_TOKEN_RE, acceptClaim, decideForManaged, decideResultForManaged, previewClaim } from './managed.js';
import { freePeriodOpen } from './access.js';
import { previewVideoStyle, rulesText } from './rules.js';
import { TelegramError } from './telegram.js';
import { hasMedia, pickVideo, receiveMedia, requestVideo, resendVideo } from './ugcvideo.js';
import { addToSheet } from './sheets.js';
import { aiCommand } from './ai.js';
import { botIdOf, esc, guessLang, instagramUsername, isAdmin, isManagedId, isRegistered, normalizePhone, normalizeProfile, now, privacyUrl, profileUrl } from './util.js';

// Ro'yxatdan o'tish qadamlari.
// Bloger ko'rishlari: Instagram — reels, postlar, istoriya (reach), qamrov (accounts); boshqalar — faqat reach.
const FLOW = {
  business: ['name', 'company', 'category', 'region', 'phone'],
  blogger: [
    'name', 'platform', 'profile', 'followers', 'reels', 'posts', 'reach', 'accounts', 'stats', 'stats_geo', 'niche', 'video_style', 'region', 'phone'
  ]
};
const BUTTON_STEPS = new Set([
  'lang', 'role', 'category', 'platform', 'followers', 'reels', 'posts', 'reach', 'accounts', 'niche', 'video_style', 'region'
]);

// Reels, postlar va qamrov savollari faqat Instagram blogerlari uchun
const INSTAGRAM_STEPS = new Set(['reels', 'posts', 'accounts', 'stats_geo']);
const stepApplies = (step, user) => !INSTAGRAM_STEPS.has(step) || user.platform === 'Instagram';

// Platforma Instagram bo'lmasa, Instagramga xos javoblar tozalanadi (eski reels_reach ham)
const NOT_INSTAGRAM = { reels_reach: null, reels_views: null, posts_views: null, accounts_reached: null };

const statsKeyboard = (T) => ({ inline_keyboard: [[{ text: T.statsSkip, callback_data: 'stats:skip' }]] });

// Statistika skrinshoti qadamlari. Instagram: 1) umumiy panel, 2) hududlar; boshqa platformalar: bitta rasm.
const STATS_STEPS = new Set(['stats', 'stats_geo']);
const STATS_SAMPLES = { overview: 'namuna-1-umumiy-panel.png', geo: 'namuna-2-shaharlar.png', any: 'namuna-statistika.png' };
const expectOf = (step, platform) => (step === 'stats_geo' ? 'geo' : platform === 'Instagram' ? 'overview' : 'any');
// Tekshiruvchi ko'radigan (Instagram) blogerning yangi rasmi tekshirilguncha biznesga ko'rsatilmaydi (stats_hidden)
const statsFields = (ctx, user, expect, fileId) => ({
  ...(expect === 'geo' ? { stats2_file_id: fileId, stats2_key: newImageKey() } : { stats_file_id: fileId, stats_key: newImageKey() }),
  stats_hidden: reviewEnabled(ctx.env) && user.platform === 'Instagram' ? 1 : 0
});

// AI tekshiruvi bir necha soniya oladi: bloger "yozmoqda..." ni ko'rib turadi
async function checkShot(ctx, chatId, fileId) {
  await ctx.tg.call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  return classifyScreenshot(ctx, fileId);
}

// Namuna rasm (ochiq manzildan); yuborilmasa, savol baribir chiqadi
async function sendStatsSample(ctx, chatId, T, expect) {
  try {
    await ctx.tg.photo(chatId, `${ctx.origin}/${STATS_SAMPLES[expect]}`, T.statsSample(expect));
  } catch (e) {
    console.warn('stats sample failed:', e.message);
  }
}

// "Orqaga" tugmasi: birinchi ikki qadamdan (til, rol) boshqa hamma savolda chiqadi
const NO_BACK = new Set(['lang', 'role']);
const backButton = (T, step) => ({ text: T.backButton, callback_data: `back:${step}` });

// Savolning klaviaturasiga "Orqaga" qo'shadi (matnli savolda alohida tugma, telefon savolida oddiy tugma)
function withBack(T, step, markup) {
  if (NO_BACK.has(step)) return markup;
  if (markup?.keyboard) return { ...markup, keyboard: [...markup.keyboard, [{ text: T.backButton }]] };
  return { inline_keyboard: [...(markup?.inline_keyboard || []), [backButton(T, step)]] };
}

// Oldingi savol: Instagramga xos qadamlar o'tkazib yuboriladi; ismdan keyin — rol tanlash
function prevStep(user) {
  const flow = FLOW[user.role] || [];
  const i = flow.indexOf(user.reg_step);
  if (i <= 0) return i === 0 ? 'role' : null;
  for (let j = i - 1; j >= 0; j -= 1) if (stepApplies(flow[j], user)) return flow[j];
  return 'role';
}

export async function handleUpdate(update, ctx) {
  if (update.message) return onMessage(update.message, ctx);
  if (update.callback_query) return onCallback(update.callback_query, ctx);
  return undefined;
}

/* ---------- Klaviaturalar ---------- */

function rows(buttons, perRow) {
  const out = [];
  for (let i = 0; i < buttons.length; i += perRow) out.push(buttons.slice(i, i + perRow));
  return out;
}

// role berilsa (saytdagi havoladan), til tanlangandan keyin rol savoli o'tkazib yuboriladi
const langKeyboard = (prefix, role = null) => ({
  inline_keyboard: [[
    { text: '🇺🇿 O‘zbekcha', callback_data: `${prefix}:uz${role ? `:${role}` : ''}` },
    { text: '🇷🇺 Русский', callback_data: `${prefix}:ru${role ? `:${role}` : ''}` }
  ]]
});

// Saytdagi havola: t.me/<bot>?start=business-uz (rol va ixtiyoriy til).
// Oxiriga referal kod qo'shilishi mumkin: blogger-uz-ref-dildora (yoki faqat ref-dildora).
export function parseStartPayload(payload) {
  const s = String(payload || '').toLowerCase();
  const r = s.match(/(?:^|[-_])ref[-_]([a-z0-9]{1,30})$/);
  const m = (r ? s.slice(0, r.index) : s).match(/^(business|blogger)(?:[-_](uz|ru))?$/);
  return { role: m ? m[1] : null, lang: m && m[2] ? m[2] : null, ref: r ? r[1] : null };
}

// Oraliq tugmalari (ko'rishlar, qamrov), ikki ustunda
const rangeButtons = (ranges, label, prefix, lang) => ({
  inline_keyboard: rows(ranges.map((r) => ({ text: label(r.id, lang), callback_data: `${prefix}:${r.id}` })), 2)
});

const phoneKeyboard = (T) => ({
  keyboard: [[{ text: T.phoneButton, request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true
});

/* ---------- Savollar ---------- */

async function ask(ctx, user, step) {
  const T = tr(user.lang);
  const id = user.tg_id;
  const lang = user.lang === 'ru' ? 'ru' : 'uz';
  const send = (to, text, opts = {}) => ctx.tg.send(to, text, { ...opts, reply_markup: withBack(T, step, opts.reply_markup) });
  // Birinchi bosqich: katta sohalar (har biri alohida qatorda, nomlari uzun)
  const categoryButtons = () => ({
    inline_keyboard: SECTORS.map((s) => [{ text: s[lang], callback_data: `sec:${s.id}` }])
  });
  const nicheButtons = () => ({
    inline_keyboard: rows(NICHES.map((n) => ({ text: n[lang], callback_data: `niche:${n.id}` })), 2)
  });

  switch (step) {
    case 'lang':
      return send(id, T.chooseLang, { reply_markup: langKeyboard('lang') });
    case 'role':
      return send(id, T.welcome(privacyUrl(ctx.env, lang)), {
        reply_markup: {
          inline_keyboard: [
            [{ text: T.roleBusiness, callback_data: 'role:business' }],
            [{ text: T.roleBlogger, callback_data: 'role:blogger' }]
          ]
        }
      });
    case 'name':
      return send(id, T.askName);
    case 'company':
      return send(id, T.askCompany);
    case 'category':
      return send(id, T.askCategory, { reply_markup: categoryButtons() });
    case 'niche':
      return send(id, T.askNiche, { reply_markup: nicheButtons() });
    case 'video_style':
      return send(id, T.askVideoStyle, {
        reply_markup: { inline_keyboard: VIDEO_STYLES.map((v) => [{ text: v[lang], callback_data: `vst:${v.id}` }]) }
      });
    case 'region':
      return send(id, user.role === 'business' ? T.askBizRegion : T.askRegion, {
        reply_markup: { inline_keyboard: rows(REGIONS.map((r) => ({ text: r[lang], callback_data: `rgn:${r.id}` })), 2) }
      });
    case 'platform':
      return send(id, T.askPlatform, {
        reply_markup: { inline_keyboard: rows(PLATFORMS.map((p) => ({ text: p, callback_data: `plat:${p}` })), 2) }
      });
    case 'profile':
      return send(id, T.askProfile(user.platform));
    case 'reels':
      return send(id, T.askReels, { reply_markup: rangeButtons(REELS_REACH, reelsLabel, 'rls', lang) });
    case 'posts':
      return send(id, T.askPosts, { reply_markup: rangeButtons(REACH, reachLabel, 'pst', lang) });
    case 'reach':
      return send(id, T.askReach(user.platform), { reply_markup: rangeButtons(REACH, reachLabel, 'rch', lang) });
    case 'accounts':
      return send(id, T.askAccounts, { reply_markup: rangeButtons(ACCOUNTS_REACHED, accountsLabel, 'acc', lang) });
    case 'stats':
      await sendStatsSample(ctx, id, T, expectOf('stats', user.platform));
      return send(id, T.askStats(user.platform), { reply_markup: statsKeyboard(T) });
    case 'stats_geo':
      await sendStatsSample(ctx, id, T, 'geo');
      return send(id, T.askStatsGeo, { reply_markup: statsKeyboard(T) });
    case 'followers':
      return send(id, T.askFollowers, {
        reply_markup: {
          inline_keyboard: rows(FOLLOWERS.map((f) => ({ text: followersLabel(f.id, lang), callback_data: `fol:${f.id}` })), 2)
        }
      });
    case 'phone':
      return send(id, T.askPhone, { reply_markup: phoneKeyboard(T) });
    default:
      return undefined;
  }
}

/* ---------- Ro'yxatdan o'tgan bloger ma'lumotini yangilashi ---------- */

// Faqat tanlangan guruhdagi savollar beriladi, reg_step 'done' bo'lib qoladi (users.edit_step = 'guruh:qadam')
const STAT_STEPS = ['followers', 'reels', 'posts', 'reach', 'accounts', 'stats', 'stats_geo'];
const EDIT_GROUPS = {
  stats: STAT_STEPS,
  photo: ['stats', 'stats_geo'],
  link: ['platform', 'profile', ...STAT_STEPS], // yangi akkauntning statistikasi ham so'raladi
  fixlink: ['profile'], // shu akkauntning xato havolasini tuzatish (rules.js: badLink xabari)
  name: ['name'],
  niche: ['niche'],
  video: ['video_style'],
  region: ['region'],
  phone: ['phone']
};

// Tahrirlayotgan blogerning javobi ro'yxatdan o'tishdagi kabi qabul qilinadi: reg_step o'rnida joriy tahrir qadami
function editView(user) {
  if (user.reg_step !== 'done' || !user.edit_step || user.role !== 'blogger') return user;
  const [group, step, platform] = user.edit_step.split(':');
  return { ...user, reg_step: step, editing: { group, step }, ...(platform ? { platform } : {}) };
}

const stopEdit = (ctx, user) => (user.edit_step ? updateUser(ctx.db, user.tg_id, { edit_step: null }) : null);

async function showEditMenu(ctx, user, text) {
  const T = tr(user.lang);
  await stopEdit(ctx, user);
  const button = (label, key) => [{ text: label, callback_data: `edit:${key}` }];
  return ctx.tg.send(user.tg_id, text || T.editMenu, {
    reply_markup: {
      inline_keyboard: [
        button(T.editStats, 'stats'),
        button(user.stats_file_id ? T.editPhotoReplace : T.sendPhotoButton, 'photo'),
        button(T.editLink, 'link'),
        [...button(T.editName, 'name'), ...button(T.editNiche, 'niche')],
        button(T.editVideoStyle, 'video'),
        [...button(T.editRegion, 'region'), ...button(T.editPhone, 'phone')],
        ...(user.moderation === 'rejected' ? [button(T.resubmit, 'resubmit')] : []),
        button(T.editCancel, 'cancel')
      ]
    }
  });
}

async function startEdit(ctx, user, group) {
  const step = EDIT_GROUPS[group].find((s) => stepApplies(s, user));
  await updateUser(ctx.db, user.tg_id, { edit_step: `${group}:${step}` });
  return ask(ctx, { ...user, reg_step: step }, step);
}

// Javobni saqlaydi va guruhdagi keyingi savolni beradi
async function saveEdit(ctx, view, fields) {
  const { group, step } = view.editing;
  const user = await getUser(ctx.db, view.tg_id);
  const steps = EDIT_GROUPS[group];

  // Platforma havola bilan birga saqlanadi: yarmida tashlab ketilsa, eski juftlik buzilmaydi
  if (step === 'platform') {
    await updateUser(ctx.db, user.tg_id, { edit_step: `${group}:profile:${fields.platform}` });
    return ask(ctx, { ...user, platform: fields.platform, reg_step: 'profile' }, 'profile');
  }

  let changes = fields;
  if (step === 'profile') {
    changes = { ...fields, platform: view.platform, ...(view.platform === 'Instagram' ? {} : NOT_INSTAGRAM) };
  }
  const newAccount = step === 'profile' && (changes.profile !== user.profile || changes.platform !== user.platform);
  // Eski havola profilniki bo'lmagan (reel, ulashish) yoki Meta uni topmagan (nomi xato): akkaunt almashmadi, havola
  // tuzatildi. Skrinshot baribir yangi profil bilan solishtiriladi (review.js: screenshotChecks)
  const fixed = group === 'fixlink' &&
    (!instagramUsername(profileUrl(user.platform, user.profile)) || (user.moderation === 'pending' && (await wasNotFound(ctx.db, user.tg_id))));
  // Eski akkauntning skrinshoti (va "Tasdiqlangan" belgisi) yangisiga o'tmaydi
  if (newAccount && !fixed) changes = { ...changes, stats_file_id: null, stats_key: null, stats2_file_id: null, stats2_key: null, stats_hidden: 0 };
  const merged = { ...user, ...changes };
  const next = steps.slice(steps.indexOf(step) + 1).find((s) => stepApplies(s, merged)) || null;

  // Boshqa akkaunt — bu yangi ariza: tasdiqlangan bloger qayta ko'rikdan o'tadi (darhol, savollar tugashini kutmaydi)
  const recheck = newAccount && user.moderation === 'approved' && (await moderationEnabled(ctx));
  if (recheck) changes = { ...changes, moderation: 'pending' };
  await updateUser(ctx.db, user.tg_id, { ...changes, edit_step: next ? `${group}:${next}` : null });
  const saved = { ...user, ...changes, edit_step: null };

  if (recheck) {
    await ctx.tg.send(user.tg_id, tr(user.lang).editRecheck);
    if (!next) return finishEdit(ctx, saved, group);
    await sendModerationCard(ctx, saved, 'resubmitted');
    await queueReview(ctx, saved);
  }
  return next ? ask(ctx, { ...saved, reg_step: next }, next) : finishEdit(ctx, saved, group);
}

async function finishEdit(ctx, user, group) {
  const T = tr(user.lang);
  const text = T.editSaved(T.summaryBlogger(user));
  if (user.moderation === 'approved') {
    await ctx.tg.send(user.tg_id, text, { reply_markup: homeKeyboard(T, ctx, user.role, user) });
    await sendModerationCard(ctx, user, 'updated');
    // Statistika o'zgardi: agent tekshiradi ("faqat UGC" bo'lsa, 500+ da to'liq kirishni ochadi)
    if (['stats', 'photo', 'link', 'fixlink'].includes(group)) await queueReview(ctx, user, { late: true });
    return undefined;
  }
  if (user.moderation === 'rejected') return showEditMenu(ctx, user, `${text}\n\n${T.editResubmitHint}`);
  await ctx.tg.send(user.tg_id, text, { reply_markup: pendingKeyboard(T, user) });
  await sendModerationCard(ctx, user, 'resubmitted');
  await queueReview(ctx, user);
  return undefined;
}

// Javobni saqlaydi va keyingi qadamni belgilaydi (Telegramga hech narsa yubormaydi)
async function save(ctx, user, fields) {
  const flow = FLOW[user.role];
  const merged = { ...user, ...fields };
  let next = 'done';
  for (let i = flow.indexOf(user.reg_step) + 1; i < flow.length; i += 1) {
    // Hududlar rasmi 1-qadamda (teskari tartibda) kelib bo'lgan bo'lsa, qayta so'ralmaydi
    if (flow[i] === 'stats_geo' && merged.stats2_file_id) continue;
    if (stepApplies(flow[i], merged)) {
      next = flow[i];
      break;
    }
  }
  const changes = { ...fields, reg_step: next };
  if (next === 'done') changes.registered_at = user.registered_at || now();
  await updateUser(ctx.db, user.tg_id, changes);
  // firstRegistration: adminga "yangi foydalanuvchi" xabari uchun (qayta ro'yxatdan o'tishda emas)
  return { ...user, ...changes, firstRegistration: next === 'done' && !user.registered_at };
}

// Keyingi savolni beradi yoki ro'yxatdan o'tishni yakunlaydi
const proceed = (ctx, user) => (user.reg_step === 'done' ? finish(ctx, user) : ask(ctx, user, user.reg_step));

// Avval saqlaymiz, keyin yozamiz: xabar yuborilmay qolsa ham javob yo'qolmaydi
async function advance(ctx, user, fields) {
  if (user.editing) return saveEdit(ctx, user, fields);
  return proceed(ctx, await save(ctx, user, fields));
}

// Ro'yxatdan o'tish tugadi. Yangi profil jamoa tasdiqlaguncha moderatsiyada turadi.
async function finish(ctx, user) {
  const T = tr(user.lang);
  const summary = user.role === 'business' ? T.summaryBusiness(user) : T.summaryBlogger(user);
  const doneText = user.role === 'business' ? T.doneBusiness(summary) : T.doneBlogger(summary);

  // Birinchi marta ro'yxatdan o'tgan bo'lsa — agentlar jadvaliga (Google Sheets) "Yangi" qator
  if (user.firstRegistration) await addToSheet(ctx, user);

  // Tasdiqlangan foydalanuvchi ma'lumotlarini yangiladi: kirish saqlanadi, jamoa o'zgarishni ko'radi
  if (user.moderation === 'approved') {
    try {
      await sendMenuKeyboard(ctx, user.tg_id, T, user.role);
      await ctx.tg.send(user.tg_id, doneText, { reply_markup: homeKeyboard(T, ctx, user.role, user) });
    } finally {
      await sendModerationCard(ctx, user, 'updated');
      // Faqat UGC'dagi bloger ma'lumotini yangiladi: agent obunachi sonini Instagramdan qayta tekshiradi
      if (user.ugc_only) await queueReview(ctx, user);
    }
    return;
  }

  // Moderatorlar sozlanmagan bo'lsa, profil darhol faollashadi
  if (!(await moderationEnabled(ctx))) {
    await updateUser(ctx.db, user.tg_id, { moderation: 'approved' });
    await sendMenuKeyboard(ctx, user.tg_id, T, user.role);
    await ctx.tg.send(user.tg_id, doneText, { reply_markup: homeKeyboard(T, ctx, user.role, user) });
    await sendOpenAds(ctx, user);
    return;
  }

  const resubmitted = Boolean(user.moderation);
  await updateUser(ctx.db, user.tg_id, { moderation: 'pending' });
  try {
    await ctx.tg.send(user.tg_id, T.donePending(summary), { reply_markup: pendingKeyboard(T, user) });
  } finally {
    await sendModerationCard(ctx, { ...user, moderation: 'pending' }, resubmitted ? 'resubmitted' : 'new');
    // Tekshiruvchi agent: xulosani cron kartaga javob qilib yozadi (review.js)
    await queueReview(ctx, user);
  }
}

// Bosh menyu: faqat tasdiqlangan profil ilovani ocha oladi
async function sendHome(ctx, user) {
  const T = tr(user.lang);
  const id = user.tg_id;
  if (user.moderation === 'rejected') return ctx.tg.send(id, T.rejectedNotice, { reply_markup: resubmitKeyboard(T) });
  if (user.moderation !== 'approved') return ctx.tg.send(id, T.pendingHome, { reply_markup: pendingKeyboard(T, user) });
  await sendMenuKeyboard(ctx, id, T, user.role);
  return ctx.tg.send(id, T.home(user.name || user.first_name || ''), { reply_markup: homeKeyboard(T, ctx, user.role, user) });
}

// Yangi vazifalar haqidagi xabarlar: tugma qarama-qarshi amalni ko'rsatadi
const notifyKeyboard = (T, on) => ({
  inline_keyboard: [[on ? { text: T.notifyOffButton, callback_data: 'ntf:off' } : { text: T.notifyOnButton, callback_data: 'ntf:on' }]]
});

// /xabarlar: yangi vazifalar haqidagi xabarlarni yoqish yoki o'chirish (faqat blogerlar)
function notifySettings(ctx, user) {
  const T = tr(user.lang);
  if (!isRegistered(user)) return ctx.tg.send(user.tg_id, T.notRegistered);
  if (user.role !== 'blogger') return ctx.tg.send(user.tg_id, T.notifyBloggersOnly);
  const on = Number(user.notify_ads) !== 0;
  return ctx.tg.send(user.tg_id, T.notifyStatus(on), { reply_markup: notifyKeyboard(T, on) });
}

// Biznes uchun video qo'llanma: vazifa qanday joylanadi (public/elon-joylash-qollanma.mp4, 1080x1920, 115 s).
// Birinchi marta Telegram videoni havola bo'yicha yuklab oladi (20 MB gacha), keyin file_id bilan tez yuboriladi.
// Video almashsa: faylni yangilang va GUIDE_VIDEO_KEY dagi versiyani oshiring.
const GUIDE_VIDEO_KEY = 'guide_video_file_id_v2';
async function sendGuideVideo(ctx, chatId, T) {
  const extra = { width: 1080, height: 1920, duration: 115, supports_streaming: true };
  const cached = await getSetting(ctx.db, GUIDE_VIDEO_KEY);
  if (cached) {
    try {
      return await ctx.tg.file(chatId, 'video', cached, T.guideCaption, extra);
    } catch (e) {
      console.warn('guide video file_id failed:', e.message);
    }
  }
  const msg = await ctx.tg.call('sendVideo', {
    chat_id: chatId, video: `${ctx.origin}/elon-joylash-qollanma.mp4`, caption: T.guideCaption, parse_mode: 'HTML', ...extra
  });
  if (msg?.video?.file_id) await setSetting(ctx.db, GUIDE_VIDEO_KEY, msg.video.file_id);
  return msg;
}

// /qoidalar yoki bosh menyudagi "📋 Qoidalar" tugmasi: rolga mos qoidalar (rules.js)
function sendRules(ctx, user) {
  const T = tr(user.lang);
  if (user.role !== 'business' && user.role !== 'blogger') return ctx.tg.send(user.tg_id, T.notRegistered);
  return ctx.tg.send(user.tg_id, rulesText(user.role, user.lang));
}

// Biznes ma'lumotlarini yangilamaydi: hammasini o'chirib, qaytadan ro'yxatdan o'tadi (eski vazifalar qolmaydi)
function askDeleteBusiness(ctx, user) {
  const T = tr(user.lang);
  return ctx.tg.send(user.tg_id, T.bizDeleteConfirm, {
    reply_markup: {
      inline_keyboard: [[
        { text: T.bizDeleteYes, callback_data: 'biz:yes' },
        { text: T.deleteNo, callback_data: 'biz:no' }
      ]]
    }
  });
}

/* ---------- Moderatsiya guruhi ---------- */

// which: 'all' | 'blogger' | 'business' | 'ads'
async function bindModerationChat(ctx, chatId, which) {
  for (const [kind, key] of Object.entries(MOD_CHAT_KEYS)) {
    if (which === 'all' || which === kind) await setSetting(ctx.db, key, chatId);
  }
}

// "/ulash bloger", "/ulash biznes", "/ulash vazifa" (elon, reklama), argumentsiz — hammasi
function parseBindTarget(arg) {
  const a = String(arg || '').toLowerCase().replace(/[‘’'ʻʼ`]/g, '');
  if (a.startsWith('blog')) return 'blogger';
  if (a.startsWith('biz') || a.startsWith('brend')) return 'business';
  if (a.startsWith('elon') || a.startsWith('vaz') || a.startsWith('rek') || a.startsWith('ads') || a.startsWith('объяв') || a.startsWith('задан')) return 'ads';
  return 'all';
}

// Tasdiq kutayotgan profillar va reklama vazifalari: eng eskilari, kartalari bilan.
// what: { users, ads } — shu chatga qaysilari kerak (alohida guruhlar bo'lsa, har biriga o'zinikilari).
async function sendPendingList(ctx, chatId, lang = 'uz', what = { users: true, ads: true }) {
  const T = tr(lang);
  const { pending, pending_ads: pendingAds } = await getStats(ctx.db);
  const users = what.users ? pending : 0;
  const ads = what.ads ? pendingAds : 0;
  if (!users && !ads) return ctx.tg.send(chatId, T.pendingNone);
  const sendSafe = async (fn) => {
    try {
      await fn();
    } catch (e) {
      console.warn('send pending card failed:', e.message);
    }
  };
  if (users) {
    await ctx.tg.send(chatId, T.pendingCount(users));
    const cards = [];
    for (const u of await listPendingUsers(ctx.db)) {
      await sendSafe(async () => cards.push(await sendModerationCardTo(ctx, u, chatId, lang)));
    }
    await sendSafe(() => addModCards(ctx.db, cards));
  }
  if (ads) {
    await ctx.tg.send(chatId, T.pendingAdsCount(ads));
    for (const c of await listPendingCampaigns(ctx.db)) {
      const owner = await getUser(ctx.db, c.business_id);
      await sendSafe(() => sendAdCard(ctx, c, owner?.name || '', { chatId, lang }));
    }
  }
  return undefined;
}

// Guruh qaysi oqimlarga ulangan: profillar (bloger/biznes) va vazifalar
async function chatKinds(ctx, chatId) {
  const value = async (key) => Number(await getSetting(ctx.db, key)) || null;
  const [blogger, business, ads] = await Promise.all([
    value(MOD_CHAT_KEYS.blogger),
    value(MOD_CHAT_KEYS.business),
    value(MOD_CHAT_KEYS.ads)
  ]);
  return {
    users: chatId === blogger || chatId === business,
    // Vazifalar guruhi bo'lmasa, vazifalar bizneslar guruhiga keladi
    ads: chatId === ads || (!ads && chatId === business)
  };
}

// Guruhdagi xabarlar: botni qo'shish, /ulash, /moderatsiya, /stats, /korishlar. Boshqa xabarlarga javob berilmaydi.
async function onGroupMessage(msg, ctx) {
  const chatId = msg.chat.id;
  const T = tr('uz');

  // Guruh supergroupga aylansa, Telegram yangi ID beradi
  if (msg.migrate_to_chat_id) {
    for (const key of Object.values(MOD_CHAT_KEYS)) {
      if (Number(await getSetting(ctx.db, key)) === chatId) await setSetting(ctx.db, key, msg.migrate_to_chat_id);
    }
    return undefined;
  }

  const admin = isAdmin(msg.from.id, ctx.env);
  const botId = botIdOf(ctx.env.BOT_TOKEN);
  const added =
    msg.group_chat_created || msg.supergroup_chat_created || (msg.new_chat_members || []).some((m) => m.id === botId);
  if (added) {
    if (!admin) return undefined;
    // Birinchi guruh avtomatik ulanadi; keyingilari uchun qanday ulash ko'rsatiladi
    for (const key of Object.values(MOD_CHAT_KEYS)) {
      if (await getSetting(ctx.db, key)) return ctx.tg.send(chatId, T.groupHelp);
    }
    await bindModerationChat(ctx, chatId, 'all');
    return ctx.tg.send(chatId, T.groupBound('all'));
  }

  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (!text.startsWith('/')) return undefined;
  const [head, arg = ''] = text.slice(1).split(/\s+/);
  const cmd = head.split('@')[0].toLowerCase();

  if (cmd === 'ulash') {
    if (!admin) return ctx.tg.send(chatId, T.groupNotAdmin);
    const which = parseBindTarget(arg);
    await bindModerationChat(ctx, chatId, which);
    return ctx.tg.send(chatId, T.groupBound(which));
  }
  if (cmd === 'moderatsiya' || cmd === 'stats' || cmd === 'korishlar') {
    if (!admin && !(await isModerationChat(ctx, chatId))) return undefined;
    if (cmd === 'korishlar') return viewsCommand(ctx, chatId, text.split(/\s+/).slice(1));
    if (cmd === 'stats') return ctx.tg.send(chatId, T.stats(await getStats(ctx.db)));
    const kinds = await chatKinds(ctx, chatId);
    // Hech qaysi oqimga ulanmagan guruhda admin so'rasa — hammasi
    return sendPendingList(ctx, chatId, 'uz', kinds.users || kinds.ads ? kinds : { users: true, ads: true });
  }
  return undefined;
}

async function start(ctx, user, payload) {
  // Jamoa kiritgan biznesni egasiga topshirish havolasi (managed.js)
  const claim = String(payload || '').match(/^claim-([0-9a-f]+)$/);
  if (claim) return previewClaim(ctx, user, claim[1], (lang) => privacyUrl(ctx.env, lang));
  if (isRegistered(user)) return sendHome(ctx, user);
  const { role, lang, ref } = parseStartPayload(payload);
  if (ref && !user.ref) await updateUser(ctx.db, user.tg_id, { ref });
  if (role && lang) return beginAs(ctx, user, role, lang);
  await updateUser(ctx.db, user.tg_id, { reg_step: 'lang' });
  return ctx.tg.send(user.tg_id, tr(user.lang).chooseLang, { reply_markup: langKeyboard('lang', role) });
}

// Rol va til ma'lum: salomlashib, darhol ismni so'raymiz
async function beginAs(ctx, user, role, lang) {
  if (user.role === 'business' && role === 'blogger') await closeBusinessCampaigns(ctx.db, user.tg_id);
  await updateUser(ctx.db, user.tg_id, { lang, role, reg_step: 'name' });
  const updated = { ...user, lang, role, reg_step: 'name' };
  await ctx.tg.send(user.tg_id, tr(lang).welcomeAs(role, privacyUrl(ctx.env, lang)));
  return ask(ctx, updated, 'name');
}

/* ---------- Matnli xabarlar ---------- */

// Pastki tugma matni (har ikki tilda) mos "/" buyrug'iga aylanadi
const MENU_COMMANDS = new Map(['uz', 'ru'].flatMap((lang) => Object.entries(tr(lang).menu).map(([cmd, label]) => [label, `/${cmd}`])));

async function onMessage(msg, ctx) {
  if (!msg.from || msg.from.is_bot) return undefined;
  if (msg.chat?.type === 'group' || msg.chat?.type === 'supergroup') return onGroupMessage(msg, ctx);
  if (msg.chat?.type !== 'private') return undefined;

  const user = await touchUser(ctx.db, msg.from, guessLang(msg.from.language_code), botIdOf(ctx.env.BOT_TOKEN));
  const T = tr(user.lang);
  const id = user.tg_id;
  const raw = typeof msg.text === 'string' ? msg.text.trim() : '';
  const text = MENU_COMMANDS.get(raw) || raw;

  if (text.startsWith('/')) {
    await stopEdit(ctx, user);
    user.edit_step = null;
    const cmd = text.slice(1).split(/[\s@]/)[0].toLowerCase();
    if (cmd === 'start') return start(ctx, user, text.split(/\s+/)[1]);
    if (cmd === 'lang') return ctx.tg.send(id, T.chooseLang, { reply_markup: langKeyboard('setlang') });
    if (cmd === 'help') return ctx.tg.send(id, T.help);
    if (cmd === 'app') return isRegistered(user) ? sendHome(ctx, user) : ctx.tg.send(id, T.notRegistered);
    if (cmd === 'xabarlar' || cmd === 'notify') return notifySettings(ctx, user);
    if (cmd === 'video') return sendGuideVideo(ctx, id, T);
    if (cmd === 'taklif') {
      // Bepul davr sanasi PDF ichida yozilgan: sana o'tgach sanasiz nusxasi yuboriladi
      const file = `Miqyos-tijorat-taklifi${user.lang === 'ru' ? '-ru' : ''}${freePeriodOpen() ? '' : '-2027-02'}.pdf`;
      // Telegram faylni manzili bo'yicha keshlaydi: PDF yangilansa, v ni ham o'zgartiring, aks holda eskisi ketadi
      return ctx.tg.document(id, `${ctx.origin}/${file}?v=2027-01-01`, T.taklifCaption);
    }
    if (cmd === 'qoidalar' || cmd === 'rules') return sendRules(ctx, user);
    // AI savol-javob sinovi (ai.js): hozircha faqat adminlar
    if (cmd === 'ai' && isAdmin(id, ctx.env)) return aiCommand(ctx, id, text);
    // Eski blogerlarga video uslubi savolining namunasi (rules.js): faqat shu adminga keladi
    if (cmd === 'videosavol' && isAdmin(id, ctx.env)) return previewVideoStyle(ctx, id);
    if (cmd === 'stats' && isAdmin(id, ctx.env)) return ctx.tg.send(id, T.stats(await getStats(ctx.db)));
    if (cmd === 'moderatsiya' && isAdmin(id, ctx.env)) return sendPendingList(ctx, id, user.lang);
    if (cmd === 'korishlar' && isAdmin(id, ctx.env)) return viewsCommand(ctx, id, text.split(/\s+/).slice(1));
    // Referal hisobot: /ref — hamma kodlar, /ref dildora — bitta kod
    if (cmd === 'ref' && isAdmin(id, ctx.env)) {
      const code = (text.split(/\s+/)[1] || '').toLowerCase().replace(/[^a-z0-9]/g, '') || null;
      const rows = await getRefStats(ctx.db, code);
      if (!rows.length) return ctx.tg.send(id, code ? `“${code}” kodi bilan hech kim kelmagan.` : 'Referal kodli foydalanuvchi hali yo‘q.');
      const lines = rows.map(
        (r) => `<b>${esc(r.ref)}</b>: jami ${r.total}, ro‘yxatdan o‘tgan ${r.registered}, tasdiqlangan bloger ${r.bloggers}, biznes ${r.businesses}`
      );
      let detail = '';
      if (code) {
        const users = await listRefUsers(ctx.db, code);
        const status = { approved: 'tasdiqlangan ✅', rejected: 'rad etilgan ❌' };
        detail =
          '\n\n' +
          users
            .map((u, i) => {
              const done = u.reg_step === 'done';
              const who = `${esc(u.name || 'ism yo‘q')}${u.username ? ` (@${esc(u.username)})` : ''}`;
              const kind = u.role === 'business' ? 'biznes' : u.role === 'blogger' ? 'bloger' : 'rol tanlanmagan';
              const info = [
                kind,
                done ? status[u.moderation] || 'tasdiq kutmoqda ⏳' : 'ro‘yxatdan o‘tishni tugatmagan',
                u.role === 'blogger' && u.platform ? esc(u.platform) : null,
                u.role === 'blogger' && u.followers ? `${esc(followersLabel(u.followers))} obunachi` : null,
                u.role === 'business' && u.company ? esc(u.company) : null
              ].filter(Boolean);
              const link = u.profile ? `\n   ${esc(u.profile)}` : '';
              return `${i + 1}. ${who}\n   ${info.join(', ')}${link}`;
            })
            .join('\n');
      }
      return ctx.tg.send(id, `Referal hisobot:\n\n${lines.join('\n')}${detail}`);
    }
    // Admin panelga kirish: havola faqat tugmada (matnda bo'lsa, Telegram uni ko'rib chiqib "ishlatib" qo'yishi mumkin)
    if (cmd === 'admin' && isAdmin(id, ctx.env)) {
      return ctx.tg.send(id, T.adminPanel, {
        reply_markup: { inline_keyboard: [[{ text: T.adminPanelButton, url: await createLoginLink(ctx, id) }]] }
      });
    }
    // CRM havolasi (faqat adminlar, tugmada). Kirish CRM'ning o'z login/paroli bilan.
    if (cmd === 'crm' && isAdmin(id, ctx.env)) {
      const url = ctx.env.CRM_URL || 'https://crm.miqyos.uz/';
      return ctx.tg.send(id, T.crmLink, { reply_markup: { inline_keyboard: [[{ text: T.crmButton, url }]] } });
    }
    if (cmd === 'id') return ctx.tg.send(id, T.myId(id));
    if (cmd === 'privacy') return ctx.tg.send(id, T.privacy(privacyUrl(ctx.env, user.lang)));
    if (cmd === 'delete') {
      return ctx.tg.send(id, T.deleteConfirm, {
        reply_markup: {
          inline_keyboard: [[
            { text: T.deleteYes, callback_data: 'del:yes' },
            { text: T.deleteNo, callback_data: 'del:no' }
          ]]
        }
      });
    }
  }

  // UGC video: ro'yxatdan o'tgan bloger tayyor videoni (yoki boshqa faylni) chatga yubordi (ugcvideo.js)
  if (user.role === 'blogger' && isRegistered(user) && hasMedia(msg) && (await receiveMedia(ctx, user, msg))) return undefined;

  // Tahrir paytida boshqa savolga rasm kelsa, u statistika rasmi deb olinadi (pastdagi default)
  const view = editView(user);
  let answering = msg.photo && !STATS_STEPS.has(view.reg_step) ? user : view;
  switch (answering.reg_step) {
    case 'name':
      if (text.length < 2 || text.length > 60 || text.startsWith('/')) return ctx.tg.send(id, T.errName);
      return advance(ctx, answering, { name: text });
    case 'company':
      if (text.length < 2 || text.length > 80 || text.startsWith('/')) return ctx.tg.send(id, T.errCompany);
      return advance(ctx, answering, { company: text });
    case 'profile': {
      // Havola platformaga tegishli bo'lishi kerak; "@user" ham to'liq havolaga aylanadi
      const url = text.startsWith('/') ? null : normalizeProfile(answering.platform, text);
      if (!url) {
        const instagram = answering.platform === 'Instagram' && /instagram\.com/i.test(text);
        return ctx.tg.send(id, instagram ? T.errProfileLink : T.errProfile(answering.platform));
      }
      return advance(ctx, answering, { profile: url });
    }
    case 'stats':
    case 'stats_geo': {
      // Statistika skrinshoti: rasm (Telegram file_id saqlanadi). AI namunaga mos ekranmi deb tekshiradi:
      // mos kelmasa qabul qilinmaydi. Tekshirib bo'lmasa (kalit yo'q, xato) — qabul qilinadi.
      const photo = Array.isArray(msg.photo) ? msg.photo[msg.photo.length - 1] : null;
      if (!photo?.file_id) {
        // Rasm "fayl" bo'lib kelsa (siqilmagan), uni saqlab bo'lmaydi: kartalar sendPhoto bilan yuboriladi
        const asFile = String(msg.document?.mime_type || '').startsWith('image/');
        return ctx.tg.send(id, asFile ? T.errStatsFile : T.errStats, { reply_markup: statsKeyboard(T) });
      }
      const check = await checkShot(ctx, id, photo.file_id);
      // Ikki rasm birga (albom) kelsa, ikkala xabar parallel ishlaydi: AI tekshiruvi davomida
      // birinchisi qadamni o'zgartirgan bo'lishi mumkin, shuning uchun holat bazadan qayta o'qiladi
      if (!answering.editing) {
        const fresh = await getUser(ctx.db, id);
        if (fresh && STATS_STEPS.has(fresh.reg_step)) answering = fresh;
      }
      const expect = expectOf(answering.reg_step, answering.platform);
      if (check && !accepts(expect, check.kind)) {
        console.log('stats rejected:', JSON.stringify({ expect, kind: check.kind, note: check.note }));
        // To'g'ri rasm, faqat tartibi teskari (masalan, ikkalasi albom bo'lib keldi): o'z joyiga saqlanadi
        const swapped = (expect === 'overview' && check.kind === 'geo') || (expect === 'geo' && check.kind === 'overview');
        if (swapped) {
          await updateUser(ctx.db, id, statsFields(ctx, answering, check.kind, photo.file_id));
          return ctx.tg.send(id, T.statsOtherSaved(check.kind), { reply_markup: statsKeyboard(T) });
        }
        return ctx.tg.send(id, T.statsWrong(expect, check.kind), { reply_markup: statsKeyboard(T) });
      }
      return advance(ctx, answering, statsFields(ctx, answering, expect, photo.file_id));
    }
    case 'phone':
      return onPhone(ctx, answering, msg, text);
    default: {
      // Ro'yxatdan o'tgan bloger keyinroq statistika skrinshotini yuborsa: saqlanadi, adminlarga kartada boradi
      const late = Array.isArray(msg.photo) ? msg.photo[msg.photo.length - 1] : null;
      if (late?.file_id && user.role === 'blogger' && isRegistered(user)) {
        // Qaysi rasm ekanini AI aniqlaydi (Instagram: umumiy panel yoki hududlar). Mos bo'lmasa — qabul qilinmaydi.
        const ig = user.platform === 'Instagram';
        const check = await checkShot(ctx, id, late.file_id);
        let expect;
        if (check) {
          if (ig && (check.kind === 'overview' || check.kind === 'geo')) expect = check.kind;
          else if (!ig && accepts('any', check.kind)) expect = 'any';
          else return ctx.tg.send(id, T.statsWrongLate(ig, check.kind));
        } else {
          // Tekshirib bo'lmadi: birinchi rasm bor, ikkinchisi yo'q bo'lsa — bu hududlar rasmi deb olinadi
          expect = !ig ? 'any' : user.stats_file_id && !user.stats2_file_id ? 'geo' : 'overview';
        }
        // save() emas: u 'done' holatidagi foydalanuvchini ro'yxatdan o'tish boshiga qaytarib qo'yardi
        const fields = statsFields(ctx, user, expect, late.file_id);
        await updateUser(ctx.db, id, fields);
        const saved = { ...user, ...fields };
        await ctx.tg.send(id, expect === 'geo' ? T.statsLateGeo(Boolean(saved.stats_file_id)) : T.statsLate);
        if (user.moderation === 'approved') {
          await sendModerationCard(ctx, saved, 'updated');
          // Rasm keyin keldi: agent uni ham tekshirib, jamoaga xulosa yozadi (hech narsani o'zgartirmaydi)
          await queueReview(ctx, saved, { late: true });
        } else if (user.moderation === 'pending') {
          await sendModerationCard(ctx, saved, 'resubmitted');
          await queueReview(ctx, saved);
        }
        return undefined;
      }
      if (BUTTON_STEPS.has(answering.reg_step)) return ctx.tg.send(id, T.useButtons);
      if (!isRegistered(user)) return start(ctx, user);
      return sendHome(ctx, user);
    }
  }
}

async function onPhone(ctx, user, msg, text) {
  const T = tr(user.lang);
  if (text === T.backButton) return goBack(ctx, user, { remove: true });
  let phone;
  if (msg.contact) {
    if (msg.contact.user_id !== msg.from.id) return ctx.tg.send(user.tg_id, T.errContactNotOwn, { reply_markup: phoneKeyboard(T) });
    phone = normalizePhone(msg.contact.phone_number);
  } else {
    phone = normalizePhone(text, { strict: true });
  }
  if (!phone) return ctx.tg.send(user.tg_id, T.errPhone, { reply_markup: phoneKeyboard(T) });

  if (user.editing) {
    await ctx.tg.send(user.tg_id, T.phoneSaved, { reply_markup: { remove_keyboard: true } });
    await sendMenuKeyboard(ctx, user.tg_id, T, user.role);
    return saveEdit(ctx, user, { phone });
  }
  const updated = await save(ctx, user, { phone });
  await ctx.tg.send(user.tg_id, T.phoneSaved, { reply_markup: { remove_keyboard: true } });
  return proceed(ctx, updated);
}

// Bitta qadam orqaga: oldingi savol qaytadan beriladi, avvalgi javob saqlanib turadi (yangisi yozilganda almashadi)
async function goBack(ctx, user, { remove = false } = {}) {
  if (user.editing) {
    if (remove) {
      await ctx.tg.send(user.tg_id, tr(user.lang).backDone, { reply_markup: { remove_keyboard: true } });
      await sendMenuKeyboard(ctx, user.tg_id, tr(user.lang), user.role);
    }
    return showEditMenu(ctx, await getUser(ctx.db, user.tg_id));
  }
  const prev = prevStep(user);
  if (!prev) return undefined;
  await updateUser(ctx.db, user.tg_id, { reg_step: prev });
  if (remove) await ctx.tg.send(user.tg_id, tr(user.lang).backDone, { reply_markup: { remove_keyboard: true } });
  return ask(ctx, { ...user, reg_step: prev }, prev);
}

/* ---------- Tugmalar ---------- */

// Qarordan keyin xabarda qoladigan tugmalar: post havolasi va "Videoni qayta yuborish" (UGC video fayli)
const keepButton = (b) => Boolean(b.url) || /^(uv:g|geo):/.test(String(b.callback_data || ''));

const ANSWER_KINDS = new Set(['cat', 'niche', 'vst', 'rgn', 'rls', 'pst', 'acc', 'rch', 'stats', 'plat', 'fol', 'back']);

async function onCallback(cq, ctx) {
  // Tugma bosilganini Telegramga bildirish. Bu bezak: xato bo'lsa ham javob saqlanaveradi.
  const ack = (text, alert = false) =>
    ctx.tg.answer(cq.id, text, alert).catch((e) => console.warn('answerCallbackQuery failed:', e.message));

  if (!cq.from || !cq.message) return ack();

  // Shaxsiy chatdagi tugma: foydalanuvchi shu botga yozgan (guruhdagi moderatsiya tugmasi hisobga olinmaydi)
  const viaBot = cq.message.chat?.type === 'private' ? botIdOf(ctx.env.BOT_TOKEN) : null;
  const row = await touchUser(ctx.db, cq.from, guessLang(cq.from.language_code), viaBot);
  const T = tr(row.lang);
  const [kind, value, extra] = String(cq.data || '').split(':');
  // Savol tugmalari ma'lumotini yangilayotgan blogerda ham ishlaydi (editView)
  const user = ANSWER_KINDS.has(kind) ? editView(row) : row;
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  const stale = () => ack(T.staleButton);

  // Savol xabaridagi tugmalarni olib, tanlangan javobni yozib qo'yadi
  const markChosen = async (label) => {
    try {
      await ctx.tg.edit(chatId, messageId, `${esc(cq.message.text || '')}\n\n<b>→ ${esc(label)}</b>`);
    } catch {
      /* xabar juda eski bo'lsa tahrirlab bo'lmaydi */
    }
  };

  switch (kind) {
    // Yangi vazifa xabaridagi yoki /xabarlar dagi tugma
    case 'ntf': {
      if ((value !== 'on' && value !== 'off') || user.role !== 'blogger') return stale();
      const on = value === 'on';
      await updateUser(ctx.db, user.tg_id, { notify_ads: on ? 1 : 0 });
      await ack();
      return ctx.tg.send(user.tg_id, on ? T.notifyOn : T.notifyOff, { reply_markup: notifyKeyboard(T, on) });
    }
    // Saytdan kelgan reklama arizasi kartasidagi "✅ Bog'landim" (lead.js)
    case 'lead': {
      if (value !== 'done') return stale();
      if (!(await canModerate(ctx, cq.from.id, chatId))) return ack(T.modNoRights, true);
      const lead = await getLead(ctx.db, Number(extra));
      if (!lead) return stale();
      const by = lead.contacted_by || (cq.from.username ? '@' + cq.from.username : [cq.from.first_name, cq.from.last_name].filter(Boolean).join(' '));
      if (lead.status !== 'contacted') await markLeadContacted(ctx.db, lead.id, by);
      await ack(T.leadDoneOk);
      const card = leadCard(T, lead, { contactedBy: by });
      try {
        await ctx.tg.edit(chatId, messageId, card.text, card.extra);
      } catch (e) {
        console.warn('lead card edit failed:', e.message);
      }
      return;
    }
    // Bosh menyudagi "📋 Qoidalar" tugmasi
    case 'rules': {
      await ack();
      return sendRules(ctx, user);
    }
    // "🎬 Vazifa qanday joylanadi?": biznes uchun video qo'llanma
    case 'guide': {
      await ack();
      return sendGuideVideo(ctx, user.tg_id, T);
    }
    // "Orqaga": faqat hozirgi savolning o'zidagi tugma ishlaydi
    case 'back': {
      if (user.reg_step !== value || NO_BACK.has(value) || user.reg_step === 'done' || !prevStep(user)) return stale();
      await ack();
      await markChosen(T.backButton);
      return goBack(ctx, user);
    }
    case 'lang': {
      if (user.reg_step !== 'lang' || (value !== 'uz' && value !== 'ru')) return stale();
      await ack();
      await markChosen(value === 'ru' ? 'Русский' : 'O‘zbekcha');
      if (extra === 'business' || extra === 'blogger') return beginAs(ctx, user, extra, value);
      await updateUser(ctx.db, user.tg_id, { lang: value, reg_step: 'role' });
      return ask(ctx, { ...user, lang: value, reg_step: 'role' }, 'role');
    }
    case 'setlang': {
      if (value !== 'uz' && value !== 'ru') return stale();
      await updateUser(ctx.db, user.tg_id, { lang: value });
      const updated = { ...user, lang: value };
      const T2 = tr(value);
      await ack(T2.langSaved);
      try {
        await ctx.tg.edit(chatId, messageId, T2.langSaved);
      } catch {
        /* e'tiborsiz */
      }
      if (isRegistered(updated)) return sendHome(ctx, updated);
      if (updated.reg_step && updated.reg_step !== 'done') return ask(ctx, updated, updated.reg_step);
      return undefined;
    }
    case 'reg': {
      // Eslatmadagi "Davom ettirish": to'xtagan savol qayta beriladi (reminders.js)
      if (value === 'resume') {
        await ack();
        if (isRegistered(user)) return sendHome(ctx, user);
        return user.reg_step ? ask(ctx, user, user.reg_step) : start(ctx, user);
      }
      if (value !== 'restart') return stale();
      await ack();
      // Tasdiqlangan biznes (eski "Ma'lumotlarni yangilash" tugmasi ham) — o'chirib, qayta ro'yxatdan o'tish
      if (user.role === 'business' && isRegistered(user) && user.moderation === 'approved') {
        return askDeleteBusiness(ctx, user);
      }
      // Ro'yxatdan o'tgan bloger boshidan boshlamaydi: kerakli ma'lumotini tanlaydi
      if (user.role === 'blogger' && isRegistered(user)) return showEditMenu(ctx, user);
      await updateUser(ctx.db, user.tg_id, { reg_step: 'role' });
      return ask(ctx, { ...user, reg_step: 'role' }, 'role');
    }
    case 'edit': {
      if (user.role !== 'blogger' || !isRegistered(user)) return stale();
      await ack();
      if (value === 'cancel') {
        await stopEdit(ctx, user);
        return sendHome(ctx, { ...user, edit_step: null });
      }
      if (value === 'resubmit') {
        if (user.moderation !== 'rejected') return undefined;
        await updateUser(ctx.db, user.tg_id, { moderation: 'pending', edit_step: null });
        const saved = { ...user, moderation: 'pending', edit_step: null };
        await ctx.tg.send(user.tg_id, T.donePending(T.summaryBlogger(saved)), { reply_markup: pendingKeyboard(T, saved) });
        await sendModerationCard(ctx, saved, 'resubmitted');
        return queueReview(ctx, saved);
      }
      if (value === 'recheck') {
        if (user.moderation !== 'pending') return undefined;
        await stopEdit(ctx, user);
        return ctx.tg.send(user.tg_id, (await requestRecheck(ctx, user)) ? T.recheckQueued : T.recheckWait);
      }
      return Object.hasOwn(EDIT_GROUPS, value) ? startEdit(ctx, user, value) : undefined;
    }
    case 'role': {
      if (user.reg_step !== 'role' || (value !== 'business' && value !== 'blogger')) return stale();
      await ack();
      await markChosen(value === 'business' ? T.roleBusiness : T.roleBlogger);
      // Biznesdan blogerga o'tganda eski vazifalar yopiladi
      if (user.role === 'business' && value === 'blogger') await closeBusinessCampaigns(ctx.db, user.tg_id);
      // Boshqa rol — boshqa ariza: eski tasdiq yangi rolga o'tmaydi
      const switched = user.role && user.role !== value ? { moderation: null, ugc_only: 0 } : {};
      await updateUser(ctx.db, user.tg_id, { ...switched, role: value, reg_step: 'name' });
      // Biznes egalari platformani do'kon deb o'ylamasin
      if (value === 'business') await ctx.tg.send(chatId, T.notShop);
      return ask(ctx, { ...user, ...switched, role: value, reg_step: 'name' }, 'name');
    }
    // Biznes sohasi: katta soha tanlanganda xabar o'sha sohaning turlariga almashadi ("list" — sohalarga qaytish)
    case 'sec': {
      const sector = findSector(value);
      if (user.reg_step !== 'category' || (value !== 'list' && !sector)) return stale();
      await ack();
      const lang = user.lang === 'ru' ? 'ru' : 'uz';
      try {
        if (value === 'list') {
          await ctx.tg.edit(chatId, messageId, T.askCategory, {
            reply_markup: withBack(T, 'category', {
              inline_keyboard: SECTORS.map((s) => [{ text: s[lang], callback_data: `sec:${s.id}` }])
            })
          });
        } else {
          await ctx.tg.edit(chatId, messageId, `${T.askCategory}\n\n<b>${esc(sector[lang])}</b>\n${T.askCategoryType}`, {
            reply_markup: {
              inline_keyboard: [
                ...sector.items.map((c) => [{ text: c[lang], callback_data: `cat:${c.id}` }]),
                [{ text: T.backButton, callback_data: 'sec:list' }]
              ]
            }
          });
        }
      } catch {
        /* xabar juda eski bo'lsa tahrirlab bo'lmaydi */
      }
      return undefined;
    }
    // Biznes toifasi (cat:) yoki bloger yo'nalishi (niche:). Eski "cat:" tugmalari yo'nalish uchun ham ishlaydi.
    case 'cat':
    case 'niche': {
      const step = user.reg_step;
      const valid = step === 'category' ? kind === 'cat' && isCategory(value) : step === 'niche' && isNiche(value);
      if (!valid) return stale();
      await ack();
      await markChosen(step === 'niche' ? nicheLabel(value, user.lang) : catLabel(value, user.lang));
      return advance(ctx, user, { [step]: value });
    }
    // Bir martalik savol xabaridagi javob (rules.js: videoStyle). Jamoaga karta yuborilmaydi: ko'p bloger birdan javob beradi.
    // Uslub allaqachon belgilangan bo'lsa (bloger yoki moderator), eski xabar uni o'zgartirmaydi.
    case 'vsq': {
      const style = findVideoStyle(value);
      if (!style) return stale();
      const label = style[user.lang === 'ru' ? 'ru' : 'uz'];
      if (extra === 't') return ack(`Namuna: «${label}» tanlandi, hech narsa saqlanmadi.`, true);
      if (user.role !== 'blogger' || !isRegistered(user)) return stale();
      if (user.video_style) return ack(T.videoStyleAlready, true);
      await updateUser(ctx.db, user.tg_id, { video_style: value });
      await ack();
      await markChosen(label);
      return ctx.tg.send(user.tg_id, T.videoStyleThanks);
    }
    case 'vst': {
      const style = findVideoStyle(value);
      if (user.reg_step !== 'video_style' || !style) return stale();
      await ack();
      await markChosen(style[user.lang === 'ru' ? 'ru' : 'uz']);
      return advance(ctx, user, { video_style: value });
    }
    case 'rgn': {
      if (user.reg_step !== 'region' || !isRegion(value)) return stale();
      await ack();
      await markChosen(regionLabel(value, user.lang));
      return advance(ctx, user, { region: value });
    }
    // Instagram: reels, postlar va qamrov (istoriya — "rch:")
    case 'rls': {
      if (user.reg_step !== 'reels' || !findReelsReach(value)) return stale();
      await ack();
      await markChosen(reelsLabel(value, user.lang));
      return advance(ctx, user, { reels_views: value });
    }
    case 'pst': {
      if (user.reg_step !== 'posts' || !findReach(value)) return stale();
      await ack();
      await markChosen(reachLabel(value, user.lang));
      return advance(ctx, user, { posts_views: value });
    }
    case 'acc': {
      if (user.reg_step !== 'accounts' || !findAccountsReached(value)) return stale();
      await ack();
      await markChosen(accountsLabel(value, user.lang));
      return advance(ctx, user, { accounts_reached: value });
    }
    case 'biz': {
      if (user.role !== 'business' || !isRegistered(user)) return stale();
      if (value === 'delete') {
        await ack();
        return askDeleteBusiness(ctx, user);
      }
      if (value === 'no') {
        await ack();
        try {
          await ctx.tg.edit(chatId, messageId, T.deleteCancelled);
        } catch {
          /* e'tiborsiz */
        }
        return undefined;
      }
      if (value !== 'yes') return stale();
      await ack();
      // Profil, vazifalar va ularga kelgan so'rovlar o'chadi; til saqlanib, rol savolidan boshlanadi
      await deleteUserData(ctx.db, user.tg_id);
      try {
        await ctx.tg.edit(chatId, messageId, T.bizDeleted);
      } catch {
        /* e'tiborsiz */
      }
      const fresh = await touchUser(ctx.db, cq.from, user.lang, viaBot);
      await updateUser(ctx.db, fresh.tg_id, { lang: user.lang, reg_step: 'role' });
      return ask(ctx, { ...fresh, lang: user.lang, reg_step: 'role' }, 'role');
    }
    case 'rch': {
      if (user.reg_step !== 'reach' || !findReach(value)) return stale();
      await ack();
      await markChosen(reachLabel(value, user.lang));
      return advance(ctx, user, { reach: value });
    }
    case 'stats': {
      // Skrinshotsiz davom etish (oldin yuborilgan bo'lsa, o'shanisi saqlanib qoladi)
      if (value !== 'skip' || !STATS_STEPS.has(user.reg_step)) return stale();
      await ack();
      await markChosen(T.statsSkip);
      return advance(ctx, user, {});
    }
    case 'plat': {
      if (user.reg_step !== 'platform' || !isPlatform(value)) return stale();
      await ack();
      await markChosen(value);
      return advance(ctx, user, { platform: value, ...(value === 'Instagram' ? {} : NOT_INSTAGRAM) });
    }
    case 'fol': {
      if (user.reg_step !== 'followers' || !findFollowers(value)) return stale();
      await ack();
      await markChosen(followersLabel(value, user.lang));
      return advance(ctx, user, { followers: value });
    }
    case 'ap': {
      const appId = Number(extra);
      const decision = value === 'a' ? 'accepted' : value === 'r' ? 'rejected' : null;
      if (!decision || !Number.isSafeInteger(appId)) return stale();
      // Ro'yxatdan o'tish yarim qolgan yoki profil tasdiqlanmagan bo'lsa — sababini aytamiz
      if (!isRegistered(user)) return ack(T.errFinishRegistration, true);
      if (user.moderation !== 'approved') return ack(T.errNotApproved, true);
      try {
        await decide(ctx, user, appId, decision);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        const messages = { already_decided: T.errAlreadyDecided, campaign_full: T.errCampaignFull };
        return ack(messages[e.code] || T.errNotFound, true);
      }
      return ack(decision === 'accepted' ? T.decidedAccepted : T.decidedRejected);
    }
    // Xavfsiz barter: biznes blogerning natijasini tasdiqlaydi ("Bajarildi") yoki "Muammo bor" deydi
    case 'rs': {
      const appId = Number(extra);
      const decision = value === 'c' ? 'confirmed' : value === 'd' ? 'disputed' : null;
      if (!decision || !Number.isSafeInteger(appId)) return stale();
      if (!isRegistered(user)) return ack(T.errFinishRegistration, true);
      if (user.moderation !== 'approved') return ack(T.errNotApproved, true);
      try {
        await decideResultBy(ctx, user, appId, decision);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        const messages = { result_decided: T.errResultDecided, result_missing: T.errResultMissing };
        return ack(messages[e.code] || T.errNotFound, true);
      }
      await ack(decision === 'confirmed' ? T.resultConfirmedShort : T.resultDisputedShort);
      // Tugmalar olib tashlanadi, post havolasi qoladi
      const keep = (cq.message.reply_markup?.inline_keyboard || []).map((row) => row.filter(keepButton)).filter((row) => row.length);
      try {
        const done = await getApplicationFull(ctx.db, appId);
        const line = decision === 'confirmed' ? (isUgc(done) ? T.resultConfirmedLineUgc : T.resultConfirmedLine) : T.resultDisputedLine;
        await editMessage(ctx, chatId, messageId, `${esc(cq.message.text || '')}

${line}`, {
          reply_markup: { inline_keyboard: keep }
        });
      } catch {
        /* xabar juda eski bo'lsa tahrirlab bo'lmaydi */
      }
      return undefined;
    }
    // Jamoa boshqaradigan biznes: so'rov (mp) va natija (mr) bo'yicha qarorni guruh a'zosi yoki admin beradi
    case 'mp':
    case 'mr': {
      const appId = Number(extra);
      const decision = (kind === 'mp' ? { a: 'accepted', r: 'rejected' } : { c: 'confirmed', d: 'disputed' })[value];
      if (!decision || !Number.isSafeInteger(appId)) return stale();
      if (!(await canModerate(ctx, user.tg_id, chatId))) return ack(T.modNoRights, true);
      const TM = cq.message.chat.type === 'private' ? T : tr('uz');
      try {
        if (kind === 'mp') await decideForManaged(ctx, appId, decision);
        else await decideResultForManaged(ctx, appId, decision);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        const messages = {
          already_decided: TM.errAlreadyDecided, campaign_full: TM.errCampaignFull, not_managed: TM.errNotManaged,
          result_decided: TM.errResultDecided, result_missing: TM.errResultMissing, forbidden: TM.errNotApproved
        };
        return ack(messages[e.code] || TM.errNotFound, true);
      }
      await ack();
      // So'rov kartasining matnini decide() o'zi yangilaydi; bu yerda tugmalar olinadi, post havolasi qoladi
      try {
        const keep = (cq.message.reply_markup?.inline_keyboard || []).map((row) => row.filter(keepButton)).filter((row) => row.length);
        if (kind === 'mr') {
          const line = `${decision === 'confirmed' ? TM.resultConfirm : TM.resultDispute} · ${esc(user.name || user.first_name || '')}`;
          await editMessage(ctx, chatId, messageId, `${esc(cq.message.text || '')}\n\n<b>${line}</b>`, { reply_markup: { inline_keyboard: keep } });
        } else {
          await ctx.tg.editMarkup(chatId, messageId, { inline_keyboard: keep });
        }
      } catch {
        /* tugmalar allaqachon olingan yoki xabar juda eski */
      }
      return undefined;
    }
    // UGC video fayli (ugcvideo.js): s — bloger videoni yuborishni boshlaydi, p — video qaysi vazifa uchunligini tanlaydi,
    // g — biznes (jamoa boshqaradigan biznesda jamoa) videoni shu chatga qayta oladi
    case 'uv': {
      const appId = Number(extra);
      if (!['s', 'p', 'g'].includes(value) || !Number.isSafeInteger(appId)) return stale();
      try {
        if (value === 'g') {
          await resendVideo(ctx, user, appId, chatId);
          return ack(T.ugcVideoResent);
        }
        if (cq.message.chat?.type !== 'private') return stale();
        if (value === 's') {
          await requestVideo(ctx, user, appId);
          return ack();
        }
        const attached = await pickVideo(ctx, user, appId, cq.message.reply_to_message);
        await ack();
        if (attached !== false) {
          try {
            await ctx.tg.editMarkup(chatId, messageId, { inline_keyboard: [] });
          } catch {
            /* e'tiborsiz */
          }
        }
        return undefined;
      } catch (e) {
        if (e instanceof AppError) return ack(value === 'g' ? T.errNotFound : e.code === 'forbidden' ? T.errNotApproved : T.ugcVideoGone, true);
        if (e instanceof TelegramError) return ack(T.ugcVideoFail, true);
        throw e;
      }
    }
    // Biznes egasi topshirish havolasini tasdiqladi
    case 'clm': {
      if (value !== 'y' || !CLAIM_TOKEN_RE.test(extra || '') || cq.message.chat.type !== 'private') return stale();
      const result = await acceptClaim(ctx, user, extra);
      if (result.error) return ack(result.error === 'gone' ? T.claimGone : T.claimRefused(result.error), true);
      await ack();
      try {
        await ctx.tg.editMarkup(chatId, messageId, { inline_keyboard: [] });
      } catch {
        /* e'tiborsiz */
      }
      return undefined;
    }
    // Jamoa keysni saytdan yashiradi (h) yoki qaytaradi (s)
    case 'cs': {
      const appId = Number(extra);
      if (!['h', 's'].includes(value) || !Number.isSafeInteger(appId)) return stale();
      if (!(await canModerate(ctx, user.tg_id, chatId))) return ack(T.modNoRights, true);
      const TM = cq.message.chat.type === 'private' ? T : tr('uz');
      let a;
      try {
        a = await hideCase(ctx, appId, value === 'h');
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return ack(e.code === 'already' ? TM.modAlready : TM.modGone, true);
      }
      await ack(value === 'h' ? TM.caseHiddenShort : TM.caseShownShort);
      try {
        await ctx.tg.editMarkup(chatId, messageId, caseKeyboard(TM, a, value === 'h'));
      } catch {
        /* e'tiborsiz */
      }
      return undefined;
    }
    // Hududlar skrinshoti: rasm shu chatga, kartaga javob qilib yuboriladi
    case 'geo': {
      const bloggerId = Number(extra);
      if (!/^[0-9a-f]{16}$/.test(value || '') || !Number.isSafeInteger(bloggerId)) return stale();
      const TM = cq.message.chat.type === 'private' ? T : tr('uz');
      const shot = await ctx.db
        .prepare('SELECT stats2_file_id FROM users WHERE tg_id = ?1 AND stats2_key = ?2 AND stats2_file_id IS NOT NULL')
        .bind(bloggerId, value)
        .first();
      if (!shot) return ack(TM.geoGone, true);
      await ack();
      try {
        await ctx.tg.photo(chatId, shot.stats2_file_id, TM.geoButton, {
          reply_parameters: { message_id: messageId, allow_sending_without_reply: true }
        });
      } catch (e) {
        console.warn('send geo screenshot failed:', e.message);
      }
      return undefined;
    }
    case 'del': {
      if (value !== 'yes' && value !== 'no') return stale();
      await ack();
      if (value === 'yes') await deleteUserData(ctx.db, user.tg_id);
      try {
        await ctx.tg.edit(chatId, messageId, value === 'yes' ? T.deleted : T.deleteCancelled);
      } catch {
        /* e'tiborsiz */
      }
      return undefined;
    }
    case 'mod': {
      // Profilni tasdiqlash, rad etish yoki bloklash: adminlar va moderatsiya guruhi a'zolari
      const targetId = Number(extra);
      if (!['a', 'u', 'r', 'b', 'f'].includes(value) || !Number.isSafeInteger(targetId)) return stale();
      if (!(await canModerate(ctx, user.tg_id, chatId))) return ack(T.modNoRights, true);
      const TM = cq.message.chat.type === 'private' ? T : tr('uz');
      // 'u' — tasdiqlash, lekin faqat UGC video uchun
      const ugcOnly = value === 'u';
      const action = ugcOnly ? 'a' : value;
      let line;
      try {
        if (value === 'f') {
          if (!(await openFullAccess(ctx, targetId))) throw new AppError('already', 409);
          line = TM.modFullOpened(user.name || user.first_name || '');
        } else {
          await moderate(ctx, user.tg_id, targetId, action, { chatId, messageId }, { ugcOnly });
          line = decisionLine(TM, action, user.name || user.first_name || '', ugcOnly);
        }
        await ack();
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        await ack(e.code === 'already' ? TM.modAlready : TM.modGone, true);
        if (e.code !== 'already' || value === 'f') return undefined;
        // Eski kartada tugmalar qolib ketgan: kim qaror qilgani yoziladi va tugmalar olinadi
        const target = await getUser(ctx.db, targetId);
        const by = target?.moderated_by ? await getUser(ctx.db, target.moderated_by) : null;
        line = decisionLine(TM, action, by?.name || by?.first_name || '', target?.ugc_only);
      }
      // Qaror tugmalari olib tashlanadi, profil havolasi qoladi
      const keep = (cq.message.reply_markup?.inline_keyboard || []).map((row) => row.filter(keepButton)).filter((row) => row.length);
      try {
        const original = esc(cq.message.text || cq.message.caption || '');
        await editMessage(ctx, chatId, messageId, `${original}\n\n${line}`, { reply_markup: { inline_keyboard: keep } });
      } catch {
        /* xabar juda eski bo'lsa tahrirlab bo'lmaydi */
      }
      return undefined;
    }
    case 'cm': {
      // Reklama vazifasini tasdiqlash yoki rad etish: adminlar va jamoa guruhi a'zolari
      const campaignId = Number(extra);
      if (!['a', 'r'].includes(value) || !Number.isSafeInteger(campaignId)) return stale();
      if (!(await canModerate(ctx, user.tg_id, chatId))) return ack(T.modNoRights, true);
      const TM = cq.message.chat.type === 'private' ? T : tr('uz');
      let result;
      try {
        result = await moderateCampaign(ctx, user.tg_id, campaignId, value);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return ack(e.code === 'already' ? TM.modAlready : TM.modGone, true);
      }
      await ack();
      const who = user.name || user.first_name || '';
      const line = value === 'a' ? TM.adApproved(who) : TM.adRejected(who);
      // Tasdiqlansa "Vazifani yopish" tugmasi qoladi, rad etilsa tugma kerak emas
      const keyboard = value === 'a' ? adKeyboard(TM, result.campaign) : { inline_keyboard: [] };
      try {
        const original = esc(cq.message.text || cq.message.caption || '');
        await editMessage(ctx, chatId, messageId, `${original}\n\n${line}`, { reply_markup: keyboard });
      } catch {
        /* e'tiborsiz */
      }
      return undefined;
    }
    case 'adm': {
      // Vazifani yopish: adminlar va moderatsiya guruhi a'zolari
      if (value !== 'close' || !(await canModerate(ctx, user.tg_id, chatId))) return stale();
      const { changed, campaign } = await closeCampaignByAdmin(ctx.db, Number(extra));
      if (!campaign) return stale();
      if (!changed) return ack(T.adminAlreadyClosed, true);
      await ack();
      try {
        // Xabar matnli yoki rasmli (vazifa rasmi) bo'lishi mumkin
        const closedMarkup = { reply_markup: { inline_keyboard: [] } };
        if (cq.message.photo) {
          await ctx.tg.editCaption(chatId, messageId, `${esc(cq.message.caption || '')}\n\n${T.adminClosed}`, closedMarkup);
        } else {
          await ctx.tg.edit(chatId, messageId, `${esc(cq.message.text || '')}\n\n${T.adminClosed}`, closedMarkup);
        }
      } catch {
        /* e'tiborsiz */
      }
      if (isManagedId(campaign.business_id)) return undefined;
      try {
        await ctx.tg.send(campaign.business_id, tr(campaign.business_lang).toBusinessClosed(campaign.title));
      } catch (e) {
        console.warn('notify business failed:', e.message);
      }
      return undefined;
    }
    default:
      return stale();
  }
}
