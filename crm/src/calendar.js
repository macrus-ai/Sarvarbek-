// Ish kunlari: yakshanba va bayramlarda CRM o'zi mijoz yubormaydi, robot vazifa qo'ymaydi, soatlik hisobot ketmaydi.
// Odam qo'lda qo'ygan vazifaga cheklov yo'q.
//
// Har yilgi bayramlar Mehnat kodeksidan, 2027-yilgi qo'shimcha kunlar va ko'chirishlar PF-286 (2026-12-29) farmonidan,
// 6 kunlik ish haftasi uchun. Hayit kunlari oldindan aniq emas: admin Sozlamalar bo'limida qo'shadi.
// Admin istalgan kunni qo'shadi yoki "ishlaymiz" deb belgilaydi: settings.days_off = { "2027-03-09": "Ramazon hayiti", "2027-01-02": false }.

import { bad, clean, DAY, startOfDay, ymdOf } from './util.js';

const YEARLY = {
  '01-01': 'Yangi yil', '03-08': 'Xotin-qizlar kuni', '03-21': 'Navro‘z', '05-09': 'Xotira va qadrlash kuni',
  '09-01': 'Mustaqillik kuni', '10-01': 'O‘qituvchi va murabbiylar kuni', '12-08': 'Konstitutsiya kuni'
};
const EXTRA = {
  '2027-01-02': 'Yangi yil, qo‘shimcha', '2027-03-10': 'Qo‘shimcha dam olish kuni', '2027-03-22': 'Navro‘z, ko‘chirilgan', '2027-05-10': 'Xotira kuni, ko‘chirilgan',
  '2027-05-18': 'Qo‘shimcha dam olish kuni', '2027-05-19': 'Qo‘shimcha dam olish kuni', '2027-09-02': 'Mustaqillik, qo‘shimcha', '2027-09-03': 'Mustaqillik, qo‘shimcha',
  '2027-09-04': 'Mustaqillik, qo‘shimcha', '2027-12-31': 'Yangi yil, qo‘shimcha'
};
const KEY = 'days_off';
const builtIn = (ymd) => EXTRA[ymd] || YEARLY[ymd.slice(5)] || null;
const sunday = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay() === 0;

// Shu kunning bayram nomi yoki null (yakshanba alohida)
export const holiday = (ymd, own = {}) => (Object.hasOwn(own, ymd) ? own[ymd] || null : builtIn(ymd));
export const isWorkday = (ts, own = {}) => {
  const ymd = ymdOf(ts);
  return !sunday(ymd) && !holiday(ymd, own);
};

// Admin o'zgartirgan kunlar
export async function loadDaysOff(db) {
  try {
    return JSON.parse(await db.prepare('SELECT value FROM settings WHERE key = ?1').bind(KEY).first('value')) || {};
  } catch {
    return {};
  }
}

// CRM o'zi ish qo'yadigan vaqt: ish kuni, 09:00–15:00 (ish kuni 16:00 da tugaydi)
export const inWorkHours = (at, own) => {
  const hour = (at - startOfDay(at)) / 3600;
  return hour >= 9 && hour < 15 && isWorkday(at, own);
};

// Bugundan bir yil oldinga: [{ date, label, work, own }]. work: bayram, lekin admin "ishlaymiz" degan
export function upcoming(at, own, days = 366) {
  const out = [];
  for (let i = 0, t = startOfDay(at); i < days; i += 1, t += DAY) {
    const date = ymdOf(t);
    const mine = Object.hasOwn(own, date);
    const label = holiday(date, own);
    if (label || (mine && builtIn(date))) out.push({ date, label: label || builtIn(date), work: !label, own: mine, sunday: sunday(date) });
  }
  return out;
}

export async function saveDayOff(db, body, at) {
  const date = String(body?.date ?? '');
  const real = /^20\d\d-\d\d-\d\d$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  if (!real || date < ymdOf(at) || date > ymdOf(at + 2 * 365 * DAY)) throw bad('Bugungi yoki keyingi sanani tanlang');
  const own = await loadDaysOff(db);
  for (const d of Object.keys(own)) if (d < ymdOf(at - 60 * DAY)) delete own[d]; // eskilari yig'ilib qolmasin (hisobot kechagi kunni ham so'raydi)
  if (body.work) {
    if (builtIn(date)) own[date] = false;
    else delete own[date];
  } else if (body.reset) delete own[date];
  else own[date] = clean(body.label, 60) || 'Dam olish kuni';
  await db.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(KEY, JSON.stringify(own)).run();
}
