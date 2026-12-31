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

// Parol xeshi: PBKDF2-SHA256, har foydalanuvchiga tasodifiy salt. Cloudflare Workers 100 000 dan ko'p iteratsiyani
// qabul qilmaydi. Iteratsiya soni xeshning ichida saqlanadi, keyin o'zgartirilsa eski parollar ishlayveradi.
export const PBKDF2_ITER = 100000;

async function pbkdf2Hex(password, saltHex, iter) {
  const salt = new Uint8Array(saltHex.match(/../g).map((b) => parseInt(b, 16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}

export async function hashPassword(password, iter = PBKDF2_ITER) {
  const salt = randomToken(16);
  return `pbkdf2$${iter}$${salt}$${await pbkdf2Hex(password, salt, iter)}`;
}

// stored bo'sh bo'lsa ham bir xil vaqt sarflanadi (login bor-yo'qligini vaqtdan bilib bo'lmasin)
export async function verifyPassword(password, stored) {
  const m = /^pbkdf2\$(\d{1,6})\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(String(stored || ''));
  if (!m) {
    await pbkdf2Hex(password, '0'.repeat(32), PBKDF2_ITER);
    return false;
  }
  // Xeshdagi iteratsiya bilan tekshiriladi: PBKDF2_ITER keyin kamaytirilsa ham eski parollar ishlaydi
  const iter = Number(m[1]);
  if (iter < 1 || iter > 100000) return false;
  return safeEqual(await pbkdf2Hex(password, m[2], iter), m[3]);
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

// API xatosi: foydalanuvchiga ko'rinadigan matn bilan
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (msg) => new HttpError(400, msg);

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h'
};
// Qidiruv uchun: kichik harf, kirill lotinga o'giriladi, apostroflar olib tashlanadi, x va h bitta harf (ko'p aralashtiriladi).
// Qoida o'zgarsa, SEARCH_VERSION (src/sync.js) oshirilsin: eski lidlarning qidiruv matni qayta yoziladi.
export const normSearch = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[‘’'ʻʼ`´]/g, '')
    .replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c)
    .replace(/x/g, 'h')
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

// Telegramsiz CRM xodimi: tg_id o'rnida ichki raqam (haqiqiy Telegram ID'lar bundan ancha kichik)
export const CRM_USER_BASE = 2 ** 52;
export const isLocalUser = (id) => Number(id) >= CRM_USER_BASE;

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

// Toshkent bo'yicha kun boshi (unix)
export const startOfDay = (ts = now()) => Math.floor((ts + TZ) / DAY) * DAY - TZ;

// Toshkent bo'yicha bugungi kun oxiri (unix)
// CRM o'zi ish qo'yadigan vaqt: dushanba–shanba, 09:00–15:00 (ish kuni 16:00 da tugaydi)
export const inWorkHours = (at) => {
  const hour = (at - startOfDay(at)) / 3600;
  return new Date(`${ymdOf(at)}T00:00:00Z`).getUTCDay() !== 0 && hour >= 9 && hour < 15;
};
export const endOfToday = (ts = now()) => Math.floor((ts + TZ) / DAY) * DAY + DAY - TZ - 1;

/* ---------- CRM qo'yadigan vazifa vaqtlari ---------- */
const FIRST_DUE = 10 * 3600;
const STEP = 15 * 60;
const LAST_SLOT = 23; // 15:45

// Bugungi n-vazifa vaqti: 10:00 dan 15 daqiqa oraliq bilan, hozirdan kamida yarim soat keyin
export const slotAt = (at, n) => Math.max(startOfDay(at) + FIRST_DUE, Math.ceil((at + 30 * 60) / STEP) * STEP) + Math.min(n, LAST_SLOT) * STEP;

// Ish vaqtidagi (dushanba–shanba, 10:00–15:45) eng yaqin n ta bo'sh vaqt. busy: band vaqtlar
export function freeSlots(at, n, busy = new Set()) {
  const out = [];
  let t = slotAt(at, 0);
  while (out.length < n) {
    const day = startOfDay(t);
    if (t > day + FIRST_DUE + LAST_SLOT * STEP || new Date(`${ymdOf(t)}T00:00:00Z`).getUTCDay() === 0) {
      t = day + DAY + FIRST_DUE;
      continue;
    }
    if (!busy.has(t)) out.push(t);
    t += STEP;
  }
  return out;
}
