// Admin panel (sayt ko'rinishida, /admin/):
//   - botda /admin — admin bir martalik kirish havolasini oladi (10 daqiqa);
//   - GET /admin/login?t=... — havola ochilganda brauzerga sessiya cookie'si beriladi (30 kun);
//   - /api/admin/* — panel API'si (faqat ADMIN_IDS dagilar uchun).

import { accessOut, assertCanPost, ensureAccess, setAccess } from './access.js';
import { readImage, uploadImage, validateCampaign } from './api.js';
import { contentModeOf, dealTypeOf, videoSpecOf, ALL_REGIONS, LIMITS, PLATFORMS, REGIONS, SECTORS, findFollowers, isRegion } from './constants.js';
import {
  closeCampaignByAdmin, countActiveCampaigns, createCampaign, deleteUserData, enqueueAdBroadcast, getCampaign, getSetting, getStats, getUser,
  setCampaignImage, setSetting, updateCampaignByAdmin
} from './db.js';
import { catLabel, followersLabel, nicheLabel, regionLabel, tr, viewsFacts } from './i18n.js';
import { forgetImage, imageOut, statsImageUrl } from './images.js';
import {
  createClaim, createManagedBusiness, decideForManaged, decideResultForManaged, getManaged, updateManagedBusiness
} from './managed.js';
import { complaintOut, resultOut, validateReview } from './results.js';
import { AppError, MOD_CHAT_KEYS, appUrl, moderate, moderateCampaign, sendAdCard } from './services.js';
import { sha256Hex } from './telegram.js';
import { MANAGED_BASE, formatPhone, isAdmin, isApproved, isManagedId, json, now, profileUrl } from './util.js';

const LOGIN_TTL = 10 * 60;
const SESSION_TTL = 30 * 24 * 3600;
const COOKIE = 'ovoza_admin';
const PAGE_SIZE = 50;
const TOKEN_RE = /^[0-9a-f]{64}$/;

const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- Kirish ---------- */

