// Umumiy yordamchi funksiyalar

import { DEFAULT_PRIVACY_URL, PLATFORM_HOSTS } from './constants.js';

export const now = () => Math.floor(Date.now() / 1000);

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

// Telegram HTML xabarlari uchun matnni xavfsiz qilish
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => HTML_ESC[c]);

// 180000 -> "180 000"
export const fmtNum = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

// Telefon raqamini "+998901234567" ko'rinishiga keltiradi.
// strict: faqat O'zbekiston raqamlari (qo'lda yozilganda).
export function normalizePhone(input, { strict = false } = {}) {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.length === 9) d = `998${d}`;
  if (/^998\d{9}$/.test(d)) return `+${d}`;
  if (!strict && d.length >= 10 && d.length <= 15) return `+${d}`;
  return null;
}

// "+998901234567" -> "+998 90 123 45 67"
export function formatPhone(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (/^998\d{9}$/.test(d)) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10, 12)}`;
  return d ? `+${d}` : '';
}

// Instagram yo'lining username bo'la olmaydigan birinchi qismi (post, reel, ulashish havolasi va hokazo)
const NOT_USERNAME = new Set(['p', 'reel', 'reels', 'tv', 'share', 'stories', 'explore', 'accounts', 'direct', 'instagram', 'com', 'www']);

const igName = (part) => {
  const name = String(part || '').replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(name) && !/^\d+$/.test(name) && !NOT_USERNAME.has(name.toLowerCase()) ? name : null;
};

// Tekshiruvchi agent sababi (blogger_reviews.reasons): Meta akkauntni topmadi. rules.js va bot.js shu matn bo'yicha qidiradi
export const NOT_FOUND_REASON = 'Instagramdan topilmadi';

// "https://instagram.com/madina" -> "madina"; post/reel/story havolalari va g'alati yo'llar -> null
export function instagramUsername(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  return parts.length === 1 ? igName(parts[0]) : null;
}

// Ro'yxatdan o'tishda yozilgan profilni to'liq havolaga aylantiradi: "@user", "user",
// "instagram.com/user" yoki to'liq havola. Boshqa saytning havolasi bo'lsa — null.
export function normalizeProfile(platform, input) {
  // Telefondan nusxalanganda ko'rinmas belgilar ham qo'shilib qoladi
  const raw = String(input ?? '').replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').trim();
  if (!raw || raw.length > 200 || /\s/.test(raw)) return null;
  const hosts = PLATFORM_HOSTS[platform] || [];

  // Havola (sxemasiz ham): domen platformaga tegishli bo'lishi kerak
  if (/^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/|$)/i.test(raw)) {
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase().replace(/^(www|m|vm|vt)\./, '');
    if (!hosts.includes(host)) return null;
    const path = url.pathname.replace(/\/+$/, '');
    if (!path || path === '/') return null;
    // Instagram: faqat profil. "/user/reels" dan username olinadi, "/reel/..." va "/share/..." kimniki ekani noma'lum
    if (platform === 'Instagram') {
      const name = igName(path.split('/')[1]);
      return name ? `https://${url.hostname.toLowerCase()}/${name}` : null;
    }
    // Instagram ulashish havolasidagi ?igsh=... kabi qo'shimchalar kerak emas
    const keepQuery = platform === 'YouTube' && url.searchParams.has('v');
    return `https://${url.hostname.toLowerCase()}${path}${keepQuery ? url.search : ''}`;
  }

  // Faqat username
  if (platform === 'Instagram' && !igName(raw)) return null;
  return profileUrl(platform, raw);
}

// Havolani qisqa ko'rinishda: "instagram.com/user"
export const profileDisplay = (url) => String(url ?? '').replace(/^https?:\/\//i, '').replace(/^www\./i, '');

// Bloger profiliga havola: to'liq havola yoki platforma + username
export function profileUrl(platform, profile) {
  const p = String(profile ?? '').trim();
  if (!p) return null;
  if (/^https?:\/\/\S+$/i.test(p)) return p;
  if (/^[\w-]+(\.[\w-]+)+\/\S*$/i.test(p)) return `https://${p}`;
  const u = p.replace(/^@/, '');
  if (!/^[\w.]{2,64}$/.test(u)) return null;
  switch (platform) {
    case 'Instagram': return `https://instagram.com/${u}`;
    case 'TikTok': return `https://www.tiktok.com/@${u}`;
    case 'YouTube': return `https://www.youtube.com/@${u}`;
    case 'Telegram': return `https://t.me/${u}`;
    default: return null;
  }
}

// Qidiruv uchun: kichik harf, apostrof turlari olib tashlanadi
export const normSearch = (s) => String(s ?? '').toLowerCase().replace(/[‘’'ʻʼ`´]/g, '').replace(/ё/g, 'е').trim();

export const guessLang = (code) => (String(code || '').toLowerCase().startsWith('ru') ? 'ru' : 'uz');

// Jamoa kiritgan bizneslarning ichki id'lari (managed.js): [2^50, 2^51). Haqiqiy Telegram ID'lari
// bundan ancha kichik, guruhlarniki manfiy: bunday id hech qachon chat emas, unga xabar yuborilmaydi.
export const MANAGED_BASE = 2 ** 50;
export const isManagedId = (id) => Number.isSafeInteger(id) && id >= MANAGED_BASE;

export function isRegistered(user) {
  return Boolean(user && user.role && user.reg_step === 'done' && user.registered_at);
}

// Ro'yxatdan o'tgan va moderatsiyadan o'tgan: platformadan to'liq foydalanadi
export const isApproved = (user) => isRegistered(user) && user.moderation === 'approved';

// Bot tokenining boshidagi raqam — botning Telegram ID'si (guruhga qo'shilganini bilish uchun)
export const botIdOf = (token) => Number(String(token || '').split(':')[0]) || 0;

export function privacyUrl(env, lang) {
  const base = (env && env.PRIVACY_URL) || DEFAULT_PRIVACY_URL;
  return lang === 'ru' ? `${base}?lang=ru` : base;
}

export function adminIds(env) {
  return String(env.ADMIN_IDS || '')
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

export function isAdmin(id, env) {
  return String(env.ADMIN_IDS || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .includes(String(id));
}
