// Mini ilova uchun API. Har bir so'rov Telegram initData bilan tekshiriladi.

import {
  CONTENT_MODES, DEAL_TYPES, USAGE_MONTHS, contentModeOf, dealTypeOf, normalizeVideoSpec, videoSpecOf,
  ALL_REGIONS, CATEGORIES, FOLLOWERS, LIMITS, NICHES, PLATFORMS, REGIONS, SECTORS, findSector, isCategory,
  isPlatform, isRegion, normalizeRegions,
  VIDEO_STYLES
} from './constants.js';
import {
  countActiveCampaigns, createCampaign, deleteUserData, enqueueAdBroadcast, getCampaign, listActiveCampaigns, listBloggerApplications,
  listBusinessCampaigns, listBusinessRequests, setCampaignImage, setCampaignStatus, touchUser, updateUser
} from './db.js';
import { accessOut, assertCanPost, ensureAccess, planLimits } from './access.js';
import { tr } from './i18n.js';
import { imageOut, newImageKey, pickSizes, sniffImage, statsImageUrl } from './images.js';
import { complaintOut, decideResultBy, resultOut, reviewResult, submitComplaint, submitResult, validateReview } from './results.js';
import { AppError, adKeyboard, applyToCampaign, decide, moderationEnabled, notifyAdmins, sendAdCard, unmetRequirements } from './services.js';
import { TelegramError, validateInitData } from './telegram.js';
import { requestVideo, resendVideo } from './ugcvideo.js';
import { formatPhone, guessLang, isRegistered, json, normSearch, now, profileUrl } from './util.js';

const META = {
  categories: CATEGORIES,
  sectors: SECTORS,
  niches: NICHES,
  regions: REGIONS,
  platforms: PLATFORMS,
  followers: FOLLOWERS,
  videoStyles: VIDEO_STYLES.map(({ id, uz, ru }) => ({ id, uz, ru }))
};

/* ---------- Javob shakllari ---------- */

function userOut(u) {
  return {
    id: u.tg_id,
    role: u.role,
    lang: u.lang,
    name: u.name || u.first_name || '',
    username: u.username || null,
    company: u.company || null,
    category: u.category || null,
    platform: u.platform || null,
    profile: u.profile || null,
    followers: u.followers || null,
    niche: u.niche || null,
    region: u.region || null,
    videoStyle: u.video_style || null, // bloger: NULL bo'lsa, ilova so'rov yuborishda so'raydi
    moderation: u.moderation || null
  };
}

// viewer — blogerning to'liq profili berilsa, u javob bermagan talablar ro'yxati (unmet) ham qo'shiladi
function campaignOut(c, viewerId, viewer) {
  const accepted = Number(c.accepted) || 0;
  const own = c.business_id === viewerId;
  return {
    id: c.id,
    title: c.title,
    category: c.category,
    dealType: dealTypeOf(c),
    contentMode: contentModeOf(c),
    usageMonths: Number(c.usage_months) || 0,
    adsAllowed: Boolean(c.ads_allowed),
    videoSpec: videoSpecOf(c),
    value: c.value,
    platforms: String(c.platforms || '').split(',').filter(Boolean),
    format: c.format,
    minFollowers: c.min_followers,
    minViews: Number(c.min_views) || 0,
    unmet: viewer?.role === 'blogger' ? unmetRequirements(viewer, c) : undefined,
    days: c.days,
    slots: c.slots,
    city: c.city || '',
    region: c.region || null,
    description: c.description || '',
    image: imageOut(c.id, c),
    status: c.status,
    // pending — jamoa tasdiqlashini kutmoqda, rejected — rad etilgan (faqat egasi ko'radi)
    moderation: c.moderation || 'approved',
    businessName: c.business_name || '',
    accepted,
    left: Math.max(0, c.slots - accepted),
    pending: own ? Number(c.pending) || 0 : undefined,
    myStatus: c.my_status || null,
    own,
    createdAt: c.created_at
  };
}