// Botdagi /admin buyrug'i uchun: bir martalik kirish havolasi
export async function createLoginLink(ctx, adminId) {
  const token = randomToken();
  const ts = now();
  await ctx.db.prepare('DELETE FROM admin_tokens WHERE expires_at < ?1').bind(ts).run();
  await ctx.db
    .prepare('INSERT INTO admin_tokens (token_hash, admin_id, kind, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(await sha256Hex(token), adminId, 'login', ts + LOGIN_TTL, ts)
    .run();
  return `${ctx.origin}/admin/login?t=${token}`;
}

const page = (title, body, extraHead = '') => `<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>${extraHead}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#EEF1F8;color:#0C1430;padding:16px}
main{max-width:420px;background:#fff;border-radius:16px;padding:28px;text-align:center;box-shadow:0 10px 30px rgba(8,16,60,.12)}
h1{font-size:20px;margin:0 0 10px}p{margin:0;color:#687190;line-height:1.5}a{color:#1E3CCB}</style></head>
<body><main>${body}</main></body></html>`;

const htmlHeaders = (extra = {}) => ({
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  ...extra
});

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function loginFailed() {
  return new Response(
    page('Kirish havolasi eskirgan', '<h1>Havola eskirgan</h1><p>Bu havola ishlatilgan yoki muddati tugagan. Botga <b>/admin</b> yuborib, yangi havola oling.</p>'),
    { status: 400, headers: htmlHeaders() }
  );
}

async function login(ctx, url) {
  const token = url.searchParams.get('t') || '';
  if (!TOKEN_RE.test(token)) return loginFailed();
  const hash = await sha256Hex(token);
  const row = await ctx.db.prepare("SELECT admin_id, expires_at FROM admin_tokens WHERE token_hash = ?1 AND kind = 'login'").bind(hash).first();
  // Havola bir martalik: topilsa darhol o'chiriladi
  if (row) await ctx.db.prepare('DELETE FROM admin_tokens WHERE token_hash = ?1').bind(hash).run();
  if (!row || row.expires_at < now() || !isAdmin(row.admin_id, ctx.env)) return loginFailed();

  const session = randomToken();
  const ts = now();
  await ctx.db
    .prepare('INSERT INTO admin_tokens (token_hash, admin_id, kind, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(await sha256Hex(session), row.admin_id, 'session', ts + SESSION_TTL, ts)
    .run();
  // Panelga o'z sahifamizdan o'tamiz (SameSite=Strict cookie keyingi so'rovlarda yuboriladi)
  return new Response(
    page(
      'Miqyos admin',
      '<h1>Kirildi</h1><p>Admin panel ochilmoqda… Ochilmasa, <a href="/admin/">shu yerni bosing</a>.</p>',
      '<meta http-equiv="refresh" content="0;url=/admin/">'
    ),
    { headers: htmlHeaders({ 'set-cookie': cookie(session, SESSION_TTL) }) }
  );
}

function readCookie(request, name) {
  for (const part of String(request.headers.get('cookie') || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

async function sessionAdmin(request, ctx) {
  const token = readCookie(request, COOKIE);
  if (!token || !TOKEN_RE.test(token)) return null;
  const hash = await sha256Hex(token);
  const row = await ctx.db
    .prepare("SELECT admin_id, expires_at FROM admin_tokens WHERE token_hash = ?1 AND kind = 'session'")
    .bind(hash)
    .first();
  // ADMIN_IDS dan olib tashlangan admin darhol kira olmaydi
  if (!row || row.expires_at < now() || !isAdmin(row.admin_id, ctx.env)) return null;
  return { id: row.admin_id, hash };
}

let botUsername = null;
async function getBotUsername(ctx) {
  if (botUsername) return botUsername;
  try {
    botUsername = (await ctx.tg.call('getMe')).username || null;
  } catch {
    /* kirish sahifasi botsiz ham ishlaydi */
  }
  return botUsername;
}

/* ---------- Javob shakllari ---------- */

const UZ = 'uz';

function bloggerViews(u) {
  return viewsFacts(u, UZ)
    .filter((f) => f.value || u.platform === 'Instagram')
    .map((f) => ({ key: f.key, label: f.label, value: f.value || null }));
}

function userOut(u) {
  const business = u.role === 'business';
  return {
    id: u.tg_id,
    // Jamoa kiritgan va boshqaradigan biznes (managed.js)
    managed: isManagedId(u.tg_id),
    raw: business ? { category: u.category } : null,
    name: u.name || u.first_name || '',
    username: u.username || null,
    phone: u.phone ? formatPhone(u.phone) : null,
    lang: u.lang,
    role: u.role || null,
    registered: u.reg_step === 'done',
    step: u.reg_step || null,
    moderation: u.moderation || null,
    registeredAt: u.registered_at || null,
    createdAt: u.created_at,
    company: business ? u.company || '' : null,
    category: business ? catLabel(u.category, UZ) : null,
    platform: business ? null : u.platform || null,
    profile: business ? null : u.profile || null,
    profileUrl: business ? null : profileUrl(u.platform, u.profile),
    followers: business ? null : followersLabel(u.followers),
    // Ko'rishlar va qamrov, ko'rsatish tartibida. value: null — kiritilmagan (Instagramda panel shunday yozadi).
    views: business ? null : bloggerViews(u),
    niche: business ? null : nicheLabel(u.niche, UZ) || null,
    region: u.region ? regionLabel(u.region, UZ) : null,
    statsImage: u.stats_file_id ? statsImageUrl(u.tg_id, u.stats_key) : null,
    campaigns: u.campaigns_count ?? null,
    applications: u.applications_count ?? null
  };
}

function campaignOut(c) {
  return {
    id: c.id,
    title: c.title,
    dealType: dealTypeOf(c),
    contentMode: contentModeOf(c),
    usageMonths: Number(c.usage_months) || 0,
    adsAllowed: Boolean(c.ads_allowed),
    videoSpec: videoSpecOf(c),
    managed: isManagedId(c.business_id),
    business: { id: c.business_id, company: c.business_name || '', contact: c.business_contact || '' },
    category: catLabel(c.category, UZ),
    region: c.region ? regionLabel(c.region, UZ) : null,
    city: c.city || '',
    value: c.value,
    platforms: String(c.platforms || '').split(',').filter(Boolean),
    format: c.format,
    minFollowers: c.min_followers,
    minViews: Number(c.min_views) || 0,
    days: c.days,
    slots: c.slots,
    description: c.description || '',
    status: c.status,
    moderation: c.moderation || 'approved',
    image: imageOut(c.id, c),
    // Tahrirlash oynasi uchun asl kodlar (nomlar emas)
    raw: { category: c.category, region: c.region || ALL_REGIONS },
    applications: Number(c.applications) || 0,
    accepted: Number(c.accepted) || 0,
    pending: Number(c.pending) || 0,
    createdAt: c.created_at
  };
}

function applicationOut(a) {
  return {
    id: a.id,
    status: a.status,
    message: a.message || '',
    createdAt: a.created_at,
    managed: isManagedId(a.business_id),
    result: resultOut(a),
    complaint: complaintOut(a),
    campaign: { id: a.campaign_id, title: a.title },
    business: { id: a.business_id, company: a.company || '' },
    blogger: {
      id: a.blogger_id,
      name: a.blogger_name || '',
      platform: a.platform,
      followers: followersLabel(a.followers),
      profileUrl: profileUrl(a.platform, a.profile)
    }
  };
}

/* ---------- So'rovlar (SQL) ---------- */

const pageOf = (url) => Math.max(1, Math.min(1000, Number(url.searchParams.get('page')) || 1));
const like = (q) => `%${String(q).trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

async function listUsers(db, url) {
  const where = [];
  const args = [];
  const add = (sql, value) => {
    args.push(value);
    where.push(sql.replaceAll('?', `?${args.length}`));
  };
  const role = url.searchParams.get('role');
  const status = url.searchParams.get('status');
  const q = (url.searchParams.get('q') || '').trim();
  if (status === 'incomplete') where.push("(reg_step IS NULL OR reg_step != 'done')");
  else where.push("reg_step = 'done'");
  if (role === 'managed') add('tg_id >= ?', MANAGED_BASE);
  else if (role === 'blogger' || role === 'business') add('role = ?', role);
  if (['pending', 'approved', 'rejected'].includes(status)) add('moderation = ?', status);
  // Obunachilar oralig'i (faqat blogerlarda bor): '1000-5000' kabi aniq qiymat
  const followers = url.searchParams.get('followers');
  if (followers && findFollowers(followers)) add('followers = ?', followers);
  // Hudud: foydalanuvchida bitta hudud id'si saqlanadi ('samarkand' kabi)
  const region = url.searchParams.get('region');
  if (region && isRegion(region)) add('region = ?', region);
  if (q) {
    // Ism, kompaniya, username, profil; telefon — faqat raqamlari bo'yicha; Telegram ID — aniq
    args.push(like(q));
    const text = args.length;
    const digits = q.replace(/\D/g, '');
    args.push(digits.length >= 3 ? like(digits) : '\u0000');
    const phone = args.length;
    args.push(digits || '-');
    const id = args.length;
    where.push(
      `(name LIKE ?${text} ESCAPE '\\' OR first_name LIKE ?${text} ESCAPE '\\' OR company LIKE ?${text} ESCAPE '\\'` +
        ` OR username LIKE ?${text} ESCAPE '\\' OR profile LIKE ?${text} ESCAPE '\\' OR phone LIKE ?${phone} ESCAPE '\\'` +
        ` OR CAST(tg_id AS TEXT) = ?${id})`
    );
  }
  const whereSql = where.join(' AND ');
  const pageNo = pageOf(url);
  // Filtrga mos jami son va rollar bo'yicha sonlar (panelda ro'yxat ustida ko'rinadi)
  const counts = await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(role = 'blogger'), 0) AS bloggers, COALESCE(SUM(role = 'business'), 0) AS businesses
       FROM users WHERE ${whereSql}`
    )
    .bind(...args)
    .first();
  const total = counts.n;
  const { results } = await db
    .prepare(
      `SELECT u.*,
         (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id) AS campaigns_count,
         (SELECT COUNT(*) FROM applications a WHERE a.blogger_id = u.tg_id) AS applications_count
       FROM users u WHERE ${whereSql}
       ORDER BY (u.moderation = 'pending') DESC, COALESCE(u.registered_at, u.created_at) DESC, u.tg_id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(pageNo - 1) * PAGE_SIZE}`
    )
    .bind(...args)
    .all();
  return {
    users: results.map(userOut),
    total,
    counts: { bloggers: counts.bloggers, businesses: counts.businesses },
    page: pageNo,
    pageSize: PAGE_SIZE
  };
}

const CAMPAIGN_ADMIN_SELECT = `
  SELECT c.*, u.company AS business_name, u.name AS business_contact,
    (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id) AS applications,
    (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'accepted') AS accepted,
    (SELECT COUNT(*) FROM applications a WHERE a.campaign_id = c.id AND a.status = 'pending') AS pending
  FROM campaigns c JOIN users u ON u.tg_id = c.business_id`;

async function listCampaigns(db, url, { businessId = null } = {}) {
  const where = ['1 = 1'];
  const args = [];
  const add = (sql, value) => {
    args.push(value);
    where.push(sql.replaceAll('?', `?${args.length}`));
  };
  const moderation = url?.searchParams.get('moderation');
  const status = url?.searchParams.get('status');
  const q = (url?.searchParams.get('q') || '').trim();
  if (businessId) add('c.business_id = ?', businessId);
  if (['pending', 'approved', 'rejected'].includes(moderation)) add('c.moderation = ?', moderation);
  if (status === 'active' || status === 'closed') add('c.status = ?', status);
  if (q) add("(c.title LIKE ? ESCAPE '\\' OR u.company LIKE ? ESCAPE '\\' OR c.city LIKE ? ESCAPE '\\')", like(q));
  const whereSql = where.join(' AND ');
  const pageNo = url ? pageOf(url) : 1;
  const total = (
    await db.prepare(`SELECT COUNT(*) AS n FROM campaigns c JOIN users u ON u.tg_id = c.business_id WHERE ${whereSql}`).bind(...args).first()
  ).n;
  const { results } = await db
    .prepare(
      `${CAMPAIGN_ADMIN_SELECT} WHERE ${whereSql}
       ORDER BY (c.moderation = 'pending' AND c.status = 'active') DESC, c.created_at DESC, c.id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(pageNo - 1) * PAGE_SIZE}`
    )
    .bind(...args)
    .all();
  return { campaigns: results.map(campaignOut), total, page: pageNo, pageSize: PAGE_SIZE };
}

async function listApplications(db, url, { bloggerId = null, campaignId = null } = {}) {
  const where = ['1 = 1'];
  const args = [];
  const status = url?.searchParams.get('status');
  if (['pending', 'accepted', 'rejected'].includes(status)) {
    args.push(status);
    where.push(`a.status = ?${args.length}`);
  }
  // Jamoa javob berishi kerak: jamoa boshqaradigan bizneslarning kutayotgan so'rov va natijalari
  if (status === 'team') {
    args.push(MANAGED_BASE);
    where.push(`c.business_id >= ?${args.length} AND (a.status = 'pending' OR a.result_status = 'submitted')`);
  }
  if (status === 'complaint') where.push('a.complaint_at IS NOT NULL');
  if (bloggerId) {
    args.push(bloggerId);
    where.push(`a.blogger_id = ?${args.length}`);
  }
  if (campaignId) {
    args.push(campaignId);
    where.push(`a.campaign_id = ?${args.length}`);
  }
  const whereSql = where.join(' AND ');
  const pageNo = url ? pageOf(url) : 1;
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM applications a JOIN campaigns c ON c.id = a.campaign_id WHERE ${whereSql}`).bind(...args).first()).n;
  const { results } = await db
    .prepare(
      `SELECT a.id, a.status, a.message, a.created_at, a.campaign_id, a.blogger_id,
         a.complaint_reason, a.complaint_note, a.complaint_at,
         a.result_status, a.post_url, a.result_file_id, a.result_views, a.result_note, a.dispute_note, a.review, a.rating,
         c.title, c.business_id, b.company,
         g.name AS blogger_name, g.platform, g.profile, g.followers
       FROM applications a
       JOIN campaigns c ON c.id = a.campaign_id
       JOIN users b ON b.tg_id = c.business_id
       JOIN users g ON g.tg_id = a.blogger_id
       WHERE ${whereSql}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(pageNo - 1) * PAGE_SIZE}`
    )
    .bind(...args)
    .all();
  return { applications: results.map(applicationOut), total, page: pageNo, pageSize: PAGE_SIZE };
}

/* ---------- Excel eksporti ---------- */
// Panel hamma ma'lumotni sahifalab oladi va Excel faylni brauzerning o'zida yasaydi (public/admin/xlsx.js).
// Sahifa 500 qator: bitta so'rovga ajratilgan protsessor vaqti (bepul tarifda) qisqa.
const EXPORT_PAGE = 500;

function userExportOut(u) {
  const business = u.role === 'business';
  // Ko'rishlar: Instagram — reels, posts, stories, accounts (va eski legacy); boshqalar — reach
  const views = business ? {} : Object.fromEntries(viewsFacts(u, UZ).map((f) => [f.key, f.value || '']));
  return {
    id: u.tg_id,
    managed: isManagedId(u.tg_id),
    role: u.role,
    name: u.name || u.first_name || '',
    username: u.username || '',
    phone: u.phone ? formatPhone(u.phone) : '',
    lang: u.lang,
    moderation: u.moderation || '',
    registeredAt: u.registered_at || u.created_at,
    company: business ? u.company || '' : '',
    category: business ? catLabel(u.category, UZ) : '',
    platform: business ? '' : u.platform || '',
    profile: business ? '' : profileUrl(u.platform, u.profile) || u.profile || '',
    followers: business ? '' : followersLabel(u.followers),
    reels: views.reels || '',
    posts: views.posts || '',
    stories: views.stories || '',
    accounts: views.accounts || '',
    views: views.reach || '',
    legacy: views.legacy || '',
    niche: business ? '' : nicheLabel(u.niche, UZ) || '',
    region: u.region ? regionLabel(u.region, UZ) : '',
    stats: Boolean(u.stats_file_id),
    notifyAds: Number(u.notify_ads) !== 0,
    campaigns: Number(u.campaigns_count) || 0,
    applications: Number(u.applications_count) || 0
  };
}

function campaignExportOut(c) {
  const o = campaignOut(c);
  return {
    id: o.id,
    title: o.title,
    businessId: o.business.id,
    company: o.business.company,
    contact: o.business.contact,
    category: o.category,
    region: o.region || '',
    city: o.city,
    dealType: o.dealType === 'money' ? 'Pullik' : 'Barter',
    contentMode: o.contentMode === 'ugc' ? 'UGC video' : 'Post',
    usageMonths: o.usageMonths || '',
    adsAllowed: o.contentMode === 'ugc' ? (o.adsAllowed ? 'Ha' : 'Yo‘q') : '',
    value: o.value,
    platforms: o.platforms.join(', '),
    format: o.format,
    minFollowers: o.minFollowers,
    minViews: o.minViews,
    days: o.days,
    slots: o.slots,
    status: o.status,
    moderation: o.moderation,
    applications: o.applications,
    accepted: o.accepted,
    pending: o.pending,
    createdAt: o.createdAt,
    description: o.description
  };
}

function applicationExportOut(a) {
  return {
    id: a.id,
    status: a.status,
    createdAt: a.created_at,
    campaignId: a.campaign_id,
    title: a.title,
    businessId: a.business_id,
    company: a.company || '',
    bloggerId: a.blogger_id,
    bloggerName: a.blogger_name || '',
    bloggerUsername: a.blogger_username || '',
    bloggerPhone: a.blogger_phone ? formatPhone(a.blogger_phone) : '',
    platform: a.platform || '',
    followers: followersLabel(a.followers),
    profile: profileUrl(a.platform, a.profile) || a.profile || '',
    message: a.message || ''
  };
}

// Eng eskisidan boshlab: eksport paytida yangi qator qo'shilsa ham sahifalar siljimaydi
const EXPORTS = {
  users: {
    count: "SELECT COUNT(*) AS n FROM users WHERE reg_step = 'done'",
    rows: `SELECT u.*,
             (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id) AS campaigns_count,
             (SELECT COUNT(*) FROM applications a WHERE a.blogger_id = u.tg_id) AS applications_count
           FROM users u WHERE u.reg_step = 'done'
           ORDER BY COALESCE(u.registered_at, u.created_at), u.tg_id`,
    out: userExportOut
  },
  campaigns: {
    count: 'SELECT COUNT(*) AS n FROM campaigns',
    rows: `${CAMPAIGN_ADMIN_SELECT} ORDER BY c.created_at, c.id`,
    out: campaignExportOut
  },
  applications: {
    count: 'SELECT COUNT(*) AS n FROM applications',
    rows: `SELECT a.id, a.status, a.message, a.created_at, a.campaign_id, a.blogger_id,
             c.title, c.business_id, b.company,
             g.name AS blogger_name, g.username AS blogger_username, g.phone AS blogger_phone,
             g.platform, g.profile, g.followers
           FROM applications a
           JOIN campaigns c ON c.id = a.campaign_id
           JOIN users b ON b.tg_id = c.business_id
           JOIN users g ON g.tg_id = a.blogger_id
           ORDER BY a.created_at, a.id`,
    out: applicationExportOut
  }
};

async function exportPage(db, kind, pageNo) {
  const spec = EXPORTS[kind];
  const total = (await db.prepare(spec.count).first()).n;
  const { results } = await db
    .prepare(`${spec.rows} LIMIT ${EXPORT_PAGE} OFFSET ${(pageNo - 1) * EXPORT_PAGE}`)
    .all();
  return { rows: results.map(spec.out), total, page: pageNo, pageSize: EXPORT_PAGE };
}

async function dashboardStats(db) {
  const base = await getStats(db);
  const week = now() - 7 * 24 * 3600;
  const extra = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE reg_step = 'done' AND registered_at >= ?1) AS new_users,
         (SELECT COUNT(*) FROM campaigns WHERE created_at >= ?1) AS new_ads,
         (SELECT COUNT(*) FROM applications WHERE created_at >= ?1) AS new_applications,
         (SELECT COUNT(*) FROM applications WHERE status = 'pending') AS waiting_applications,
         (SELECT COUNT(*) FROM applications a JOIN campaigns c ON c.id = a.campaign_id
            WHERE c.business_id >= ?2 AND (a.status = 'pending' OR a.result_status = 'submitted')) AS team_applications,
         (SELECT COUNT(*) FROM users WHERE reg_step = 'done' AND moderation = 'pending' AND role = 'blogger') AS pending_bloggers,
         (SELECT COUNT(*) FROM users WHERE reg_step = 'done' AND moderation = 'pending' AND role = 'business') AS pending_businesses,
         (SELECT COUNT(*) FROM users WHERE reg_step IS NOT NULL AND reg_step != 'done') AS incomplete`
    )
    .bind(week, MANAGED_BASE)
    .first();
  // Grafik uchun so'nggi 14 kun (Toshkent vaqti, UTC+5): har kuni yangi foydalanuvchi va so'rovlar
  const TZ = 5 * 3600;
  const DAY = 24 * 3600;
  const today = Math.floor((now() + TZ) / DAY);
  const first = today - 13;
  const { results } = await db
    .prepare(
      `SELECT 'users' AS k, CAST((registered_at + ?2) / ?3 AS INTEGER) AS d, COUNT(*) AS n
         FROM users WHERE reg_step = 'done' AND registered_at >= ?1 GROUP BY d
       UNION ALL
       SELECT 'applications' AS k, CAST((created_at + ?2) / ?3 AS INTEGER) AS d, COUNT(*) AS n
         FROM applications WHERE created_at >= ?1 GROUP BY d`
    )
    .bind(first * DAY - TZ, TZ, DAY)
    .all();
  const daily = Array.from({ length: 14 }, (_, i) => ({ date: (first + i) * DAY - TZ, users: 0, applications: 0 }));
  for (const r of results || []) {
    const day = daily[Number(r.d) - first];
    if (day) day[r.k] = Number(r.n) || 0;
  }
  return {
    bloggers: base.bloggers,
    businesses: base.businesses,
    pendingUsers: base.pending,
    pendingBloggers: extra.pending_bloggers,
    pendingBusinesses: extra.pending_businesses,
    pendingAds: base.pending_ads,
    activeAds: base.active,
    applications: base.applications,
    accepted: base.accepted,
    waitingApplications: extra.waiting_applications,
    teamApplications: extra.team_applications,
    incomplete: extra.incomplete,
    week: { users: extra.new_users, ads: extra.new_ads, applications: extra.new_applications },
    daily
  };
}

async function settings(ctx) {
  const groups = {};
  for (const [kind, key] of Object.entries(MOD_CHAT_KEYS)) {
    const id = Number(await getSetting(ctx.db, key)) || null;
    let title = null;
    if (id) {
      try {
        title = (await ctx.tg.call('getChat', { chat_id: id })).title || null;
      } catch {
        /* bot guruhdan chiqarilgan bo'lishi mumkin */
      }
    }
    groups[kind] = id ? { id, title } : null;
  }
  return { groups, bot: await getBotUsername(ctx) };
}

// Faqat shu blogerning hali javobsiz so'rovlari yopiladi: takror bosilsa, xabar ikkinchi marta bormaydi.
// Jamoa boshqaradigan bizneslarning so'rovlariga jamoa o'zi javob beradi, ular bu yerda yopilmaydi.
async function closeUnanswered(ctx, body) {
  const bloggerId = Number(body.bloggerId);
  const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
  if (!Number.isSafeInteger(bloggerId) || !ids.length || ids.length > 50 || !ids.every(Number.isSafeInteger)) throw new AppError('invalid', 400);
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

/* ---------- Marshrutlar ---------- */

async function readJson(request) {
  try {
    const body = await request.json();
    if (body && typeof body === 'object') return body;
  } catch {
    /* pastda */
  }
  throw new AppError('invalid', 400);
}

export async function handleAdmin(request, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  if (path === '/admin/login') return method === 'GET' ? login(ctx, url) : new Response('Method not allowed', { status: 405 });

  const admin = await sessionAdmin(request, ctx);
  if (!admin) return json({ error: 'unauthorized', bot: await getBotUsername(ctx) }, 401);
  // O'zgartiruvchi so'rovlar faqat panelning o'zidan keladi (boshqa saytdan yuborib bo'lmaydi)
  if (method !== 'GET' && request.headers.get('x-ovoza-admin') !== '1') return json({ error: 'forbidden' }, 403);

  try {
    return await route(ctx, admin, method, path, url, request);
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    const status = { gone: 404, already: 409 }[e.code] || e.status;
    return json({ error: e.code === 'gone' ? 'not_found' : e.code, ...e.extra }, status);
  }
}

async function route(ctx, admin, method, path, url, request) {
  const { db } = ctx;
  let m;

  if (method === 'GET' && path === '/api/admin/me') {
    const me = await getUser(db, admin.id);
    return json({ admin: { id: admin.id, name: me?.name || me?.first_name || '' } });
  }

  if (method === 'POST' && path === '/api/admin/logout') {
    await db.prepare('DELETE FROM admin_tokens WHERE token_hash = ?1').bind(admin.hash).run();
    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'set-cookie': cookie('', 0), 'cache-control': 'no-store' }
    });
  }

  if (method === 'GET' && path === '/api/admin/stats') return json(await dashboardStats(db));
  if (method === 'GET' && path === '/api/admin/users') return json(await listUsers(db, url));
  if (method === 'GET' && path === '/api/admin/campaigns') return json(await listCampaigns(db, url));
  if (method === 'GET' && path === '/api/admin/applications') return json(await listApplications(db, url));
  if (method === 'GET' && path === '/api/admin/settings') return json(await settings(ctx));
  // Excel uchun: /api/admin/export/users?page=2
  if (method === 'GET' && (m = path.match(/^\/api\/admin\/export\/(users|campaigns|applications)$/))) {
    return json(await exportPage(db, m[1], pageOf(url)));
  }

  // Jamoa biznes kiritadi (managed.js): keyin uning nomidan e'lon qo'yadi va so'rovlarga javob beradi
  if (method === 'POST' && path === '/api/admin/businesses') {
    return json({ id: await createManagedBusiness(ctx, admin.id, await readJson(request)) }, 201);
  }
  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/businesses\/(\d+)$/))) {
    await updateManagedBusiness(ctx, Number(m[1]), await readJson(request));
    return json({ ok: true });
  }
  // Biznesga topshirish havolasi (bir martalik)
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/businesses\/(\d+)\/claim$/))) {
    const bot = await getBotUsername(ctx);
    if (!bot) throw new AppError('server', 502);
    const { token, expiresAt } = await createClaim(ctx, admin.id, Number(m[1]));
    return json({ link: `https://t.me/${bot}?start=claim-${token}`, expiresAt });
  }
  // Admin biznes nomidan e'lon joylaydi (jamoa kiritgan yoki botda o'zi ro'yxatdan o'tgan biznes).
  // E'lon darhol tasdiqlangan: mos blogerlarga xabar navbatga qo'yiladi
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/businesses\/(\d+)\/campaigns$/))) {
    const business = await getUser(db, Number(m[1]));
    if (!business || business.role !== 'business' || business.reg_step !== 'done') throw new AppError('not_found', 404);
    if (!isApproved(business)) throw new AppError('forbidden', 403);
    const data = validateCampaign(await readJson(request));
    await assertCanPost(db, business);
    if ((await countActiveCampaigns(db, business.tg_id)) >= LIMITS.activeCampaigns) {
      throw new AppError('too_many_campaigns', 409, { limit: LIMITS.activeCampaigns });
    }
    const id = await createCampaign(db, business.tg_id, { ...data, moderation: 'approved' });
    await enqueueAdBroadcast(db, id);
    await sendAdCard(ctx, await getCampaign(db, id, 0), business.name);
    // Botda o'zi bor biznes o'z nomidan e'lon chiqqanini bilishi kerak
    if (!isManagedId(business.tg_id)) {
      try {
        await ctx.tg.send(business.tg_id, tr(business.lang).toBusinessPosted(data.title));
      } catch (e) {
        console.warn('notify business failed:', e.message);
      }
    }
    return json({ id }, 201);
  }
  // E'lon rasmi: jamoa boshqaradigan biznesniki, boshqalarda faqat rasmsiz e'longa (egasining rasmi
  // almashtirilmaydi). Rasm adminning bot bilan chatiga yuklanadi.
  if (method === 'PUT' && (m = path.match(/^\/api\/admin\/campaigns\/(\d+)\/image$/))) {
    const id = Number(m[1]);
    const current = await getCampaign(db, id, 0);
    if (!current) throw new AppError('not_found', 404);
    if (current.image_key) await getManaged(db, current.business_id);
    const me = await getUser(db, admin.id);
    const image = await uploadImage(ctx, { tg_id: admin.id, lang: me?.lang }, current, await readImage(request));
    await setCampaignImage(db, id, current.business_id, image);
    await forgetImage(ctx.origin, id, current.image_key);
    return json({ ok: true });
  }
  // Javobsiz qolgan so'rovlarni yopish: bitta blogerning so'rovlari birga yopiladi va unga bitta tushuntirish xabari boradi
  if (method === 'POST' && path === '/api/admin/applications/close-unanswered') {
    return json(await closeUnanswered(ctx, await readJson(request)));
  }
  // Jamoa biznes nomidan javob beradi: so'rov va natija
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/applications\/(\d+)\/(decision|result)$/))) {
    const id = Number(m[1]);
    const body = await readJson(request);
    if (m[2] === 'decision') {
      const decision = { accept: 'accepted', reject: 'rejected' }[body.decision];
      if (!decision) throw new AppError('invalid', 400);
      await decideForManaged(ctx, id, decision);
    } else if (body.decision === 'confirm') {
      await decideResultForManaged(ctx, id, 'confirmed', validateReview(body));
    } else if (body.decision === 'dispute') {
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      if (note.length > LIMITS.resultNoteMax) throw new AppError('invalid', 400, { fields: ['note'] });
      await decideResultForManaged(ctx, id, 'disputed', { note: note || null });
    } else {
      throw new AppError('invalid', 400);
    }
    return json({ ok: true });
  }

  // Biznes ta'rifi: bepul sinov yoki pullik (boshlanish va tugash sanasi). Tugash kuni cron dostupni yopadi.
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/users\/(\d+)\/access$/))) {
    const business = await getUser(db, Number(m[1]));
    if (!business || business.role !== 'business') throw new AppError('not_found', 404);
    await setAccess(ctx, admin.id, business, await readJson(request));
    return json({ access: await accessOut(db, await getUser(db, business.tg_id)) });
  }

  // Foydalanuvchi: batafsil, moderatsiya qarori, o'chirish
  if ((m = path.match(/^\/api\/admin\/users\/(\d+)(\/moderation)?$/))) {
    const id = Number(m[1]);
    if (m[2]) {
      if (method !== 'POST') throw new AppError('not_found', 404);
      const { action } = await readJson(request);
      const code = { approve: 'a', reject: 'r', block: 'b' }[action];
      if (!code) throw new AppError('invalid', 400);
      await moderate(ctx, admin.id, id, code);
    } else if (method === 'DELETE') {
      if (!(await getUser(db, id))) throw new AppError('not_found', 404);
      await deleteUserData(db, id);
      return json({ ok: true });
    } else if (method !== 'GET') {
      throw new AppError('not_found', 404);
    }
    const row = await db
      .prepare(
        `SELECT u.*,
           (SELECT COUNT(*) FROM campaigns c WHERE c.business_id = u.tg_id) AS campaigns_count,
           (SELECT COUNT(*) FROM applications a WHERE a.blogger_id = u.tg_id) AS applications_count
         FROM users u WHERE u.tg_id = ?1`
      )
      .bind(id)
      .first();
    if (!row) throw new AppError('not_found', 404);
    const user = userOut(row);
    if (row.role === 'business') user.access = await accessOut(db, await ensureAccess(db, row));
    const related =
      row.role === 'business'
        ? { campaigns: (await listCampaigns(db, null, { businessId: id })).campaigns }
        : { applications: (await listApplications(db, null, { bloggerId: id })).applications };
    return json({ user, ...related });
  }

  // E'lon: batafsil (kelgan so'rovlari bilan)
  if (method === 'GET' && (m = path.match(/^\/api\/admin\/campaigns\/(\d+)$/))) {
    const id = Number(m[1]);
    const row = await db.prepare(`${CAMPAIGN_ADMIN_SELECT} WHERE c.id = ?1`).bind(id).first();
    if (!row) throw new AppError('not_found', 404);
    const { applications } = await listApplications(db, null, { campaignId: id });
    return json({ campaign: campaignOut(row), applications });
  }

  // E'lonni tahrirlash oynasi uchun ro'yxatlar (toifalar, hududlar, platformalar, chegaralar)
  if (method === 'GET' && path === '/api/admin/campaign-options') {
    return json({
      sectors: SECTORS.map((s) => ({ label: s.uz, items: s.items.map((c) => ({ id: c.id, label: c.uz })) })),
      regions: [{ id: ALL_REGIONS, label: regionLabel(ALL_REGIONS, UZ) }, ...REGIONS.map((r) => ({ id: r.id, label: r.uz }))],
      platforms: PLATFORMS,
      limits: LIMITS
    });
  }

  // E'lonni tahrirlash: mini ilovadagi bilan bir xil tekshiruv. Biznesga xabar boradi.
  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/campaigns\/(\d+)$/))) {
    const id = Number(m[1]);
    const current = await db.prepare(`${CAMPAIGN_ADMIN_SELECT} WHERE c.id = ?1`).bind(id).first();
    if (!current) throw new AppError('not_found', 404);
    // Kontent turi (post / UGC) yaratilgandan keyin o'zgarmaydi: tahrirda doim joriy qiymat olinadi
    const body = await readJson(request);
    const data = validateCampaign({
      ...body,
      // Video talablari: yuborilmagan maydonlar joriy qiymatda qoladi (null yoki qisman obyekt ham talablarni standartga qaytarmaydi)
      videoSpec: { ...(videoSpecOf(current) || {}), ...(body.videoSpec && typeof body.videoSpec === 'object' ? body.videoSpec : {}) },
      contentMode: current.content_mode
    });
    // Qabul qilingan blogerlardan kam o'rin qoldirib bo'lmaydi
    if (data.slots < (Number(current.accepted) || 0)) throw new AppError('invalid', 400, { fields: ['slots'] });
    await updateCampaignByAdmin(db, id, data);
    const row = await db.prepare(`${CAMPAIGN_ADMIN_SELECT} WHERE c.id = ?1`).bind(id).first();
    if (isManagedId(row.business_id)) return json({ campaign: campaignOut(row) });
    const lang = (await getUser(db, row.business_id))?.lang;
    try {
      await ctx.tg.send(row.business_id, tr(lang).toBusinessEdited(row.title));
    } catch (e) {
      console.warn('notify business failed:', e.message);
    }
    return json({ campaign: campaignOut(row) });
  }

  // E'lon: moderatsiya qarori va yopish
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/campaigns\/(\d+)\/(moderation|close)$/))) {
    const id = Number(m[1]);
    if (m[2] === 'moderation') {
      const { action } = await readJson(request);
      const code = { approve: 'a', reject: 'r' }[action];
      if (!code) throw new AppError('invalid', 400);
      await moderateCampaign(ctx, admin.id, id, code);
    } else {
      const { changed, campaign } = await closeCampaignByAdmin(db, id);
      if (!campaign) throw new AppError('not_found', 404);
      if (!changed) throw new AppError('already', 409);
      try {
        // Jamoa kiritgan biznesning Telegrami yo'q
        if (!isManagedId(campaign.business_id)) await ctx.tg.send(campaign.business_id, tr(campaign.business_lang).toBusinessClosed(campaign.title));
      } catch (e) {
        console.warn('notify business failed:', e.message);
      }
    }
    const row = await db.prepare(`${CAMPAIGN_ADMIN_SELECT} WHERE c.id = ?1`).bind(id).first();
    return json({ campaign: campaignOut(row) });
  }

  // Moderatsiya guruhini uzish
  if (method === 'DELETE' && (m = path.match(/^\/api\/admin\/settings\/groups\/(blogger|business|ads)$/))) {
    await setSetting(db, MOD_CHAT_KEYS[m[1]], '');
    return json(await settings(ctx));
  }

  throw new AppError('not_found', 404);
}
