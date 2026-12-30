// Miqyos boti: Cloudflare Worker kirish nuqtasi
//
//   POST /telegram/webhook  — Telegramdan keladigan xabarlar
//   POST /telegram/old-webhook — eski botga (@Ovozauz_bot) kelgan xabarlar: yangi botga yo'naltirish (oldbot.js)
//   POST /setup             — webhook, menyu tugmasi va buyruqlarni sozlash (deploydan keyin)
//   /api/*                  — mini ilova API'si
//   GET /img/c/...          — reklama vazifalarining rasmlari (Telegramdan olib beriladi)
//   /admin/login, /api/admin/* — admin panel (sahifasi public/admin/ da)
//   GET /public/cases[/<id>] — saytdagi "Real keyslar" uchun ochiq ma'lumot (results.js)
//   POST /public/lead       — saytdagi reklama arizasi: bazaga yoziladi, jamoa guruhiga keladi (lead.js)
//   qolganlari              — mini ilova fayllari (public/)
//
//   scheduled (cron, har daqiqada, wrangler.toml) — yangi vazifalar haqida blogerlarga xabar (broadcast.js),
//                 eski botdagi rasmlarni ko'chirish va eski foydalanuvchilarga xabar (oldbot.js),
//                 biznes ta'rifi muddati tugaganda dostupni yopish (access.js),
//                 avtomatik eslatmalar (reminders.js), yangi blogerni tekshiruvchi agent (review.js)

import { runAccessCron } from './access.js';
import { handleAdmin } from './admin.js';
import { handleApi } from './api.js';
import { handleUpdate } from './bot.js';
import { sendAdBroadcasts } from './broadcast.js';
import { BRAND } from './constants.js';
import { getSetting, setSetting } from './db.js';
import { tr } from './i18n.js';
import { IMAGE_PATH, STATS_PATH, TEMP_PATH, serveImage, serveStatsImage, serveTempImage } from './images.js';
import { BOT_USERNAME, moveOldFiles, noticeOldUsers, oldTelegram, oldWebhook, setupOldBot } from './oldbot.js';
import { handleLead } from './lead.js';
import { handlePublic } from './results.js';
import { runReminders } from './reminders.js';
import { runReviews } from './review.js';
import { noticeRules } from './rules.js';
import { addUgcButtons, fixGeoButtons } from './geofix.js';
import { runAutoClose } from './services.js';
import { createTelegram, webhookSecret } from './telegram.js';
import { json } from './util.js';