function myApplicationOut(a) {
  return {
    id: a.id,
    status: a.status,
    message: a.message || '',
    createdAt: a.created_at,
    updatedAt: a.updated_at,
    campaign: {
      id: a.campaign_id,
      title: a.title,
      dealType: dealTypeOf(a),
      contentMode: contentModeOf(a),
      usageMonths: Number(a.usage_months) || 0,
      adsAllowed: Boolean(a.ads_allowed),
      videoSpec: videoSpecOf(a),
      value: a.value,
      format: a.format,
      days: a.days,
      city: a.city || '',
      region: a.region || null,
      status: a.campaign_status,
      businessName: a.company || '',
      image: imageOut(a.campaign_id, a)
    },
    contact:
      a.status === 'accepted'
        ? { name: a.contact_name || '', phone: formatPhone(a.contact_phone), username: a.contact_username || null }
        : null,
    // Xavfsiz barter: post havolasi va biznes qarori (null — hali yuborilmagan)
    result: resultOut(a),
    complaint: complaintOut(a)
  };
}

function requestOut(r) {
  return {
    id: r.id,
    status: r.status,
    message: r.message || '',
    createdAt: r.created_at,
    campaign: { id: r.campaign_id, title: r.title, contentMode: contentModeOf(r) },
    result: resultOut(r),
    blogger: {
      id: r.blogger_id,
      name: r.name || '',
      // Telegram username va telefon faqat so'rov qabul qilingandan keyin (SQL'da ham shunday)
      username: r.status === 'accepted' ? r.username || null : null,
      platform: r.platform,
      profile: r.profile,
      profileUrl: profileUrl(r.platform, r.profile),
      followers: r.followers,
      // Instagram: reels, postlar, istoriya (reach), qamrov 30 kun; boshqalar — faqat reach. Eski: reelsReach.
      reach: r.reach || null,
      reelsViews: r.reels_views || null,
      postsViews: r.posts_views || null,
      accountsReached: r.accounts_reached || null,
      reelsReach: r.reels_reach || null,
      statsImage: statsImageUrl(r.blogger_id, r.stats_key),
      statsImage2: statsImageUrl(r.blogger_id, r.stats2_key),
      verified: Boolean(r.stats_key),
      // Miqyosda tasdiqlangan ishlar soni va o'rtacha baho (baho bo'lmasa null)
      done: r.done_count || 0,
      rating: r.avg_rating ?? null,
      niche: r.niche,
      videoStyle: r.video_style || null,
      region: r.region || null,
      phone: r.status === 'accepted' && r.phone ? formatPhone(r.phone) : null
    }
  };
}

/* ---------- Tekshiruvlar ---------- */

async function readBody(request) {
  try {
    const body = await request.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    /* pastda xato qaytariladi */
  }
  throw new AppError('invalid', 400);
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');

function toInt(v) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[\s ]/g, ''));
  return Number.isInteger(n) ? n : NaN;
}

const between = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

