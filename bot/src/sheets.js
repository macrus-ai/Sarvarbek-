// Yangi ro'yxatdan o'tgan bloger va bizneslarni "Ovoza kunlik agent jadvali" (Google Sheets) ga yozadi.
// Jadval tomonida Apps Script web app (SHEETS_URL) qatorni "Yangi" holatida qo'shadi va egasiga xabar beradi.
// Kalit bot tokenidan hosil qilinadi: Apps Script ham tokenni biladi, alohida maxfiy kalit kerak emas.

import { catLabel, followersLabel, nicheLabel, regionLabel, viewsFacts } from './i18n.js';
import { sha256Hex } from './telegram.js';
import { formatPhone, profileUrl } from './util.js';

export async function sheetsKey(botToken) {
  return (await sha256Hex(`ovoza-sheets:${botToken}`)).slice(0, 48);
}

const joinFilled = (parts) => parts.filter(Boolean).join('; ');

// Google Sheets "=", "+", "-", "@" bilan boshlangan matnni formula deb ishga tushiradi. Ism yoki kompaniya
// nomini foydalanuvchi o'zi yozadi: "=IMPORTXML(...)" kabi formula jadvaldagi boshqa qatorlarni
// (telefonlarni) tashqariga yuborishi mumkin. Boshiga ' qo'yilsa, Sheets uni oddiy matn qiladi va ' ko'rinmaydi.
export const sheetText = (v) => {
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

const safeRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, sheetText(v)]));

// Profil havolasidan akkaunt nomi: https://instagram.com/user -> user
function handleOf(url) {
  const last = String(url ?? '').split('?')[0].split('/').filter(Boolean).pop() || '';
  return last.replace(/^@/, '');
}

// Hudud ustuni jadvalda "Viloyat" (Brendlar) yoki eski "Shahar" (Blogerlar) deb nomlangan. Apps Script
// faqat varaqda bor sarlavhani to'ldiradi, shuning uchun ikkala nom bilan yuboriladi: varaq qaysi birini
// ishlatsa, o'sha ustun to'ladi.
const regionCols = (u) => {
  const region = regionLabel(u.region, 'uz');
  return { Viloyat: region, Shahar: region };
};

// Jadvaldagi ustun nomlari bilan qator. Sana va Holat ("Yangi") ni Apps Script o'zi qo'yadi.
export function sheetRow(u) {
  const telegram = u.username ? `@${u.username}` : '';
  const note = `Telegram ID: ${u.tg_id}`;
  if (u.role === 'business') {
    return {
      sheet: 'Brendlar',
      row: {
        Nomi: u.company || '',
        Soha: catLabel(u.category, 'uz'),
        ...regionCols(u),
        Aloqa: joinFilled([u.name, formatPhone(u.phone), telegram]),
        Manba: 'Telegram bot',
        Izoh: note
      }
    };
  }
  const url = profileUrl(u.platform, u.profile) || u.profile || '';
  const handle = handleOf(url);
  return {
    sheet: 'Blogerlar',
    row: {
      'Nomi (@handle)': handle ? `${u.name || ''} (@${handle})`.trim() : u.name || '',
      Platforma: u.platform || '',
      Soha: nicheLabel(u.niche, 'uz'),
      ...regionCols(u),
      Obunachilar: followersLabel(u.followers),
      Engagement: joinFilled(viewsFacts(u, 'uz').filter((f) => f.value).map((f) => `${f.label}: ${f.value}`)),
      Havola: url,
      'Ochiq aloqa': joinFilled([formatPhone(u.phone), telegram]),
      Manba: 'Telegram bot',
      Izoh: note
    }
  };
}

async function post(ctx, user) {
  const { sheet, row } = sheetRow(user);
  const body = { key: await sheetsKey(ctx.env.BOT_TOKEN), sheet, row: safeRow(row) };
  const res = await fetch(ctx.env.SHEETS_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) console.warn('sheets: HTTP', res.status);
}

// Ro'yxatdan o'tish to'xtamasligi uchun xato faqat logga yoziladi.
// Cloudflare'da javobdan keyin fonda ishlaydi (waitUntil), testlarda esa oxirigacha kutiladi.
export function addToSheet(ctx, user) {
  if (!ctx.env.SHEETS_URL) return Promise.resolve();
  const task = post(ctx, user).catch((e) => console.warn('sheets failed:', e.message));
  if (ctx.exec?.waitUntil) {
    ctx.exec.waitUntil(task);
    return Promise.resolve();
  }
  return task;
}