export default {
  async fetch(request, env, exec) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/health') return json({ ok: true });

    // Sayt (miqyos.uz) uchun ochiq ma'lumot: tasdiqlangan keyslar. Kirish talab qilinmaydi.
    if (path === '/public/cases' || path.startsWith('/public/cases/')) {
      if (!env.DB) return json({ error: 'not_configured' }, 503);
      try {
        return await handlePublic(request, { env, db: env.DB, origin: url.origin });
      } catch (e) {
        console.error('public request failed:', e);
        return json({ error: 'server' }, 500);
      }
    }

    // Saytdagi reklama arizasi (biznes.html#ariza). Kirish talab qilinmaydi: himoya lead.js da.
    if (path === '/public/lead') {
      if (!env.BOT_TOKEN || !env.DB) return json({ error: 'not_configured' }, 503);
      try {
        return await handleLead(request, { env, db: env.DB, tg: createTelegram(env.BOT_TOKEN), origin: url.origin, exec });
      } catch (e) {
        console.error('lead request failed:', e);
        return json({ error: 'server' }, 500);
      }
    }

    const image = path.match(IMAGE_PATH);
    const stats = path.match(STATS_PATH);
    const temp = path.match(TEMP_PATH);
    const admin = path === '/admin/login' || path.startsWith('/api/admin/');
    const telegram = path === '/telegram/webhook' || path === '/telegram/old-webhook';
    if (admin || image || stats || temp || telegram || path === '/setup' || path.startsWith('/api/')) {
      if (!env.BOT_TOKEN || !env.DB) return json({ error: 'not_configured' }, 503);
      // exec: javobdan keyin fonda davom etadigan ishlar uchun (waitUntil)
      const ctx = { env, db: env.DB, tg: createTelegram(env.BOT_TOKEN), oldTg: oldTelegram(env), origin: url.origin, exec };
      try {
        if (image) return await serveImage(request, ctx, image, exec);
        if (stats) return await serveStatsImage(request, ctx, stats, exec);
        if (temp) return await serveTempImage(request, ctx, temp, exec);
        if (admin) return await handleAdmin(request, ctx);
        if (path === '/telegram/webhook') return await webhook(request, ctx);
        if (path === '/telegram/old-webhook') return await oldWebhook(request, ctx);
        if (path === '/setup') return await setup(request, ctx);
        return await handleApi(request, ctx);
      } catch (e) {
        console.error('request failed:', e);
        return json({ error: 'server' }, 500);
      }
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },

  // Cron: navbatdagi blogerlarga yangi vazifa haqida xabar. Manzil (mini ilova havolasi uchun) /setup da saqlanadi.
  async scheduled(event, env) {
    if (!env.BOT_TOKEN || !env.DB) return;
    const origin = await getSetting(env.DB, APP_ORIGIN);
    if (!origin) {
      console.warn('scheduled: app origin is not saved yet (run /setup)');
      return;
    }
    const ctx = { env, db: env.DB, tg: createTelegram(env.BOT_TOKEN), oldTg: oldTelegram(env), origin };
    let broadcasting = false; // vazifa xabarlari ketayotgan daqiqada eslatmalar kutadi (so'rovlar chegarasi)
    try {
      const r = await sendAdBroadcasts(ctx);
      broadcasting = r.sent > 0;
      if (r.sent || r.blocked.length || r.skipped) console.log('ad notify:', JSON.stringify({ ...r, blocked: r.blocked.length }));
    } catch (e) {
      console.error('ad notify failed:', e);
    }
    // Eski botdan ko'chish (OLD_BOT_TOKEN bo'lsa). Har biri oz-ozdan: 50 ta so'rov chegarasi.
    try {
      const r = await moveOldFiles(ctx);
      if (r?.moved) console.log('old files moved:', JSON.stringify(r));
    } catch (e) {
      console.error('moving old files failed:', e);
    }
    try {
      const r = await noticeOldUsers(ctx);
      if (r) console.log('old bot notice:', JSON.stringify(r));
    } catch (e) {
      console.error('old bot notice failed:', e);
    }
    // Biznes ta'rifi: muddati tugaganlarning vazifalarini yopish, ertaga tugaydiganlarga eslatma (access.js)
    try {
      const r = await runAccessCron(ctx);
      if (r) console.log('business access:', JSON.stringify(r));
    } catch (e) {
      console.error('business access cron failed:', e);
    }
    // Avtomatik eslatmalar: javobsiz so'rov, yuborilmagan yoki tekshirilmagan natija, chala ro'yxat (reminders.js)
    try {
      const r = broadcasting ? null : await runReminders(ctx);
      if (r) console.log('reminders:', JSON.stringify(r));
    } catch (e) {
      console.error('reminders failed:', e);
    }
    // Yangi blogerni tekshiruvchi agent: daqiqada bittadan (review.js)
    try {
      const r = broadcasting ? null : await runReviews(ctx);
      if (r) console.log('blogger review:', JSON.stringify(r));
    } catch (e) {
      console.error('blogger review failed:', e);
    }
    // Yopilgan vazifalarda javobsiz qolgan so'rovlar: daqiqada bitta blogerga (services.js)
    try {
      const r = broadcasting ? null : await runAutoClose(ctx);
      if (r) console.log('unanswered closed:', JSON.stringify(r));
    } catch (e) {
      console.error('closing unanswered failed:', e);
    }
    // Bir martalik: eski kartalardagi hududlar tugmasini yangilash (settings.geo_buttons_fix = 'go', geofix.js)
    try {
      const r = broadcasting ? null : await fixGeoButtons(ctx);
      if (r) console.log('geo buttons fix:', JSON.stringify(r));
    } catch (e) {
      console.error('geo buttons fix failed:', e);
    }
    // Bir martalik: kutayotgan blogerlar kartasiga «UGC uchun» tugmasi (settings.ugc_buttons_fix = 'go', geofix.js)
    try {
      const r = broadcasting ? null : await addUgcButtons(ctx);
      if (r) console.log('ugc buttons:', JSON.stringify(r));
    } catch (e) {
      console.error('ugc buttons failed:', e);
    }
    // Bir martalik xabarlar (settings: business_rules_notice / blogger_rules_notice / not_shop_notice / tariff_notice / tariff_reminder_notice / closed_ads_notice / blogger_wait_notice / free_offer_notice / bad_link_notice / not_found_notice / video_style_notice / stats_stuck_notice = 'go' bo'lsa)
    for (const role of ['business', 'blogger', 'notShop', 'tariff', 'tariffReminder', 'closedAds', 'bloggerWait', 'freeOffer', 'badLink', 'notFound', 'videoStyle', 'statsStuck']) {
      try {
        const r = await noticeRules(ctx, role);
        if (r) console.log(`${role} notice:`, JSON.stringify(r));
      } catch (e) {
        console.error(`${role} notice failed:`, e);
      }
    }
  }
};