// Admin panel ham vazifani tahrirlashda shu tekshiruvdan foydalanadi
export function validateCampaign(b) {
  const errors = [];
  const title = text(b.title);
  const format = text(b.format);
  const city = text(b.city);
  const description = text(b.description);
  const value = toInt(b.value);
  // Eski mini ilova tur yubormaydi: barter
  const dealType = b.dealType == null || b.dealType === '' ? 'barter' : b.dealType;
  // Eski mini ilova kontent turini yubormaydi: oddiy post
  const contentMode = b.contentMode == null || b.contentMode === '' ? 'post' : b.contentMode;
  const ugc = contentMode === 'ugc';
  // UGC'da obunachi va ko'rish talabi yo'q (kichik blogerlar ham ishlaydi): server o'zi 0 qiladi
  const minFollowers = ugc || b.minFollowers === '' || b.minFollowers == null ? 0 : toInt(b.minFollowers);
  const minViews = ugc || b.minViews === '' || b.minViews == null ? 0 : toInt(b.minViews);
  const usageMonths = ugc ? toInt(b.usageMonths) : 0;
  const videoSpec = ugc ? normalizeVideoSpec(b.videoSpec) : null;
  const adsAllowed = ugc && (b.adsAllowed === true || b.adsAllowed === 1 || b.adsAllowed === '1') ? 1 : 0;
  const days = toInt(b.days);
  const slots = toInt(b.slots);
  const platforms = Array.isArray(b.platforms) ? [...new Set(b.platforms)] : [];
  // Eski mini ilova hududsiz yuborishi mumkin: unda butun O'zbekiston uchun
  // region — bitta hudud, 'all' yoki hududlar ro'yxati
  const region = b.region == null || b.region === '' ? ALL_REGIONS : normalizeRegions(b.region);

  if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) errors.push('title');
  if (!isCategory(b.category)) errors.push('category');
  if (!between(value, LIMITS.valueMin, LIMITS.valueMax)) errors.push('value');
  if (!DEAL_TYPES.includes(dealType)) errors.push('dealType');
  if (!CONTENT_MODES.includes(contentMode)) errors.push('contentMode');
  if (ugc && !USAGE_MONTHS.includes(usageMonths)) errors.push('usageMonths');
  if (ugc && !videoSpec) errors.push('videoSpec');
  if (!platforms.length || !platforms.every(isPlatform)) errors.push('platforms');
  if (format.length < 2 || format.length > LIMITS.formatMax) errors.push('format');
  if (!between(minFollowers, 0, LIMITS.followersMax)) errors.push('minFollowers');
  if (!between(minViews, 0, LIMITS.viewsMax)) errors.push('minViews');
  if (!between(days, 1, LIMITS.daysMax)) errors.push('days');
  if (!between(slots, 1, LIMITS.slotsMax)) errors.push('slots');
  if (!region) errors.push('region');
  if (city.length > LIMITS.cityMax) errors.push('city');
  if (description.length > LIMITS.descriptionMax) errors.push('description');

  if (errors.length) throw new AppError('invalid', 400, { fields: errors });
  return { title, category: b.category, dealType, contentMode, usageMonths, adsAllowed, videoSpec, value, platforms, format, minFollowers, minViews, days, slots, city, region, description };
}

function requireRole(user, role) {
  if (user.role !== role) throw new AppError('forbidden', 403);
}

// Bot foydalanuvchiga yoza olmasa (botni bloklagan yoki fayl Telegram'da topilmadi) — tushunarli xato
async function viaBot(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TelegramError) throw new AppError('bot_chat', 502);
    throw e;
  }
}

// Rasm so'rov tanasida xom baytlar sifatida keladi (multipart emas)
export async function readImage(request) {
  const declared = Number(request.headers.get('content-length'));
  const tooLarge = () => new AppError('image_too_large', 413, { limitMb: LIMITS.imageMaxBytes / 1024 / 1024 });
  if (declared > LIMITS.imageMaxBytes) throw tooLarge();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > LIMITS.imageMaxBytes) throw tooLarge();
  const kind = sniffImage(bytes);
  if (!kind) throw new AppError('image_invalid', 400);
  return { bytes, type: kind.type, name: `miqyos.${kind.ext}` };
}

// Rasmni Telegramga yuklaydi: u biznesning bot bilan chatiga tasdiq sifatida boradi
// (admin panelda, jamoa boshqaradigan biznes uchun — adminning chatiga)
export async function uploadImage(ctx, user, campaign, file) {
  let message;
  try {
    message = await ctx.tg.uploadPhoto(user.tg_id, file, tr(user.lang).imageSaved(campaign.title), {
      disable_notification: true
    });
  } catch (e) {
    if (e instanceof TelegramError) {
      console.warn('image upload failed:', e.message);
      // 400 — Telegram rasmni qabul qilmadi (buzilgan fayl yoki juda cho'zinchoq rasm)
      throw new AppError(e.code === 400 ? 'image_invalid' : 'image_failed', e.code === 400 ? 400 : 502);
    }
    throw e;
  }
  const sizes = pickSizes(message?.photo);
  if (!sizes) throw new AppError('image_failed', 502);
  return { ...sizes, key: newImageKey() };
}

