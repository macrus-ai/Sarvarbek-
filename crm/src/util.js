// Umumiy yordamchilar

export const now = () => Math.floor(Date.now() / 1000);

const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(String(text))));
}

export function randomToken(bytes = 24) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return hex(a.buffer);
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Qidiruv uchun: kichik harf, apostroflar olib tashlangan, ё -> е
export const normSearch = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[‘’'ʻʼ`´]/g, '')
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();

// Jadval katagidagi matn: bo'sh joylar qisqartiriladi, boshidagi ' (Sheets matn belgisi) olib tashlanadi
export const clean = (v, max = 2000) =>
  String(v ?? '')
    .replace(/^'+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// Bot foydalanuvchisi "Jamoa kiritgan biznes" (Telegrami yo'q) — bot/src/util.js dagi MANAGED_BASE bilan bir xil
export const MANAGED_BASE = 2 ** 50;
export const isManagedId = (id) => Number.isSafeInteger(Number(id)) && Number(id) >= MANAGED_BASE;

export function adminIds(env) {
  return String(env.ADMIN_IDS || '')
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

// Excel / Sheets "=", "+", "-", "@" bilan boshlangan matnni formula deb ishga tushiradi
export const sheetText = (v) => {
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

const DAY = 86400;
const TZ = 5 * 3600; // Toshkent, UTC+5
export { DAY };

// unix -> '2026-12-31' (Toshkent)
export const ymdOf = (ts) => new Date((Number(ts) + TZ) * 1000).toISOString().slice(0, 10);

// Toshkent bo'yicha bugungi kun oxiri (unix)
export const endOfToday = (ts = now()) => Math.floor((ts + TZ) / DAY) * DAY + DAY - TZ - 1;