// Sozlamalardagi kalit: mini ilova manzili (https://...workers.dev)
const APP_ORIGIN = 'app_origin';

async function webhook(request, ctx) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = await webhookSecret(ctx.env.BOT_TOKEN);
  if (request.headers.get('x-telegram-bot-api-secret-token') !== secret) return new Response('Forbidden', { status: 403 });

  let update;
  try {
    update = await request.json();
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  try {
    await handleUpdate(update, ctx);
  } catch (e) {
    // Telegram qayta-qayta yubormasligi uchun baribir 200 qaytaramiz
    console.error('update failed:', e);
  }
  return new Response('ok');
}

// Deploy workflow shu manzilni chaqiradi. Kalit bot tokenidan hosil qilinadi.
async function setup(request, ctx) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = await webhookSecret(ctx.env.BOT_TOKEN);
  if (request.headers.get('x-setup-key') !== secret) return json({ error: 'forbidden' }, 403);

  const { tg, origin } = ctx;
  // Cron'da so'rov manzili bo'lmaydi: xabardagi ilova havolasi uchun saqlab qo'yamiz
  await setSetting(ctx.db, APP_ORIGIN, origin);
  const me = await tg.call('getMe');
  // Eski bot yo'naltirish xabarida yangi botning username'i kerak
  await setSetting(ctx.db, BOT_USERNAME, me.username);
  await tg.call('setWebhook', {
    url: `${origin}/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query']
  });
  await tg.call('setChatMenuButton', {
    menu_button: { type: 'web_app', text: BRAND, web_app: { url: `${origin}/` } }
  });
  // Botning Telegram'dagi ismi. Telegram ismni tez-tez o'zgartirishga ruxsat bermaydi,
  // shuning uchun faqat farq qilsa yozamiz, xato bo'lsa ham deploy to'xtamaydi.
  try {
    const current = await tg.call('getMyName');
    if (current?.name !== BRAND) await tg.call('setMyName', { name: BRAND });
  } catch (e) {
    console.error('setMyName failed:', e);
  }

  for (const lang of ['uz', 'ru']) {
    const T = tr(lang);
    const scope = lang === 'ru' ? { language_code: 'ru' } : {};
    await tg.call('setMyCommands', { commands: T.commands, ...scope });
    await tg.call('setMyCommands', { commands: T.groupCommands, scope: { type: 'all_group_chats' }, ...scope });
    await tg.call('setMyDescription', { description: T.description, ...scope });
    await tg.call('setMyShortDescription', { short_description: T.shortDescription, ...scope });
  }

  // Eski bot yangi botga yo'naltiradi. Xato bo'lsa ham yangi bot ishlayveradi.
  let oldBot = null;
  try {
    oldBot = await setupOldBot(ctx, me.username);
  } catch (e) {
    console.error('old bot setup failed:', e);
  }

  return json({ ok: true, bot: me.username, oldBot, app: `${origin}/`, webhook: `${origin}/telegram/webhook` });
}