/* ---------- Marshrutlar ---------- */

export async function handleApi(request, ctx) {
  const auth = await validateInitData(request.headers.get('x-telegram-init-data'), ctx.env.BOT_TOKEN);
  if (!auth) return json({ error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  try {
    const user = await touchUser(ctx.db, auth.user, guessLang(auth.user.language_code));
    if (method === 'GET' && path === '/api/me') {
      const u = await ensureAccess(ctx.db, user);
      return json({ user: { ...userOut(u), access: await accessOut(ctx.db, u) }, registered: isRegistered(u), meta: META });
    }
    if (!isRegistered(user)) throw new AppError('not_registered', 403);
    // Moderatsiyadan o'tmagan profil ilovadan foydalana olmaydi
    if (user.moderation !== 'approved') {
      throw new AppError(user.moderation === 'rejected' ? 'moderation_rejected' : 'moderation_pending', 403);
    }

    // Profildagi hududni mini ilovadan o'zgartirish
    if (method === 'PATCH' && path === '/api/me') {
      const { region } = await readBody(request);
      if (!isRegion(region)) throw new AppError('invalid', 400, { fields: ['region'] });
      await updateUser(ctx.db, user.tg_id, { region });
      return json({ user: userOut({ ...user, region }) });
    }
    // Biznesni o'chirish (faqat ilova ichidan): profil, vazifalar va so'rovlar o'chadi, bot qayta ro'yxatdan o'tishni taklif qiladi
    if (method === 'POST' && path === '/api/me/delete') {
      if (user.role !== 'business') throw new AppError('forbidden', 403);
      await deleteUserData(ctx.db, user.tg_id);
      try {
        await ctx.tg.send(user.tg_id, tr(user.lang).bizDeleted);
      } catch {
        /* xabar yetmasa ham o'chirish bajarildi */
      }
      return json({ ok: true });
    }
    return await route(ctx, user, method, path, url, request);
  } catch (e) {
    if (e instanceof AppError) return json({ error: e.code, ...e.extra }, e.status);
    throw e;
  }
}

async function route(ctx, user, method, path, url, request) {
  const { db } = ctx;
  const id = user.tg_id;
  let m;

  // Faol reklama vazifalari ro'yxati. Filtrlar: toifa, platforma, hudud, qidiruv,
  // saralash (new | value) va fit=1 — faqat blogerning o'zi so'rov yubora oladiganlari.
  if (method === 'GET' && path === '/api/campaigns') {
    const params = url.searchParams;
    const category = params.get('category') || null;
    const platform = params.get('platform') || null;
    const region = params.get('region') || null;
    const sort = params.get('sort') === 'value' ? 'value' : 'new';
    const q = normSearch(params.get('q'));
    let rows = await listActiveCampaigns(db, {
      viewerId: id,
      // category: aniq tur id'si yoki katta soha id'si ("g_food": sohaning hamma turlari)
      category: findSector(category) ? findSector(category).items.map((c) => c.id) : isCategory(category) ? [category] : null,
      platform: isPlatform(platform) ? platform : null,
      region: isRegion(region) ? region : null,
      sort
    });
    if (q) {
      rows = rows.filter((c) =>
        normSearch(`${c.title} ${c.business_name} ${c.city} ${c.format} ${c.description}`).includes(q)
      );
    }
    if (params.get('fit') === '1' && user.role === 'blogger') {
      rows = rows.filter(
        (c) =>
          !c.my_status &&
          c.accepted < c.slots &&
          !unmetRequirements(user, c).length
      );
    }
    return json({ campaigns: rows.map((c) => campaignOut(c, id, user)) });
  }

  // Yangi reklama vazifasi (faqat biznes)
  if (method === 'POST' && path === '/api/campaigns') {
    requireRole(user, 'business');
    const data = validateCampaign(await readBody(request));
    // Ta'rif muddati, vazifalar soni va blogerlar chegarasi (access.js)
    const { active } = planLimits(await assertCanPost(db, user, data.slots));
    if ((await countActiveCampaigns(db, id)) >= active) {
      throw new AppError('too_many_campaigns', 409, { limit: active });
    }
    // Jamoa bor bo'lsa, vazifa tasdiqlanguncha blogerlarga ko'rinmaydi
    const moderation = (await moderationEnabled(ctx)) ? 'pending' : 'approved';
    const campaignId = await createCampaign(db, id, { ...data, moderation });
    // Moderatorlar yo'q: vazifa darhol tasdiqlangan, mos blogerlarga xabar navbatga qo'yiladi
    if (moderation === 'approved') await enqueueAdBroadcast(db, campaignId);
    const created = await getCampaign(db, campaignId, id);
    // Vazifalar guruhiga karta: moderatsiyada — tasdiqlash/rad etish, aks holda — yopish tugmasi
    await sendAdCard(ctx, created, user.name);
    return json({ campaign: campaignOut(created, id) }, 201);
  }

  if ((m = path.match(/^\/api\/campaigns\/(\d+)$/))) {
    const campaignId = Number(m[1]);

    if (method === 'GET') {
      const c = await getCampaign(db, campaignId, id);
      // Tasdiqlanmagan vazifani faqat egasi ko'radi; yopilganini — egasi va so'rov yuborganlar
      const own = c && c.business_id === id;
      const hidden = !c || (!own && (c.moderation !== 'approved' || (c.status !== 'active' && !c.my_status)));
      if (hidden) throw new AppError('not_found', 404);
      return json({ campaign: campaignOut(c, id, user) });
    }

    // Vazifani yopish. Yopilgan vazifa qayta ochilmaydi: biznes yangisini joylaydi
    if (method === 'PATCH') {
      requireRole(user, 'business');
      const { status } = await readBody(request);
      if (status !== 'active' && status !== 'closed') throw new AppError('invalid', 400);
      const current = await getCampaign(db, campaignId, id);
      if (!current || current.business_id !== id) throw new AppError('not_found', 404);
      // Rad etilgan vazifani qayta ochib bo'lmaydi: yangisini joylash kerak
      if (status === 'active' && current.moderation === 'rejected') throw new AppError('campaign_rejected', 409);
      if (status === 'active' && current.status !== 'active') throw new AppError('campaign_reopen_blocked', 409);
      await setCampaignStatus(db, campaignId, id, status);
      return json({ campaign: campaignOut(await getCampaign(db, campaignId, id), id) });
    }
  }

  // Vazifa rasmi: faqat vazifa joylanayotganda bir marta qo'yiladi (mini ilova vazifadan keyin darhol yuklaydi).
  // Biznes joylangan vazifani o'zgartira olmaydi: rasmni almashtirish va olib tashlash yopiq, tahrirlash faqat admin panelda.
  if ((m = path.match(/^\/api\/campaigns\/(\d+)\/image$/)) && (method === 'PUT' || method === 'DELETE')) {
    requireRole(user, 'business');
    const campaignId = Number(m[1]);
    const current = await getCampaign(db, campaignId, id);
    if (!current || current.business_id !== id) throw new AppError('not_found', 404);
    const fresh = now() - current.created_at <= LIMITS.imageUploadWindow;
    if (method === 'DELETE' || current.image_key || !fresh) throw new AppError('campaign_locked', 403);

    const image = await uploadImage(ctx, user, current, await readImage(request));
    await setCampaignImage(db, campaignId, id, image);
    // Adminga rasm ham ko'rinsin
    // Moderatsiyadagi vazifa rasmi tasdiqlash tugmalari bilan, tasdiqlangan vazifaniki — yopish tugmasi bilan
    await notifyAdmins(
      ctx,
      (T) => ({
        photo: image.fileId,
        text: T.adminNewImage({ ...current, business_contact: user.name }),
        extra: { reply_markup: adKeyboard(T, current) }
      }),
      'ads'
    );
    return json({ campaign: campaignOut(await getCampaign(db, campaignId, id), id) });
  }

  // Bloger reklama vazifasiga so'rov yuboradi
  if (method === 'POST' && (m = path.match(/^\/api\/campaigns\/(\d+)\/apply$/))) {
    requireRole(user, 'blogger');
    const body = await readBody(request);
    const message = text(body.message);
    if (message.length > LIMITS.messageMax) throw new AppError('invalid', 400, { fields: ['message'] });
    const result = await applyToCampaign(ctx, user, Number(m[1]), message, {
      ugcAck: body.ugcAck === true,
      videoStyle: body.videoStyle
    });
    return json({ application: result }, 201);
  }

  if (method === 'GET' && path === '/api/my/campaigns') {
    requireRole(user, 'business');
    const rows = await listBusinessCampaigns(db, id);
    return json({ campaigns: rows.map((c) => campaignOut(c, id)) });
  }

  if (method === 'GET' && path === '/api/my/applications') {
    requireRole(user, 'blogger');
    const rows = await listBloggerApplications(db, id);
    return json({ applications: rows.map(myApplicationOut) });
  }

  if (method === 'GET' && path === '/api/requests') {
    requireRole(user, 'business');
    const rows = await listBusinessRequests(db, id);
    return json({ requests: rows.map(requestOut) });
  }

  // Biznes so'rovni qabul qiladi yoki rad etadi
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/decision$/))) {
    requireRole(user, 'business');
    const { decision } = await readBody(request);
    const map = { accept: 'accepted', accepted: 'accepted', reject: 'rejected', rejected: 'rejected' };
    if (!map[decision]) throw new AppError('invalid', 400);
    const result = await decide(ctx, user, Number(m[1]), map[decision]);
    return json({ application: result });
  }

  // Xavfsiz barter: bloger reklama natijasini (post havolasi) yuboradi
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/result$/))) {
    requireRole(user, 'blogger');
    const result = await submitResult(ctx, user, Number(m[1]), await readBody(request));
    return json({ result });
  }

  // UGC video (ugcvideo.js): bloger videoni botga yuborishni boshlaydi — bot chatga "videoni yuboring" deb yozadi
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/video\/request$/))) {
    requireRole(user, 'blogger');
    await viaBot(() => requestVideo(ctx, user, Number(m[1])));
    return json({ ok: true });
  }

  // UGC video: biznes blogerning videosini bot chatida qayta oladi
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/video\/send$/))) {
    requireRole(user, 'business');
    await viaBot(() => resendVideo(ctx, user, Number(m[1]), user.tg_id));
    return json({ ok: true });
  }

  // Bloger biznes ustidan shikoyat qiladi (jamoaga boradi)
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/complaint$/))) {
    requireRole(user, 'blogger');
    return json({ complaint: await submitComplaint(ctx, user, Number(m[1]), await readBody(request)) });
  }

  // Biznes natijani tasdiqlaydi ("Bajarildi", fikr va baho bilan) yoki "Muammo bor" deydi
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/result\/decision$/))) {
    requireRole(user, 'business');
    const body = await readBody(request);
    const appId = Number(m[1]);
    if (body.decision === 'confirm') {
      const extra = validateReview(body);
      return json({ result: await decideResultBy(ctx, user, appId, 'confirmed', extra) });
    }
    if (body.decision === 'dispute') {
      const note = text(body.note);
      if (note.length > LIMITS.resultNoteMax) throw new AppError('invalid', 400, { fields: ['note'] });
      return json({ result: await decideResultBy(ctx, user, appId, 'disputed', { note: note || null }) });
    }
    throw new AppError('invalid', 400);
  }

  // Tasdiqlangan natijaga fikr va baho (keyinroq qo'shish yoki o'zgartirish)
  if (method === 'POST' && (m = path.match(/^\/api\/applications\/(\d+)\/review$/))) {
    requireRole(user, 'business');
    return json({ result: await reviewResult(ctx, user, Number(m[1]), await readBody(request)) });
  }

  throw new AppError('not_found', 404);
}
