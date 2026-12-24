// Aloqa ma'lumotlaridan dublikat kalitlarini ajratib olish.
// Kalit turlari: phone (998XXXXXXXXX), ig (instagram nomi), tg (telegram username), tgid (Telegram ID), email.
// Ism kalit emas: bir xil nomli ikki xil biznes bo'lishi mumkin.

// Telefon: O'zbekiston raqamlari. Jadvalda bir katakda bir nechta raqam (";" bilan) va ortiqcha ' bo'ladi.
const PHONE_RE = /(?:\+?\s*998[\s\-().]*)?\(?\d{2}\)?[\s\-.]*\d{3}[\s\-.]*\d{2}[\s\-.]*\d{2}(?!\d)/g;

// O'zbekiston mobil va shahar kodlari (998 dan keyingi 2 raqam): INN yoki boshqa 9 xonali son telefon bo'lmasin
const UZ_CODES = new Set(['20', '33', '50', '55', '61', '62', '65', '66', '67', '69', '70', '71', '72', '73', '74', '75', '76', '77', '78', '79', '88', '90', '91', '93', '94', '95', '97', '98', '99']);

export function phonesOf(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(PHONE_RE)) {
    // Sana yoki boshqa raqamning bo'lagi bo'lmasin: oldida raqam turmasin
    const before = m.index > 0 ? text[m.index - 1] : '';
    if (/\d/.test(before)) continue;
    let d = m[0].replace(/\D/g, '');
    if (d.length === 9) d = `998${d}`;
    if (/^998\d{9}$/.test(d) && UZ_CODES.has(d.slice(3, 5)) && !out.includes(d)) out.push(d);
  }
  return out;
}

const IG_SKIP = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'tv', 'accounts', 'direct']);
const TG_SKIP = new Set(['joinchat', 's', 'share', 'addstickers', 'proxy', 'c']);

// Instagram nomlari: havolalardan (instagram.com/name) va Instagram ustunidagi "@name" yoki "name" dan
export function instagramsOf(text, { bare = false } = {}) {
  const s = String(text ?? '');
  const out = [];
  const add = (v) => {
    const n = String(v || '').toLowerCase().replace(/^@/, '').replace(/\.+$/, '');
    if (/^[a-z0-9._]{2,30}$/.test(n) && !IG_SKIP.has(n) && !out.includes(n)) out.push(n);
  };
  for (const m of s.matchAll(/instagr(?:am\.com|\.am)\/([A-Za-z0-9._]+)/gi)) add(m[1]);
  // Ustundagi oddiy so'zlar ("topilmadi", "Mavjud emas") kalit bo'lmasin: faqat @nom
  if (bare) for (const m of s.matchAll(/(?:^|[\s;,(])@([A-Za-z0-9._]{2,30})(?=$|[\s;,)])/g)) add(m[1]);
  return out;
}

// Telegram username'lari: t.me/name havolalaridan, Telegram ustunida esa "@name" dan ham
export function telegramsOf(text, { bare = false } = {}) {
  const s = String(text ?? '');
  const out = [];
  const add = (v) => {
    const n = String(v || '').toLowerCase().replace(/^@/, '');
    if (/^[a-z][a-z0-9_]{3,31}$/.test(n) && !TG_SKIP.has(n) && !out.includes(n)) out.push(n);
  };
  for (const m of s.matchAll(/(?:t(?:elegram)?\.me)\/([A-Za-z0-9_]+)/gi)) add(m[1]);
  if (bare) for (const m of s.matchAll(/(?:^|[\s;,(])@([A-Za-z0-9_]{4,32})(?=$|[\s;,)])/g)) add(m[1]);
  return out;
}

export function emailsOf(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    const e = m[0].toLowerCase();
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

// Izoh ustunidagi "Telegram ID: 123" (bot jadvalga yozgan qatorlar)
export function tgIdOf(text) {
  const m = String(text ?? '').match(/Telegram ID:\s*(\d{4,20})/i);
  return m ? m[1] : null;
}

const uniqKeys = (list) => {
  const seen = new Set();
  return list.filter((k) => {
    const id = `${k.kind}:${k.value}`;
    if (!k.value || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

// Jadval qatori (sarlavha -> qiymat) dan kalitlar
export function keysOfSheetRow(r) {
  const keys = [];
  const contactText = [r.Aloqa, r.Telefon].join(' ; ');
  for (const p of phonesOf(contactText)) keys.push({ kind: 'phone', value: p });
  for (const n of instagramsOf([r.Havola, r.Aloqa].join(' '))) keys.push({ kind: 'ig', value: n });
  for (const n of instagramsOf(r.Instagram, { bare: true })) keys.push({ kind: 'ig', value: n });
  for (const n of telegramsOf(r.Aloqa)) keys.push({ kind: 'tg', value: n });
  for (const n of telegramsOf(r.Telegram, { bare: true })) keys.push({ kind: 'tg', value: n });
  // Aloqa ustunida bot "@username" ko'rinishida Telegram yozadi (bot/src/sheets.js)
  if (String(r.Manba || '').startsWith('Telegram bot')) for (const n of telegramsOf(r.Aloqa, { bare: true })) keys.push({ kind: 'tg', value: n });
  for (const e of emailsOf([r.Aloqa, r.Izoh].join(' '))) keys.push({ kind: 'email', value: e });
  const id = tgIdOf(r.Izoh);
  if (id) keys.push({ kind: 'tgid', value: id });
  return uniqKeys(keys);
}

// Bot foydalanuvchisidan kalitlar
export function keysOfBotUser(u) {
  const keys = [{ kind: 'tgid', value: String(u.tg_id) }];
  for (const p of phonesOf(u.phone)) keys.push({ kind: 'phone', value: p });
  if (u.username) for (const n of telegramsOf(`@${u.username}`, { bare: true })) keys.push({ kind: 'tg', value: n });
  return uniqKeys(keys);
}

// Qo'lda kiritilgan lid
export function keysOfManual(f) {
  const keys = [];
  for (const p of phonesOf(f.phone)) keys.push({ kind: 'phone', value: p });
  // Odam +998 bilan to'liq yozgan raqam kodi ro'yxatda bo'lmasa ham qabul qilinadi (yangi operator kodlari)
  const full = String(f.phone ?? '').replace(/\D/g, '');
  if (/^998\d{9}$/.test(full)) keys.push({ kind: 'phone', value: full });
  for (const n of instagramsOf(f.instagram, { bare: true })) keys.push({ kind: 'ig', value: n });
  // Qo'lda: "@" siz yozilgan bitta nom ham
  const ig = String(f.instagram ?? '').trim();
  if (/^[A-Za-z0-9._]{2,30}$/.test(ig) && !/^\d+$/.test(ig)) for (const n of instagramsOf(`@${ig}`, { bare: true })) keys.push({ kind: 'ig', value: n });
  for (const n of telegramsOf(f.telegram, { bare: true })) keys.push({ kind: 'tg', value: n });
  for (const n of telegramsOf(f.telegram)) keys.push({ kind: 'tg', value: n });
  // Telegram ustuniga "@" siz yozilsa ham
  const t = String(f.telegram ?? '').trim();
  if (/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(t)) keys.push({ kind: 'tg', value: t.toLowerCase() });
  return uniqKeys(keys);
}

// 998901234567 -> +998 90 123 45 67
export function fmtPhone(d) {
  const s = String(d ?? '').replace(/\D/g, '');
  if (/^998\d{9}$/.test(s)) return `+998 ${s.slice(3, 5)} ${s.slice(5, 8)} ${s.slice(8, 10)} ${s.slice(10, 12)}`;
  return s ? `+${s}` : '';
}
